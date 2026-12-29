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
const carol = "33333333-3333-3333-3333-333333333333";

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

async function resetUsers() {
  await admin.query("delete from public.reports");
  await admin.query("delete from public.link_tags");
  await admin.query("delete from public.votes");
  await admin.query("delete from public.links");
  await admin.query("delete from public.tags");
  await admin.query("delete from public.profiles");
  await admin.query("delete from auth.users");
}

async function insertLink(owner) {
  const { rows } = await admin.query(
    `insert into public.links (owner, url, title, description)
     values ($1, 'https://example.com/vote', 'Vote target', '')
     returning id, score`,
    [owner],
  );
  return rows[0];
}

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("automatic profiles", () => {
  before(resetUsers);

  test("signup creates a profile with a public username", async () => {
    await admin.query("insert into auth.users (id, email) values ($1, $2)", [
      alice,
      "secret.person@example.com",
    ]);
    const { rows } = await admin.query(
      "select username from public.profiles where id = $1",
      [alice],
    );
    assert.equal(rows.length, 1);
    assert.match(rows[0].username, /^[A-Za-z0-9_]{3,32}$/);
  });

  test("generated username does not leak the email address", async () => {
    const { rows } = await admin.query(
      "select username from public.profiles where id = $1",
      [alice],
    );
    const username = rows[0].username.toLowerCase();
    assert.equal(username.includes("secret"), false);
    assert.equal(username.includes("person"), false);
    assert.equal(username.includes("example"), false);
    assert.equal(username.includes("@"), false);
  });

  test("Google signup creates a unique profile without email or real name", async () => {
    const googleUser = "44444444-4444-4444-4444-444444444444";
    await admin.query(
      `insert into auth.users (id, email, raw_user_meta_data)
       values ($1, $2, $3::jsonb)`,
      [
        googleUser,
        "jane.doe@gmail.com",
        JSON.stringify({
          full_name: "Jane Doe",
          name: "Jane Doe",
          given_name: "Jane",
          family_name: "Doe",
        }),
      ],
    );
    const { rows } = await admin.query(
      "select username from public.profiles where id = $1",
      [googleUser],
    );
    assert.equal(rows.length, 1);
    const username = rows[0].username.toLowerCase();
    assert.match(rows[0].username, /^[A-Za-z0-9_]{3,32}$/);
    assert.equal(username.includes("jane"), false);
    assert.equal(username.includes("doe"), false);
    assert.equal(username.includes("gmail"), false);
    assert.equal(username.includes("@"), false);

    const otherGoogleUser = "55555555-5555-5555-5555-555555555555";
    await admin.query(
      `insert into auth.users (id, email, raw_user_meta_data)
       values ($1, $2, $3::jsonb)`,
      [
        otherGoogleUser,
        "john.smith@gmail.com",
        JSON.stringify({ full_name: "John Smith", name: "John Smith" }),
      ],
    );
    const other = await admin.query(
      "select username from public.profiles where id = $1",
      [otherGoogleUser],
    );
    assert.equal(other.rowCount, 1);
    assert.notEqual(other.rows[0].username.toLowerCase(), username);
  });

  test("signup still succeeds when the generated username collides", async () => {
    await admin.query("insert into auth.users (id, email) values ($1, $2)", [
      bob,
      "bob@example.com",
    ]);
    const taken = `u${carol.replaceAll("-", "").slice(0, 12)}`;
    await admin.query("update public.profiles set username = $1 where id = $2", [
      taken,
      bob,
    ]);

    await admin.query("insert into auth.users (id, email) values ($1, $2)", [
      carol,
      "carol@example.com",
    ]);
    const carolProfile = await admin.query(
      "select username from public.profiles where id = $1",
      [carol],
    );
    assert.equal(carolProfile.rowCount, 1);
    assert.notEqual(carolProfile.rows[0].username, taken);
    assert.match(carolProfile.rows[0].username, /^[A-Za-z0-9_]{3,32}$/);
  });

  test("usernames are unique case-insensitively", async () => {
    await admin.query("update public.profiles set username = 'Alice' where id = $1", [
      alice,
    ]);
    await expectFailure(
      admin.query("update public.profiles set username = 'alice' where id = $1", [
        bob,
      ]),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query("update public.profiles set username = 'ALICE' where id = $1", [
          bob,
        ]),
      ),
    );
  });
});

describe("concurrent score updates", () => {
  before(async () => {
    await resetUsers();
    await admin.query(
      "insert into auth.users (id, email) values ($1, 'alice@example.com'), ($2, 'bob@example.com'), ($3, 'carol@example.com')",
      [alice, bob, carol],
    );
  });

  test("two concurrent +1 votes on score 0 produce score 2", async () => {
    for (let i = 0; i < 12; i += 1) {
      await admin.query("delete from public.votes");
      await admin.query("delete from public.links");
      const link = await insertLink(alice);
      assert.equal(link.score, 0);

      const a = new pg.Client(clientConfig());
      const b = new pg.Client(clientConfig());
      await a.connect();
      await b.connect();
      try {
        const vote = async (client, userId) => {
          await client.query("begin");
          await client.query(
            "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
            [userId, link.id],
          );
          await client.query("select pg_sleep(0.05)");
          await client.query("commit");
        };
        await Promise.all([vote(a, bob), vote(b, carol)]);
      } finally {
        await a.end();
        await b.end();
      }

      const votes = await admin.query(
        "select count(*)::int as n from public.votes where link_id = $1",
        [link.id],
      );
      const score = await admin.query(
        "select score from public.links where id = $1",
        [link.id],
      );
      assert.equal(votes.rows[0].n, 2);
      assert.equal(score.rows[0].score, 2);
    }
  });
});

