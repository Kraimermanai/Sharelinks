-- Public profile fields and a case-insensitive username lookup.
-- Leaves earlier migrations unchanged.
--
-- The current app only reads and writes profiles.username (and inserts
-- id + username on signup). New columns have defaults, so that code keeps
-- working after this migration is applied. Email and Google profile data
-- stay in Auth and are not copied onto profiles.

alter table public.profiles
  add column display_name text not null default '',
  add column bio text not null default '',
  add column avatar text not null default 'fox';

alter table public.profiles
  add constraint profiles_display_name_len
    check (char_length(display_name) <= 50),
  add constraint profiles_bio_len
    check (char_length(bio) <= 280),
  add constraint profiles_avatar_allowed
    check (avatar in ('fox', 'owl', 'cat', 'bear', 'rabbit', 'panda'));

-- Trim profile text on write. Username keeps its existing format check.
create or replace function public.normalize_profile()
returns trigger
language plpgsql
as $$
begin
  new.username := btrim(new.username);
  new.display_name := btrim(coalesce(new.display_name, ''));
  new.bio := btrim(coalesce(new.bio, ''));
  new.avatar := btrim(coalesce(new.avatar, ''));
  return new;
end;
$$;

create trigger profiles_normalize
before insert or update on public.profiles
for each row execute function public.normalize_profile();

revoke all on function public.normalize_profile() from public, anon, authenticated;

-- Case-insensitive lookup. Usernames may contain '_', so LIKE/ILIKE is unsafe.
create or replace function public.get_profile_by_username(p_username text)
returns table (
  id uuid,
  username text,
  display_name text,
  bio text,
  avatar text
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    p.id,
    p.username,
    p.display_name,
    p.bio,
    p.avatar
  from public.profiles p
  where p_username is not null
    and btrim(p_username) <> ''
    and lower(p.username) = lower(btrim(p_username))
  limit 1;
$$;

revoke all on function public.get_profile_by_username(text) from public;
grant execute on function public.get_profile_by_username(text) to anon, authenticated;

-- Owners may change public profile fields. id stays unwritable.
grant update (display_name, bio, avatar) on public.profiles to authenticated;
