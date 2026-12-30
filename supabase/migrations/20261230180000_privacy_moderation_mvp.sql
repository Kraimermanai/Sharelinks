-- Privacy, display names, predefined tags, moderation, seen, and bookmarks.
-- Leaves earlier migrations unchanged.
--
-- Backward compatible with the app currently on main:
-- * New columns are nullable or have defaults.
-- * Existing RPC signatures keep working, including create_link with free-text tags.
-- * No tables or columns used by the current app are dropped.
-- * Group rows stay member-only. Hidden content is excluded for non-admins.
-- Apply this file before deploying the matching frontend.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.profiles
  alter column display_name drop not null;

create table if not exists public.admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.tags
  add column if not exists kind text,
  add column if not exists slug text,
  add column if not exists label text;

alter table public.tags
  drop constraint if exists tags_kind_allowed;
alter table public.tags
  add constraint tags_kind_allowed
  check (kind is null or kind in ('topic', 'format'));

create unique index if not exists tags_slug_key
  on public.tags (slug)
  where slug is not null;

alter table public.links
  add column if not exists hidden_at timestamptz;

alter table public.comments
  add column if not exists hidden_at timestamptz;

alter table public.reports
  add column if not exists status text not null default 'open';

alter table public.reports
  drop constraint if exists reports_status_allowed;
alter table public.reports
  add constraint reports_status_allowed
  check (status in ('open', 'dismissed'));

create table if not exists public.comment_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  comment_id uuid not null references public.comments (id) on delete cascade,
  reason text not null,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  constraint comment_reports_reason_len check (char_length(reason) between 1 and 500),
  constraint comment_reports_status_allowed check (status in ('open', 'dismissed'))
);

create unique index if not exists comment_reports_one_per_user_per_comment
  on public.comment_reports (user_id, comment_id);
create index if not exists comment_reports_comment_id_idx
  on public.comment_reports (comment_id);

create table if not exists public.link_seen (
  user_id uuid not null references public.profiles (id) on delete cascade,
  link_id uuid not null references public.links (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (user_id, link_id)
);

create table if not exists public.link_bookmarks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  link_id uuid not null references public.links (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, link_id)
);

create index if not exists link_seen_link_id_idx on public.link_seen (link_id);
create index if not exists link_bookmarks_user_created_idx
  on public.link_bookmarks (user_id, created_at desc);
create index if not exists links_hidden_at_idx
  on public.links (hidden_at)
  where hidden_at is not null;

-- ---------------------------------------------------------------------------
-- Admin role: rows are writable only by the table owner / service role
-- ---------------------------------------------------------------------------

alter table public.admins enable row level security;
revoke all on public.admins from public, anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.admins a
     where a.user_id = (select auth.uid())
  );
$$;

-- ---------------------------------------------------------------------------
-- Predefined tags
-- ---------------------------------------------------------------------------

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
      label = excluded.label;

insert into public.link_tags (link_id, tag_id)
select l.id, t.id
  from public.links l
  cross join public.tags t
 where t.slug = 'ovrigt'
   and not exists (
     select 1
       from public.link_tags lt
       join public.tags existing on existing.id = lt.tag_id
      where lt.link_id = l.id
        and existing.kind = 'topic'
   )
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Read helpers
-- ---------------------------------------------------------------------------

create or replace function public.can_read_link(p_link_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.links l
     where l.id = p_link_id
       and l.hidden_at is null
       and (
         l.group_id is null
         or public.is_group_member(l.group_id)
       )
  );
$$;

create or replace function public.can_read_comment(p_comment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.comments c
     where c.id = p_comment_id
       and public.can_read_link(c.link_id)
       and c.hidden_at is null
  );
$$;

create or replace function public.has_display_name(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = p_user_id
       and p.display_name is not null
       and char_length(btrim(p.display_name)) between 2 and 40
       and p.display_name !~ '[[:cntrl:]]'
  );
$$;

create or replace function public.normalize_display_name(p_display_name text)
returns text
language plpgsql
immutable
as $$
declare
  cleaned text;
begin
  cleaned := btrim(coalesce(p_display_name, ''));
  if cleaned = '' then
    raise exception 'display name is required';
  end if;
  if cleaned ~ '[[:cntrl:]]' then
    raise exception 'display name is invalid';
  end if;
  if char_length(cleaned) < 2 or char_length(cleaned) > 40 then
    raise exception 'display name must be 2-40 characters';
  end if;
  return cleaned;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

