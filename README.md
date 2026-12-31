# ShareLinks

Community site for sharing, tagging, and voting on links. The app is a Next.js frontend on top of Supabase Auth and a Postgres schema protected by row-level security. The UI is in Swedish.

## Requirements

- Node.js 20.9+
- PostgreSQL 15+ for the database tests (plain Postgres with a small auth stub)

Local Supabase is optional. Docker is not required for the test path used here.

## Setup

```bash
npm install
cp .env.example .env.local
```

`.env.example` contains placeholders only. The production build succeeds without real Supabase credentials.

For sign-in, put your project URL and anon key in `.env.local`. In the Supabase Auth settings, allow `http://localhost:3000/auth/callback` as a redirect URL. Google sign-in also needs the provider setup below.

## Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Signed-out visitors can read the feed and comments. Sign in with Google or a magic link to post, vote, comment, report, or delete your own links and comments.

```bash
npm run lint
npm run build
```

For local screenshots without Supabase credentials, start the dev server with `NEXT_PUBLIC_SHARELINKS_MOCK=1`. That fixture mode is ignored in production builds. Add `?session=signed-out` to preview the signed-out start page, and `?admin=1` to preview admin navigation.

## Database

Apply migrations in `supabase/migrations/` in filename order, in the Supabase SQL editor or with the Supabase CLI.

Rules of note:

- Only `http://` and `https://` URLs with a host are stored.
- User-supplied text has length limits (username 3–32, display name 2–40 in the app, bio ≤ 280, title 1–200, description ≤ 2000, URL ≤ 2048, tag 1–32, report reason 1–500, comment 1–2000).
- New posts use predefined topics and formats through `post_link`. The old `create_link`, `create_group_link`, and `share_link_to_groups` RPCs are closed, and clients cannot insert or delete tags or link tags directly.
- Signing up, including the first Google sign-in, creates a profile automatically. The generated username is random, unique case-insensitively, and is not taken from the email address or Google profile name. Username collisions are retried so signup still succeeds.
- Public profiles live at `/u/[username]`. They show username, optional display name, short bio, a preset avatar, and that user's public links. Email and Google profile data are not stored on `profiles`. Only the owner may edit their profile, including the username. Avatar must be one of `fox`, `owl`, `cat`, `bear`, `rabbit`, `panda`.
- `links.score` is maintained by a trigger from the vote sum. Concurrent votes on the same link take a row lock so the stored score stays correct. Owners cannot write `score` or `created_at`.
- Signed-in users set, change, or remove their own vote with `set_own_vote(link_id, value)`. Pass `1`, `-1`, or `0` to remove. Votes on public links remain publicly readable. Votes on group copies are readable only by current members. Direct table upsert is not granted.
- Deleting a link cascades to its votes, tag joins, reports, and comments.
- Comments are plain text, oldest first, with no threads and no editing. Only the author may delete a comment.
- Public links and their votes, tag joins, and comments are publicly readable. Group copies and their votes, comments, tag joins, and reports are readable only by current group members. Reports are otherwise readable only by the reporter.
- A signed-in user may report a given link only once.
- New links, new tags, reports, and comments are rate-limited per user in the database over a rolling 24-hour window: 10 links, 100 new tags, 20 reports, and 50 comments. Reusing an existing tag does not count. The counters live in `rate_limit_events`, which clients cannot read or write. Deleting a link, report, or comment does not restore quota. Direct table inserts hit the same triggers as the RPCs.

## Link functions

The frontend calls these Postgres RPCs with the anon key and the signed-in user's session. They run as the caller (`security invoker`); no service role key is used. TypeScript wrappers live in `lib/links.ts`.

