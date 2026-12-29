-- Comments on links. Leaves earlier migrations unchanged.
--
-- Plain text, 1–2000 characters, no threads and no editing. Deleting a
-- link deletes its comments. Everyone can read. Signed-in users write
-- only as themselves; only the author can delete. The existing
-- rate_limit_events counters cap comments at 50 per user per rolling
-- 24 hours. Direct table inserts hit the same triggers as the RPC.
-- Deleting a comment does not restore quota.

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  link_id uuid not null references public.links (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  constraint comments_body_len check (char_length(body) between 1 and 2000)
);

create index comments_link_id_created_at_id_idx
  on public.comments (link_id, created_at, id);
create index comments_user_id_idx on public.comments (user_id);

-- Body is stored trimmed. created_at is system-owned.
create or replace function public.normalize_comment()
returns trigger
language plpgsql
as $$
begin
  if new.body is null or btrim(new.body) = '' then
    raise exception 'comment is required';
  end if;
  new.body := btrim(new.body);
  if tg_op = 'INSERT' then
    new.created_at := now();
  end if;
  return new;
end;
$$;

create trigger comments_normalize
before insert on public.comments
for each row execute function public.normalize_comment();

alter table public.comments enable row level security;

create policy comments_public_read on public.comments
  for select using (true);

create policy comments_insert_own on public.comments
  for insert to authenticated
  with check (user_id = auth.uid());

create policy comments_delete_own on public.comments
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.comments from anon, authenticated;
grant select on public.comments to anon, authenticated;
grant insert (user_id, link_id, body) on public.comments to authenticated;
grant delete on public.comments to authenticated;

-- Reuse the existing rolling counters. Adding 'comment' does not change
-- the caps or messages for links, tags, or reports.
alter table public.rate_limit_events
  drop constraint rate_limit_events_action_check;
alter table public.rate_limit_events
  add constraint rate_limit_events_action_check
  check (action in ('link', 'tag', 'report', 'comment'));

create or replace function public.rate_limit_max(p_action text)
returns integer
language sql
immutable
as $$
  select case p_action
    when 'link' then 10
    when 'tag' then 100
    when 'report' then 20
    when 'comment' then 50
    else null
  end;
$$;

create or replace function public.enforce_rate_limit(p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  used integer;
  max_allowed integer;
begin
  if uid is null then
    return;
  end if;

  max_allowed := public.rate_limit_max(p_action);
  if max_allowed is null then
    raise exception 'unknown rate limit action';
  end if;

  -- Serialize concurrent writes for this user and action so two requests
  -- cannot both observe remaining quota and both succeed.
  perform pg_advisory_xact_lock(hashtext(uid::text), hashtext(p_action));

  select count(*)::integer
    into used
    from public.rate_limit_events
   where user_id = uid
     and action = p_action
     and created_at > now() - interval '24 hours';

  if used >= max_allowed then
    if p_action = 'link' then
      raise exception 'rate limit exceeded for links';
    elsif p_action = 'tag' then
      raise exception 'rate limit exceeded for tags';
    elsif p_action = 'comment' then
      raise exception 'rate limit exceeded for comments';
    else
      raise exception 'rate limit exceeded for reports';
    end if;
  end if;
end;
$$;

create or replace function public.comments_enforce_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.enforce_rate_limit('comment');
  return new;
end;
$$;

create trigger comments_enforce_rate_limit
before insert on public.comments
for each row execute function public.comments_enforce_rate_limit();

create trigger comments_record_rate_limit
after insert on public.comments
for each row execute function public.record_rate_limit_event('comment');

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
  if not exists (select 1 from public.links where id = p_link_id) then
    raise exception 'link not found';
  end if;

  insert into public.comments (user_id, link_id, body)
  values (uid, p_link_id, btrim(p_body))
  returning * into result;

  return result;
end;
$$;

create or replace function public.delete_own_comment(p_comment_id uuid)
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
  if p_comment_id is null then
    raise exception 'comment_id is required';
  end if;

  delete from public.comments
   where id = p_comment_id
     and user_id = uid;
  get diagnostics deleted = row_count;
  if deleted = 0 then
    raise exception 'comment not found or not owned by caller';
  end if;
  return true;
end;
$$;

revoke all on function public.normalize_comment() from public, anon, authenticated;
revoke all on function public.comments_enforce_rate_limit() from public, anon, authenticated;
revoke all on function public.rate_limit_max(text) from public, anon, authenticated;
revoke all on function public.enforce_rate_limit(text) from public, anon, authenticated;

revoke all on function public.create_comment(uuid, text) from public, anon;
revoke all on function public.delete_own_comment(uuid) from public, anon;
grant execute on function public.create_comment(uuid, text) to authenticated;
grant execute on function public.delete_own_comment(uuid) to authenticated;