describe("set_own_vote RPC and vote permissions", () => {
  let linkId;

  before(async () => {
    await resetUsers();
    await admin.query(
      "insert into auth.users (id, email) values ($1, 'alice@example.com'), ($2, 'bob@example.com')",
      [alice, bob],
    );
    const link = await insertLink(alice);
    linkId = link.id;
  });

  test("table upsert that writes key columns is denied", async () => {
    await asUser(bob, (client) =>
      client.query(
        "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
        [bob, linkId],
      ),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query(
          `insert into public.votes (user_id, link_id, value)
           values ($1, $2, -1)
           on conflict (user_id, link_id)
           do update set user_id = excluded.user_id,
                         link_id = excluded.link_id,
                         value = excluded.value`,
          [bob, linkId],
        ),
      ),
    );
  });

  test("signed-in user can set, change, and remove their own vote", async () => {
    await admin.query("delete from public.votes");

    const created = await asUser(bob, (client) =>
      client.query("select * from public.set_own_vote($1::uuid, $2::smallint)", [
        linkId,
        1,
      ]),
    );
    assert.equal(created.rows[0].value, 1);
    assert.equal(created.rows[0].user_id, bob);

    let score = await admin.query("select score from public.links where id = $1", [
      linkId,
    ]);
    assert.equal(score.rows[0].score, 1);

    const changed = await asUser(bob, (client) =>
      client.query("select * from public.set_own_vote($1::uuid, $2::smallint)", [
        linkId,
        -1,
      ]),
    );
    assert.equal(changed.rows[0].value, -1);
    score = await admin.query("select score from public.links where id = $1", [
      linkId,
    ]);
    assert.equal(score.rows[0].score, -1);

    await asUser(bob, (client) =>
      client.query("select * from public.set_own_vote($1::uuid, $2::smallint)", [
        linkId,
        0,
      ]),
    );
    const remaining = await admin.query(
      "select count(*)::int as n from public.votes where link_id = $1",
      [linkId],
    );
    assert.equal(remaining.rows[0].n, 0);
    score = await admin.query("select score from public.links where id = $1", [
      linkId,
    ]);
    assert.equal(score.rows[0].score, 0);
  });

  test("votes remain publicly readable", async () => {
    await asUser(bob, (client) =>
      client.query("select * from public.set_own_vote($1::uuid, $2::smallint)", [
        linkId,
        1,
      ]),
    );
    const visible = await asAnon((client) =>
      client.query("select user_id, value from public.votes where link_id = $1", [
        linkId,
      ]),
    );
    assert.equal(visible.rowCount, 1);
    assert.equal(visible.rows[0].user_id, bob);
  });

  test("anonymous users cannot call set_own_vote", async () => {
    await expectFailure(
      asAnon((client) =>
        client.query("select * from public.set_own_vote($1::uuid, $2::smallint)", [
          linkId,
          1,
        ]),
      ),
    );
  });

  test("authenticated role without a user id cannot vote", async () => {
    await expectFailure(
      asRole("authenticated", null, (client) =>
        client.query("select * from public.set_own_vote($1::uuid, $2::smallint)", [
          linkId,
          1,
        ]),
      ),
    );
  });

  test("invalid vote values are rejected", async () => {
    await expectFailure(
      asUser(bob, (client) =>
        client.query("select * from public.set_own_vote($1::uuid, $2::smallint)", [
          linkId,
          2,
        ]),
      ),
    );
  });

  test("a user cannot change another user's vote through the RPC", async () => {
    await admin.query("delete from public.votes");
    await asUser(alice, (client) =>
      client.query("select * from public.set_own_vote($1::uuid, $2::smallint)", [
        linkId,
        1,
      ]),
    );
    await asUser(bob, (client) =>
      client.query("select * from public.set_own_vote($1::uuid, $2::smallint)", [
        linkId,
        -1,
      ]),
    );
    const { rows } = await admin.query(
      "select user_id, value from public.votes where link_id = $1 order by user_id",
      [linkId],
    );
    assert.equal(rows.length, 2);
    assert.equal(rows.find((row) => row.user_id === alice).value, 1);
    assert.equal(rows.find((row) => row.user_id === bob).value, -1);
  });
});

describe("tags with Swedish letters", () => {
  before(resetUsers);

  test("stores å, ä, and ö in lowercase", async () => {
    const { rows } = await admin.query(
      "insert into public.tags (name) values ('Åland'), ('Äpplen'), ('Öl-Tips') returning name",
    );
    assert.deepEqual(
      rows.map((row) => row.name),
      ["åland", "äpplen", "öl-tips"],
    );
  });

  test("rejects tags with spaces or other punctuation", async () => {
    await expectFailure(
      admin.query("insert into public.tags (name) values ('öl tips')"),
    );
    await expectFailure(
      admin.query("insert into public.tags (name) values ('nyheter!')"),
    );
  });
});
