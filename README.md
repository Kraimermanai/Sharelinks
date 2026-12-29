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

For magic-link sign-in, put your project URL and anon key in `.env.local`. In the Supabase Auth settings, allow `http://localhost:3000/auth/callback` as a redirect URL.

## Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Signed-out visitors can read the feed. Sign in with a magic link to post, vote, report, or delete your own links.

```bash
npm run lint
npm run build
```

## Database

Apply migrations in `supabase/migrations/` in filename order, in the Supabase SQL editor or with the Supabase CLI.

Rules of note:

- Only `http://` and `https://` URLs with a host are stored.
- User-supplied text has length limits (username 3–32, title 1–200, description ≤ 2000, URL ≤ 2048, tag 1–32, report reason 1–500).
- Tag names are stored lowercase and may include `å`, `ä`, and `ö`. Any signed-in user may create a tag; tags are shared and cannot be renamed or deleted by users. Only a link’s owner may attach or detach tags on that link.
- Signing up creates a profile automatically. The generated username is random, unique case-insensitively, and is not taken from the email address. Username collisions are retried so signup still succeeds.
- `links.score` is maintained by a trigger from the vote sum. Concurrent votes on the same link take a row lock so the stored score stays correct. Owners cannot write `score` or `created_at`.
- Signed-in users set, change, or remove their own vote with `set_own_vote(link_id, value)`. Pass `1`, `-1`, or `0` to remove. Votes remain publicly readable. Direct table upsert is not granted.
- Deleting a link cascades to its votes, tag joins, and reports.
- The feed (`profiles`, `links`, `votes`, `tags`, `link_tags`) is publicly readable. Reports are readable only by the reporter.

## Link functions

The frontend calls these Postgres RPCs with the anon key and the signed-in user's session. They run as the caller (`security invoker`); no service role key is used. TypeScript wrappers live in `lib/links.ts`.

- `create_link(url, title, description, tags)` — signed-in users only. Normalizes the URL, stores the link, and attaches tags in one transaction. Internationalized hosts such as `https://www.åäö.se` are saved in punycode. If a tag is invalid, the link is not kept.
- `delete_own_link(link_id)` — deletes the caller's own link.
- `list_links(sort, tag, search, limit, offset)` — public. `sort` is `latest`, `top`, or `trending`. `tag` and `search` can be combined with any sort. Search matches title, description, and URL; `%`, `_`, and `\` are treated as literal characters. `limit` is 1–50. Each row includes `tags` and `total_count`. If `offset` is past the last matching row, the function returns no rows, so `listLinks` reports `total` 0. The feed keeps the previously loaded total in that case.
- `report_link(link_id, reason)` — signed-in users only.
- `set_own_vote(link_id, value)` — signed-in users only.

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

## Out of scope

Comments, link previews, bookmarks, admin view, username editing, and rate limiting are not part of this step. Hosting on Vercel comes later.
