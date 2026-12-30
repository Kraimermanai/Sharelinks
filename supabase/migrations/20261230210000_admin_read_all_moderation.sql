-- Admin read-all and moderation, membership-only writes, closed legacy
-- posting paths, and a seen/unseen toggle.
-- Leaves earlier migrations unchanged.
--
-- Backward compatible with the app currently on main:
-- * Current UI posts through post_link, marks seen with mark_link_seen,
--   and never calls create_link, create_group_link, or share_link_to_groups.
-- * mark_link_seen, set_own_vote, create_comment, post_link, and the admin
--   hide/delete RPCs keep their signatures.
-- * New columns are not required. Apply this file before deploying the
--   matching frontend.
--
-- Admins can read every link, comment, vote, group, and member list,
-- including hidden rows. Writes still require membership (or a public
-- link) and a visible row. Admins do not get a write bypass.

-- ---------------------------------------------------------------------------
-- Read helpers
-- ---------------------------------------------------------------------------

create or replace function public.can_write_link(p_link_id uuid)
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
         public.is_admin()
         or (
           l.hidden_at is null
           and (
             l.group_id is null
             or public.is_group_member(l.group_id)
           )
         )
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
       and (
         public.is_admin()
         or (
           c.hidden_at is null
           and public.can_write_link(c.link_id)
         )
       )
  );
$$;

-- ---------------------------------------------------------------------------
-- RLS: admins read everything; writes stay membership-based
-- ---------------------------------------------------------------------------

drop policy if exists links_visible_read on public.links;
create policy links_visible_read on public.links
  for select using (
    public.is_admin()
    or (
      hidden_at is null
      and (
        group_id is null
        or public.is_group_member(group_id)
      )
    )
  );

drop policy if exists comments_visible_read on public.comments;
create policy comments_visible_read on public.comments
  for select using (
    public.is_admin()
    or (
      hidden_at is null
      and exists (
        select 1 from public.links
        where links.id = comments.link_id
      )
    )
  );

drop policy if exists comments_insert_own on public.comments;
create policy comments_insert_own on public.comments
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.can_write_link(link_id)
  );

drop policy if exists comments_delete_own on public.comments;
create policy comments_delete_own on public.comments
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.can_write_link(link_id)
  );

drop policy if exists votes_insert_own on public.votes;
create policy votes_insert_own on public.votes
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.can_write_link(link_id)
  );

drop policy if exists votes_update_own on public.votes;
create policy votes_update_own on public.votes
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and public.can_write_link(link_id)
  )
  with check (
    user_id = (select auth.uid())
    and public.can_write_link(link_id)
  );

drop policy if exists votes_delete_own on public.votes;
create policy votes_delete_own on public.votes
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.can_write_link(link_id)
  );

drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.can_write_link(link_id)
  );

drop policy if exists groups_member_read on public.groups;
create policy groups_member_read on public.groups
  for select to authenticated
  using (
    owner = (select auth.uid())
    or public.is_group_member(id)
    or public.is_admin()
  );

drop policy if exists group_members_member_read on public.group_members;
create policy group_members_member_read on public.group_members
  for select to authenticated
  using (
    public.is_group_member(group_id)
    or public.is_admin()
  );

drop policy if exists link_seen_own on public.link_seen;
create policy link_seen_own on public.link_seen
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and public.can_write_link(link_id)
  );

drop policy if exists link_bookmarks_own on public.link_bookmarks;
create policy link_bookmarks_own on public.link_bookmarks
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and public.can_write_link(link_id)
  );

-- Free-text tags and owner tag edits are closed. Predefined tags are
-- attached only by post_link.
drop policy if exists tags_insert_authenticated on public.tags;
drop policy if exists link_tags_insert_owner on public.link_tags;
drop policy if exists link_tags_delete_owner on public.link_tags;
revoke insert on public.tags from authenticated;
revoke insert, delete on public.link_tags from authenticated;

