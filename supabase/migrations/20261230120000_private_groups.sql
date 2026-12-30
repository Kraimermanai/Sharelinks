-- Private groups. Leaves earlier migrations unchanged.
--
-- Existing public links keep group_id null and stay publicly readable.
-- create_link, list_links, and the other current RPCs keep their signatures
-- so the app on main continues to work after this migration is applied.
-- Group copies are separate link rows: votes, comments, and reports never
-- cross groups or the public feed. Membership is enforced with RLS.

alter table public.links
  add column group_id uuid;

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint groups_name_len check (char_length(name) between 1 and 80)
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

alter table public.links
  add constraint links_group_id_fkey
  foreign key (group_id) references public.groups (id) on delete cascade;

create index links_group_id_created_at_id_idx
  on public.links (group_id, created_at desc, id desc)
  where group_id is not null;
create index links_public_created_at_id_idx
  on public.links (created_at desc, id desc)
  where group_id is null;
create index group_members_user_id_idx on public.group_members (user_id);
create index groups_owner_idx on public.groups (owner);

create or replace function public.normalize_group()
returns trigger
language plpgsql
as $$
begin
  new.name := btrim(coalesce(new.name, ''));
  if new.name = '' then
    raise exception 'group name is required';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
  end if;
  if tg_op = 'UPDATE' then
    if new.owner is distinct from old.owner then
      raise exception 'group owner cannot be changed';
    end if;
    if new.created_at is distinct from old.created_at then
      raise exception 'created_at cannot be changed';
    end if;
  end if;
  return new;
end;
$$;

create trigger groups_normalize
before insert or update on public.groups
for each row execute function public.normalize_group();

-- Owner is always a member. Runs as definer so the membership row is
-- written even though clients cannot insert themselves as owner.
create or replace function public.add_group_owner_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.group_members (group_id, user_id)
  values (new.id, new.owner)
  on conflict do nothing;
  return new;
end;
$$;

create trigger groups_add_owner_member
after insert on public.groups
for each row execute function public.add_group_owner_member();

create or replace function public.protect_group_owner_membership()
returns trigger
language plpgsql
as $$
begin
  -- Allow the owner membership row to disappear when the group itself
  -- is being deleted. Direct removal of the owner is still rejected.
  if not exists (select 1 from public.groups where id = old.group_id) then
    return old;
  end if;
  if exists (
    select 1
      from public.groups
     where id = old.group_id
       and owner = old.user_id
  ) then
    raise exception 'group owner cannot be removed';
  end if;
  return old;
end;
$$;

create trigger group_members_protect_owner
before delete on public.group_members
for each row execute function public.protect_group_owner_membership();

create or replace function public.protect_link_group_id()
returns trigger
language plpgsql
as $$
begin
  if new.group_id is distinct from old.group_id then
    raise exception 'group_id cannot be changed';
  end if;
  return new;
end;
$$;

create trigger links_protect_group_id
before update on public.links
for each row execute function public.protect_link_group_id();

-- Membership lookup bypasses RLS to avoid recursive policies.
create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_group_id is not null
     and (select auth.uid()) is not null
     and exists (
       select 1
         from public.group_members gm
        where gm.group_id = p_group_id
          and gm.user_id = (select auth.uid())
     );
$$;

create or replace function public.is_group_owner(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_group_id is not null
     and (select auth.uid()) is not null
     and exists (
       select 1
         from public.groups g
        where g.id = p_group_id
          and g.owner = (select auth.uid())
     );
$$;

-- Visible when the link is public or the caller is a current member.
-- Used by SECURITY DEFINER vote writes, which bypass RLS.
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
       and (
         l.group_id is null
         or public.is_group_member(l.group_id)
       )
  );
$$;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;

drop policy if exists links_public_read on public.links;
create policy links_visible_read on public.links
  for select using (
    group_id is null
    or public.is_group_member(group_id)
  );

drop policy if exists links_insert_own on public.links;
create policy links_insert_own on public.links
  for insert to authenticated
  with check (
    owner = (select auth.uid())
    and (
      group_id is null
      or public.is_group_member(group_id)
    )
  );

drop policy if exists votes_public_read on public.votes;
create policy votes_visible_read on public.votes
  for select using (
    exists (
      select 1 from public.links
      where links.id = votes.link_id
    )
  );

drop policy if exists votes_insert_own on public.votes;
create policy votes_insert_own on public.votes
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = link_id
    )
  );

drop policy if exists votes_update_own on public.votes;
create policy votes_update_own on public.votes
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = link_id
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = link_id
    )
  );

drop policy if exists votes_delete_own on public.votes;
create policy votes_delete_own on public.votes
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = link_id
    )
  );

drop policy if exists link_tags_public_read on public.link_tags;
create policy link_tags_visible_read on public.link_tags
  for select using (
    exists (
      select 1 from public.links
      where links.id = link_tags.link_id
    )
  );

