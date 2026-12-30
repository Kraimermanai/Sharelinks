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

async function reseedTags() {
  await admin.query(`
    insert into public.tags (name, kind, slug, label)
    values
      ('tech-it', 'topic', 'tech-it', 'Tech & IT'),
      ('ai-data', 'topic', 'ai-data', 'AI & Data'),
      ('utveckling', 'topic', 'utveckling', 'Utveckling'),
      ('design-ux', 'topic', 'design-ux', 'Design & UX'),
      ('produktivitet', 'topic', 'produktivitet', 'Produktivitet'),
      ('nyheter', 'topic', 'nyheter', 'Nyheter'),
      ('ekonomi-karriar', 'topic', 'ekonomi-karriar', 'Ekonomi & Karriär'),
      ('vetenskap', 'topic', 'vetenskap', 'Vetenskap'),
      ('kultur-noje', 'topic', 'kultur-noje', 'Kultur & Nöje'),
      ('ovrigt', 'topic', 'ovrigt', 'Övrigt'),
      ('verktyg', 'format', 'verktyg', 'Verktyg'),
      ('guide-tutorial', 'format', 'guide-tutorial', 'Guide / Tutorial'),
      ('artikel', 'format', 'artikel', 'Artikel'),
      ('video-podcast', 'format', 'video-podcast', 'Video / Podcast'),
      ('diskussion', 'format', 'diskussion', 'Diskussion')
    on conflict (name) do update
      set kind = excluded.kind,
          slug = excluded.slug,
          label = excluded.label
  `);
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
  await reseedTags();
}

async function postAs(userId, title, options = {}) {
  const created = await asUser(userId, (client) =>
    client.query(
      `select id, group_id from public.post_link($1, $2, $3, $4, $5, $6, $7)`,
      [
        options.url ?? `https://example.com/${encodeURIComponent(title)}`,
        title,
        "beskrivning",
        options.topic ?? "ovrigt",
        options.formats ?? [],
        options.isPublic ?? true,
        options.groupIds ?? [],
      ],
    ),
  );
  return created.rows[0];
}

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("display names", () => {
  before(seedUsers);

  test("set_display_name trims and stores a valid name", async () => {
    const saved = await asUser(alice, (client) =>
      client.query("select display_name from public.set_display_name($1)", [
        "  Ada Lovelace  ",
      ]),
    );
    assert.equal(saved.rows[0].display_name, "Ada Lovelace");
  });

  test("rejects short, long, empty, and control-character names", async () => {
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query("select public.set_display_name($1)", ["A"]),
      ),
      /2-40/,
    );
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query("select public.set_display_name($1)", ["n".repeat(41)]),
      ),
      /2-40/,
    );
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query("select public.set_display_name($1)", ["   "]),
      ),
      /display name is required/,
    );
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query("select public.set_display_name($1)", ["Ada\nLovelace"]),
      ),
      /invalid/,
    );
  });

  test("post_link requires a display name", async () => {
    await admin.query(
      "update public.profiles set display_name = '' where id = $1",
      [bob],
    );
    await expectFailureMatching(
      postAs(bob, "Utan namn"),
      /display name is required/,
    );
  });
});

describe("predefined tags and atomic posting", () => {
  before(seedUsers);

  test("requires one topic and allows at most two formats", async () => {
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query(
          "select public.post_link($1, $2, $3, $4, $5, true, '{}')",
          ["https://example.com/topic", "Titel", "", "", []],
        ),
      ),
      /topic is required/,
    );
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query(
          "select public.post_link($1, $2, $3, $4, $5, true, '{}')",
          [
            "https://example.com/formats",
            "Titel",
            "",
            "nyheter",
            ["artikel", "verktyg", "diskussion"],
          ],
        ),
      ),
      /at most 2 formats/,
    );
    await expectFailureMatching(
      asUser(alice, (client) =>
        client.query(
          "select public.post_link($1, $2, $3, $4, $5, true, '{}')",
          ["https://example.com/free", "Titel", "", "sverige", []],
        ),
      ),
      /topic is invalid/,
    );
  });

  test("retrying the same public URL does not create a second public link", async () => {
    const first = await postAs(alice, "Samma URL", {
      url: "https://example.com/retry",
    });
    const second = await postAs(alice, "Samma URL igen", {
      url: "https://example.com/retry",
    });
    assert.equal(first.id, second.id);
    const count = await admin.query(
      "select count(*)::int as n from public.links where owner = $1 and group_id is null and url = $2",
      [alice, "https://example.com/retry"],
    );
    assert.equal(count.rows[0].n, 1);
  });

  test("can post only to groups without creating a public feed link", async () => {
    const group = await asUser(alice, (client) =>
      client.query("select id from public.create_group($1)", ["Bara grupp"]),
    );
    const groupId = group.rows[0].id;
    const posted = await postAs(alice, "Gruppinlägg", {
      url: "https://example.com/only-group",
      isPublic: false,
      groupIds: [groupId],
    });
    assert.equal(posted.group_id, groupId);
    const publicRows = await asAnon((client) =>
      client.query("select id from public.list_links('latest', null, 'only-group')"),
    );
    assert.equal(publicRows.rowCount, 0);
    const copies = await admin.query(
      "select group_id from public.links where owner = $1 and url = $2",
      [alice, "https://example.com/only-group"],
    );
    assert.equal(copies.rowCount, 1);
    assert.equal(copies.rows[0].group_id, groupId);
  });
});

