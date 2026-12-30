import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
const cara = "33333333-3333-3333-3333-333333333333";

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
  await admin.query("delete from public.comment_reports");
  await admin.query("delete from public.comments");
  await admin.query("delete from public.reports");
  await admin.query("delete from public.link_tags");
  await admin.query("delete from public.votes");
  await admin.query("delete from public.link_seen");
  await admin.query("delete from public.link_bookmarks");
  await admin.query("delete from public.links");
  await admin.query("delete from public.groups");
  await admin.query("delete from public.tags");
  await admin.query("delete from public.rate_limit_events");
  await admin.query("delete from public.admins");
  await admin.query("delete from public.profiles");
  await admin.query("delete from auth.users");

  await admin.query(
    `insert into auth.users (id, email) values
      ($1, 'alice@example.com'),
      ($2, 'bob@example.com'),
      ($3, 'cara@example.com')`,
    [alice, bob, cara],
  );
  await admin.query(
    "update public.profiles set username = 'alice', display_name = 'Alice A' where id = $1",
    [alice],
  );
  await admin.query(
    "update public.profiles set username = 'bob', display_name = 'Bob B' where id = $1",
    [bob],
  );
  await admin.query(
    "update public.profiles set username = 'cara', display_name = 'Cara C' where id = $1",
    [cara],
  );
  await admin.query(`
    insert into public.tags (name, kind, slug, label)
    values ('ovrigt', 'topic', 'ovrigt', 'Övrigt')
    on conflict (name) do update
      set kind = excluded.kind,
          slug = excluded.slug,
          label = excluded.label
  `);
}

async function createGroupAs(userId, name) {
  const created = await asUser(userId, (client) =>
    client.query("select id from public.create_group($1)", [name]),
  );
  return created.rows[0].id;
}

async function createInviteAs(userId, groupId, days = 7) {
  const created = await asUser(userId, (client) =>
    client.query("select * from public.create_group_invite($1, $2)", [
      groupId,
      days,
    ]),
  );
  return created.rows[0];
}

async function acceptAs(userId, token) {
  const accepted = await asUser(userId, (client) =>
    client.query("select public.accept_group_invite($1) as group_id", [token]),
  );
  return accepted.rows[0].group_id;
}

function sha256Hex(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("leave group", () => {
  before(seedUsers);

  test("a member can leave and then loses group reads", async () => {
    const groupId = await createGroupAs(alice, "Lämna rum");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    const copy = await admin.query(
      `insert into public.links (owner, url, title, description, group_id)
       values ($1, 'https://example.com/leave', 'Lämna länk', '', $2)
       returning id`,
      [alice, groupId],
    );
    const copyId = copy.rows[0].id;
    await asUser(bob, (client) =>
      client.query("select public.create_comment($1, $2)", [
        copyId,
        "syns bara för medlemmar",
      ]),
    );
    await asUser(bob, (client) =>
      client.query("select public.set_link_bookmark($1, true)", [copyId]),
    );
    await asUser(bob, (client) =>
      client.query("select public.mark_link_seen($1)", [copyId]),
    );

    const beforeLeave = await asUser(bob, (client) =>
      client.query("select title from public.list_own_bookmarks(20, 0)"),
    );
    assert.deepEqual(
      beforeLeave.rows.map((row) => row.title),
      ["Lämna länk"],
    );

    await asUser(bob, (client) =>
      client.query("select public.leave_group($1)", [groupId]),
    );

    const links = await asUser(bob, (client) =>
      client.query("select * from public.links where id = $1", [copyId]),
    );
    assert.equal(links.rowCount, 0);
    const comments = await asUser(bob, (client) =>
      client.query("select * from public.comments where link_id = $1", [copyId]),
    );
    assert.equal(comments.rowCount, 0);
    const members = await asUser(bob, (client) =>
      client.query("select * from public.group_members where group_id = $1", [
        groupId,
      ]),
    );
    assert.equal(members.rowCount, 0);
    const groups = await asUser(bob, (client) =>
      client.query("select * from public.groups where id = $1", [groupId]),
    );
    assert.equal(groups.rowCount, 0);

    const bookmarks = await asUser(bob, (client) =>
      client.query("select title from public.list_own_bookmarks(20, 0)"),
    );
    assert.equal(bookmarks.rowCount, 0);

    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.set_own_vote($1::uuid, 1::smallint)", [
          copyId,
        ]),
      ),
      /link not found/,
    );
  });

  test("the owner cannot leave", async () => {
    const groupId = await createGroupAs(alice, "Ägaren stannar");
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query("select public.leave_group($1)", [groupId]),
      ),
      /owner cannot leave/,
    );
    const members = await asUser(alice, (client) =>
      client.query("select user_id from public.group_members where group_id = $1", [
        groupId,
      ]),
    );
    assert.equal(members.rowCount, 1);
  });

  test("leave_group cannot remove someone else", async () => {
    const groupId = await createGroupAs(alice, "Bara sig själv");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "cara"]),
    );

    await asUser(bob, (client) =>
      client.query("select public.leave_group($1)", [groupId]),
    );

    const remaining = await admin.query(
      "select user_id from public.group_members where group_id = $1 order by user_id",
      [groupId],
    );
    assert.deepEqual(
      remaining.rows.map((row) => row.user_id),
      [alice, cara],
    );

    const removed = await asUser(bob, (client) =>
      client.query(
        "delete from public.group_members where group_id = $1 and user_id = $2",
        [groupId, cara],
      ),
    );
    assert.equal(removed.rowCount, 0);
    const stillCara = await admin.query(
      "select 1 from public.group_members where group_id = $1 and user_id = $2",
      [groupId, cara],
    );
    assert.equal(stillCara.rowCount, 1);
  });
});