- `post_link(url, title, description, topic, formats, public, group_ids)` — signed-in users only. Requires one predefined topic and at most two formats.
- `delete_own_link(link_id)` — deletes the caller's own link.
- `list_links(sort, tag, search, limit, offset)` — public. Returns only links with `group_id` null. `sort` is `latest`, `top`, or `trending`. `tag` and `search` can be combined with any sort. Search matches title, description, and URL; `%`, `_`, and `\` are treated as literal characters. `limit` is 1–50. Each row includes `tags` and `total_count`. If `offset` is past the last matching row, the function returns no rows, so `listLinks` reports `total` 0. The feed keeps the previously loaded total in that case.
- `report_link(link_id, reason)` — signed-in users only. A second report of the same link by the same user is rejected.
- `set_own_vote(link_id, value)` — signed-in users only.
- `create_comment(link_id, body)` — signed-in users only. Stores trimmed plain text.
- `delete_own_comment(comment_id)` — deletes the caller's own comment.
- `get_profile_by_username(username)` — public. Case-insensitive lookup that returns only public profile fields.

URL normalization trims the input, lowercases the scheme and host, converts internationalized labels to punycode, drops default ports, and turns an empty path into `/`. Only `http` and `https` are accepted.

Trending score:

```
score - (age in seconds / 86400)
```

A newer link outranks an older link with the same score. An old link with a negative score sinks further as it ages.

## Tests

The automated tests run against local PostgreSQL. They load `tests/auth-stub.sql`, which provides `auth.users`, `auth.uid()`, and the `anon` / `authenticated` roles. Frontend helpers are covered in `tests/frontend.test.mjs`.

Start Postgres, then:

```bash
npm test
```

`npm test` recreates the `sharelinks_test` database, applies the stub and every migration, and runs the Node tests. Override the database name with `TEST_DATABASE_NAME`. The Node tests connect over the local Unix socket by default (`PGHOST=/var/run/postgresql`). Set `PGHOST`, `PGUSER`, and `PGPASSWORD` if your Postgres instance uses TCP.

If you use local Supabase instead, apply the same migrations there. The stub is only for plain Postgres.

GitHub Actions runs lint, build, and the same tests against PostgreSQL 16 on pull requests and on pushes to `main`.

## Deploy to Supabase and Vercel

These steps are for a manual first deploy. They are not run by this repository.

### Supabase

1. Create a project at [https://supabase.com](https://supabase.com).
2. In the SQL editor, apply every file in `supabase/migrations/` in filename order.
3. Open **Project Settings → API** and copy the project URL and the `anon` `public` key. Do not put the service role key in the Next.js app.
4. Open **Authentication → URL Configuration**:
   - Set **Site URL** to the public site origin, for example `https://your-app.vercel.app`. For local work, `http://localhost:3000` is fine.
   - Add these **Redirect URLs**:
     - `http://localhost:3000/auth/callback`
     - `https://your-app.vercel.app/auth/callback`
     - any preview URL you actually use, with the same `/auth/callback` path
5. Open **Authentication → Providers → Email** and keep magic-link / OTP sign-in enabled.
6. Enable Google sign-in with the steps in **Google sign-in** below. The Google client ID and secret stay in the Supabase dashboard; do not put them in this repository.

Supabase’s built-in email is heavily limited and is meant for trying the project, not for other users. Configure custom SMTP under **Project Settings → Authentication** before inviting anyone besides yourself. Without custom SMTP, magic links to other addresses are likely to be delayed or dropped.

### Google sign-in

The repository contains no Google or Supabase secrets. Create the OAuth client yourself and paste the credentials into Supabase.

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project. Open **Google Auth Platform** (OAuth consent screen / branding, audience, and data access).
2. Set the app audience so people outside the project can sign in: choose **External**, then publish the app (or add each tester while it is still in Testing). While the app is in Testing, only listed test users can complete Google sign-in.
3. Keep the default sign-in scopes (`openid`, email, and profile). Extra sensitive scopes can force a Google verification review.
4. Create an OAuth client of type **Web application**.
   - Authorized JavaScript origins: `http://localhost:3000` and the public site origin, for example `https://your-app.vercel.app`.
   - Authorized redirect URI: the Supabase callback URL, `https://<project-ref>.supabase.co/auth/v1/callback`. Copy the exact value from **Authentication → Providers → Google** in the Supabase dashboard. This is Supabase’s callback, not the Next.js `/auth/callback` path.
5. In Supabase, open **Authentication → Providers → Google**, enable the provider, and paste the Google client ID and client secret. Save.
6. Confirm **Authentication → URL Configuration** still allows `/auth/callback` on localhost, production, and any preview origins you use. After Google returns to Supabase, Auth sends the browser to that app callback.

### Vercel

1. Import the GitHub repository into Vercel.
2. Set these environment variables for Production, Preview, and Development:
   - `NEXT_PUBLIC_SUPABASE_URL` — the Supabase project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — the Supabase anon key
3. Deploy. After the first deploy, copy the Vercel URL back into the Supabase Site URL and Redirect URLs if it was not known earlier.
4. Confirm that a magic link and a Google sign-in both return to `/auth/callback` on the deployed origin.

## Private groups

Signed-in users can create a group, and the owner adds or removes members by username. Group names and member lists are visible only to current members.

A link can be shared to one or more groups. Each group gets a separate copy, so votes, comments, and reports never leak between groups or into the public feed. Existing public links stay public (`links.group_id` is null).