drop policy if exists links_visible_read on public.links;
create policy links_visible_read on public.links
  for select using (
    hidden_at is null
    and (
      group_id is null
      or public.is_group_member(group_id)
    )
  );

drop policy if exists comments_visible_read on public.comments;
create policy comments_visible_read on public.comments
  for select using (
    hidden_at is null
    and exists (
      select 1 from public.links
      where links.id = comments.link_id
    )
  );

alter table public.comment_reports enable row level security;
alter table public.link_seen enable row level security;
alter table public.link_bookmarks enable row level security;

drop policy if exists comment_reports_select_own on public.comment_reports;
create policy comment_reports_select_own on public.comment_reports
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists reports_select_own on public.reports;
create policy reports_select_own on public.reports
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = reports.link_id
    )
  );

create policy link_seen_own on public.link_seen
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = link_id
    )
  );

create policy link_bookmarks_own on public.link_bookmarks
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = link_id
    )
  );

revoke all on public.comment_reports from anon, authenticated;
revoke all on public.link_seen from anon, authenticated;
revoke all on public.link_bookmarks from anon, authenticated;

grant select on public.comment_reports to authenticated;
grant select, insert, delete on public.link_seen to authenticated;
grant select, insert, delete on public.link_bookmarks to authenticated;

-- Direct writes still go through RLS. Prefer the RPCs below.

-- ---------------------------------------------------------------------------
-- Feed RPCs: keep signatures, hide hidden rows, optional unseen filter
-- ---------------------------------------------------------------------------

drop function if exists public.list_links(text, text, text, integer, integer);