describe("group invites", () => {
  before(seedUsers);

  test("only the owner creates or revokes invites and the token is stored as a hash", async () => {
    const groupId = await createGroupAs(alice, "Inbjudan");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );

    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select * from public.create_group_invite($1, 7)", [
          groupId,
        ]),
      ),
      /not owned by caller/,
    );
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select * from public.create_group_invite($1, 7)", [
          groupId,
        ]),
      ),
      /not owned by caller/,
    );

    const invite = await createInviteAs(alice, groupId, 7);
    assert.equal(typeof invite.token, "string");
    assert.ok(invite.token.length >= 43);
    assert.match(invite.token, /^[A-Za-z0-9_-]+$/);

    const stored = await admin.query(
      "select token_hash, expires_at, created_at from public.group_invites where id = $1",
      [invite.id],
    );
    assert.equal(stored.rows[0].token_hash, sha256Hex(invite.token));
    assert.notEqual(stored.rows[0].token_hash, invite.token);
    const lifetimeMs =
      new Date(stored.rows[0].expires_at).getTime() -
      new Date(stored.rows[0].created_at).getTime();
    assert.ok(lifetimeMs > 6.5 * 24 * 60 * 60 * 1000);
    assert.ok(lifetimeMs < 7.5 * 24 * 60 * 60 * 1000);

    const listed = await asUser(alice, (client) =>
      client.query("select * from public.list_group_invites($1)", [groupId]),
    );
    assert.equal(listed.rowCount, 1);
    assert.equal(listed.rows[0].id, invite.id);
    assert.equal("token" in listed.rows[0], false);
    assert.equal("token_hash" in listed.rows[0], false);

    await expectFailure(
      asUser(alice, (client) =>
        client.query("select token_hash from public.group_invites where id = $1", [
          invite.id,
        ]),
      ),
    );

    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.revoke_group_invite($1)", [invite.id]),
      ),
      /not owned by caller/,
    );

    await asUser(alice, (client) =>
      client.query("select public.revoke_group_invite($1)", [invite.id]),
    );
    const afterRevoke = await asUser(alice, (client) =>
      client.query("select * from public.list_group_invites($1)", [groupId]),
    );
    assert.equal(afterRevoke.rowCount, 0);
  });

  test("non-members and members cannot read the invites table", async () => {
    const groupId = await createGroupAs(alice, "Dolda inbjudningar");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    await createInviteAs(alice, groupId, 1);

    const ownerRows = await asUser(alice, (client) =>
      client.query(
        "select id, created_at, expires_at from public.group_invites where group_id = $1",
        [groupId],
      ),
    );
    assert.equal(ownerRows.rowCount, 1);

    for (const reader of [bob, cara]) {
      const rows = await asUser(reader, (client) =>
        client.query("select id from public.group_invites where group_id = $1", [
          groupId,
        ]),
      );
      assert.equal(rows.rowCount, 0);
    }

    await expectFailure(
      asAnon((client) => client.query("select id from public.group_invites")),
    );
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select * from public.list_group_invites($1)", [groupId]),
      ),
      /not owned by caller/,
    );
  });

  test("invalid, expired, and revoked tokens return the same empty result and no group info", async () => {
    const groupId = await createGroupAs(alice, "Hemlig grupp");
    const valid = await createInviteAs(alice, groupId, 7);
    const expired = await createInviteAs(alice, groupId, 1);
    const revoked = await createInviteAs(alice, groupId, 30);
    await admin.query(
      `update public.group_invites
          set created_at = now() - interval '2 days',
              expires_at = now() - interval '1 minute'
        where id = $1`,
      [expired.id],
    );
    await asUser(alice, (client) =>
      client.query("select public.revoke_group_invite($1)", [revoked.id]),
    );

    const invalidResult = await acceptAs(cara, "not-a-real-invite-token");
    const expiredResult = await acceptAs(cara, expired.token);
    const revokedResult = await acceptAs(cara, revoked.token);
    assert.equal(invalidResult, null);
    assert.equal(expiredResult, null);
    assert.equal(revokedResult, null);

    const groups = await asUser(cara, (client) =>
      client.query("select * from public.groups where id = $1", [groupId]),
    );
    assert.equal(groups.rowCount, 0);
    const members = await asUser(cara, (client) =>
      client.query("select * from public.group_members where group_id = $1", [
        groupId,
      ]),
    );
    assert.equal(members.rowCount, 0);

    const stillValid = await acceptAs(cara, valid.token);
    assert.equal(stillValid, groupId);
  });

  test("a valid token adds membership idempotently", async () => {
    const groupId = await createGroupAs(alice, "Gå med");
    const invite = await createInviteAs(alice, groupId, 7);

    const first = await acceptAs(bob, invite.token);
    const second = await acceptAs(bob, invite.token);
    assert.equal(first, groupId);
    assert.equal(second, groupId);

    const members = await asUser(bob, (client) =>
      client.query(
        "select username from public.list_group_members($1) order by username",
        [groupId],
      ),
    );
    assert.deepEqual(
      members.rows.map((row) => row.username),
      ["alice", "bob"],
    );
  });

  test("accept_group_invite is rate-limited to 20 attempts per day", async () => {
    await admin.query("delete from public.rate_limit_events");
    const groupId = await createGroupAs(alice, "Broms");
    await createInviteAs(alice, groupId, 7);
    for (let i = 0; i < 20; i += 1) {
      const result = await acceptAs(cara, `guess-${i}`);
      assert.equal(result, null);
    }
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.accept_group_invite($1)", ["guess-overflow"]),
      ),
      /rate limit exceeded for group invites/,
    );
  });

  test("admins can read groups but cannot create invites for groups they do not own", async () => {
    const groupId = await createGroupAs(alice, "Adminläsning");
    await admin.query("insert into public.admins (user_id) values ($1)", [cara]);

    const visible = await asUser(cara, (client) =>
      client.query("select name from public.groups where id = $1", [groupId]),
    );
    assert.equal(visible.rows[0].name, "Adminläsning");

    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select * from public.create_group_invite($1, 7)", [
          groupId,
        ]),
      ),
      /not owned by caller/,
    );
    const invites = await asUser(cara, (client) =>
      client.query("select id from public.group_invites where group_id = $1", [
        groupId,
      ]),
    );
    assert.equal(invites.rowCount, 0);
  });
});