Group copies are hidden from non-members by row-level security on `links`, `votes`, `comments`, `link_tags`, `reports`, `groups`, and `group_members`. `list_links` also returns only public rows, so search and tag filtering cannot surface a group copy. Profile listings in the app likewise request only public links. Direct table reads by `anon` or a non-member return no group rows.

The existing RPCs keep their signatures. After this migration is applied, the previous app can still create, list, vote on, and comment on public links. Apply `supabase/migrations/20261230120000_private_groups.sql` before deploying the matching frontend.

Each group copy is a new link insert, so it counts toward the existing daily link cap. Tags, comments, and reports on group copies use the same caps as public links. Removing a member immediately hides that group's links, votes, comments, and reports from them. Deleting a group deletes its copies.

New RPCs: `create_group`, `delete_own_group`, `add_group_member`, `remove_group_member`, `list_group_members`, `list_group_links`.

A member who is not the owner can leave with `leave_group`. The owner creates hashed invite links with `create_group_invite`, lists active invites with `list_group_invites`, and revokes them with `revoke_group_invite`. A signed-in user joins with `accept_group_invite`. Invalid, expired, and revoked tokens return the same empty result and no group details. Accept attempts are limited to 20 per user per rolling 24 hours. Apply `supabase/migrations/20270101120000_group_leave_and_invites.sql` before deploying the matching frontend. The new table and RPCs do not change existing signatures, so the app currently on main can keep using groups as before.

## Display names, tags, moderation, and personal lists

After login, a missing display name blocks the rest of the app until `set_display_name` stores a trimmed 2–40 character name. The profile URL stays `/u/[username]`. Feeds, comments, and group members show the display name.

`post_link` creates a public link and any group copies in one transaction. A retry with the same user and normalized URL within 15 minutes reuses the existing row. Set `p_public` to false to share only with groups.

Topics and formats are seeded with stable slugs. Existing links receive the topic Övrigt. Feed filters list only those predefined tags.

Admins live in `admins` and can be inserted only with SQL or the service role. `/admin` lists open link and comment reports. Admins can also hide or delete any link or comment from `/links/[id]`. Admins can read every link, comment, vote, group, and member list, including hidden rows and groups they do not belong to. Hidden links and comments disappear for non-admins. Admins cannot vote, comment, post, or share into a group they are not a member of. Seen marks and bookmarks are private. A signed-in user can toggle a link between sedd and osedd. `/bookmarks` lists readable bookmarks only.

Apply `supabase/migrations/20261230180000_privacy_moderation_mvp.sql` and then `supabase/migrations/20261230210000_admin_read_all_moderation.sql` before deploying the matching frontend. The app currently on main already posts with `post_link` and marks links seen with `mark_link_seen`.

## Link previews

When a signed-in user posts a link, the app stores the post first and then asks `POST /api/preview` for Open Graph data. Preview failures never fail the post. The route fetches the page on the Node.js runtime, extracts `og:title`, `og:description`, `og:image`, and `og:site_name`, and falls back to `<title>` and the meta description. YouTube watch, share, shorts, and mobile URLs with an `[A-Za-z0-9_-]{11}` id get a thumbnail from `i.ytimg.com` and play in a click-to-load `youtube-nocookie.com` iframe.

The preview fetch allows only `http`/`https` on ports 80 and 443, resolves DNS, blocks private and metadata addresses, follows at most three redirects with a fresh check on every hop, pins the connection to the validated IP, times out after about five seconds, and reads at most about 1 MB of HTML. Preview images are not hotlinked. `GET /api/preview-image?linkId=` looks up the stored `preview_image_url` with the caller's row-level security and proxies a non-SVG `image/*` response of at most about 5 MB.

Public preview images can be loaded by anyone who can read the public link. Group preview images are fetched with the signed-in member's `Authorization` header into a blob URL, because an `<img>` tag cannot send the browser-only session. Non-members and anonymous callers get no group preview columns and no group image.

`set_link_preview` is `SECURITY DEFINER` and writes only when `auth.uid()` is the link owner. The Next.js route calls that RPC with the owner's access token. There is no service-role key in the app, so a determined owner could submit preview fields themselves. That is accepted technical debt.

Apply `supabase/migrations/20261231120000_link_previews.sql` before deploying the matching frontend. The new columns are nullable, existing RPC signatures stay the same, and the app currently on main can keep listing and posting links after the migration.

## Out of scope

Avatar image upload is not part of this step.