describe("group privacy on new and old paths", () => {
  before(seedUsers);

  test("non-members and anon cannot infer groups, members, or group links", async () => {
    const group = await asUser(alice, (client) =>
      client.query("select id, name from public.create_group($1)", [
        "Hemlig grupp",
      ]),
    );
    const groupId = group.rows[0].id;
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    const posted = await postAs(alice, "Hemlig länk", {
      url: "https://example.com/secret-group",
      isPublic: false,
      groupIds: [groupId],
    });

    const outsiderGroups = await asUser(cara, (client) =>
      client.query("select id, name from public.groups"),
    );
    assert.equal(outsiderGroups.rowCount, 0);

    await expectFailure(
      asAnon((client) => client.query("select * from public.groups")),
    );
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select * from public.list_group_members($1)", [groupId]),
      ),
      /group not found/,
    );
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select * from public.list_group_links($1)", [groupId]),
      ),
      /group not found/,
    );
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.add_group_member($1, $2)", [
          groupId,
          "cara",
        ]),
      ),
      /group not found/,
    );

    const feed = await asUser(cara, (client) =>
      client.query(
        "select id from public.list_links('latest', null, 'secret-group')",
      ),
    );
    assert.equal(feed.rowCount, 0);

    const profileLinks = await asUser(cara, (client) =>
      client.query(
        "select id from public.links where owner = $1 and group_id is null",
        [alice],
      ),
    );
    assert.equal(
      profileLinks.rows.some((row) => row.id === posted.id),
      false,
    );

    await asUser(cara, (client) =>
      client.query("select public.set_link_bookmark($1, true)", [posted.id]),
    ).catch(() => undefined);
    const bookmarks = await asUser(cara, (client) =>
      client.query("select id from public.list_own_bookmarks()"),
    );
    assert.equal(bookmarks.rowCount, 0);

    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.mark_link_seen($1)", [posted.id]),
      ),
      /link not found/,
    );
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.report_link($1, $2)", [
          posted.id,
          "spam",
        ]),
      ),
      /link not found/,
    );
  });
});

