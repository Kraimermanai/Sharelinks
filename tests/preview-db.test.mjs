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

async function seedUsers() {
  await admin.query("delete from public.group_members");
  await admin.query("delete from public.groups");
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
    "insert into auth.users (id, email) values ($1, 'alice@example.com'), ($2, 'bob@example.com'), ($3, 'cara@example.com')",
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
    values
      ('ovrigt', 'topic', 'ovrigt', 'Övrigt'),
      ('nyheter', 'topic', 'nyheter', 'Nyheter')
    on conflict (name) do update
      set kind = excluded.kind,
          slug = excluded.slug,
          label = excluded.label
  `);
}

before(async () => {
  await admin.connect();
});

after(async () => {
  await admin.end();
});

describe("link preview columns and owner-only RPC", () => {
  test("old list_links signature still works and new columns stay nullable", async () => {
    await seedUsers();
    const posted = await asUser(alice, (client) =>
      client.query(
        "select id, title from public.post_link($1, $2, $3, $4, $5, true, '{}')",
        ["https://example.com/preview-old", "Gammal klient", "", "ovrigt", []],
      ),
    );
    const listed = await asAnon((client) =>
      client.query("select id, title from public.list_links('latest')"),
    );
    assert.equal(listed.rows[0].id, posted.rows[0].id);
    const row = await admin.query(
      "select preview_title, preview_fetched_at from public.links where id = $1",
      [posted.rows[0].id],
    );
    assert.equal(row.rows[0].preview_title, null);
    assert.equal(row.rows[0].preview_fetched_at, null);
  });

  test("only the owner can set a preview, and fields are sanitized", async () => {
    await seedUsers();
    const posted = await asUser(alice, (client) =>
      client.query(
        "select id from public.post_link($1, $2, $3, $4, $5, true, '{}')",
        ["https://example.com/preview-owner", "Ägare", "", "ovrigt", []],
      ),
    );
    const linkId = posted.rows[0].id;

    await expectFailure(
      asAnon((client) =>
        client.query("select public.set_link_preview($1, $2, $3, $4, $5)", [
          linkId,
          "Nope",
          "",
          "https://cdn.example.com/a.png",
          "Example",
        ]),
      ),
    );
    await expectFailure(
      asUser(bob, (client) =>
        client.query("select public.set_link_preview($1, $2, $3, $4, $5)", [
          linkId,
          "Nope",
          "",
          "https://cdn.example.com/a.png",
          "Example",
        ]),
      ),
    );
    await expectFailure(
      asUser(alice, (client) =>
        client.query("update public.links set preview_title = 'hack' where id = $1", [
          linkId,
        ]),
      ),
    );

    const saved = await asUser(alice, (client) =>
      client.query(
        "select preview_title, preview_description, preview_image_url, preview_site_name from public.set_link_preview($1, $2, $3, $4, $5)",
        [
          linkId,
          "<b>Säker titel</b>",
          "<script>x</script>Beskrivning",
          "javascript:alert(1)",
          "Example",
        ],
      ),
    );
    assert.equal(saved.rows[0].preview_title, "Säker titel");
    assert.equal(saved.rows[0].preview_description, "xBeskrivning");
    assert.equal(saved.rows[0].preview_image_url, null);
    assert.equal(saved.rows[0].preview_site_name, "Example");
  });

  test("group preview columns stay hidden from anon and non-members", async () => {
    await seedUsers();
    const group = await asUser(alice, (client) =>
      client.query("select id from public.create_group($1)", ["Hemligt labb"]),
    );
    const groupId = group.rows[0].id;
    await asUser(alice, (client) =>
      client.query("select public.add_group_member($1, $2)", [groupId, "bob"]),
    );
    const posted = await asUser(alice, (client) =>
      client.query(
        "select id from public.post_link($1, $2, $3, $4, $5, false, $6)",
        [
          "https://example.com/group-preview",
          "Grupplänk",
          "",
          "ovrigt",
          [],
          [groupId],
        ],
      ),
    );
    const linkId = posted.rows[0].id;
    await asUser(alice, (client) =>
      client.query("select public.set_link_preview($1, $2, $3, $4, $5)", [
        linkId,
        "Hemlig förhandstitel",
        "Bara medlemmar",
        "https://cdn.example.com/secret.png",
        "Gruppen",
      ]),
    );

    const anonRows = await asAnon((client) =>
      client.query(
        "select preview_title, preview_image_url from public.links where id = $1",
        [linkId],
      ),
    );
    assert.equal(anonRows.rowCount, 0);

    const caraRows = await asUser(cara, (client) =>
      client.query(
        "select preview_title, preview_image_url from public.links where id = $1",
        [linkId],
      ),
    );
    assert.equal(caraRows.rowCount, 0);

    const memberRows = await asUser(bob, (client) =>
      client.query(
        "select preview_title, preview_image_url from public.links where id = $1",
        [linkId],
      ),
    );
    assert.equal(memberRows.rows[0].preview_title, "Hemlig förhandstitel");
    assert.equal(
      memberRows.rows[0].preview_image_url,
      "https://cdn.example.com/secret.png",
    );

    const publicFeed = await asAnon((client) =>
      client.query("select id from public.list_links('latest')"),
    );
    assert.equal(
      publicFeed.rows.some((row) => row.id === linkId),
      false,
    );

    await expectFailure(
      asUser(cara, (client) =>
        client.query("select id from public.list_group_links($1)", [groupId]),
      ),
    );
  });
});
