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

  await admin.query(
    "insert into auth.users (id, email) values ($1, 'alice@example.com'), ($2, 'bob@example.com')",
    [alice, bob],
  );
}

async function backdate(linkId, interval) {
  await admin.query(
    "alter table public.links disable trigger links_protect_system_columns",
  );
  try {
    await admin.query(
      `update public.links set created_at = now() - $2::interval where id = $1`,
      [linkId, interval],
    );
  } finally {
    await admin.query(
      "alter table public.links enable trigger links_protect_system_columns",
    );
  }
}

async function setScore(linkId, score) {
  await admin.query(
    "alter table public.links disable trigger links_protect_system_columns",
  );
  try {
    await admin.query("update public.links set score = $2 where id = $1", [
      linkId,
      score,
    ]);
  } finally {
    await admin.query(
      "alter table public.links enable trigger links_protect_system_columns",
    );
  }
}

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("URL normalization", () => {
  before(seedUsers);

  test("normalizes scheme, host, default ports, and empty paths", async () => {
    const { rows } = await admin.query(
      "select public.normalize_http_url($1) as url",
      ["  HTTPS://Example.COM  "],
    );
    assert.equal(rows[0].url, "https://example.com/");

    const withPort = await admin.query(
      "select public.normalize_http_url($1) as url",
      ["https://example.com:443/a"],
    );
    assert.equal(withPort.rows[0].url, "https://example.com/a");
  });

  test("converts internationalized domains with å, ä, and ö to punycode", async () => {
    const { rows } = await admin.query(
      "select public.normalize_http_url($1) as url",
      ["https://www.åäö.se/Nyheter"],
    );
    assert.equal(rows[0].url, "https://www.xn--4cab6c.se/Nyheter");

    const created = await asUser(alice, (client) =>
      client.query(
        "select url from public.create_link($1, $2, $3, $4)",
        ["https://Räksmörgås.Example.COM/mat", "Swedish food", "", ["mat"]],
      ),
    );
    assert.equal(created.rows[0].url, "https://xn--rksmrgs-5wao1o.example.com/mat");
  });

  test("stores a normalized URL on insert", async () => {
    const { rows } = await admin.query(
      `insert into public.links (owner, url, title, description)
       values ($1, 'HTTP://Example.ORG', 'Normalized', '')
       returning url`,
      [alice],
    );
    assert.equal(rows[0].url, "http://example.org/");
  });

  test("rejects non-http URLs and credentials", async () => {
    await expectFailure(
      admin.query("select public.normalize_http_url($1)", ["javascript:alert(1)"]),
    );
    await expectFailure(
      admin.query("select public.normalize_http_url($1)", [
        "https://user:pass@example.com/",
      ]),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query("select public.create_link($1, $2)", [
          "ftp://example.com/file",
          "Nope",
        ]),
      ),
    );
  });
});

describe("create_link and delete_own_link", () => {
  before(seedUsers);

  test("creates a link with tags for the signed-in user", async () => {
    const created = await asUser(alice, (client) =>
      client.query(
        "select id, owner, title, url from public.create_link($1, $2, $3, $4)",
        [
          "https://example.com/story",
          "  Example story  ",
          "A description",
          ["News", "åland", "news"],
        ],
      ),
    );
    assert.equal(created.rows[0].owner, alice);
    assert.equal(created.rows[0].title, "Example story");
    assert.equal(created.rows[0].url, "https://example.com/story");

    const tags = await admin.query(
      `select t.name
         from public.link_tags lt
         join public.tags t on t.id = lt.tag_id
        where lt.link_id = $1
        order by t.name`,
      [created.rows[0].id],
    );
    assert.deepEqual(
      tags.rows.map((row) => row.name).sort(),
      ["news", "åland"].sort(),
    );
  });

  test("does not leave a half-created link when a tag is invalid", async () => {
    const beforeCount = await admin.query(
      "select count(*)::int as n from public.links",
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query("select public.create_link($1, $2, $3, $4)", [
          "https://example.com/half",
          "Half created",
          "",
          ["ok-tag", "not a valid tag"],
        ]),
      ),
    );
    const afterCount = await admin.query(
      "select count(*)::int as n from public.links where url = $1",
      ["https://example.com/half"],
    );
    const leftoverTags = await admin.query(
      "select count(*)::int as n from public.tags where name = 'ok-tag'",
    );
    assert.equal(afterCount.rows[0].n, 0);
    assert.equal(leftoverTags.rows[0].n, 0);
    const total = await admin.query("select count(*)::int as n from public.links");
    assert.equal(total.rows[0].n, beforeCount.rows[0].n);
  });

  test("anonymous users cannot create or delete links", async () => {
    await expectFailure(
      asAnon((client) =>
        client.query("select public.create_link($1, $2)", [
          "https://example.com/anon",
          "Anon",
        ]),
      ),
    );
    const created = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2)", [
        "https://example.com/anon-delete",
        "Anon delete",
      ]),
    );
    await expectFailure(
      asAnon((client) =>
        client.query("select public.delete_own_link($1::uuid)", [
          created.rows[0].id,
        ]),
      ),
    );
    const leftover = await admin.query(
      "select count(*)::int as n from public.links where id = $1",
      [created.rows[0].id],
    );
    assert.equal(leftover.rows[0].n, 1);
  });

  test("owner can delete their own link", async () => {
    const created = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2)", [
        "https://example.com/mine",
        "Mine",
      ]),
    );
    const deleted = await asUser(alice, (client) =>
      client.query("select public.delete_own_link($1::uuid) as ok", [
        created.rows[0].id,
      ]),
    );
    assert.equal(deleted.rows[0].ok, true);
    const leftover = await admin.query(
      "select count(*)::int as n from public.links where id = $1",
      [created.rows[0].id],
    );
    assert.equal(leftover.rows[0].n, 0);
  });

  test("a user cannot delete someone else's link", async () => {
    const created = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2)", [
        "https://example.com/alice",
        "Alice link",
      ]),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query("select public.delete_own_link($1::uuid)", [
          created.rows[0].id,
        ]),
      ),
    );
    const leftover = await admin.query(
      "select count(*)::int as n from public.links where id = $1",
      [created.rows[0].id],
    );
    assert.equal(leftover.rows[0].n, 1);
  });
});