describe("seen, bookmarks, reports, and admin", () => {
  before(seedUsers);

  test("seen and bookmark rows are private to the owner", async () => {
    const posted = await postAs(alice, "Privat status", {
      url: "https://example.com/private-status",
    });
    await asUser(bob, (client) =>
      client.query("select public.mark_link_seen($1)", [posted.id]),
    );
    await asUser(bob, (client) =>
      client.query("select public.set_link_bookmark($1, true)", [posted.id]),
    );

    const aliceSeen = await asUser(alice, (client) =>
      client.query("select * from public.link_seen"),
    );
    const bobSeen = await asUser(bob, (client) =>
      client.query("select link_id from public.link_seen"),
    );
    assert.equal(aliceSeen.rowCount, 0);
    assert.equal(bobSeen.rowCount, 1);

    const aliceBookmarks = await asUser(alice, (client) =>
      client.query("select * from public.link_bookmarks"),
    );
    assert.equal(aliceBookmarks.rowCount, 0);

    await expectFailure(
      asAnon((client) => client.query("select * from public.link_seen")),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query(
          "insert into public.link_seen (user_id, link_id) values ($1, $2)",
          [bob, posted.id],
        ),
      ),
    );
  });

  test("unseen filter hides links the user has marked as seen", async () => {
    const posted = await postAs(alice, "Osedd länk", {
      url: "https://example.com/unseen",
    });
    const before = await asUser(bob, (client) =>
      client.query(
        "select id from public.list_links('latest', null, 'unseen', 20, 0, true)",
      ),
    );
    assert.equal(before.rows.some((row) => row.id === posted.id), true);
    await asUser(bob, (client) =>
      client.query("select public.mark_link_seen($1)", [posted.id]),
    );
    const after = await asUser(bob, (client) =>
      client.query(
        "select id from public.list_links('latest', null, 'unseen', 20, 0, true)",
      ),
    );
    assert.equal(after.rows.some((row) => row.id === posted.id), false);
  });

  test("bookmarks disappear after leaving a group or when a link is hidden", async () => {
    const group = await asUser(alice, (client) =>
      client.query("select id from public.create_group($1)", ["Bokmärkesgrupp"]),
    );
    const groupId = group.rows[0].id;
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    const posted = await postAs(alice, "Gruppbokmärke", {
      url: "https://example.com/group-bookmark",
      isPublic: false,
      groupIds: [groupId],
    });
    await asUser(bob, (client) =>
      client.query("select public.set_link_bookmark($1, true)", [posted.id]),
    );
    const visible = await asUser(bob, (client) =>
      client.query("select id from public.list_own_bookmarks()"),
    );
    assert.equal(visible.rows.some((row) => row.id === posted.id), true);

    await asUser(alice, (client) =>
      client.query("select public.remove_group_member($1, $2)", [
        groupId,
        "bob",
      ]),
    );
    const afterLeave = await asUser(bob, (client) =>
      client.query("select id from public.list_own_bookmarks()"),
    );
    assert.equal(
      afterLeave.rows.some((row) => row.id === posted.id),
      false,
    );

    const publicLink = await postAs(alice, "Dold länk", {
      url: "https://example.com/hidden-bookmark",
    });
    await asUser(bob, (client) =>
      client.query("select public.set_link_bookmark($1, true)", [publicLink.id]),
    );
    await admin.query("insert into public.admins (user_id) values ($1)", [cara]);
    await asUser(cara, (client) =>
      client.query("select public.admin_hide_link($1)", [publicLink.id]),
    );
    const afterHide = await asUser(bob, (client) =>
      client.query("select id from public.list_own_bookmarks()"),
    );
    assert.equal(afterHide.rows.some((row) => row.id === publicLink.id), false);

    const feed = await asAnon((client) =>
      client.query(
        "select id from public.list_links('latest', null, 'hidden-bookmark')",
      ),
    );
    assert.equal(feed.rowCount, 0);
    const hiddenRead = await asUser(bob, (client) =>
      client.query("select id from public.links where id = $1", [publicLink.id]),
    );
    assert.equal(hiddenRead.rowCount, 0);
  });

  test("users can report a comment once and non-admins cannot use admin RPCs", async () => {
    const posted = await postAs(alice, "Kommentarsrapport", {
      url: "https://example.com/comment-report",
    });
    const comment = await asUser(bob, (client) =>
      client.query("select id from public.create_comment($1, $2)", [
        posted.id,
        "olämpligt",
      ]),
    );
    const commentId = comment.rows[0].id;
    await asUser(cara, (client) =>
      client.query("select public.report_comment($1, $2)", [
        commentId,
        "spam",
      ]),
    );
    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.report_comment($1, $2)", [
          commentId,
          "igen",
        ]),
      ),
      /already reported/,
    );

    await expectFailureMatching(
      asUser(bob, (client) => client.query("select * from public.list_open_reports()")),
      /admin required/,
    );
    await expectFailureMatching(
      asUser(bob, (client) =>
        client.query("select public.admin_hide_link($1)", [posted.id]),
      ),
      /admin required/,
    );
    await expectFailure(
      asAnon((client) => client.query("select * from public.list_open_reports()")),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query("insert into public.admins (user_id) values ($1)", [bob]),
      ),
    );
    const admins = await asUser(bob, (client) =>
      client.query("select * from public.admins"),
    ).catch((error) => error);
    assert.ok(admins instanceof Error || admins.rowCount === 0);
  });

  test("an admin can hide a comment so others no longer see it", async () => {
    const posted = await postAs(alice, "Dölj kommentar", {
      url: "https://example.com/hide-comment",
    });
    const comment = await asUser(bob, (client) =>
      client.query("select id from public.create_comment($1, $2)", [
        posted.id,
        "ska döljas",
      ]),
    );
    await admin.query(
      "insert into public.admins (user_id) values ($1) on conflict do nothing",
      [cara],
    );
    await asUser(cara, (client) =>
      client.query("select public.admin_hide_comment($1)", [comment.rows[0].id]),
    );
    const visible = await asUser(alice, (client) =>
      client.query("select id from public.comments where id = $1", [
        comment.rows[0].id,
      ]),
    );
    assert.equal(visible.rowCount, 0);
    const adminView = await asUser(cara, (client) =>
      client.query("select id from public.comments where id = $1", [
        comment.rows[0].id,
      ]),
    );
    assert.equal(adminView.rowCount, 0);
  });
});

