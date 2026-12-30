import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";

const DB = process.env.TEST_DATABASE_NAME ?? "sharelinks_test";

function clientConfig() {
  return {
    database: DB,
    host: process.env.PGHOST ?? "/var/run/postgresql",
    user: process.env.PGUSER ?? process.env.USER,
    password: process.env.PGPASSWORD,
    port: process.env.PGPORT ? Number(process.env.PGPORT) : undefined,
  };
}

const admin = new pg.Client(clientConfig());

const alice = "11111111-1111-1111-1111-111111111111";
const bob = "22222222-2222-2222-2222-222222222222";

async function asRole(role, userId, fn) {
  const client = new pg.Client(clientConfig());
  await client.connect();
  try {
    await client.query("begin");
    await client.query(`set local role ${role}`);
    if (userId) {
      await client.query("select set_config('request.jwt.claim.sub', $1, true)", [
        userId,
      ]);
    } else {
      await client.query("select set_config('request.jwt.claim.sub', '', true)");
    }
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // connection may already be aborted
    }
    throw error;
  } finally {
    await client.end();
  }
}

function asAnon(fn) {
  return asRole("anon", null, fn);
}

function asUser(userId, fn) {
  return asRole("authenticated", userId, fn);
}

async function expectFailure(promise) {
  await assert.rejects(promise);
}

async function expectFailureMatching(promise, pattern) {
  await assert.rejects(promise, (error) => {
    assert.match(String(error.message ?? error), pattern);
    return true;
  });
}

async function seedUsers() {
  await admin.query("delete from public.comments");
  await admin.query("delete from public.reports");
  await admin.query("delete from public.link_tags");
  await admin.query("delete from public.votes");
  await admin.query("delete from public.links");
  await admin.query("delete from public.tags");
  await admin.query("delete from public.rate_limit_events");
  await admin.query("delete from public.profiles");
  await admin.query("delete from auth.users");

  await admin.query(
    "insert into auth.users (id, email) values ($1, 'alice@example.com'), ($2, 'bob@example.com')",
    [alice, bob],
  );
}

async function createLinkAs(userId, url, title) {
  const created = await admin.query(
    `insert into public.links (owner, url, title, description)
     values ($1, $2, $3, '')
     returning id`,
    [userId, url, title],
  );
  return created.rows[0].id;
}

async function createCommentAs(userId, linkId, body) {
  return asUser(userId, (client) =>
    client.query("select * from public.create_comment($1, $2)", [linkId, body]),
  );
}

async function eventCount(userId, action) {
  const { rows } = await admin.query(
    `select count(*)::int as n
       from public.rate_limit_events
      where user_id = $1 and action = $2`,
    [userId, action],
  );
  return rows[0].n;
}

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("comment constraints and cascade", () => {
  let linkId;

  before(async () => {
    await seedUsers();
    linkId = await createLinkAs(alice, "https://example.com/comment-target", "Target");
  });

  test("stores trimmed plain text and rejects empty or oversized bodies", async () => {
    const created = await createCommentAs(alice, linkId, "  Hej <b>värld</b>  ");
    assert.equal(created.rows[0].body, "Hej <b>värld</b>");
    assert.equal(created.rows[0].user_id, alice);

    await expectFailureMatching(
      createCommentAs(alice, linkId, "   "),
      /comment is required/,
    );
    await expectFailure(
      createCommentAs(alice, linkId, "x".repeat(2001)),
    );
    await expectFailure(
      admin.query(
        "insert into public.comments (user_id, link_id, body) values ($1, $2, $3)",
        [alice, linkId, ""],
      ),
    );
  });

  test("lists comments oldest first", async () => {
    await admin.query("delete from public.comments where link_id = $1", [linkId]);
    const first = await createCommentAs(bob, linkId, "först");
    await admin.query(
      "update public.comments set created_at = now() - interval '2 minutes' where id = $1",
      [first.rows[0].id],
    );
    await createCommentAs(alice, linkId, "sedan");

    const listed = await asAnon((client) =>
      client.query(
        `select body from public.comments
          where link_id = $1
          order by created_at, id`,
        [linkId],
      ),
    );
    assert.deepEqual(
      listed.rows.map((row) => row.body),
      ["först", "sedan"],
    );
  });

  test("deleting a link also deletes its comments", async () => {
    const other = await createLinkAs(
      alice,
      "https://example.com/comment-cascade",
      "Cascade",
    );
    await createCommentAs(bob, other, "kvar tills länken tas bort");
    await asUser(alice, (client) =>
      client.query("select public.delete_own_link($1::uuid)", [other]),
    );
    const leftover = await admin.query(
      "select count(*)::int as n from public.comments where link_id = $1",
      [other],
    );
    assert.equal(leftover.rows[0].n, 0);
  });
});

