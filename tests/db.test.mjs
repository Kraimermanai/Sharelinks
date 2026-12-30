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

async function seedUsers() {
  await admin.query("delete from public.reports");
  await admin.query("delete from public.link_tags");
  await admin.query("delete from public.votes");
  await admin.query("delete from public.links");
  await admin.query("delete from public.tags");
  await admin.query("delete from public.profiles");
  await admin.query("delete from auth.users");

  await admin.query("insert into auth.users (id, email) values ($1, $2), ($3, $4)", [
    alice,
    "alice@example.com",
    bob,
    "bob@example.com",
  ]);
  await admin.query("update public.profiles set username = 'alice' where id = $1", [
    alice,
  ]);
  await admin.query("update public.profiles set username = 'bob' where id = $1", [
    bob,
  ]);
}

async function insertLink(owner, overrides = {}) {
  const url = overrides.url ?? "https://example.com/story";
  const title = overrides.title ?? "Example story";
  const description = overrides.description ?? "A short description";
  const { rows } = await admin.query(
    `insert into public.links (owner, url, title, description)
     values ($1, $2, $3, $4)
     returning id, score, created_at`,
    [owner, url, title, description],
  );
  return rows[0];
}

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("constraints and trigger", () => {
  before(seedUsers);

  test("accepts http and https URLs", async () => {
    await insertLink(alice, { url: "https://example.com/ok" });
    await insertLink(alice, { url: "http://example.org/path?q=1" });
  });

  test("rejects javascript URLs", async () => {
    await expectFailure(
      insertLink(alice, { url: "javascript:alert(1)" }),
    );
  });

  test("rejects malformed URLs", async () => {
    await expectFailure(insertLink(alice, { url: "not-a-url" }));
    await expectFailure(insertLink(alice, { url: "https://" }));
    await expectFailure(insertLink(alice, { url: "http://" }));
    await expectFailure(insertLink(alice, { url: "ftp://example.com/file" }));
    await expectFailure(insertLink(alice, { url: "https://exa mple.com" }));
  });

  test("rejects overly long URLs", async () => {
    const url = `https://example.com/${"a".repeat(2048)}`;
    await expectFailure(insertLink(alice, { url }));
  });

  test("rejects overly long titles and descriptions", async () => {
    await expectFailure(insertLink(alice, { title: "t".repeat(201) }));
    await expectFailure(insertLink(alice, { description: "d".repeat(2001) }));
  });

  test("stores tag names in lowercase", async () => {
    const { rows } = await admin.query(
      "insert into public.tags (name) values ('News') returning name",
    );
    assert.equal(rows[0].name, "news");
    await expectFailure(
      admin.query("insert into public.tags (name) values ('NEWS')"),
    );
  });

  test("vote values other than +1 or -1 are rejected", async () => {
    const link = await insertLink(alice);
    await expectFailure(
      admin.query(
        "insert into public.votes (user_id, link_id, value) values ($1, $2, 2)",
        [bob, link.id],
      ),
    );
    await expectFailure(
      admin.query(
        "insert into public.votes (user_id, link_id, value) values ($1, $2, 0)",
        [bob, link.id],
      ),
    );
  });

  test("duplicate votes yield a single vote", async () => {
    const link = await insertLink(alice);
    await admin.query(
      "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
      [bob, link.id],
    );
    await expectFailure(
      admin.query(
        "insert into public.votes (user_id, link_id, value) values ($1, $2, -1)",
        [bob, link.id],
      ),
    );
    const { rows } = await admin.query(
      "select count(*)::int as n from public.votes where link_id = $1",
      [link.id],
    );
    assert.equal(rows[0].n, 1);
  });

  test("concurrent duplicate votes yield a single vote", async () => {
    const link = await insertLink(alice);
    const a = new pg.Client(clientConfig());
    const b = new pg.Client(clientConfig());
    await a.connect();
    await b.connect();
    try {
      const results = await Promise.allSettled([
        a.query(
          "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
          [bob, link.id],
        ),
        b.query(
          "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
          [bob, link.id],
        ),
      ]);
      const fulfilled = results.filter((r) => r.status === "fulfilled").length;
      const rejected = results.filter((r) => r.status === "rejected").length;
      assert.equal(fulfilled, 1);
      assert.equal(rejected, 1);
    } finally {
      await a.end();
      await b.end();
    }
    const { rows } = await admin.query(
      "select count(*)::int as n, coalesce(sum(value), 0)::int as score from public.votes where link_id = $1",
      [link.id],
    );
    assert.equal(rows[0].n, 1);
    const score = await admin.query("select score from public.links where id = $1", [
      link.id,
    ]);
    assert.equal(score.rows[0].score, 1);
  });

  test("changing +1 to -1 lowers score by 2", async () => {
    const link = await insertLink(alice);
    await admin.query(
      "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
      [bob, link.id],
    );
    let { rows } = await admin.query("select score from public.links where id = $1", [
      link.id,
    ]);
    assert.equal(rows[0].score, 1);

    await admin.query(
      "update public.votes set value = -1 where user_id = $1 and link_id = $2",
      [bob, link.id],
    );
    ({ rows } = await admin.query("select score from public.links where id = $1", [
      link.id,
    ]));
    assert.equal(rows[0].score, -1);
  });

  test("score follows vote insert, update, and delete", async () => {
    const link = await insertLink(alice);
    await admin.query(
      "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
      [alice, link.id],
    );
    await admin.query(
      "insert into public.votes (user_id, link_id, value) values ($1, $2, -1)",
      [bob, link.id],
    );
    let { rows } = await admin.query("select score from public.links where id = $1", [
      link.id,
    ]);
    assert.equal(rows[0].score, 0);

    await admin.query(
      "delete from public.votes where user_id = $1 and link_id = $2",
      [bob, link.id],
    );
    ({ rows } = await admin.query("select score from public.links where id = $1", [
      link.id,
    ]));
    assert.equal(rows[0].score, 1);
  });

  test("deleting a link also deletes its votes, tags, and reports", async () => {
    const link = await insertLink(alice);
    const tag = await admin.query(
      "insert into public.tags (name) values ('cascade') returning id",
    );
    await admin.query(
      "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
      [bob, link.id],
    );
    await admin.query(
      "insert into public.link_tags (link_id, tag_id) values ($1, $2)",
      [link.id, tag.rows[0].id],
    );
    await admin.query(
      "insert into public.reports (user_id, link_id, reason) values ($1, $2, 'spam')",
      [bob, link.id],
    );

    await admin.query("delete from public.links where id = $1", [link.id]);

    const votes = await admin.query(
      "select count(*)::int as n from public.votes where link_id = $1",
      [link.id],
    );
    const tags = await admin.query(
      "select count(*)::int as n from public.link_tags where link_id = $1",
      [link.id],
    );
    const reports = await admin.query(
      "select count(*)::int as n from public.reports where link_id = $1",
      [link.id],
    );
    assert.equal(votes.rows[0].n, 0);
    assert.equal(tags.rows[0].n, 0);
    assert.equal(reports.rows[0].n, 0);
  });
});

