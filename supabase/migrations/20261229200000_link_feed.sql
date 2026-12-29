-- Link create/delete/list/report RPCs, URL normalization, and feed indexes.
-- Leaves earlier migrations unchanged.

create index if not exists links_created_at_id_idx
  on public.links (created_at desc, id desc);
create index if not exists links_score_created_at_id_idx
  on public.links (score desc, created_at desc, id desc);

-- RFC 3492 punycode for one hostname label. Input is already lowercased.
create or replace function public.punycode_encode(input text)
returns text
language plpgsql
immutable
as $$
declare
  chars integer[] := '{}';
  n integer := 128;
  delta integer := 0;
  bias integer := 72;
  h integer;
  b integer := 0;
  m integer;
  c integer;
  q integer;
  k integer;
  t integer;
  i integer;
  len integer;
  output text := '';
  digit integer;
  code integer;
begin
  if input is null then
    return null;
  end if;

  len := char_length(input);
  for i in 1..len loop
    chars := chars || ascii(substr(input, i, 1));
  end loop;

  for i in 1..len loop
    if chars[i] < 128 then
      output := output || chr(chars[i]);
      b := b + 1;
    end if;
  end loop;

  h := b;
  if b > 0 then
    output := output || '-';
  end if;

  while h < len loop
    m := null;
    for i in 1..len loop
      if chars[i] >= n and (m is null or chars[i] < m) then
        m := chars[i];
      end if;
    end loop;
    if m is null then
      raise exception 'punycode encode failed';
    end if;

    delta := delta + (m - n) * (h + 1);
    n := m;

    for i in 1..len loop
      c := chars[i];
      if c < n then
        delta := delta + 1;
      end if;
      if c = n then
        q := delta;
        k := 36;
        loop
          if k <= bias then
            t := 1;
          elsif k >= bias + 26 then
            t := 26;
          else
            t := k - bias;
          end if;
          exit when q < t;
          digit := t + ((q - t) % (36 - t));
          if digit < 26 then
            output := output || chr(digit + 97);
          else
            output := output || chr(digit - 26 + 48);
          end if;
          q := (q - t) / (36 - t);
          k := k + 36;
        end loop;
        if q < 26 then
          output := output || chr(q + 97);
        else
          output := output || chr(q - 26 + 48);
        end if;

        if h = b then
          delta := delta / 700;
        else
          delta := delta / 2;
        end if;
        delta := delta + (delta / (h + 1));
        code := 0;
        while delta > 455 loop
          delta := delta / 35;
          code := code + 36;
        end loop;
        bias := code + ((36 * delta) / (delta + 38));

        delta := 0;
        h := h + 1;
      end if;
    end loop;

    delta := delta + 1;
    n := n + 1;
  end loop;

  return output;
end;
$$;

create or replace function public.normalize_http_host(host text)
returns text
language plpgsql
immutable
as $$
declare
  labels text[];
  label text;
  normalized text[] := '{}';
  encoded text;
begin
  if host is null or host = '' then
    raise exception 'URL host is required';
  end if;

  host := lower(host);
  if host = 'localhost' or host ~ '^(\d{1,3}\.){3}\d{1,3}$' then
    return host;
  end if;

  labels := string_to_array(host, '.');
  if labels is null or array_length(labels, 1) is null then
    raise exception 'URL host is invalid';
  end if;

  foreach label in array labels loop
    if label is null or label = '' then
      raise exception 'URL host is invalid';
    end if;
    if label ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$' then
      encoded := label;
    elsif label ~ '^[a-z0-9-]+$' then
      raise exception 'URL host is invalid';
    else
      encoded := public.punycode_encode(label);
      if encoded is null or encoded = '' then
        raise exception 'URL host is invalid';
      end if;
      encoded := 'xn--' || encoded;
    end if;
    if char_length(encoded) > 63 then
      raise exception 'URL host is invalid';
    end if;
    normalized := normalized || encoded;
  end loop;

  return array_to_string(normalized, '.');
end;
$$;

-- Canonical http(s) URL: trimmed, lowercase scheme/host, IDN to punycode,
-- default ports removed, empty path becomes /. Fragments are dropped.
create or replace function public.normalize_http_url(candidate text)
returns text
language plpgsql
immutable
as $$
declare
  raw text;
  scheme text;
  rest text;
  authority text;
  remainder text;
  path text;
  query text;
  hostport text;
  host text;
  port text;
  slash integer;
  question integer;
  hash integer;
  cut integer;