describe("comment permissions", () => {
  let linkId;
  let aliceCommentId;

  before(async () => {
    await seedUsers();
    linkId = await createLinkAs(alice, "https://example.com/comment-perm", "Perm");
    const created = await createCommentAs(alice, linkId, "Alices kommentar");
    aliceCommentId = created.rows[0].id;
  });

  test("comments are publicly readable", async () => {
    const visible = await asAnon((client) =>
      client.query("select id, body from public.comments where id = $1", [
        aliceCommentId,
      ]),
    );
    assert.equal(visible.rowCount, 1);
    assert.equal(visible.rows[0].body, "Alices kommentar");
  });

  test("anonymous users cannot create or delete comments", async () => {
    await expectFailure(
      asAnon((client) =>
        client.query("select public.create_comment($1, $2)", [linkId, "nope"]),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query(
          "insert into public.comments (user_id, link_id, body) values ($1, $2, 'nope')",
          [bob, linkId],
        ),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query("delete from public.comments where id = $1", [aliceCommentId]),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query("select public.delete_own_comment($1::uuid)", [aliceCommentId]),
      ),
    );
    const leftover = await admin.query(
      "select count(*)::int as n from public.comments where id = $1",
      [aliceCommentId],
    );
    assert.equal(leftover.rows[0].n, 1);
  });

  test("a signed-in user cannot comment in someone else's name", async () => {
    await expectFailure(
      asUser(bob, (client) =>
        client.query(
          "insert into public.comments (user_id, link_id, body) values ($1, $2, 'framed')",
          [alice, linkId],
        ),
      ),
    );
    const framed = await admin.query(
      "select count(*)::int as n from public.comments where body = 'framed'",
    );
    assert.equal(framed.rows[0].n, 0);
  });

  test("comments cannot be edited", async () => {
    await expectFailure(
      asUser(alice, (client) =>
        client.query("update public.comments set body = 'ändrad' where id = $1", [
          aliceCommentId,
        ]),
      ),
    );
    const { rows } = await admin.query(
      "select body from public.comments where id = $1",
      [aliceCommentId],
    );
    assert.equal(rows[0].body, "Alices kommentar");
  });

  test("only the author can delete a comment", async () => {
    const deleted = await asUser(bob, (client) =>
      client.query("delete from public.comments where id = $1", [aliceCommentId]),
    );
    assert.equal(deleted.rowCount, 0);

    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.delete_own_comment($1::uuid)", [aliceCommentId]),
      ),
      /comment not found or not owned/,
    );

    const stillThere = await admin.query(
      "select body from public.comments where id = $1",
      [aliceCommentId],
    );
    assert.equal(stillThere.rows[0].body, "Alices kommentar");

    const own = await createCommentAs(bob, linkId, "Bobs kommentar");
    const removed = await asUser(bob, (client) =>
      client.query("select public.delete_own_comment($1::uuid) as ok", [
        own.rows[0].id,
      ]),
    );
    assert.equal(removed.rows[0].ok, true);
  });
});

