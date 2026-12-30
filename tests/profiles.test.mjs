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
  await admin.query("update public.profiles set username = 'alice' where id = $1", [
    alice,
  ]);
  await admin.query("update public.profiles set username = 'bob' where id = $1", [
    bob,
  ]);
}

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("profile defaults and public fields", () => {
  before(seedUsers);

  test("signup still works when only id and username are inserted", async () => {
    const { rows } = await admin.query(
      `select username, display_name, bio, avatar
         from public.profiles
        where id = $1`,
      [alice],
    );
    assert.equal(rows[0].username, "alice");
    assert.equal(rows[0].display_name, "");
    assert.equal(rows[0].bio, "");
    assert.equal(rows[0].avatar, "fox");
  });

  test("profiles do not store email or Google profile fields", async () => {
    const { rows } = await admin.query(
      `select column_name
         from information_schema.columns
        where table_schema = 'public'
          and table_name = 'profiles'
        order by column_name`,
    );
    assert.deepEqual(
      rows.map((row) => row.column_name),
      ["avatar", "bio", "display_name", "id", "username"],
    );
  });

  test("anonymous users can read public profile fields", async () => {
    const visible = await asAnon((client) =>
      client.query(
        `select id, username, display_name, bio, avatar
           from public.profiles
          where id = $1`,
        [alice],
      ),
    );
    assert.equal(visible.rowCount, 1);
    assert.equal(visible.rows[0].username, "alice");
  });

  test("username lookup is case-insensitive and treats underscore as a literal", async () => {
    await admin.query(
      "update public.profiles set username = 'a_ice' where id = $1",
      [alice],
    );
    const found = await asAnon((client) =>
      client.query("select username from public.get_profile_by_username($1)", [
        "A_ICE",
      ]),
    );
    assert.equal(found.rowCount, 1);
    assert.equal(found.rows[0].username, "a_ice");

    const wildcard = await asAnon((client) =>
      client.query("select username from public.get_profile_by_username($1)", [
        "aXice",
      ]),
    );
    assert.equal(wildcard.rowCount, 0);
  });
});

describe("profile permissions", () => {
  before(seedUsers);

  test("owner can update username, display name, bio, and avatar", async () => {
    const updated = await asUser(alice, (client) =>
      client.query(
        `update public.profiles
            set username = 'Alice_1',
                display_name = 'Alice Andersson',
                bio = 'Gillar länkar',
                avatar = 'owl'
          where id = $1
          returning username, display_name, bio, avatar`,
        [alice],
      ),
    );
    assert.equal(updated.rowCount, 1);
    assert.equal(updated.rows[0].username, "Alice_1");
    assert.equal(updated.rows[0].display_name, "Alice Andersson");
    assert.equal(updated.rows[0].bio, "Gillar länkar");
    assert.equal(updated.rows[0].avatar, "owl");
  });

  test("a user cannot update another user's profile", async () => {
    const updated = await asUser(bob, (client) =>
      client.query(
        `update public.profiles
            set display_name = 'Hacked',
                bio = 'nope',
                avatar = 'cat',
                username = 'stolen'
          where id = $1`,
        [alice],
      ),
    );
    assert.equal(updated.rowCount, 0);

    const { rows } = await admin.query(
      "select username, display_name, bio, avatar from public.profiles where id = $1",
      [alice],
    );
    assert.equal(rows[0].username, "Alice_1");
    assert.equal(rows[0].display_name, "Alice Andersson");
    assert.equal(rows[0].avatar, "owl");
  });

  test("anonymous users cannot update profiles", async () => {
    await expectFailure(
      asAnon((client) =>
        client.query(
          "update public.profiles set bio = 'anon' where id = $1",
          [alice],
        ),
      ),
    );
  });

  test("owner cannot change profile id", async () => {
    await expectFailure(
      asUser(alice, (client) =>
        client.query("update public.profiles set id = $1 where id = $2", [
          bob,
          alice,
        ]),
      ),
    );
  });
});

describe("profile limits", () => {
  before(seedUsers);

  test("rejects username, display name, and bio outside the length limits", async () => {
    await expectFailure(
      asUser(alice, (client) =>
        client.query("update public.profiles set username = 'ab' where id = $1", [
          alice,
        ]),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "update public.profiles set username = $1 where id = $2",
          ["a".repeat(33), alice],
        ),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "update public.profiles set display_name = $1 where id = $2",
          ["n".repeat(51), alice],
        ),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query("update public.profiles set bio = $1 where id = $2", [
          "b".repeat(281),
          alice,
        ]),
      ),
    );
  });

  test("accepts values at the length limits", async () => {
    const updated = await asUser(alice, (client) =>
      client.query(
        `update public.profiles
            set username = $1,
                display_name = $2,
                bio = $3
          where id = $4
          returning username, display_name, bio`,
        ["a".repeat(32), "n".repeat(50), "b".repeat(280), alice],
      ),
    );
    assert.equal(updated.rowCount, 1);
    assert.equal(updated.rows[0].username.length, 32);
    assert.equal(updated.rows[0].display_name.length, 50);
    assert.equal(updated.rows[0].bio.length, 280);
  });

  test("rejects avatar values outside the preset list", async () => {
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "update public.profiles set avatar = 'upload.png' where id = $1",
          [alice],
        ),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "update public.profiles set avatar = 'FOX' where id = $1",
          [alice],
        ),
      ),
    );
  });

  test("usernames stay unique case-insensitively when the owner edits them", async () => {
    await admin.query(
      "update public.profiles set username = 'alice' where id = $1",
      [alice],
    );
    await admin.query(
      "update public.profiles set username = 'bob' where id = $1",
      [bob],
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query(
          "update public.profiles set username = 'ALICE' where id = $1",
          [bob],
        ),
      ),
    );
    const { rows } = await admin.query(
      "select username from public.profiles where id = $1",
      [bob],
    );
    assert.equal(rows[0].username, "bob");
  });

  test("owner can change only the casing of their own username", async () => {
    await admin.query(
      "update public.profiles set username = 'alice' where id = $1",
      [alice],
    );
    const updated = await asUser(alice, (client) =>
      client.query(
        "update public.profiles set username = 'Alice' where id = $1 returning username",
        [alice],
      ),
    );
    assert.equal(updated.rows[0].username, "Alice");
  });
});

describe("profile link listing data", () => {
  before(seedUsers);

  test("a profile owner only has their own public links", async () => {
    await asUser(alice, (client) =>
      client.query("select public.create_link($1, $2, $3, $4)", [
        "https://example.com/alice",
        "Alice link",
        "",
        ["profil"],
      ]),
    );
    await asUser(bob, (client) =>
      client.query("select public.create_link($1, $2, $3, $4)", [
        "https://example.com/bob",
        "Bob link",
        "",
        [],
      ]),
    );

    const listed = await asAnon((client) =>
      client.query(
        `select title
           from public.links
          where owner = $1
          order by created_at desc, id desc`,
        [alice],
      ),
    );
    assert.deepEqual(
      listed.rows.map((row) => row.title),
      ["Alice link"],
    );
  });
});