create function public.list_links(
  p_sort text default 'latest',
  p_tag text default null,
  p_search text default null,
  p_limit integer default 20,
  p_offset integer default 0,
  p_unseen boolean default false
)
returns table (
  id uuid,
  owner uuid,
  url text,
  title text,
  description text,
  score integer,
  created_at timestamptz,
  tags text[],
  total_count bigint
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  sort_key text := lower(coalesce(nullif(btrim(p_sort), ''), 'latest'));
  tag_filter text := nullif(lower(btrim(coalesce(p_tag, ''))), '');
  search_raw text := nullif(btrim(coalesce(p_search, '')), '');
  search_pattern text;
  page_limit integer := coalesce(p_limit, 20);
  page_offset integer := coalesce(p_offset, 0);
  unseen_only boolean := coalesce(p_unseen, false);
  uid uuid := auth.uid();
begin
  if sort_key not in ('latest', 'top', 'trending') then
    raise exception 'sort must be latest, top, or trending';
  end if;
  if page_limit < 1 or page_limit > 50 then
    raise exception 'limit must be between 1 and 50';
  end if;
  if page_offset < 0 then
    raise exception 'offset must be 0 or greater';
  end if;
  if search_raw is not null and char_length(search_raw) > 200 then
    raise exception 'search must be at most 200 characters';
  end if;

  if search_raw is not null then
    search_pattern := '%' || public.escape_like_pattern(search_raw) || '%';
  end if;

  return query
  with filtered as (
    select
      l.id,
      l.owner,
      l.url,
      l.title,
      l.description,
      l.score,
      l.created_at,
      coalesce(
        (
          select array_agg(t.name order by t.name)
          from public.link_tags lt
          join public.tags t on t.id = lt.tag_id
          where lt.link_id = l.id
        ),
        '{}'
      ) as tags
    from public.links l
    where l.group_id is null
    and l.hidden_at is null
    and (
      tag_filter is null
      or exists (
        select 1
        from public.link_tags lt
        join public.tags t on t.id = lt.tag_id
        where lt.link_id = l.id
          and t.name = tag_filter
      )
    )
    and (
      search_pattern is null
      or l.title ilike search_pattern escape '\'
      or l.description ilike search_pattern escape '\'
      or l.url ilike search_pattern escape '\'
    )
    and (
      not unseen_only
      or uid is null
      or not exists (
        select 1
          from public.link_seen s
         where s.user_id = uid
           and s.link_id = l.id
      )
    )
  )
  select
    f.id,
    f.owner,
    f.url,
    f.title,
    f.description,
    f.score,
    f.created_at,
    f.tags,
    count(*) over () as total_count
  from filtered f
  order by
    case when sort_key = 'latest' then f.created_at end desc,
    case when sort_key = 'top' then f.score end desc,
    case
      when sort_key = 'trending'
        then public.link_trending_score(f.score, f.created_at)
    end desc,
    f.created_at desc,
    f.id desc
  limit page_limit
  offset page_offset;
end;
$$;

create or replace function public.list_group_links(
  p_group_id uuid,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id uuid,
  owner uuid,
  url text,
  title text,
  description text,
  score integer,
  created_at timestamptz,
  tags text[],
  total_count bigint
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  page_limit integer := coalesce(p_limit, 20);
  page_offset integer := coalesce(p_offset, 0);
begin
  if p_group_id is null then
    raise exception 'group_id is required';
  end if;
  if not exists (select 1 from public.groups g where g.id = p_group_id) then
    raise exception 'group not found';
  end if;
  if page_limit < 1 or page_limit > 50 then
    raise exception 'limit must be between 1 and 50';
  end if;
  if page_offset < 0 then
    raise exception 'offset must be 0 or greater';
  end if;

  return query
  with filtered as (
    select
      l.id,
      l.owner,
      l.url,
      l.title,
      l.description,
      l.score,
      l.created_at,
      coalesce(
        (
          select array_agg(t.name order by t.name)
          from public.link_tags lt
          join public.tags t on t.id = lt.tag_id
          where lt.link_id = l.id
        ),
        '{}'
      ) as tags
    from public.links l
    where l.group_id = p_group_id
      and l.hidden_at is null
  )
  select
    f.id,
    f.owner,
    f.url,
    f.title,
    f.description,
    f.score,
    f.created_at,
    f.tags,
    count(*) over () as total_count
  from filtered f
  order by f.created_at desc, f.id desc
  limit page_limit
  offset page_offset;
end;
$$;

drop function if exists public.list_group_members(uuid);

create function public.list_group_members(p_group_id uuid)
returns table (
  user_id uuid,
  username text,
  display_name text
)
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if p_group_id is null then
    raise exception 'group_id is required';
  end if;
  if not exists (select 1 from public.groups g where g.id = p_group_id) then
    raise exception 'group not found';
  end if;

  return query
  select gm.user_id, p.username, coalesce(p.display_name, '')
    from public.group_members gm
    join public.profiles p on p.id = gm.user_id
   where gm.group_id = p_group_id
   order by lower(p.username), p.username;
end;
$$;

-- Non-members must not learn that a group exists from owner-only RPCs.
create or replace function public.add_group_member(
  p_group_id uuid,
  p_username text
)
returns public.group_members
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  target uuid;
  result public.group_members;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_group_id is null then
    raise exception 'group_id is required';
  end if;
  if p_username is null or btrim(p_username) = '' then
    raise exception 'username is required';
  end if;
  if not exists (select 1 from public.groups g where g.id = p_group_id) then
    raise exception 'group not found';
  end if;
  if not public.is_group_owner(p_group_id) then
    raise exception 'group not found or not owned by caller';
  end if;

  select p.id
    into target
    from public.profiles p
   where lower(p.username) = lower(btrim(p_username));

  if target is null then
    raise exception 'user not found';
  end if;

  begin
    insert into public.group_members (group_id, user_id)
    values (p_group_id, target)
    returning * into result;
  exception
    when unique_violation then
      raise exception 'user already in group';
  end;

  return result;
end;
$$;

create or replace function public.remove_group_member(
  p_group_id uuid,
  p_username text
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  target uuid;
  deleted integer;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_group_id is null then
    raise exception 'group_id is required';
  end if;
  if p_username is null or btrim(p_username) = '' then
    raise exception 'username is required';
  end if;
  if not exists (select 1 from public.groups g where g.id = p_group_id) then
    raise exception 'group not found';
  end if;
  if not public.is_group_owner(p_group_id) then
    raise exception 'group not found or not owned by caller';
  end if;

  select p.id
    into target
    from public.profiles p
   where lower(p.username) = lower(btrim(p_username));

  if target is null then
    raise exception 'user not found';
  end if;
  if target = uid then
    raise exception 'group owner cannot be removed';
  end if;

  delete from public.group_members
   where group_id = p_group_id
     and user_id = target;
  get diagnostics deleted = row_count;
  if deleted = 0 then
    raise exception 'user is not a group member';
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Display name, posting, tags
-- ---------------------------------------------------------------------------

create or replace function public.set_display_name(p_display_name text)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  cleaned text;
  result public.profiles;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  cleaned := public.normalize_display_name(p_display_name);

  update public.profiles
     set display_name = cleaned
   where id = uid
   returning * into result;

  if result.id is null then
    raise exception 'profile not found or not owned by caller';
  end if;
  return result;
end;
$$;

create or replace function public.require_display_name()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not public.has_display_name(auth.uid()) then
    raise exception 'display name is required';
  end if;
end;
$$;

create or replace function public.resolve_predefined_tags(
  p_topic text,
  p_formats text[]
)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  topic_slug text := lower(btrim(coalesce(p_topic, '')));
  format_slug text;
  seen text[] := '{}';
  cleaned text[] := '{}';
  ids uuid[] := '{}';
  tag_id uuid;
begin
  if topic_slug = '' then
    raise exception 'topic is required';
  end if;

  select t.id into tag_id
    from public.tags t
   where t.slug = topic_slug
     and t.kind = 'topic';
  if tag_id is null then
    raise exception 'topic is invalid';
  end if;
  ids := ids || tag_id;

  if p_formats is not null then
    foreach format_slug in array p_formats loop
      format_slug := lower(btrim(coalesce(format_slug, '')));
      if format_slug = '' then
        continue;
      end if;
      if format_slug = any (seen) then
        continue;
      end if;
      seen := seen || format_slug;
      cleaned := cleaned || format_slug;
    end loop;
  end if;

  if coalesce(array_length(cleaned, 1), 0) > 2 then
    raise exception 'a link can have at most 2 formats';
  end if;

  foreach format_slug in array cleaned loop
    select t.id into tag_id
      from public.tags t
     where t.slug = format_slug
       and t.kind = 'format';
    if tag_id is null then
      raise exception 'format is invalid';
    end if;
    ids := ids || tag_id;
  end loop;

  return ids;
end;
$$;

create or replace function public.attach_predefined_tags(
  p_link_id uuid,
  p_tag_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  tag_id uuid;
begin
  delete from public.link_tags where link_id = p_link_id;
  if p_tag_ids is null then
    return;
  end if;
  foreach tag_id in array p_tag_ids loop
    insert into public.link_tags (link_id, tag_id)
    values (p_link_id, tag_id)
    on conflict do nothing;
  end loop;
end;
$$;

create or replace function public.post_link(
  p_url text,
  p_title text,
  p_description text default '',
  p_topic text default null,
  p_formats text[] default '{}',
  p_public boolean default true,
  p_group_ids uuid[] default '{}'
)
returns public.links
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  want_public boolean := coalesce(p_public, true);
  normalized text;
  tag_ids uuid[];
  gid uuid;
  seen uuid[] := '{}';
  group_ids uuid[] := '{}';
  result public.links;
  existing public.links;
  copied public.links;
  window_start timestamptz := now() - interval '15 minutes';
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  perform public.require_display_name();
  if p_title is null or btrim(p_title) = '' then
    raise exception 'title is required';
  end if;

  normalized := public.normalize_http_url(p_url);
  tag_ids := public.resolve_predefined_tags(p_topic, p_formats);

  if p_group_ids is not null then
    foreach gid in array p_group_ids loop
      if gid is null then
        raise exception 'group_id is required';
      end if;
      if gid = any (seen) then
        continue;
      end if;
      if not public.is_group_member(gid) then
        raise exception 'group not found';
      end if;
      seen := seen || gid;
      group_ids := group_ids || gid;
    end loop;
  end if;

  if coalesce(array_length(group_ids, 1), 0) > 10 then
    raise exception 'a link can be shared to at most 10 groups';
  end if;
  if not want_public and coalesce(array_length(group_ids, 1), 0) = 0 then
    raise exception 'at least one group is required';
  end if;

  perform pg_advisory_xact_lock(hashtext(uid::text), hashtext(normalized));

  if want_public then
    select *
      into existing
      from public.links
     where owner = uid
       and group_id is null
       and url = normalized
       and created_at >= window_start
     order by created_at desc, id desc
     limit 1;

    if existing.id is not null then
      result := existing;
    else
      insert into public.links (owner, url, title, description)
      values (uid, normalized, btrim(p_title), coalesce(p_description, ''))
      returning * into result;
      perform public.attach_predefined_tags(result.id, tag_ids);
    end if;
  end if;

  foreach gid in array group_ids loop
    select *
      into copied
      from public.links
     where owner = uid
       and group_id = gid
       and url = normalized
       and created_at >= window_start
     order by created_at desc, id desc
     limit 1;

    if copied.id is null then
      insert into public.links (owner, url, title, description, group_id)
      values (
        uid,
        normalized,
        btrim(p_title),
        coalesce(p_description, ''),
        gid
      )
      returning * into copied;
      perform public.attach_predefined_tags(copied.id, tag_ids);
    end if;

    if not want_public and result.id is null then
      result := copied;
    end if;
  end loop;

  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------

create or replace function public.report_comment(
  p_comment_id uuid,
  p_reason text
)
returns public.comment_reports
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result public.comment_reports;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_comment_id is null then
    raise exception 'comment_id is required';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'reason is required';
  end if;
  if not public.can_read_comment(p_comment_id) then
    raise exception 'comment not found';
  end if;
  if exists (
    select 1
      from public.comment_reports
     where user_id = uid
       and comment_id = p_comment_id
  ) then
    raise exception 'comment already reported';
  end if;

  perform public.enforce_rate_limit('report');

  begin
    insert into public.comment_reports (user_id, comment_id, reason)
    values (uid, p_comment_id, btrim(p_reason))
    returning * into result;
  exception
    when unique_violation then
      raise exception 'comment already reported';
  end;

  insert into public.rate_limit_events (user_id, action)
  values (uid, 'report');

  return result;
end;
$$;

-- Keep the old report_link signature. Hidden or unreadable links look missing.
create or replace function public.report_link(p_link_id uuid, p_reason text)
returns public.reports
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result public.reports;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_link_id is null then
    raise exception 'link_id is required';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'reason is required';
  end if;
  if not exists (
    select 1 from public.links where id = p_link_id and hidden_at is null
  ) then
    raise exception 'link not found';
  end if;
  if exists (
    select 1
      from public.reports
     where user_id = uid
       and link_id = p_link_id
  ) then
    raise exception 'link already reported';
  end if;

  begin
    insert into public.reports (user_id, link_id, reason)
    values (uid, p_link_id, btrim(p_reason))
    returning * into result;
  exception
    when unique_violation then
      raise exception 'link already reported';
  end;

  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Seen and bookmarks
-- ---------------------------------------------------------------------------

create or replace function public.mark_link_seen(p_link_id uuid)
returns public.link_seen
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result public.link_seen;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_link_id is null or not public.can_read_link(p_link_id) then
    raise exception 'link not found';
  end if;

  insert into public.link_seen (user_id, link_id)
  values (uid, p_link_id)
  on conflict (user_id, link_id)
  do update set seen_at = public.link_seen.seen_at
  returning * into result;

  return result;
end;
$$;

create or replace function public.set_link_bookmark(
  p_link_id uuid,
  p_bookmarked boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_link_id is null then
    raise exception 'link_id is required';
  end if;

  if coalesce(p_bookmarked, false) then
    if not public.can_read_link(p_link_id) then
      raise exception 'link not found';
    end if;
    insert into public.link_bookmarks (user_id, link_id)
    values (uid, p_link_id)
    on conflict do nothing;
    return true;
  end if;

  delete from public.link_bookmarks
   where user_id = uid
     and link_id = p_link_id;
  return false;
end;
$$;

create or replace function public.list_own_bookmarks(
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id uuid,
  owner uuid,
  url text,
  title text,
  description text,
  score integer,
  created_at timestamptz,
  tags text[],
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  page_limit integer := coalesce(p_limit, 20);
  page_offset integer := coalesce(p_offset, 0);
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if page_limit < 1 or page_limit > 50 then
    raise exception 'limit must be between 1 and 50';
  end if;
  if page_offset < 0 then
    raise exception 'offset must be 0 or greater';
  end if;

  return query
  with filtered as (
    select
      l.id,
      l.owner,
      l.url,
      l.title,
      l.description,
      l.score,
      l.created_at,
      b.created_at as bookmarked_at,
      coalesce(
        (
          select array_agg(t.name order by t.name)
          from public.link_tags lt
          join public.tags t on t.id = lt.tag_id
          where lt.link_id = l.id
        ),
        '{}'
      ) as tags
    from public.link_bookmarks b
    join public.links l on l.id = b.link_id
    where b.user_id = uid
      and l.hidden_at is null
      and (
        l.group_id is null
        or public.is_group_member(l.group_id)
      )
  )
  select
    f.id,
    f.owner,
    f.url,
    f.title,
    f.description,
    f.score,
    f.created_at,
    f.tags,
    count(*) over () as total_count
  from filtered f
  order by f.bookmarked_at desc, f.id desc
  limit page_limit
  offset page_offset;
end;
$$;

create or replace function public.list_own_seen_ids(p_link_ids uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(s.link_id), '{}')
    from public.link_seen s
   where s.user_id = (select auth.uid())
     and p_link_ids is not null
     and s.link_id = any (p_link_ids);
$$;

create or replace function public.list_own_bookmark_ids(p_link_ids uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(b.link_id), '{}')
    from public.link_bookmarks b
   where b.user_id = (select auth.uid())
     and p_link_ids is not null
     and b.link_id = any (p_link_ids);
$$;

-- ---------------------------------------------------------------------------
-- Admin RPCs
-- ---------------------------------------------------------------------------

create or replace function public.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_admin() then
    raise exception 'admin required';
  end if;
end;
$$;

drop function if exists public.list_open_reports();

create function public.list_open_reports()
returns table (
  report_id uuid,
  kind text,
  target_id uuid,
  link_id uuid,
  reason text,
  created_at timestamptz,
  reporter_username text,
  reporter_display_name text,
  author_username text,
  author_display_name text,
  target_preview text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_admin();

  return query
  select
    r.id,
    'link'::text,
    r.link_id,
    r.link_id,
    r.reason,
    r.created_at,
    reporter.username,
    coalesce(reporter.display_name, ''),
    author.username,
    coalesce(author.display_name, ''),
    l.title
  from public.reports r
  join public.profiles reporter on reporter.id = r.user_id
  join public.links l on l.id = r.link_id
  join public.profiles author on author.id = l.owner
  where r.status = 'open'
  union all
  select
    cr.id,
    'comment'::text,
    cr.comment_id,
    c.link_id,
    cr.reason,
    cr.created_at,
    reporter.username,
    coalesce(reporter.display_name, ''),
    author.username,
    coalesce(author.display_name, ''),
    left(c.body, 200)
  from public.comment_reports cr
  join public.profiles reporter on reporter.id = cr.user_id
  join public.comments c on c.id = cr.comment_id
  join public.profiles author on author.id = c.user_id
  where cr.status = 'open'
  order by 6 desc, 1 desc;
end;
$$;

create or replace function public.admin_hide_link(p_link_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_admin();
  if p_link_id is null then
    raise exception 'link_id is required';
  end if;
  update public.links
     set hidden_at = coalesce(hidden_at, now())
   where id = p_link_id;
  if not found then
    raise exception 'link not found';
  end if;
  update public.reports
     set status = 'dismissed'
   where link_id = p_link_id
     and status = 'open';
  return true;
end;
$$;

create or replace function public.admin_delete_link(p_link_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_admin();
  if p_link_id is null then
    raise exception 'link_id is required';
  end if;
  delete from public.links where id = p_link_id;
  if not found then
    raise exception 'link not found';
  end if;
  return true;
end;
$$;

create or replace function public.admin_hide_comment(p_comment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_admin();
  if p_comment_id is null then
    raise exception 'comment_id is required';
  end if;
  update public.comments
     set hidden_at = coalesce(hidden_at, now())
   where id = p_comment_id;
  if not found then
    raise exception 'comment not found';
  end if;
  update public.comment_reports
     set status = 'dismissed'
   where comment_id = p_comment_id
     and status = 'open';
  return true;
end;
$$;

create or replace function public.admin_delete_comment(p_comment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_admin();
  if p_comment_id is null then
    raise exception 'comment_id is required';
  end if;
  delete from public.comments where id = p_comment_id;
  if not found then
    raise exception 'comment not found';
  end if;
  return true;
end;
$$;

create or replace function public.admin_dismiss_report(
  p_kind text,
  p_report_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  updated integer;
begin
  perform public.require_admin();
  if p_report_id is null then
    raise exception 'report_id is required';
  end if;
  if p_kind = 'link' then
    update public.reports
       set status = 'dismissed'
     where id = p_report_id
       and status = 'open';
  elsif p_kind = 'comment' then
    update public.comment_reports
       set status = 'dismissed'
     where id = p_report_id
       and status = 'open';
  else
    raise exception 'report kind is invalid';
  end if;
  get diagnostics updated = row_count;
  if updated = 0 then
    raise exception 'report not found';
  end if;
  return true;
end;
$$;

create or replace function public.current_user_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin();
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.is_admin() from public;
revoke all on function public.can_read_comment(uuid) from public, anon, authenticated;
revoke all on function public.has_display_name(uuid) from public, anon, authenticated;
revoke all on function public.normalize_display_name(text) from public, anon, authenticated;
revoke all on function public.require_display_name() from public, anon, authenticated;
revoke all on function public.resolve_predefined_tags(text, text[]) from public, anon, authenticated;
revoke all on function public.attach_predefined_tags(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.require_admin() from public, anon, authenticated;

grant execute on function public.is_admin() to anon, authenticated;

revoke all on function public.list_links(text, text, text, integer, integer, boolean) from public;
grant execute on function public.list_links(text, text, text, integer, integer, boolean) to anon, authenticated;

revoke all on function public.list_group_members(uuid) from public, anon;
grant execute on function public.list_group_members(uuid) to authenticated;

revoke all on function public.set_display_name(text) from public, anon;
grant execute on function public.set_display_name(text) to authenticated;

revoke all on function public.post_link(text, text, text, text, text[], boolean, uuid[]) from public, anon;
grant execute on function public.post_link(text, text, text, text, text[], boolean, uuid[]) to authenticated;

revoke all on function public.report_comment(uuid, text) from public, anon;
grant execute on function public.report_comment(uuid, text) to authenticated;

revoke all on function public.mark_link_seen(uuid) from public, anon;
grant execute on function public.mark_link_seen(uuid) to authenticated;

revoke all on function public.set_link_bookmark(uuid, boolean) from public, anon;
grant execute on function public.set_link_bookmark(uuid, boolean) to authenticated;

revoke all on function public.list_own_bookmarks(integer, integer) from public, anon;
grant execute on function public.list_own_bookmarks(integer, integer) to authenticated;

revoke all on function public.list_own_seen_ids(uuid[]) from public, anon;
grant execute on function public.list_own_seen_ids(uuid[]) to authenticated;

revoke all on function public.list_own_bookmark_ids(uuid[]) from public, anon;
grant execute on function public.list_own_bookmark_ids(uuid[]) to authenticated;

revoke all on function public.list_open_reports() from public, anon;
grant execute on function public.list_open_reports() to authenticated;

revoke all on function public.admin_hide_link(uuid) from public, anon;
grant execute on function public.admin_hide_link(uuid) to authenticated;

revoke all on function public.admin_delete_link(uuid) from public, anon;
grant execute on function public.admin_delete_link(uuid) to authenticated;

revoke all on function public.admin_hide_comment(uuid) from public, anon;
grant execute on function public.admin_hide_comment(uuid) to authenticated;

revoke all on function public.admin_delete_comment(uuid) from public, anon;
grant execute on function public.admin_delete_comment(uuid) to authenticated;

revoke all on function public.admin_dismiss_report(text, uuid) from public, anon;
grant execute on function public.admin_dismiss_report(text, uuid) to authenticated;

revoke all on function public.current_user_is_admin() from public, anon;
grant execute on function public.current_user_is_admin() to authenticated;

revoke all on function public.report_link(uuid, text) from public, anon;
grant execute on function public.report_link(uuid, text) to authenticated;

revoke all on function public.list_group_links(uuid, integer, integer) from public, anon;
grant execute on function public.list_group_links(uuid, integer, integer) to authenticated;

revoke all on function public.add_group_member(uuid, text) from public, anon;
grant execute on function public.add_group_member(uuid, text) to authenticated;
revoke all on function public.remove_group_member(uuid, text) from public, anon;
grant execute on function public.remove_group_member(uuid, text) to authenticated;

-- Helper used by invoker list_links. Keep the previous grants.
grant execute on function public.escape_like_pattern(text) to anon, authenticated;
grant execute on function public.link_trending_score(integer, timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.normalize_http_url(text) to authenticated;
