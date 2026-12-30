-- Members can leave a group, and owners can share hashed invite links.
-- Leaves earlier migrations unchanged.
--
-- Backward compatible with the app currently on main:
-- * New table, new RPCs, and an extra rate-limit action only.
-- * Existing RPC signatures, grants, and RLS policies stay the same.
-- * Current clients never call leave_group or the invite RPCs.
-- * Direct membership deletes remain owner-only.
-- Apply this file before deploying the matching frontend.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Invite storage: hash only, owner-readable metadata, no client writes
-- ---------------------------------------------------------------------------

create table public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint group_invites_token_hash_len check (char_length(token_hash) = 64),
  constraint group_invites_expiry_after_create check (expires_at > created_at)
);

create unique index group_invites_token_hash_key
  on public.group_invites (token_hash);
create index group_invites_group_id_created_at_idx
  on public.group_invites (group_id, created_at desc);

alter table public.group_invites enable row level security;

revoke all on public.group_invites from public, anon, authenticated;

-- Owners may read invite metadata. token_hash stays unreadable to clients.
grant select (
  id,
  group_id,
  created_by,
  created_at,
  expires_at,
  revoked_at
) on public.group_invites to authenticated;

create policy group_invites_owner_read on public.group_invites
  for select to authenticated
  using (public.is_group_owner(group_id));

-- ---------------------------------------------------------------------------
-- Rate limit: 20 invite accepts per user per rolling 24 hours
-- ---------------------------------------------------------------------------

alter table public.rate_limit_events
  drop constraint rate_limit_events_action_check;
alter table public.rate_limit_events
  add constraint rate_limit_events_action_check
  check (action in ('link', 'tag', 'report', 'comment', 'group_invite'));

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
    when 'group_invite' then 20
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
    elsif p_action = 'group_invite' then
      raise exception 'rate limit exceeded for group invites';
    else
      raise exception 'rate limit exceeded for reports';
    end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Token helpers. search_path includes extensions so Supabase pgcrypto resolves.
-- ---------------------------------------------------------------------------

create or replace function public.invite_random_bytes(p_len integer)
returns bytea
language plpgsql
volatile
set search_path = public, extensions
as $$
begin
  if p_len is null or p_len < 32 then
    raise exception 'invite token entropy is too small';
  end if;
  return gen_random_bytes(p_len);
end;
$$;

create or replace function public.invite_token_base64url(p_bytes bytea)
returns text
language sql
immutable
set search_path = public
as $$
  select rtrim(translate(encode(p_bytes, 'base64'), '+/', '-_'), '=');
$$;

create or replace function public.hash_invite_token(p_token text)
returns text
language sql
immutable
set search_path = public
as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- ---------------------------------------------------------------------------
-- leave_group: caller deletes only their own membership
-- ---------------------------------------------------------------------------

create or replace function public.leave_group(p_group_id uuid)
returns boolean
language plpgsql
security definer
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
  if public.is_group_owner(p_group_id) then
    raise exception 'group owner cannot leave';
  end if;
  if not public.is_group_member(p_group_id) then
    raise exception 'group not found';
  end if;

  delete from public.group_members
   where group_id = p_group_id
     and user_id = uid;
  get diagnostics deleted = row_count;
  if deleted = 0 then
    raise exception 'group not found';
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Owner invite RPCs
-- ---------------------------------------------------------------------------

create or replace function public.create_group_invite(
  p_group_id uuid,
  p_expires_in_days integer default 7
)
returns table (
  id uuid,
  token text,
  created_at timestamptz,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  days integer := coalesce(p_expires_in_days, 7);
  raw_token text;
  invite public.group_invites;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_group_id is null then
    raise exception 'group_id is required';
  end if;
  if days not in (1, 7, 30) then
    raise exception 'invite expiry must be 1, 7, or 30 days';
  end if;
  if not public.is_group_owner(p_group_id) then
    raise exception 'group not found or not owned by caller';
  end if;

  raw_token := public.invite_token_base64url(public.invite_random_bytes(32));

  insert into public.group_invites (
    group_id,
    created_by,
    token_hash,
    expires_at
  )
  values (
    p_group_id,
    uid,
    public.hash_invite_token(raw_token),
    now() + make_interval(days => days)
  )
  returning * into invite;

  id := invite.id;
  token := raw_token;
  created_at := invite.created_at;
  expires_at := invite.expires_at;
  return next;
end;
$$;

create or replace function public.list_group_invites(p_group_id uuid)
returns table (
  id uuid,
  created_at timestamptz,
  expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_group_id is null then
    raise exception 'group_id is required';
  end if;
  if not public.is_group_owner(p_group_id) then
    raise exception 'group not found or not owned by caller';
  end if;

  return query
  select i.id, i.created_at, i.expires_at
    from public.group_invites i
   where i.group_id = p_group_id
     and i.revoked_at is null
     and i.expires_at > now()
   order by i.created_at desc, i.id desc;
end;
$$;

create or replace function public.revoke_group_invite(p_invite_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  target public.group_invites;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_invite_id is null then
    raise exception 'invite_id is required';
  end if;

  select *
    into target
    from public.group_invites
   where id = p_invite_id;

  if target.id is null or not public.is_group_owner(target.group_id) then
    raise exception 'invite not found or not owned by caller';
  end if;

  update public.group_invites
     set revoked_at = coalesce(revoked_at, now())
   where id = p_invite_id;

  return true;
end;
$$;

-- Invalid, expired, and revoked tokens share one empty result so the
-- caller cannot tell those cases apart and learns nothing about a group.
-- Failed attempts still commit a rate-limit row, which a raised exception
-- would roll back.
create or replace function public.accept_group_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  cleaned text := btrim(coalesce(p_token, ''));
  invite public.group_invites;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  perform public.enforce_rate_limit('group_invite');
  insert into public.rate_limit_events (user_id, action)
  values (uid, 'group_invite');

  if cleaned = '' then
    return null;
  end if;

  select *
    into invite
    from public.group_invites
   where token_hash = public.hash_invite_token(cleaned);

  if invite.id is null
     or invite.revoked_at is not null
     or invite.expires_at <= now() then
    return null;
  end if;

  insert into public.group_members (group_id, user_id)
  values (invite.group_id, uid)
  on conflict do nothing;

  return invite.group_id;
end;
$$;

revoke all on function public.invite_random_bytes(integer) from public, anon, authenticated;
revoke all on function public.invite_token_base64url(bytea) from public, anon, authenticated;
revoke all on function public.hash_invite_token(text) from public, anon, authenticated;
revoke all on function public.rate_limit_max(text) from public, anon, authenticated;
revoke all on function public.enforce_rate_limit(text) from public, anon, authenticated;

revoke all on function public.leave_group(uuid) from public, anon;
revoke all on function public.create_group_invite(uuid, integer) from public, anon;
revoke all on function public.list_group_invites(uuid) from public, anon;
revoke all on function public.revoke_group_invite(uuid) from public, anon;
revoke all on function public.accept_group_invite(text) from public, anon;

grant execute on function public.leave_group(uuid) to authenticated;
grant execute on function public.create_group_invite(uuid, integer) to authenticated;
grant execute on function public.list_group_invites(uuid) to authenticated;
grant execute on function public.revoke_group_invite(uuid) to authenticated;
grant execute on function public.accept_group_invite(text) to authenticated;