drop policy if exists comments_public_read on public.comments;
create policy comments_visible_read on public.comments
  for select using (
    exists (
      select 1 from public.links
      where links.id = comments.link_id
    )
  );

drop policy if exists comments_insert_own on public.comments;
create policy comments_insert_own on public.comments
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = link_id
    )
  );

drop policy if exists comments_delete_own on public.comments;
create policy comments_delete_own on public.comments
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = comments.link_id
    )
  );

drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.links
      where links.id = link_id
    )
  );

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

-- Owner can read the row during INSERT ... RETURNING, before the
-- membership trigger is visible to the SELECT policy.
create policy groups_member_read on public.groups
  for select to authenticated
  using (
    owner = (select auth.uid())
    or public.is_group_member(id)
  );

create policy groups_insert_own on public.groups
  for insert to authenticated
  with check (owner = (select auth.uid()));

create policy groups_update_owner on public.groups
  for update to authenticated
  using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()));

create policy groups_delete_owner on public.groups
  for delete to authenticated
  using (owner = (select auth.uid()));

create policy group_members_member_read on public.group_members
  for select to authenticated
  using (public.is_group_member(group_id));

create policy group_members_insert_owner on public.group_members
  for insert to authenticated
  with check (public.is_group_owner(group_id));

create policy group_members_delete_owner on public.group_members
  for delete to authenticated
  using (
    public.is_group_owner(group_id)
    and user_id is distinct from (select auth.uid())
  );

revoke all on public.groups from anon, authenticated;
revoke all on public.group_members from anon, authenticated;

grant select on public.groups to authenticated;
grant insert (name, owner) on public.groups to authenticated;
grant update (name) on public.groups to authenticated;
grant delete on public.groups to authenticated;

grant select on public.group_members to authenticated;
grant insert (group_id, user_id) on public.group_members to authenticated;
grant delete on public.group_members to authenticated;

grant insert (group_id) on public.links to authenticated;

