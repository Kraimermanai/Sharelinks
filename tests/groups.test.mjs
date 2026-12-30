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
  await admin.query("delete from public.comments");
  await admin.query("delete from public.reports");
  await admin.query("delete from public.link_tags");
  await admin.query("delete from public.votes");
  await admin.query("delete from public.links");
  await admin.query("delete from public.groups");
  await admin.query("delete from public.tags");
  await admin.query("delete from public.rate_limit_events");
  await admin.query("delete from public.profiles");
  await admin.query("delete from auth.users");

  await admin.query(
    `insert into auth.users (id, email) values
      ($1, 'alice@example.com'),
      ($2, 'bob@example.com'),
      ($3, 'cara@example.com')`,
    [alice, bob, cara],
  );
  await admin.query("update public.profiles set username = 'alice' where id = $1", [
    alice,
  ]);
  await admin.query("update public.profiles set username = 'bob' where id = $1", [
    bob,
  ]);
  await admin.query("update public.profiles set username = 'cara' where id = $1", [
    cara,
  ]);
  await reseedPosting();
}

async function createPublicLink(userId, title) {
  const created = await admin.query(
    `insert into public.links (owner, url, title, description)
     values ($1, $2, $3, 'beskrivning')
     returning id`,
    [userId, `https://example.com/${encodeURIComponent(title)}`, title],
  );
  return created.rows[0].id;
}

async function createGroupCopy(userId, groupId, url, title, description = "") {
  const created = await admin.query(
    `insert into public.links (owner, url, title, description, group_id)
     values ($1, $2, $3, $4, $5)
     returning id, group_id, title`,
    [userId, url, title, description, groupId],
  );
  return created.rows[0];
}

