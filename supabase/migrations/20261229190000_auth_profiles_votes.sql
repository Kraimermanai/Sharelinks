-- Auth profiles, vote RPC, tag letters, and a concurrent score fix.
-- Leaves 20261229153000_init.sql unchanged.

-- Usernames stay unique without regard to case. The original unique
-- constraint remains; this index closes the Alice/alice gap.
create unique index profiles_username_lower_key
  on public.profiles (lower(username));

-- Create a public profile when Auth inserts a user. The username is random
-- and never derived from the email address. Collisions retry so signup
-- itself still succeeds.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  candidate text;
  attempts integer := 0;
begin
  loop
    attempts := attempts + 1;
    if attempts = 1 then
      candidate := 'u' || substr(replace(new.id::text, '-', ''), 1, 12);
    else
      candidate := 'u' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    end if;
    begin
      insert into public.profiles (id, username)
      values (new.id, candidate);
      return new;
    exception
      when unique_violation then
        if exists (select 1 from public.profiles where id = new.id) then
          return new;
        end if;
        if attempts >= 8 then
          raise;
        end if;
    end;
  end loop;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Lock the link before summing votes so two concurrent +1 votes cannot
-- both write score = 1. FOR NO KEY UPDATE is required: vote inserts already
-- hold KEY SHARE on the link through the foreign key, and FOR UPDATE would
-- deadlock. The later trigger waits, then recomputes from committed votes.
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
  perform 1 from public.links where id = target for no key update;
  perform set_config('sharelinks.updating_score', 'on', true);
  update public.links
     set score = coalesce((select sum(value) from public.votes where link_id = target), 0)
   where id = target;
  perform set_config('sharelinks.updating_score', 'off', true);
  return null;
end;
$$;

-- Table upsert is denied because UPDATE is granted only on votes.value,
-- while PostgREST upsert also writes user_id and link_id. This RPC sets,
-- changes, or removes only the signed-in user's vote. Votes stay readable.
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

revoke all on function public.set_own_vote(uuid, smallint) from public, anon;
grant execute on function public.set_own_vote(uuid, smallint) to authenticated;

-- Keep tags lowercase; allow Swedish å, ä, and ö in addition to a-z0-9.
alter table public.tags drop constraint tags_name_format;
alter table public.tags
  add constraint tags_name_format
  check (name ~ '^[a-z0-9åäö]+(?:-[a-z0-9åäö]+)*$');
