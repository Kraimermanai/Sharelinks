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
  await admin.query("delete from public.rate_limit_events");
  await admin.query("delete from public.profiles");
  await admin.query("delete from auth.users");

  await admin.query(
    "insert into auth.users (id, email) values ($1, 'alice@example.com'), ($2, 'bob@example.com')",
    [alice, bob],
  );
}

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("permission gaps", () => {
  let linkId;
  let tagId;

  before(async () => {
    await seedUsers();
    const created = await admin.query(
      `insert into public.links (owner, url, title, description)
       values ($1, 'https://example.com/perm', 'Permission target', '')
       returning id`,
      [alice],
    );
    linkId = created.rows[0].id;
    const tag = await admin.query(
      "insert into public.tags (name) values ('perm') returning id",
    );
    tagId = tag.rows[0].id;
    await admin.query(
      "insert into public.link_tags (link_id, tag_id) values ($1, $2)",
      [linkId, tagId],
    );
    await asUser(alice, (client) =>
      client.query("select public.set_own_vote($1::uuid, 1::smallint)", [linkId]),
    );
  });

  test("a signed-in user cannot insert a second vote row for the same link", async () => {
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "insert into public.votes (user_id, link_id, value) values ($1, $2, -1)",
          [alice, linkId],
        ),
      ),
    );
    const { rows } = await admin.query(
      "select count(*)::int as n, min(value) as value from public.votes where user_id = $1 and link_id = $2",
      [alice, linkId],
    );
    assert.equal(rows[0].n, 1);
    assert.equal(rows[0].value, 1);
  });

  test("a user cannot update or delete another user's vote", async () => {
    const updated = await asUser(bob, (client) =>
      client.query(
        "update public.votes set value = -1 where user_id = $1 and link_id = $2",
        [alice, linkId],
      ),
    );
    assert.equal(updated.rowCount, 0);

    const deleted = await asUser(bob, (client) =>
      client.query(
        "delete from public.votes where user_id = $1 and link_id = $2",
        [alice, linkId],
      ),
    );
    assert.equal(deleted.rowCount, 0);

    const { rows } = await admin.query(
      "select value from public.votes where user_id = $1 and link_id = $2",
      [alice, linkId],
    );
    assert.equal(rows[0].value, 1);
  });

  test("anonymous users cannot write votes, tags, reports, or deletes", async () => {
    await expectFailure(
      asAnon((client) =>
        client.query(
          "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
          [bob, linkId],
        ),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query("insert into public.tags (name) values ('anon-tag')"),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query(
          "insert into public.link_tags (link_id, tag_id) values ($1, $2)",
          [linkId, tagId],
        ),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query(
          "insert into public.reports (user_id, link_id, reason) values ($1, $2, 'nope')",
          [bob, linkId],
        ),
      ),
    );
    await expectFailure(
      asAnon((client) => client.query("delete from public.links where id = $1", [linkId])),
    );
    await expectFailure(
      asAnon((client) =>
        client.query("select public.delete_own_link($1::uuid)", [linkId]),
      ),
    );
    await expectFailure(
      asAnon((client) =>
        client.query("update public.profiles set username = 'hacker' where id = $1", [
          alice,
        ]),
      ),
    );

    const leftover = await admin.query(
      "select count(*)::int as n from public.links where id = $1",
      [linkId],
    );
    assert.equal(leftover.rows[0].n, 1);
  });

  test("a user cannot delete another user's link through the table or the RPC", async () => {
    const deleted = await asUser(bob, (client) =>
      client.query("delete from public.links where id = $1", [linkId]),
    );
    assert.equal(deleted.rowCount, 0);

    await expectFailure(
      asUser(bob, (client) =>
        client.query("select public.delete_own_link($1::uuid)", [linkId]),
      ),
    );

    const leftover = await admin.query(
      "select title from public.links where id = $1",
      [linkId],
    );
    assert.equal(leftover.rows[0].title, "Permission target");
  });

  test("users cannot rename or delete shared tags", async () => {
    await expectFailure(
      asUser(bob, (client) =>
        client.query("update public.tags set name = 'stolen' where id = $1", [
          tagId,
        ]),
      ),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query("delete from public.tags where id = $1", [tagId]),
      ),
    );
    const { rows } = await admin.query(
      "select name from public.tags where id = $1",
      [tagId],
    );
    assert.equal(rows[0].name, "perm");
  });

  test("users cannot update or delete reports, including their own", async () => {
    await asUser(bob, (client) =>
      client.query("select public.report_link($1, $2)", [linkId, "spam"]),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query("update public.reports set reason = 'changed' where user_id = $1", [
          bob,
        ]),
      ),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query("delete from public.reports where user_id = $1", [bob]),
      ),
    );
    const { rows } = await admin.query(
      "select reason from public.reports where user_id = $1 and link_id = $2",
      [bob, linkId],
    );
    assert.equal(rows[0].reason, "spam");
  });
});
