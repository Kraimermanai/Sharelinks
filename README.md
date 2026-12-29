# ShareLinks

Community site for sharing, tagging, and voting on links. This first step is a Next.js scaffold plus the Supabase schema, constraints, and row-level security.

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

## Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

```bash
npm run lint
npm run build
```

## Database

The migration lives at `supabase/migrations/20261229153000_init.sql`. Apply it in the Supabase SQL editor or with the Supabase CLI once a project exists.

Rules of note:

- Only `http://` and `https://` URLs with a host are stored.
- User-supplied text has length limits (username 3–32, title 1–200, description ≤ 2000, URL ≤ 2048, tag 1–32, report reason 1–500).
- Tag names are stored lowercase. Any signed-in user may create a tag; tags are shared and cannot be renamed or deleted by users. Only a link’s owner may attach or detach tags on that link.
- `links.score` is maintained by a trigger from the vote sum. Owners cannot write `score` or `created_at`.
- Deleting a link cascades to its votes, tag joins, and reports.
- The feed (`profiles`, `links`, `votes`, `tags`, `link_tags`) is publicly readable. Reports are readable only by the reporter.

## Tests

The automated tests run against local PostgreSQL. They load `tests/auth-stub.sql`, which provides `auth.users`, `auth.uid()`, and the `anon` / `authenticated` roles.

Start Postgres, then:

```bash
npm test
```

`npm test` recreates the `sharelinks_test` database, applies the stub and migration, and runs `tests/db.test.mjs`. Override the database name with `TEST_DATABASE_NAME`. The Node tests connect over the local Unix socket by default (`PGHOST=/var/run/postgresql`). Set `PGHOST`, `PGUSER`, and `PGPASSWORD` if your Postgres instance uses TCP.

If you use local Supabase instead, apply the same migration there. The stub is only for plain Postgres.

## Out of scope

Login, feed queries, search, trending, and rate limiting are not part of this step. Hosting on Vercel comes later.
