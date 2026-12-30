-- Open Graph preview columns and an owner-only setter.
-- Leaves earlier migrations unchanged.
--
-- Backward compatible with the app currently on main:
-- * New columns are nullable, so existing rows and inserts keep working.
-- * post_link, list_links, list_group_links, list_own_bookmarks, and the
--   other current RPCs keep their signatures and return types.
-- * Direct table SELECT still uses the existing links RLS policy, which
--   already hides group copies from non-members and anon.
-- * Clients still cannot UPDATE preview columns; only set_link_preview can.
-- Apply this file before deploying the matching frontend.

alter table public.links
  add column if not exists preview_title text,
  add column if not exists preview_description text,
  add column if not exists preview_image_url text,
  add column if not exists preview_site_name text,
  add column if not exists preview_fetched_at timestamptz;

alter table public.links
  drop constraint if exists links_preview_title_len,
  drop constraint if exists links_preview_description_len,
  drop constraint if exists links_preview_image_url_len,
  drop constraint if exists links_preview_site_name_len,
  drop constraint if exists links_preview_image_url_http;

alter table public.links
  add constraint links_preview_title_len
    check (preview_title is null or char_length(preview_title) <= 200),
  add constraint links_preview_description_len
    check (preview_description is null or char_length(preview_description) <= 500),
  add constraint links_preview_image_url_len
    check (preview_image_url is null or char_length(preview_image_url) <= 2048),
  add constraint links_preview_site_name_len
    check (preview_site_name is null or char_length(preview_site_name) <= 80),
  add constraint links_preview_image_url_http
    check (
      preview_image_url is null
      or preview_image_url ~ '^https?://[^[:space:][:cntrl:]]+$'
    );

create or replace function public.sanitize_preview_text(p_value text, p_max integer)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  cleaned text;
begin
  if p_value is null then
    return null;
  end if;
  cleaned := regexp_replace(p_value, '<[^>]*>', '', 'g');
  cleaned := regexp_replace(cleaned, '[[:cntrl:]]', '', 'g');
  cleaned := btrim(regexp_replace(cleaned, '\s+', ' ', 'g'));
  if cleaned = '' then
    return null;
  end if;
  if char_length(cleaned) > p_max then
    cleaned := left(cleaned, p_max);
  end if;
  return cleaned;
end;
$$;

create or replace function public.sanitize_preview_image_url(p_value text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  cleaned text;
begin
  if p_value is null then
    return null;
  end if;
  cleaned := btrim(p_value);
  if cleaned = '' then
    return null;
  end if;
  if char_length(cleaned) > 2048 then
    return null;
  end if;
  if cleaned ~ '[[:space:][:cntrl:]]' then
    return null;
  end if;
  if cleaned !~ '^https?://' then
    return null;
  end if;
  if not public.is_valid_http_url(cleaned) then
    return null;
  end if;
  return cleaned;
end;
$$;

-- Owner-only preview write. SECURITY DEFINER is required because clients
-- have no UPDATE grant on the preview columns. The function still checks
-- auth.uid() = owner and does not use a service role.
create or replace function public.set_link_preview(
  p_link_id uuid,
  p_title text default null,
  p_description text default null,
  p_image_url text default null,
  p_site_name text default null
)
returns public.links
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result public.links;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_link_id is null then
    raise exception 'link_id is required';
  end if;

  update public.links
     set preview_title = public.sanitize_preview_text(p_title, 200),
         preview_description = public.sanitize_preview_text(p_description, 500),
         preview_image_url = public.sanitize_preview_image_url(p_image_url),
         preview_site_name = public.sanitize_preview_text(p_site_name, 80),
         preview_fetched_at = now()
   where id = p_link_id
     and owner = uid
  returning * into result;

  if result.id is null then
    raise exception 'link not found';
  end if;
  return result;
end;
$$;

revoke all on function public.sanitize_preview_text(text, integer) from public, anon, authenticated;
revoke all on function public.sanitize_preview_image_url(text) from public, anon, authenticated;
revoke all on function public.set_link_preview(uuid, text, text, text, text) from public, anon;
grant execute on function public.set_link_preview(uuid, text, text, text, text) to authenticated;