-- Public feed never returns group copies, even for members.
create or replace function public.list_links(
  p_sort text default 'latest',
  p_tag text default null,
  p_search text default null,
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
  sort_key text := lower(coalesce(nullif(btrim(p_sort), ''), 'latest'));
  tag_filter text := nullif(lower(btrim(coalesce(p_tag, ''))), '');
  search_raw text := nullif(btrim(coalesce(p_search, '')), '');
  search_pattern text;
  page_limit integer := coalesce(p_limit, 20);
  page_offset integer := coalesce(p_offset, 0);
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

create or replace function public.set_own_vote(p_link_id uuid, p_value smallint)
returns public.votes
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result public.votes;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_link_id is null then
    raise exception 'link_id is required';
  end if;
  if not public.can_read_link(p_link_id) then
    raise exception 'link not found';
  end if;

  if p_value is null or p_value = 0 then
    delete from public.votes
     where user_id = uid
       and link_id = p_link_id
     returning * into result;
    return result;
  end if;

  if p_value not in (1, -1) then
    raise exception 'vote value must be 1, -1, or 0';
  end if;

  insert into public.votes (user_id, link_id, value)
  values (uid, p_link_id, p_value)
  on conflict (user_id, link_id)
  do update set value = excluded.value
  returning * into result;

  return result;
end;
$$;

create or replace function public.create_group(p_name text)
returns public.groups
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result public.groups;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_name is null or btrim(p_name) = '' then
    raise exception 'group name is required';
  end if;

  insert into public.groups (name, owner)
  values (btrim(p_name), uid)
  returning * into result;

  return result;
end;
$$;

create or replace function public.delete_own_group(p_group_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  deleted integer;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_group_id is null then
    raise exception 'group_id is required';
  end if;

  delete from public.groups
   where id = p_group_id
     and owner = uid;
  get diagnostics deleted = row_count;
  if deleted = 0 then
    raise exception 'group not found or not owned by caller';
  end if;
  return true;
end;
$$;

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

create or replace function public.list_group_members(p_group_id uuid)
returns table (
  user_id uuid,
  username text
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
  select gm.user_id, p.username
    from public.group_members gm
    join public.profiles p on p.id = gm.user_id
   where gm.group_id = p_group_id
   order by lower(p.username), p.username;
end;
$$;

create or replace function public.attach_link_tags(
  p_link_id uuid,
  p_tags text[]
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  tag_name text;
  tag_id uuid;
  cleaned text[] := '{}';
  seen text[] := '{}';
begin
  if p_tags is not null then
    foreach tag_name in array p_tags loop
      tag_name := lower(btrim(coalesce(tag_name, '')));
      if tag_name = '' then
        raise exception 'tag name is required';
      end if;
      if tag_name = any (seen) then
        continue;
      end if;
      seen := seen || tag_name;
      cleaned := cleaned || tag_name;
    end loop;
  end if;

  if coalesce(array_length(cleaned, 1), 0) > 10 then
    raise exception 'a link can have at most 10 tags';
  end if;

  foreach tag_name in array cleaned loop
    insert into public.tags (name)
    values (tag_name)
    on conflict (name) do nothing;

    select id into tag_id from public.tags where name = tag_name;
    if tag_id is null then
      raise exception 'could not create tag';
    end if;

    insert into public.link_tags (link_id, tag_id)
    values (p_link_id, tag_id);
  end loop;
end;
$$;

create or replace function public.create_group_link(
  p_group_id uuid,
  p_url text,
  p_title text,
  p_description text default '',
  p_tags text[] default '{}'
)
returns public.links
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result public.links;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_group_id is null then
    raise exception 'group_id is required';
  end if;
  if not public.is_group_member(p_group_id) then
    raise exception 'group not found';
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'title is required';
  end if;

  insert into public.links (owner, url, title, description, group_id)
  values (
    uid,
    p_url,
    btrim(p_title),
    coalesce(p_description, ''),
    p_group_id
  )
  returning * into result;

  perform public.attach_link_tags(result.id, p_tags);
  return result;
end;
$$;

create or replace function public.share_link_to_groups(
  p_link_id uuid,
  p_group_ids uuid[]
)
returns setof public.links
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  source public.links;
  source_tags text[];
  gid uuid;
  seen uuid[] := '{}';
  copied public.links;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_link_id is null then
    raise exception 'link_id is required';
  end if;
  if p_group_ids is null or coalesce(array_length(p_group_ids, 1), 0) = 0 then
    raise exception 'at least one group is required';
  end if;
  if coalesce(array_length(p_group_ids, 1), 0) > 10 then
    raise exception 'a link can be shared to at most 10 groups';
  end if;

  select * into source from public.links where id = p_link_id;
  if source.id is null then
    raise exception 'link not found';
  end if;

  select coalesce(array_agg(t.name order by t.name), '{}')
    into source_tags
    from public.link_tags lt
    join public.tags t on t.id = lt.tag_id
   where lt.link_id = source.id;

  foreach gid in array p_group_ids loop
    if gid is null then
      raise exception 'group_id is required';
    end if;
    if gid = any (seen) then
      continue;
    end if;
    seen := seen || gid;
    copied := public.create_group_link(
      gid,
      source.url,
      source.title,
      source.description,
      source_tags
    );
    return next copied;
  end loop;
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

revoke all on function public.normalize_group() from public, anon, authenticated;
revoke all on function public.add_group_owner_member() from public, anon, authenticated;
revoke all on function public.protect_group_owner_membership() from public, anon, authenticated;
revoke all on function public.protect_link_group_id() from public, anon, authenticated;
revoke all on function public.is_group_member(uuid) from public;
revoke all on function public.is_group_owner(uuid) from public;
revoke all on function public.can_read_link(uuid) from public, anon, authenticated;
revoke all on function public.attach_link_tags(uuid, text[]) from public, anon, authenticated;

grant execute on function public.is_group_member(uuid) to anon, authenticated;
grant execute on function public.is_group_owner(uuid) to authenticated;
grant execute on function public.attach_link_tags(uuid, text[]) to authenticated;

revoke all on function public.create_group(text) from public, anon;
revoke all on function public.delete_own_group(uuid) from public, anon;
revoke all on function public.add_group_member(uuid, text) from public, anon;
revoke all on function public.remove_group_member(uuid, text) from public, anon;
revoke all on function public.list_group_members(uuid) from public, anon;
revoke all on function public.create_group_link(uuid, text, text, text, text[]) from public, anon;
revoke all on function public.share_link_to_groups(uuid, uuid[]) from public, anon;
revoke all on function public.list_group_links(uuid, integer, integer) from public, anon;

grant execute on function public.create_group(text) to authenticated;
grant execute on function public.delete_own_group(uuid) to authenticated;
grant execute on function public.add_group_member(uuid, text) to authenticated;
grant execute on function public.remove_group_member(uuid, text) to authenticated;
grant execute on function public.list_group_members(uuid) to authenticated;
grant execute on function public.create_group_link(uuid, text, text, text, text[]) to authenticated;
grant execute on function public.share_link_to_groups(uuid, uuid[]) to authenticated;
grant execute on function public.list_group_links(uuid, integer, integer) to authenticated;

revoke all on function public.set_own_vote(uuid, smallint) from public, anon;
grant execute on function public.set_own_vote(uuid, smallint) to authenticated;
revoke all on function public.list_links(text, text, text, integer, integer) from public;
grant execute on function public.list_links(text, text, text, integer, integer) to anon, authenticated;