async function reseedPosting() {
  await admin.query(
    `update public.profiles
        set display_name = username
      where display_name is null or btrim(display_name) = ''`,
  );
  await admin.query(`
    insert into public.tags (name, kind, slug, label)
    values
      ('ovrigt', 'topic', 'ovrigt', 'Övrigt'),
      ('nyheter', 'topic', 'nyheter', 'Nyheter')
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

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("group membership", () => {
  before(seedUsers);

  test("creating a group adds the owner as a member", async () => {
    const groupId = await createGroupAs(alice, "Hemligt rum");
    const members = await asUser(alice, (client) =>
      client.query("select username from public.list_group_members($1)", [
        groupId,
      ]),
    );
    assert.deepEqual(
      members.rows.map((row) => row.username),
      ["alice"],
    );
  });

  test("the owner adds and removes members by username", async () => {
    const groupId = await createGroupAs(alice, "Medlemmar");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "Bob"]),
    );
    const listed = await asUser(bob, (client) =>
      client.query(
        "select username from public.list_group_members($1) order by username",
        [groupId],
      ),
    );
    assert.deepEqual(
      listed.rows.map((row) => row.username),
      ["alice", "bob"],
    );

    await asUser(alice, (client) =>
      client.query("select public.remove_group_member($1, $2)", [
        groupId,
        "bob",
      ]),
    );
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select * from public.list_group_members($1)", [groupId]),
      ),
      /group not found/,
    );
  });

  test("a non-owner cannot add or remove members", async () => {
    const groupId = await createGroupAs(alice, "Bara ägaren");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.add_group_member($1, $2)", [
          groupId,
          "cara",
        ]),
      ),
      /not owned by caller/,
    );
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.remove_group_member($1, $2)", [
          groupId,
          "alice",
        ]),
      ),
      /not owned by caller/,
    );
  });

  test("the owner cannot be removed and members stay hidden from non-members", async () => {
    const groupId = await createGroupAs(alice, "Dold lista");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query("select public.remove_group_member($1, $2)", [
          groupId,
          "alice",
        ]),
      ),
      /owner cannot be removed/,
    );

    const outsiderMembers = await asUser(cara, (client) =>
      client.query("select * from public.group_members where group_id = $1", [
        groupId,
      ]),
    );
    assert.equal(outsiderMembers.rowCount, 0);

    const outsiderGroups = await asUser(cara, (client) =>
      client.query("select * from public.groups where id = $1", [groupId]),
    );
    assert.equal(outsiderGroups.rowCount, 0);

    await expectFailure(
      asAnon((client) => client.query("select * from public.groups")),
    );
    await expectFailure(
      asAnon((client) => client.query("select * from public.group_members")),
    );
  });
});

describe("separate group copies", () => {
  before(seedUsers);

  test("sharing creates a separate copy per group and keeps the public link public", async () => {
    const first = await createGroupAs(alice, "Grupp A");
    const second = await createGroupAs(alice, "Grupp B");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [first, "bob"]),
    );

    const posted = await asUser(alice, (client) =>
      client.query(
        "select id, group_id from public.post_link($1, $2, $3, $4, $5, $6, $7)",
        [
          "https://example.com/Delad%20k%C3%A4lla",
          "Delad källa",
          "beskrivning",
          "ovrigt",
          [],
          true,
          [first, second],
        ],
      ),
    );
    const copies = await admin.query(
      `select id, group_id, title
         from public.links
        where owner = $1 and group_id is not null
        order by group_id`,
      [alice],
    );
    assert.equal(copies.rowCount, 2);
    assert.notEqual(copies.rows[0].id, posted.rows[0].id);
    assert.notEqual(copies.rows[0].id, copies.rows[1].id);
    assert.equal(copies.rows[0].title, "Delad källa");

    const publicRow = await admin.query(
      "select group_id, title from public.links where id = $1",
      [posted.rows[0].id],
    );
    assert.equal(publicRow.rows[0].group_id, null);
    assert.equal(publicRow.rows[0].title, "Delad källa");

    const firstCopy = copies.rows.find((row) => row.group_id === first);
    await asUser(bob, (client) =>
      client.query("select public.set_own_vote($1::uuid, 1::smallint)", [
        firstCopy.id,
      ]),
    );
    await asUser(bob, (client) =>
      client.query("select public.create_comment($1, $2)", [
        firstCopy.id,
        "bara i grupp A",
      ]),
    );

    const publicScore = await admin.query(
      "select score from public.links where id = $1",
      [posted.rows[0].id],
    );
    assert.equal(publicScore.rows[0].score, 0);

    const otherCopy = copies.rows.find((row) => row.group_id === second);
    const otherScore = await admin.query(
      "select score from public.links where id = $1",
      [otherCopy.id],
    );
    assert.equal(otherScore.rows[0].score, 0);

    const otherComments = await asUser(alice, (client) =>
      client.query("select body from public.comments where link_id = $1", [
        otherCopy.id,
      ]),
    );
    assert.equal(otherComments.rowCount, 0);
  });
});

describe("non-members cannot read group data", () => {
  let publicId;
  let groupId;
  let copyId;
  let commentId;

  before(async () => {
    await seedUsers();
    publicId = await createPublicLink(alice, "Publik länk");
    await admin.query("insert into public.tags (name) values ('grupp')");
    await admin.query(
      `insert into public.link_tags (link_id, tag_id)
       select $1, id from public.tags where name = 'grupp'`,
      [publicId],
    );
    groupId = await createGroupAs(alice, "Stängd");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    const copy = await createGroupCopy(
      alice,
      groupId,
      "https://example.com/secret",
      "Hemlig länk",
      "syns inte",
    );
    copyId = copy.id;
    await asUser(bob, (client) =>
      client.query("select public.set_own_vote($1::uuid, 1::smallint)", [
        copyId,
      ]),
    );
    const comment = await asUser(bob, (client) =>
      client.query("select id from public.create_comment($1, $2)", [
        copyId,
        "hemlig kommentar",
      ]),
    );
    commentId = comment.rows[0].id;
    await asUser(bob, (client) =>
      client.query("select public.report_link($1, $2)", [copyId, "hemlig"]),
    );
  });

  test("members can read the group copy, votes, and comments", async () => {
    const links = await asUser(bob, (client) =>
      client.query("select title from public.links where id = $1", [copyId]),
    );
    assert.equal(links.rows[0].title, "Hemlig länk");
    const votes = await asUser(bob, (client) =>
      client.query("select value from public.votes where link_id = $1", [
        copyId,
      ]),
    );
    assert.equal(votes.rows[0].value, 1);
    const comments = await asUser(bob, (client) =>
      client.query("select body from public.comments where id = $1", [
        commentId,
      ]),
    );
    assert.equal(comments.rows[0].body, "hemlig kommentar");
  });

  test("a non-member cannot read group links, votes, comments, or reports", async () => {
    for (const reader of [
      (fn) => asAnon(fn),
      (fn) => asUser(cara, fn),
    ]) {
      const links = await reader((client) =>
        client.query("select * from public.links where id = $1", [copyId]),
      );
      assert.equal(links.rowCount, 0);

      const votes = await reader((client) =>
        client.query("select * from public.votes where link_id = $1", [copyId]),
      );
      assert.equal(votes.rowCount, 0);

      const comments = await reader((client) =>
        client.query("select * from public.comments where link_id = $1", [
          copyId,
        ]),
      );
      assert.equal(comments.rowCount, 0);

      const tags = await reader((client) =>
        client.query("select * from public.link_tags where link_id = $1", [
          copyId,
        ]),
      );
      assert.equal(tags.rowCount, 0);
    }

    const reports = await asUser(cara, (client) =>
      client.query("select * from public.reports where link_id = $1", [copyId]),
    );
    assert.equal(reports.rowCount, 0);
  });

  test("public feed, search, tag filter, and profile listing hide group copies", async () => {
    const feed = await asAnon((client) =>
      client.query("select id, title from public.list_links('latest')"),
    );
    assert.deepEqual(
      feed.rows.map((row) => row.title),
      ["Publik länk"],
    );

    const search = await asUser(cara, (client) =>
      client.query(
        "select title from public.list_links('latest', null, 'Hemlig')",
      ),
    );
    assert.equal(search.rowCount, 0);

    const tagged = await asUser(bob, (client) =>
      client.query("select title from public.list_links('latest', 'grupp')"),
    );
    assert.deepEqual(
      tagged.rows.map((row) => row.title),
      ["Publik länk"],
    );

    const profile = await asUser(bob, (client) =>
      client.query(
        `select title from public.links
          where owner = $1 and group_id is null
          order by created_at desc`,
        [alice],
      ),
    );
    assert.deepEqual(
      profile.rows.map((row) => row.title),
      ["Publik länk"],
    );

    const memberFeed = await asUser(bob, (client) =>
      client.query("select title from public.list_group_links($1)", [groupId]),
    );
    assert.deepEqual(
      memberFeed.rows.map((row) => row.title),
      ["Hemlig länk"],
    );
  });

  test("a non-member cannot vote, comment, report, or list the group feed", async () => {
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.set_own_vote($1::uuid, 1::smallint)", [
          copyId,
        ]),
      ),
      /link not found/,
    );
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.create_comment($1, $2)", [
          copyId,
          "läcka",
        ]),
      ),
      /link not found/,
    );
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.report_link($1, $2)", [copyId, "spam"]),
      ),
      /link not found/,
    );
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select * from public.list_group_links($1)", [groupId]),
      ),
      /group not found/,
    );
    await expectFailure(
      asUser(cara, (client) =>
        client.query(
          "insert into public.votes (user_id, link_id, value) values ($1, $2, 1)",
          [cara, copyId],
        ),
      ),
    );
    await expectFailure(
      asUser(cara, (client) =>
        client.query(
          "insert into public.comments (user_id, link_id, body) values ($1, $2, 'nej')",
          [cara, copyId],
        ),
      ),
    );
  });

  test("removing a member hides the group copy immediately", async () => {
    await asUser(alice, (client) =>
      client.query("select public.remove_group_member($1, $2)", [
        groupId,
        "bob",
      ]),
    );
    const links = await asUser(bob, (client) =>
      client.query("select * from public.links where id = $1", [copyId]),
    );
    assert.equal(links.rowCount, 0);
    const comments = await asUser(bob, (client) =>
      client.query("select * from public.comments where link_id = $1", [
        copyId,
      ]),
    );
    assert.equal(comments.rowCount, 0);
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.set_own_vote($1::uuid, -1::smallint)", [
          copyId,
        ]),
      ),
      /link not found/,
    );
  });

  test("deleting a group removes its copies, votes, and comments", async () => {
    await asUser(alice, (client) =>
      client.query("select public.delete_own_group($1)", [groupId]),
    );
    const leftover = await admin.query(
      "select count(*)::int as n from public.links where id = $1",
      [copyId],
    );
    assert.equal(leftover.rows[0].n, 0);
    const publicLeft = await admin.query(
      "select title from public.links where id = $1",
      [publicId],
    );
    assert.equal(publicLeft.rows[0].title, "Publik länk");
  });
});

describe("group link voting", () => {
  let copyId;

  before(async () => {
    await seedUsers();
    const groupId = await createGroupAs(alice, "Röstrum");
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    const copy = await createGroupCopy(
      alice,
      groupId,
      "https://example.com/group-vote",
      "Grupplänk",
    );
    copyId = copy.id;
  });

  test("a member can vote and the group copy score updates", async () => {
    await asUser(bob, (client) =>
      client.query("select public.set_own_vote($1::uuid, 1::smallint)", [
        copyId,
      ]),
    );
    const up = await asUser(bob, (client) =>
      client.query("select score from public.links where id = $1", [copyId]),
    );
    assert.equal(up.rows[0].score, 1);

    await asUser(bob, (client) =>
      client.query("select public.set_own_vote($1::uuid, -1::smallint)", [
        copyId,
      ]),
    );
    const down = await asUser(alice, (client) =>
      client.query("select score from public.links where id = $1", [copyId]),
    );
    assert.equal(down.rows[0].score, -1);

    await asUser(bob, (client) =>
      client.query("select public.set_own_vote($1::uuid, 0::smallint)", [
        copyId,
      ]),
    );
    const cleared = await admin.query(
      "select score from public.links where id = $1",
      [copyId],
    );
    assert.equal(cleared.rows[0].score, 0);
  });

  test("a non-member cannot vote on or read votes for a group link", async () => {
    await asUser(bob, (client) =>
      client.query("select public.set_own_vote($1::uuid, 1::smallint)", [
        copyId,
      ]),
    );

    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.set_own_vote($1::uuid, 1::smallint)", [
          copyId,
        ]),
      ),
      /link not found/,
    );

    const outsiderVotes = await asUser(cara, (client) =>
      client.query("select * from public.votes where link_id = $1", [copyId]),
    );
    assert.equal(outsiderVotes.rowCount, 0);

    const anonVotes = await asAnon((client) =>
      client.query("select * from public.votes where link_id = $1", [copyId]),
    );
    assert.equal(anonVotes.rowCount, 0);

    const score = await admin.query(
      "select score from public.links where id = $1",
      [copyId],
    );
    assert.equal(score.rows[0].score, 1);
  });
});

describe("group writes still follow existing rate limits", () => {
  before(seedUsers);

  test("each group copy counts as a link toward the daily cap", async () => {
    const groupId = await createGroupAs(alice, "Kvot");
    for (let i = 0; i < 10; i += 1) {
      await asUser(alice, (client) =>
        client.query(
          "select public.post_link($1, $2, $3, $4, $5, false, $6)",
          [
            `https://example.com/cap-${i}`,
            `Kopia ${i}`,
            "",
            "ovrigt",
            [],
            [groupId],
          ],
        ),
      );
    }
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query(
          "select public.post_link($1, $2, $3, $4, $5, false, $6)",
          [
            "https://example.com/cap-overflow",
            "För många",
            "",
            "ovrigt",
            [],
            [groupId],
          ],
        ),
      ),
      /rate limit exceeded for links/,
    );
  });
});