begin
  if candidate is null then
    raise exception 'URL is required';
  end if;

  raw := btrim(candidate);
  if raw = '' or raw ~ '[[:space:][:cntrl:]]' then
    raise exception 'URL is invalid';
  end if;
  if raw !~* '^https?://' then
    raise exception 'URL must start with http:// or https://';
  end if;

  scheme := lower(split_part(raw, '://', 1));
  rest := substr(raw, char_length(scheme) + 4);
  if rest is null or rest = '' or rest ~ '^[/?:#]' then
    raise exception 'URL is invalid';
  end if;

  slash := nullif(position('/' in rest), 0);
  question := nullif(position('?' in rest), 0);
  hash := nullif(position('#' in rest), 0);
  cut := least(
    coalesce(slash, 2147483647),
    coalesce(question, 2147483647),
    coalesce(hash, 2147483647)
  );
  if cut = 2147483647 then
    authority := rest;
    remainder := '';
  else
    authority := substr(rest, 1, cut - 1);
    remainder := substr(rest, cut);
  end if;

  if authority = '' or position('@' in authority) > 0 then
    raise exception 'URL is invalid';
  end if;

  if authority ~ ':\d+$' then
    hostport := authority;
    host := regexp_replace(hostport, ':\d+$', '');
    port := substring(hostport from ':(\d+)$');
  elsif position(':' in authority) > 0 then
    raise exception 'URL is invalid';
  else
    host := authority;
    port := null;
  end if;

  host := public.normalize_http_host(host);

  if remainder = '' then
    path := '/';
    query := '';
  elsif remainder ~ '^#' then
    path := '/';
    query := '';
  elsif remainder ~ '^\?' then
    path := '/';
    query := split_part(remainder, '#', 1);
  else
    path := split_part(split_part(remainder, '?', 1), '#', 1);
    if position('?' in remainder) > 0 then
      query := '?' || split_part(split_part(remainder, '?', 2), '#', 1);
    else
      query := '';
    end if;
    if path = '' then
      path := '/';
    end if;
  end if;

  if port is not null then
    if (scheme = 'http' and port = '80') or (scheme = 'https' and port = '443') then
      port := null;
    end if;
  end if;

  if port is null then
    return scheme || '://' || host || path || query;
  end if;
  return scheme || '://' || host || ':' || port || path || query;
end;
$$;

create or replace function public.normalize_link_url()
returns trigger
language plpgsql
as $$
begin
  new.url := public.normalize_http_url(new.url);
  return new;
end;
$$;

drop trigger if exists links_normalize_url on public.links;
create trigger links_normalize_url
before insert or update of url on public.links
for each row execute function public.normalize_link_url();

create or replace function public.escape_like_pattern(raw text)
returns text
language sql
immutable
as $$
  select replace(replace(replace(raw, '\', '\\'), '%', '\%'), '_', '\_');
$$;

create or replace function public.link_trending_score(
  p_score integer,
  p_created_at timestamptz,
  p_now timestamptz default now()
)
returns double precision
language sql
stable
as $$
  -- One day of age costs one point. Negative scores sink further as they age.
  select p_score::double precision
       - (extract(epoch from (p_now - p_created_at)) / 86400.0);
$$;

-- Signed-in user creates a link and attaches tags in one transaction.
-- A failure while creating or attaching tags rolls the link back.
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
declare
  uid uuid := auth.uid();
  result public.links;
  tag_name text;
  tag_id uuid;
  cleaned text[] := '{}';
  seen text[] := '{}';
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'title is required';
  end if;

  insert into public.links (owner, url, title, description)
  values (
    uid,
    p_url,
    btrim(p_title),
    coalesce(p_description, '')
  )
  returning * into result;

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
    values (result.id, tag_id);
  end loop;

  return result;
end;
$$;

create or replace function public.delete_own_link(p_link_id uuid)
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
  if p_link_id is null then
    raise exception 'link_id is required';
  end if;

  delete from public.links
   where id = p_link_id
     and owner = uid;
  get diagnostics deleted = row_count;
  if deleted = 0 then
    raise exception 'link not found or not owned by caller';
  end if;
  return true;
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
  if not exists (select 1 from public.links where id = p_link_id) then
    raise exception 'link not found';
  end if;

  insert into public.reports (user_id, link_id, reason)
  values (uid, p_link_id, btrim(p_reason))
  returning * into result;

  return result;
end;
$$;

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
    where (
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

revoke all on function public.punycode_encode(text) from public, anon, authenticated;
revoke all on function public.normalize_http_host(text) from public, anon, authenticated;
revoke all on function public.normalize_http_url(text) from public, anon, authenticated;
revoke all on function public.normalize_link_url() from public, anon, authenticated;
revoke all on function public.escape_like_pattern(text) from public, anon, authenticated;
revoke all on function public.link_trending_score(integer, timestamptz, timestamptz) from public, anon, authenticated;

-- Invoker RPCs and the URL trigger call these helpers as the current user.
grant execute on function public.punycode_encode(text) to authenticated;
grant execute on function public.normalize_http_host(text) to authenticated;
grant execute on function public.normalize_http_url(text) to authenticated;
grant execute on function public.normalize_link_url() to authenticated;
grant execute on function public.escape_like_pattern(text) to anon, authenticated;
grant execute on function public.link_trending_score(integer, timestamptz, timestamptz) to anon, authenticated;

revoke all on function public.create_link(text, text, text, text[]) from public, anon;
revoke all on function public.delete_own_link(uuid) from public, anon;
revoke all on function public.report_link(uuid, text) from public, anon;
revoke all on function public.list_links(text, text, text, integer, integer) from public;

grant execute on function public.create_link(text, text, text, text[]) to authenticated;
grant execute on function public.delete_own_link(uuid) to authenticated;
grant execute on function public.report_link(uuid, text) to authenticated;
grant execute on function public.list_links(text, text, text, integer, integer) to anon, authenticated;
