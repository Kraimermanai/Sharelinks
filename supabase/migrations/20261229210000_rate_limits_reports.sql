-- Per-user rate limits, one report per user per link, and locked counters.
-- Leaves earlier migrations unchanged.
--
-- Limits are counted from rate_limit_events, not from the live rows, so
-- deleting a link or report does not restore quota. Direct table writes
-- hit the same triggers as the RPCs. Counters live in a table with no
-- grants for anon or authenticated.

create table public.rate_limit_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now(),
  constraint rate_limit_events_action_check
    check (action in ('link', 'tag', 'report'))
);

create index rate_limit_events_user_action_created_idx
  on public.rate_limit_events (user_id, action, created_at desc);

alter table public.rate_limit_events enable row level security;

revoke all on table public.rate_limit_events from public, anon, authenticated;
revoke all on sequence public.rate_limit_events_id_seq from public, anon, authenticated;

-- Rolling 24-hour caps. One link may carry 10 tags, so the tag cap covers
-- a full day of new links that each introduce a fresh set of tags.
create or replace function public.rate_limit_max(p_action text)
returns integer
language sql
immutable
as $$
  select case p_action
    when 'link' then 10
    when 'tag' then 100
    when 'report' then 20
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
    else
      raise exception 'rate limit exceeded for reports';
    end if;
  end if;
end;
$$;

create or replace function public.record_rate_limit_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  action_name text := tg_argv[0];
begin
  if uid is null then
    return null;
  end if;

  insert into public.rate_limit_events (user_id, action)
  values (uid, action_name);
  return null;
end;
$$;

create or replace function public.links_enforce_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.enforce_rate_limit('link');
  return new;
end;
$$;

create or replace function public.tags_enforce_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Reusing an existing tag must not consume quota. The normalize trigger
  -- runs first, so new.name is already lowercase.
  if auth.uid() is null then
    return new;
  end if;
  if exists (select 1 from public.tags where name = new.name) then
    return new;
  end if;
  perform public.enforce_rate_limit('tag');
  return new;
end;
$$;

create or replace function public.reports_enforce_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.enforce_rate_limit('report');
  return new;
end;
$$;

create trigger links_enforce_rate_limit
before insert on public.links
for each row execute function public.links_enforce_rate_limit();

create trigger links_record_rate_limit
after insert on public.links
for each row execute function public.record_rate_limit_event('link');

create trigger tags_enforce_rate_limit
before insert on public.tags
for each row execute function public.tags_enforce_rate_limit();

create trigger tags_record_rate_limit
after insert on public.tags
for each row execute function public.record_rate_limit_event('tag');

create trigger reports_enforce_rate_limit
before insert on public.reports
for each row execute function public.reports_enforce_rate_limit();

create trigger reports_record_rate_limit
after insert on public.reports
for each row execute function public.record_rate_limit_event('report');

create unique index reports_one_per_user_per_link
  on public.reports (user_id, link_id);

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
  if not exists (select 1 from public.links where id = p_link_id) then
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

revoke all on function public.rate_limit_max(text) from public, anon, authenticated;
revoke all on function public.enforce_rate_limit(text) from public, anon, authenticated;
revoke all on function public.record_rate_limit_event() from public, anon, authenticated;
revoke all on function public.links_enforce_rate_limit() from public, anon, authenticated;
revoke all on function public.tags_enforce_rate_limit() from public, anon, authenticated;
revoke all on function public.reports_enforce_rate_limit() from public, anon, authenticated;

revoke all on function public.report_link(uuid, text) from public, anon;
grant execute on function public.report_link(uuid, text) to authenticated;