describe("admins do not get wider read access", () => {
  before(seedUsers);

  test("an admin who is not a member cannot read group content, but the queue still works", async () => {
    const group = await asUser(alice, (client) =>
      client.query("select id, name from public.create_group($1)", [
        "Adminhemlig",
      ]),
    );
    const groupId = group.rows[0].id;
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    const posted = await postAs(alice, "Adminläcka", {
      url: "https://example.com/admin-secret",
      isPublic: false,
      groupIds: [groupId],
    });
    const comment = await asUser(bob, (client) =>
      client.query("select id from public.create_comment($1, $2)", [
        posted.id,
        "bara medlemmar",
      ]),
    );
    await asUser(bob, (client) =>
      client.query("select public.set_own_vote($1::uuid, 1::smallint)", [
        posted.id,
      ]),
    );
    await asUser(bob, (client) =>
      client.query("select public.report_link($1, $2)", [
        posted.id,
        "granska",
      ]),
    );
    await admin.query(
      "insert into public.admins (user_id) values ($1) on conflict do nothing",
      [cara],
    );

    const detail = await asUser(cara, (client) =>
      client.query("select id from public.links where id = $1", [posted.id]),
    );
    assert.equal(detail.rowCount, 0);

    const feed = await asUser(cara, (client) =>
      client.query(
        "select id from public.list_links('latest', null, 'admin-secret')",
      ),
    );
    assert.equal(feed.rowCount, 0);

    const groupRow = await asUser(cara, (client) =>
      client.query("select id, name from public.groups where id = $1", [groupId]),
    );
    assert.equal(groupRow.rowCount, 0);

    const members = await asUser(cara, (client) =>
      client.query("select user_id from public.group_members where group_id = $1", [
        groupId,
      ]),
    );
    assert.equal(members.rowCount, 0);

    const comments = await asUser(cara, (client) =>
      client.query("select id from public.comments where id = $1", [
        comment.rows[0].id,
      ]),
    );
    assert.equal(comments.rowCount, 0);

    const votes = await asUser(cara, (client) =>
      client.query("select user_id from public.votes where link_id = $1", [
        posted.id,
      ]),
    );
    assert.equal(votes.rowCount, 0);

    await admin.query("select set_config('request.jwt.claim.sub', $1, false)", [
      cara,
    ]);
    const readable = await admin.query("select public.can_read_link($1) as ok", [
      posted.id,
    ]);
    assert.equal(readable.rows[0].ok, false);
    await admin.query("select set_config('request.jwt.claim.sub', '', false)");

    await expectFailureMatching(
      asUser(cara, (client) =>
        client.query("select public.set_link_bookmark($1, true)", [posted.id]),
      ),
      /link not found/,
    );
    const bookmarks = await asUser(cara, (client) =>
      client.query("select id from public.list_own_bookmarks()"),
    );
    assert.equal(
      bookmarks.rows.some((row) => row.id === posted.id),
      false,
    );

    const seen = await asUser(cara, (client) =>
      client.query("select link_id from public.link_seen"),
    );
    assert.equal(seen.rowCount, 0);

    const queue = await asUser(cara, (client) =>
      client.query(
        `select kind, target_id, target_preview, reporter_username,
                reporter_display_name, author_username, author_display_name
           from public.list_open_reports()`,
      ),
    );
    assert.equal(queue.rowCount, 1);
    assert.equal(queue.rows[0].kind, "link");
    assert.equal(queue.rows[0].target_id, posted.id);
    assert.equal(queue.rows[0].target_preview, "Adminläcka");
    assert.equal(queue.rows[0].reporter_display_name, "Bob B");
    assert.equal(queue.rows[0].author_display_name, "Alice A");

    const reportsTable = await asUser(cara, (client) =>
      client.query("select id from public.reports where link_id = $1", [
        posted.id,
      ]),
    );
    assert.equal(reportsTable.rowCount, 0);

    await asUser(cara, (client) =>
      client.query("select public.admin_hide_link($1)", [posted.id]),
    );
    const hidden = await admin.query(
      "select hidden_at is not null as hidden from public.links where id = $1",
      [posted.id],
    );
    assert.equal(hidden.rows[0].hidden, true);

    const afterHide = await asUser(cara, (client) =>
      client.query("select * from public.list_open_reports()"),
    );
    assert.equal(afterHide.rowCount, 0);
  });
});
