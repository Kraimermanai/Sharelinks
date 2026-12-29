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

async function createLinkAs(userId, url, title, tags = []) {
  return asUser(userId, (client) =>
    client.query("select id from public.create_link($1, $2, $3, $4)", [
      url,
      title,
      "",
      tags,
    ]),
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

describe("rate limits", () => {
  before(seedUsers);

  test("allows a user to create links up to the daily cap", async () => {
    const max = (
      await admin.query("select public.rate_limit_max('link') as n")
    ).rows[0].n;
    for (let i = 0; i < max; i += 1) {
      await createLinkAs(alice, `https://example.com/link-${i}`, `Link ${i}`);
    }
    assert.equal(await eventCount(alice, "link"), max);
    await expectFailureMatching(
      createLinkAs(alice, "https://example.com/link-over", "Over cap"),
      /rate limit exceeded for links/,
    );
  });

  test("direct table inserts cannot bypass the link cap", async () => {
    await seedUsers();
    const max = (
      await admin.query("select public.rate_limit_max('link') as n")
    ).rows[0].n;
    for (let i = 0; i < max; i += 1) {
      await asUser(alice, (client) =>
        client.query(
          `insert into public.links (owner, url, title, description)
           values ($1, $2, $3, '')`,
          [alice, `https://example.com/direct-${i}`, `Direct ${i}`],
        ),
      );
    }
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query(
          `insert into public.links (owner, url, title, description)
           values ($1, 'https://example.com/direct-over', 'Direct over', '')`,
          [alice],
        ),
      ),
      /rate limit exceeded for links/,
    );
  });

  test("deleting links does not restore the link quota", async () => {
    await seedUsers();
    const max = (
      await admin.query("select public.rate_limit_max('link') as n")
    ).rows[0].n;
    const ids = [];
    for (let i = 0; i < max; i += 1) {
      const created = await createLinkAs(
        alice,
        `https://example.com/repost-${i}`,
        `Repost ${i}`,
      );
      ids.push(created.rows[0].id);
    }
    for (const id of ids) {
      await asUser(alice, (client) =>
        client.query("select public.delete_own_link($1::uuid)", [id]),
      );
    }
    const remaining = await admin.query(
      "select count(*)::int as n from public.links where owner = $1",
      [alice],
    );
    assert.equal(remaining.rows[0].n, 0);
    await expectFailureMatching(
      createLinkAs(alice, "https://example.com/repost-again", "Again"),
      /rate limit exceeded for links/,
    );
  });

  test("concurrent link creates cannot exceed the cap", async () => {
    await seedUsers();
    const max = (
      await admin.query("select public.rate_limit_max('link') as n")
    ).rows[0].n;
    for (let i = 0; i < max - 1; i += 1) {
      await createLinkAs(alice, `https://example.com/race-${i}`, `Race ${i}`);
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
          alice,
        ]);
        await client.query("select public.create_link($1, $2)", [
          `https://example.com/race-final-${n}`,
          `Race final ${n}`,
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

    const links = await admin.query(
      "select count(*)::int as n from public.links where owner = $1",
      [alice],
    );
    assert.equal(links.rows[0].n, max);
    assert.equal(await eventCount(alice, "link"), max);
  });

  test("new tags count toward the tag cap, reused tags do not", async () => {
    await seedUsers();
    const max = (await admin.query("select public.rate_limit_max('tag') as n"))
      .rows[0].n;
    await admin.query("insert into public.tags (name) values ('shared')");

    await asUser(alice, (client) =>
      client.query("insert into public.tags (name) values ('shared')"),
    ).catch(() => {
      // Unique violation is expected when the tag already exists.
    });
    assert.equal(await eventCount(alice, "tag"), 0);

    await createLinkAs(alice, "https://example.com/reuse-tag", "Reuse", [
      "shared",
    ]);
    assert.equal(await eventCount(alice, "tag"), 0);

    for (let i = 0; i < max; i += 1) {
      await asUser(alice, (client) =>
        client.query("insert into public.tags (name) values ($1)", [
          `tag${i}`,
        ]),
      );
    }
    assert.equal(await eventCount(alice, "tag"), max);
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query("insert into public.tags (name) values ('overflow')"),
      ),
      /rate limit exceeded for tags/,
    );
    await expectFailureMatching(
      createLinkAs(alice, "https://example.com/new-tag-over", "New tag", [
        "brand-new",
      ]),
      /rate limit exceeded for tags/,
    );
    const leftover = await admin.query(
      "select count(*)::int as n from public.links where url = $1",
      ["https://example.com/new-tag-over"],
    );
    assert.equal(leftover.rows[0].n, 0);
  });

  test("reports are capped and deleting a reported link does not restore quota", async () => {
    await seedUsers();
    const max = (
      await admin.query("select public.rate_limit_max('report') as n")
    ).rows[0].n;
    const ids = [];
    for (let i = 0; i < max; i += 1) {
      const created = await admin.query(
        `insert into public.links (owner, url, title, description)
         values ($1, $2, $3, '')
         returning id`,
        [alice, `https://example.com/reported-${i}`, `Reported ${i}`],
      );
      ids.push(created.rows[0].id);
      await asUser(bob, (client) =>
        client.query("select public.report_link($1, $2)", [
          created.rows[0].id,
          "spam",
        ]),
      );
    }
    const extra = await admin.query(
      `insert into public.links (owner, url, title, description)
       values ($1, 'https://example.com/reported-over', 'Reported over', '')
       returning id`,
      [alice],
    );
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.report_link($1, $2)", [
          extra.rows[0].id,
          "spam",
        ]),
      ),
      /rate limit exceeded for reports/,
    );

    await asUser(alice, (client) =>
      client.query("select public.delete_own_link($1::uuid)", [ids[0]]),
    );
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.report_link($1, $2)", [
          extra.rows[0].id,
          "again",
        ]),
      ),
      /rate limit exceeded for reports/,
    );
  });

  test("users cannot read or change rate-limit counters", async () => {
    await seedUsers();
    await createLinkAs(alice, "https://example.com/counter", "Counter");

    await expectFailure(
      asUser(alice, (client) =>
        client.query("select id from public.rate_limit_events"),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query("select id from public.rate_limit_events"),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query("delete from public.rate_limit_events where user_id = $1", [
          alice,
        ]),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "update public.rate_limit_events set created_at = now() - interval '2 days'",
        ),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "insert into public.rate_limit_events (user_id, action) values ($1, 'link')",
          [alice],
        ),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query("select public.enforce_rate_limit('link')"),
      ),
    );
  });
});

describe("one report per user per link", () => {
  let linkId;

  before(async () => {
    await seedUsers();
    const created = await createLinkAs(
      alice,
      "https://example.com/once",
      "Once",
    );
    linkId = created.rows[0].id;
  });

  test("the same user cannot report a link twice", async () => {
    await asUser(bob, (client) =>
      client.query("select public.report_link($1, $2)", [linkId, "spam"]),
    );
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.report_link($1, $2)", [linkId, "again"]),
      ),
      /link already reported/,
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query(
          "insert into public.reports (user_id, link_id, reason) values ($1, $2, 'direct')",
          [bob, linkId],
        ),
      ),
    );
    const { rows } = await admin.query(
      "select count(*)::int as n from public.reports where user_id = $1 and link_id = $2",
      [bob, linkId],
    );
    assert.equal(rows[0].n, 1);
  });

  test("another user can still report the same link", async () => {
    await asUser(alice, (client) =>
      client.query("select public.report_link($1, $2)", [linkId, "also spam"]),
    );
    const { rows } = await admin.query(
      "select count(*)::int as n from public.reports where link_id = $1",
      [linkId],
    );
    assert.equal(rows[0].n, 2);
  });
});