describe("list_links sorting, pagination, tag filter, and search", () => {
  let olderId;
  let newerId;
  let taggedId;

  before(async () => {
    await seedUsers();
    const older = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2, $3, $4)", [
        "https://example.com/older",
        "Older pasta",
        "A tomato recipe",
        ["food"],
      ]),
    );
    olderId = older.rows[0].id;
    await backdate(olderId, "2 days");
    await setScore(olderId, 4);

    const tagged = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2, $3, $4)", [
        "https://example.com/tagged",
        "Tagged news",
        "Contains 100% facts",
        ["news"],
      ]),
    );
    taggedId = tagged.rows[0].id;
    await backdate(taggedId, "1 day");
    await setScore(taggedId, 1);

    const newer = await asUser(bob, (client) =>
      client.query("select id from public.create_link($1, $2, $3, $4)", [
        "https://example.com/newer",
        "Newer item",
        "Fresh",
        ["news"],
      ]),
    );
    newerId = newer.rows[0].id;
    await setScore(newerId, 2);
  });

  test("lists latest links first with stable pagination", async () => {
    const page1 = await asAnon((client) =>
      client.query(
        "select id, total_count from public.list_links('latest', null, null, 2, 0)",
      ),
    );
    const page2 = await asAnon((client) =>
      client.query(
        "select id, total_count from public.list_links('latest', null, null, 2, 2)",
      ),
    );
    assert.equal(page1.rows.length, 2);
    assert.equal(Number(page1.rows[0].total_count), 3);
    assert.equal(page1.rows[0].id, newerId);
    assert.equal(page1.rows[1].id, taggedId);
    assert.equal(page2.rows.length, 1);
    assert.equal(page2.rows[0].id, olderId);
  });

  test("sorts by top score", async () => {
    const { rows } = await asAnon((client) =>
      client.query("select id, score from public.list_links('top')"),
    );
    assert.deepEqual(
      rows.map((row) => row.id),
      [olderId, newerId, taggedId],
    );
  });

  test("filters by tag and search together with sorting", async () => {
    const { rows } = await asAnon((client) =>
      client.query(
        "select id, title from public.list_links('latest', 'news', 'example.com')",
      ),
    );
    assert.deepEqual(
      rows.map((row) => row.id),
      [newerId, taggedId],
    );
  });

  test("searches title, description, and URL", async () => {
    const byTitle = await asAnon((client) =>
      client.query("select id from public.list_links('latest', null, 'pasta')"),
    );
    const byDescription = await asAnon((client) =>
      client.query("select id from public.list_links('latest', null, 'tomato')"),
    );
    const byUrl = await asAnon((client) =>
      client.query("select id from public.list_links('latest', null, '/newer')"),
    );
    assert.equal(byTitle.rows[0].id, olderId);
    assert.equal(byDescription.rows[0].id, olderId);
    assert.equal(byUrl.rows[0].id, newerId);
  });

  test("treats LIKE wildcards in search as literal characters", async () => {
    const percent = await asAnon((client) =>
      client.query("select id, title from public.list_links('latest', null, '%')"),
    );
    assert.equal(percent.rows.length, 1);
    assert.equal(percent.rows[0].id, taggedId);

    const underscore = await asAnon((client) =>
      client.query("select id from public.list_links('latest', null, '_')"),
    );
    assert.equal(underscore.rows.length, 0);

    const injected = await asAnon((client) =>
      client.query(
        "select id from public.list_links('latest', null, $1)",
        ["'; drop table public.links; --"],
      ),
    );
    assert.equal(injected.rows.length, 0);
    const stillThere = await admin.query(
      "select count(*)::int as n from public.links",
    );
    assert.equal(stillThere.rows[0].n, 3);
  });

  test("returns no rows when the offset is past the last result", async () => {
    const { rows } = await asAnon((client) =>
      client.query(
        "select id, total_count from public.list_links('latest', null, null, 20, 3)",
      ),
    );
    assert.equal(rows.length, 0);
  });

  test("rejects invalid sort, limit, and offset", async () => {
    await expectFailure(
      asAnon((client) => client.query("select * from public.list_links('hot')")),
    );
    await expectFailure(
      asAnon((client) =>
        client.query("select * from public.list_links('latest', null, null, 0, 0)"),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query(
          "select * from public.list_links('latest', null, null, 20, -1)",
        ),
      ),
    );
  });
});