describe("comment rate limits", () => {
  let linkId;

  before(async () => {
    await seedUsers();
    linkId = await createLinkAs(alice, "https://example.com/comment-limit", "Limit");
  });

  test("allows a user to comment up to the daily cap", async () => {
    const max = (
      await admin.query("select public.rate_limit_max('comment') as n")
    ).rows[0].n;
    assert.equal(max, 50);
    for (let i = 0; i < max; i += 1) {
      await createCommentAs(bob, linkId, `kommentar ${i}`);
    }
    assert.equal(await eventCount(bob, "comment"), max);
    await expectFailureMatching(
      createCommentAs(bob, linkId, "över gränsen"),
      /rate limit exceeded for comments/,
    );
  });

  test("direct table inserts cannot bypass the comment cap", async () => {
    await seedUsers();
    linkId = await createLinkAs(alice, "https://example.com/comment-direct", "Direct");
    const max = (
      await admin.query("select public.rate_limit_max('comment') as n")
    ).rows[0].n;
    for (let i = 0; i < max; i += 1) {
      await asUser(bob, (client) =>
        client.query(
          `insert into public.comments (user_id, link_id, body)
           values ($1, $2, $3)`,
          [bob, linkId, `direkt ${i}`],
        ),
      );
    }
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query(
          `insert into public.comments (user_id, link_id, body)
           values ($1, $2, 'direkt över')`,
          [bob, linkId],
        ),
      ),
      /rate limit exceeded for comments/,
    );
  });

  test("deleting comments does not restore the comment quota", async () => {
    await seedUsers();
    linkId = await createLinkAs(alice, "https://example.com/comment-quota", "Quota");
    const max = (
      await admin.query("select public.rate_limit_max('comment') as n")
    ).rows[0].n;
    const ids = [];
    for (let i = 0; i < max; i += 1) {
      const created = await createCommentAs(bob, linkId, `kvot ${i}`);
      ids.push(created.rows[0].id);
    }
    for (const id of ids) {
      await asUser(bob, (client) =>
        client.query("select public.delete_own_comment($1::uuid)", [id]),
      );
    }
    const remaining = await admin.query(
      "select count(*)::int as n from public.comments where user_id = $1",
      [bob],
    );
    assert.equal(remaining.rows[0].n, 0);
    await expectFailureMatching(
      createCommentAs(bob, linkId, "igen"),
      /rate limit exceeded for comments/,
    );
  });

  test("concurrent comments cannot exceed the cap", async () => {
    await seedUsers();
    linkId = await createLinkAs(alice, "https://example.com/comment-race", "Race");
    const max = (
      await admin.query("select public.rate_limit_max('comment') as n")
    ).rows[0].n;
    for (let i = 0; i < max - 1; i += 1) {
      await createCommentAs(bob, linkId, `race ${i}`);
    }

    const a = new pg.Client(clientConfig());
    const b = new pg.Client(clientConfig());
    await a.connect();
    await b.connect();
    try {
      const attempt = async (client, n) => {
        await client.query("begin");
        await client.query("set local role authenticated");
        await client.query("select set_config('request.jwt.claim.sub', $1, true)", [
          bob,
        ]);
        await client.query("select public.create_comment($1, $2)", [
          linkId,
          `race final ${n}`,
        ]);
        await client.query("commit");
      };
      const results = await Promise.allSettled([attempt(a, 1), attempt(b, 2)]);
      const fulfilled = results.filter((result) => result.status === "fulfilled")
        .length;
      const rejected = results.filter((result) => result.status === "rejected")
        .length;
      assert.equal(fulfilled, 1);
      assert.equal(rejected, 1);
    } finally {
      await a.end();
      await b.end();
    }

    const comments = await admin.query(
      "select count(*)::int as n from public.comments where user_id = $1",
      [bob],
    );
    assert.equal(comments.rows[0].n, max);
    assert.equal(await eventCount(bob, "comment"), max);
  });
});