-- ---------------------------------------------------------------------------
-- Writes use membership, not the admin read bypass
-- ---------------------------------------------------------------------------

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
  if not public.can_write_link(p_link_id) then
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

create or replace function public.create_comment(p_link_id uuid, p_body text)
returns public.comments
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result public.comments;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_link_id is null then
    raise exception 'link_id is required';
  end if;
  if p_body is null or btrim(p_body) = '' then
    raise exception 'comment is required';
  end if;
  if not public.can_write_link(p_link_id) then
    raise exception 'link not found';
  end if;

  insert into public.comments (user_id, link_id, body)
  values (uid, p_link_id, btrim(p_body))
  returning * into result;

  return result;
end;
$$;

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
  if not public.can_write_link(p_link_id) then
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
  if not exists (
    select 1
      from public.comments c
     where c.id = p_comment_id
       and c.hidden_at is null
       and public.can_write_link(c.link_id)
  ) then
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
  if p_link_id is null or not public.can_write_link(p_link_id) then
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

create or replace function public.set_link_seen(
  p_link_id uuid,
  p_seen boolean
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

  if coalesce(p_seen, false) then
    if not public.can_write_link(p_link_id) then
      raise exception 'link not found';
    end if;
    insert into public.link_seen (user_id, link_id)
    values (uid, p_link_id)
    on conflict (user_id, link_id)
    do update set seen_at = public.link_seen.seen_at;
    return true;
  end if;

  delete from public.link_seen
   where user_id = uid
     and link_id = p_link_id;
  return false;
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
    if not public.can_write_link(p_link_id) then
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

-- Group feeds stay member-only for regular users. Admins can list a group
-- they do not belong to, including hidden rows.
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
      and (
        l.hidden_at is null
        or public.is_admin()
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
  order by f.created_at desc, f.id desc
  limit page_limit
  offset page_offset;
end;
$$;

-- ---------------------------------------------------------------------------
-- Close legacy posting paths. Current main already uses post_link.
-- ---------------------------------------------------------------------------

create or replace function public.create_link(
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
begin
  raise exception 'create_link is closed; use post_link';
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
begin
  raise exception 'create_group_link is closed; use post_link';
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
begin
  raise exception 'share_link_to_groups is closed; use post_link';
end;
$$;

revoke all on function public.create_link(text, text, text, text[]) from public, anon, authenticated;
revoke all on function public.create_group_link(uuid, text, text, text, text[]) from public, anon, authenticated;
revoke all on function public.share_link_to_groups(uuid, uuid[]) from public, anon, authenticated;

revoke all on function public.can_write_link(uuid) from public;
grant execute on function public.can_write_link(uuid) to authenticated;

revoke all on function public.can_read_link(uuid) from public, anon, authenticated;

revoke all on function public.set_link_seen(uuid, boolean) from public, anon;
grant execute on function public.set_link_seen(uuid, boolean) to authenticated;

revoke all on function public.list_group_links(uuid, integer, integer) from public, anon;
grant execute on function public.list_group_links(uuid, integer, integer) to authenticated;

revoke all on function public.set_own_vote(uuid, smallint) from public, anon;
grant execute on function public.set_own_vote(uuid, smallint) to authenticated;

revoke all on function public.create_comment(uuid, text) from public, anon;
grant execute on function public.create_comment(uuid, text) to authenticated;

revoke all on function public.report_link(uuid, text) from public, anon;
grant execute on function public.report_link(uuid, text) to authenticated;

revoke all on function public.report_comment(uuid, text) from public, anon;
grant execute on function public.report_comment(uuid, text) to authenticated;

revoke all on function public.mark_link_seen(uuid) from public, anon;
grant execute on function public.mark_link_seen(uuid) to authenticated;

revoke all on function public.set_link_bookmark(uuid, boolean) from public, anon;
grant execute on function public.set_link_bookmark(uuid, boolean) to authenticated;