describe("row level security and column grants", () => {
  let linkId;
  let tagId;

  before(async () => {
    await seedUsers();
    const link = await insertLink(alice);
    linkId = link.id;
    const tag = await admin.query(
      "insert into public.tags (name) values ('intro') returning id",
    );
    tagId = tag.rows[0].id;
    await admin.query(
      "insert into public.link_tags (link_id, tag_id) values ($1, $2)",
      [linkId, tagId],
    );
    await admin.query(
      "insert into public.reports (user_id, link_id, reason) values ($1, $2, 'spam')",
      [bob, linkId],
    );
  });

  test("feed tables are publicly readable", async () => {
    await asAnon(async (client) => {
      const links = await client.query("select id from public.links");
      const tags = await client.query("select id from public.tags");
      const profiles = await client.query("select id from public.profiles");
      assert.ok(links.rowCount >= 1);
      assert.ok(tags.rowCount >= 1);
      assert.ok(profiles.rowCount >= 1);
    });
  });

  test("reports are not publicly readable", async () => {
    await expectFailure(
      asAnon((client) => client.query("select id from public.reports")),
    );
    const own = await asUser(bob, (client) =>
      client.query("select id from public.reports"),
    );
    assert.equal(own.rowCount, 1);
    const other = await asUser(alice, (client) =>
      client.query("select id from public.reports"),
    );
    assert.equal(other.rowCount, 0);
  });

  test("anonymous users cannot post, vote, or report", async () => {
    await expectFailure(
      asAnon((client) =>
        client.query(
          `insert into public.links (owner, url, title, description)
           values ($1, 'https://example.com/anon', 'Nope', '')`,
          [alice],
        ),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query(
          "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
          [alice, linkId],
        ),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query(
          "insert into public.reports (user_id, link_id, reason) values ($1, $2, 'nope')",
          [alice, linkId],
        ),
      ),
    );
  });

  test("users cannot post, vote, or report on someone else's behalf", async () => {
    await expectFailure(
      asUser(bob, (client) =>
        client.query(
          `insert into public.links (owner, url, title, description)
           values ($1, 'https://example.com/stolen', 'Stolen', '')`,
          [alice],
        ),
      ),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query(
          "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
          [alice, linkId],
        ),
      ),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query(
          "insert into public.reports (user_id, link_id, reason) values ($1, $2, 'framed')",
          [alice, linkId],
        ),
      ),
    );
  });

  test("nobody can edit or delete another user's link or its tags", async () => {
    const updated = await asUser(bob, (client) =>
      client.query("update public.links set title = 'Hacked' where id = $1", [
        linkId,
      ]),
    );
    assert.equal(updated.rowCount, 0);

    const deleted = await asUser(bob, (client) =>
      client.query("delete from public.links where id = $1", [linkId]),
    );
    assert.equal(deleted.rowCount, 0);

    await expectFailure(
      asUser(bob, (client) =>
        client.query(
          "insert into public.link_tags (link_id, tag_id) values ($1, $2)",
          [linkId, tagId],
        ),
      ),
    );

    await expectFailure(
      asUser(bob, (client) =>
        client.query(
          "delete from public.link_tags where link_id = $1 and tag_id = $2",
          [linkId, tagId],
        ),
      ),
    );

    const { rows } = await admin.query(
      "select title from public.links where id = $1",
      [linkId],
    );
    assert.equal(rows[0].title, "Example story");
  });

  test("owner can edit their link but cannot change tags directly", async () => {
    const extra = await admin.query(
      "insert into public.tags (name) values ('owner-tag') returning id",
    );
    const updated = await asUser(alice, (client) =>
      client.query(
        "update public.links set title = 'Updated title' where id = $1",
        [linkId],
      ),
    );
    assert.equal(updated.rowCount, 1);
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "insert into public.link_tags (link_id, tag_id) values ($1, $2)",
          [linkId, extra.rows[0].id],
        ),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "delete from public.link_tags where link_id = $1 and tag_id = $2",
          [linkId, tagId],
        ),
      ),
    );
  });

  test("owner cannot set score or created_at", async () => {
    await expectFailure(
      asUser(alice, (client) =>
        client.query("update public.links set score = 99 where id = $1", [linkId]),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "update public.links set created_at = '2000-01-01' where id = $1",
          [linkId],
        ),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          `insert into public.links (owner, url, title, description, score)
           values ($1, 'https://example.com/score', 'Score', '', 50)`,
          [alice],
        ),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          `insert into public.links (owner, url, title, description, created_at)
           values ($1, 'https://example.com/created', 'Created', '', '2000-01-01')`,
          [alice],
        ),
      ),
    );
  });

  test("owner can delete a link that has votes, tags, and reports", async () => {
    const link = await insertLink(alice, { url: "https://example.com/delete-me" });
    await admin.query(
      "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
      [bob, link.id],
    );
    await admin.query(
      "insert into public.link_tags (link_id, tag_id) values ($1, $2)",
      [link.id, tagId],
    );
    await admin.query(
      "insert into public.reports (user_id, link_id, reason) values ($1, $2, 'abuse')",
      [bob, link.id],
    );

    const deleted = await asUser(alice, (client) =>
      client.query("delete from public.links where id = $1", [link.id]),
    );
    assert.equal(deleted.rowCount, 1);

    const leftover = await admin.query(
      `select
         (select count(*) from public.votes where link_id = $1) as votes,
         (select count(*) from public.link_tags where link_id = $1) as tags,
         (select count(*) from public.reports where link_id = $1) as reports`,
      [link.id],
    );
    assert.equal(Number(leftover.rows[0].votes), 0);
    assert.equal(Number(leftover.rows[0].tags), 0);
    assert.equal(Number(leftover.rows[0].reports), 0);
  });
});
