-- ShareLinks schema. Apply on Supabase (auth.users and auth.uid() already exist).

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  constraint profiles_username_len check (char_length(username) between 3 and 32),
  constraint profiles_username_format check (username ~ '^[A-Za-z0-9_]+$')
);

create table public.links (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles (id) on delete cascade,
  url text not null,
  title text not null,
  description text not null default '',
  score integer not null default 0,
  created_at timestamptz not null default now(),
  constraint links_title_len check (char_length(title) between 1 and 200),
  constraint links_description_len check (char_length(description) <= 2000),
  constraint links_url_len check (char_length(url) between 10 and 2048)
);

create table public.votes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  link_id uuid not null references public.links (id) on delete cascade,
  value smallint not null,
  primary key (user_id, link_id),
  constraint votes_value_pm1 check (value in (1, -1))
);

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  constraint tags_name_len check (char_length(name) between 1 and 32),
  constraint tags_name_lowercase check (name = lower(name)),
  constraint tags_name_format check (name ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

create table public.link_tags (
  link_id uuid not null references public.links (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  primary key (link_id, tag_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  link_id uuid not null references public.links (id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  constraint reports_reason_len check (char_length(reason) between 1 and 500)
);

create index votes_link_id_idx on public.votes (link_id);
create index link_tags_tag_id_idx on public.link_tags (tag_id);
create index reports_link_id_idx on public.reports (link_id);
create index links_owner_idx on public.links (owner);

-- http(s) only, with a host; rejects javascript:, bare schemes, and whitespace.
create or replace function public.is_valid_http_url(candidate text)
returns boolean
language plpgsql
immutable
as $$
declare
  rest text;
  hostport text;
  host text;
begin
  if candidate is null then
    return false;
  end if;
  if candidate ~ '[[:space:][:cntrl:]]' then
    return false;
  end if;
  if candidate !~ '^https?://' then
    return false;
  end if;

  rest := regexp_replace(candidate, '^https?://', '');
  if rest is null or rest = '' or rest ~ '^[/?:#]' then
    return false;
  end if;

  hostport := split_part(split_part(split_part(rest, '/', 1), '?', 1), '#', 1);
  if hostport = '' or position('@' in hostport) > 0 then
    return false;
  end if;

  if hostport ~ ':\d+$' then
    host := regexp_replace(hostport, ':\d+$', '');
  elsif position(':' in hostport) > 0 then
    return false;
  else
    host := hostport;
  end if;

  if host = 'localhost' then
    return true;
  end if;
  if host ~ '^(\d{1,3}\.){3}\d{1,3}$' then
    return true;
  end if;
  return host ~ '^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$';
end;
$$;

alter table public.links
  add constraint links_url_http_https check (public.is_valid_http_url(url));

create or replace function public.normalize_tag_name()
returns trigger
language plpgsql
as $$
begin
  new.name := lower(btrim(new.name));
  return new;
end;
$$;

create trigger tags_normalize_name
before insert or update on public.tags
for each row execute function public.normalize_tag_name();

-- score and created_at are system-owned. Vote trigger sets sharelinks.updating_score.
create or replace function public.protect_link_system_columns()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.score is distinct from 0 then
      raise exception 'score cannot be set directly';
    end if;
    new.score := 0;
    new.created_at := now();
    return new;
  end if;

  if new.created_at is distinct from old.created_at then
    raise exception 'created_at cannot be changed';
  end if;

  if new.score is distinct from old.score
     and current_setting('sharelinks.updating_score', true) is distinct from 'on' then
    raise exception 'score cannot be set directly';
  end if;

  return new;
end;
$$;

create trigger links_protect_system_columns
before insert or update on public.links
for each row execute function public.protect_link_system_columns();

create or replace function public.refresh_link_score()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
begin
  target := coalesce(new.link_id, old.link_id);
  perform set_config('sharelinks.updating_score', 'on', true);
  update public.links
     set score = coalesce((select sum(value) from public.votes where link_id = target), 0)
   where id = target;
  perform set_config('sharelinks.updating_score', 'off', true);
  return null;
end;
$$;

create trigger votes_refresh_link_score
after insert or update or delete on public.votes
for each row execute function public.refresh_link_score();

alter table public.profiles enable row level security;
alter table public.links enable row level security;
alter table public.votes enable row level security;
alter table public.tags enable row level security;
alter table public.link_tags enable row level security;
alter table public.reports enable row level security;

-- Feed tables are publicly readable. Reports are not.
create policy profiles_public_read on public.profiles
  for select using (true);
create policy links_public_read on public.links
  for select using (true);
create policy votes_public_read on public.votes
  for select using (true);
create policy tags_public_read on public.tags
  for select using (true);
create policy link_tags_public_read on public.link_tags
  for select using (true);

create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (id = auth.uid());
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy links_insert_own on public.links
  for insert to authenticated
  with check (owner = auth.uid());
create policy links_update_own on public.links
  for update to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());
create policy links_delete_own on public.links
  for delete to authenticated
  using (owner = auth.uid());

create policy votes_insert_own on public.votes
  for insert to authenticated
  with check (user_id = auth.uid());
create policy votes_update_own on public.votes
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
create policy votes_delete_own on public.votes
  for delete to authenticated
  using (user_id = auth.uid());

-- Shared tags: any signed-in user may create a tag. Names are unique and stored
-- lowercase. Users cannot rename or delete tags; only a link owner may attach
-- or detach tags on that link.
create policy tags_insert_authenticated on public.tags
  for insert to authenticated
  with check (auth.uid() is not null);

create policy link_tags_insert_owner on public.link_tags
  for insert to authenticated
  with check (
    exists (
      select 1 from public.links
      where links.id = link_id and links.owner = auth.uid()
    )
  );
create policy link_tags_delete_owner on public.link_tags
  for delete to authenticated
  using (
    exists (
      select 1 from public.links
      where links.id = link_id and links.owner = auth.uid()
    )
  );

create policy reports_insert_own on public.reports
  for insert to authenticated
  with check (user_id = auth.uid());
create policy reports_select_own on public.reports
  for select to authenticated
  using (user_id = auth.uid());

revoke all on public.profiles from anon, authenticated;
revoke all on public.links from anon, authenticated;
revoke all on public.votes from anon, authenticated;
revoke all on public.tags from anon, authenticated;
revoke all on public.link_tags from anon, authenticated;
revoke all on public.reports from anon, authenticated;

grant select on public.profiles to anon, authenticated;
grant select on public.links to anon, authenticated;
grant select on public.votes to anon, authenticated;
grant select on public.tags to anon, authenticated;
grant select on public.link_tags to anon, authenticated;

grant insert (id, username) on public.profiles to authenticated;
grant update (username) on public.profiles to authenticated;

-- Owners may write url/title/description only. score and created_at stay system-owned.
grant insert (owner, url, title, description) on public.links to authenticated;
grant update (url, title, description) on public.links to authenticated;
grant delete on public.links to authenticated;

grant insert (user_id, link_id, value) on public.votes to authenticated;
grant update (value) on public.votes to authenticated;
grant delete on public.votes to authenticated;

grant insert (name) on public.tags to authenticated;

grant insert (link_id, tag_id) on public.link_tags to authenticated;
grant delete on public.link_tags to authenticated;

grant insert (user_id, link_id, reason) on public.reports to authenticated;
grant select on public.reports to authenticated;