describe("trending sort", () => {
  let freshZero;
  let oldNegative;
  let oldPositive;
  let freshPositive;

  before(async () => {
    await seedUsers();

    const a = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2)", [
        "https://example.com/fresh-zero",
        "Fresh zero",
      ]),
    );
    freshZero = a.rows[0].id;

    const b = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2)", [
        "https://example.com/old-negative",
        "Old negative",
      ]),
    );
    oldNegative = b.rows[0].id;
    await setScore(oldNegative, -5);
    await backdate(oldNegative, "10 days");

    const c = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2)", [
        "https://example.com/old-positive",
        "Old positive",
      ]),
    );
    oldPositive = c.rows[0].id;
    await setScore(oldPositive, 3);
    await backdate(oldPositive, "10 days");

    const d = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2)", [
        "https://example.com/fresh-positive",
        "Fresh positive",
      ]),
    );
    freshPositive = d.rows[0].id;
    await setScore(freshPositive, 3);
  });

  test("ranks newer positive links above older ones with the same score", async () => {
    const { rows } = await asAnon((client) =>
      client.query("select id from public.list_links('trending')"),
    );
    const order = rows.map((row) => row.id);
    assert.ok(order.indexOf(freshPositive) < order.indexOf(oldPositive));
  });

  test("does not let old negative scores rise as they age", async () => {
    const beforeAge = await admin.query(
      `select public.link_trending_score(score, created_at) as trend
         from public.links where id = $1`,
      [oldNegative],
    );
    await backdate(oldNegative, "20 days");
    const afterAge = await admin.query(
      `select public.link_trending_score(score, created_at) as trend
         from public.links where id = $1`,
      [oldNegative],
    );
    assert.ok(Number(afterAge.rows[0].trend) < Number(beforeAge.rows[0].trend));

    const { rows } = await asAnon((client) =>
      client.query("select id from public.list_links('trending')"),
    );
    const order = rows.map((row) => row.id);
    assert.ok(order.indexOf(freshZero) < order.indexOf(oldNegative));
    assert.equal(order[order.length - 1], oldNegative);
  });
});

describe("report_link", () => {
  let linkId;

  before(async () => {
    await seedUsers();
    const created = await asUser(alice, (client) =>
      client.query("select id from public.create_link($1, $2)", [
        "https://example.com/report-me",
        "Report me",
      ]),
    );
    linkId = created.rows[0].id;
  });

  test("signed-in user can report a link with a reason", async () => {
    const reported = await asUser(bob, (client) =>
      client.query("select user_id, link_id, reason from public.report_link($1, $2)", [
        linkId,
        "  spam  ",
      ]),
    );
    assert.equal(reported.rows[0].user_id, bob);
    assert.equal(reported.rows[0].link_id, linkId);
    assert.equal(reported.rows[0].reason, "spam");
  });

  test("anonymous users cannot report", async () => {
    await expectFailure(
      asAnon((client) =>
        client.query("select public.report_link($1, $2)", [linkId, "spam"]),
      ),
    );
  });

  test("rejects an empty reason and a missing link", async () => {
    await expectFailure(
      asUser(bob, (client) =>
        client.query("select public.report_link($1, $2)", [linkId, "   "]),
      ),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query("select public.report_link($1, $2)", [
          "00000000-0000-0000-0000-000000000000",
          "spam",
        ]),
      ),
    );
  });
});
