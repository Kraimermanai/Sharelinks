import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeAvatar, type AvatarId } from "./avatars";
import { profilePath } from "./profile-path";
import { setDisplayName } from "./moderation";
import { getBrowserSupabaseClient } from "./supabase";

export { profilePath };

export type PublicProfile = {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar: AvatarId;
};

export type ProfileLink = {
  id: string;
  owner: string;
  url: string;
  title: string;
  description: string;
  score: number;
  created_at: string;
  tags: string[];
  preview_title?: string | null;
  preview_description?: string | null;
  preview_image_url?: string | null;
  preview_site_name?: string | null;
  preview_fetched_at?: string | null;
};

export const PROFILE_LINKS_LIMIT = 50;

function requireClient(client?: SupabaseClient | null): SupabaseClient {
  const resolved = client ?? getBrowserSupabaseClient();
  if (!resolved) {
    throw new Error("Supabase is not configured.");
  }
  return resolved;
}

function asProfile(row: {
  id: string;
  username: string;
  display_name?: string | null;
  bio?: string | null;
  avatar?: string | null;
}): PublicProfile {
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name ?? "",
    bio: row.bio ?? "",
    avatar: normalizeAvatar(row.avatar),
  };
}

export async function loadPublicProfile(
  username: string,
  client?: SupabaseClient | null,
): Promise<PublicProfile | null> {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("get_profile_by_username", {
    p_username: username,
  });
  if (error) {
    throw error;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.id || !row.username) {
    return null;
  }
  return asProfile(row);
}

export async function loadOwnProfile(
  userId: string,
  client?: SupabaseClient | null,
): Promise<PublicProfile | null> {
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("profiles")
    .select("id, username, display_name, bio, avatar")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data ? asProfile(data) : null;
}

async function loadTagsForLinks(
  supabase: SupabaseClient,
  linkIds: string[],
): Promise<Record<string, string[]>> {
  const tagsByLink: Record<string, string[]> = {};
  for (const id of linkIds) {
    tagsByLink[id] = [];
  }
  if (linkIds.length === 0) {
    return tagsByLink;
  }

  const joins = await supabase
    .from("link_tags")
    .select("link_id, tag_id")
    .in("link_id", linkIds);
  if (joins.error) {
    throw joins.error;
  }

  const tagIds = [
    ...new Set((joins.data ?? []).map((row) => row.tag_id).filter(Boolean)),
  ];
  if (tagIds.length === 0) {
    return tagsByLink;
  }

  const tagRows = await supabase.from("tags").select("id, name").in("id", tagIds);
  if (tagRows.error) {
    throw tagRows.error;
  }
  const names = new Map(
    (tagRows.data ?? []).map((row) => [row.id as string, row.name as string]),
  );

  for (const join of joins.data ?? []) {
    const name = names.get(join.tag_id);
    if (!name) {
      continue;
    }
    tagsByLink[join.link_id] = [...(tagsByLink[join.link_id] ?? []), name];
  }
  for (const id of linkIds) {
    tagsByLink[id] = [...(tagsByLink[id] ?? [])].sort((a, b) =>
      a.localeCompare(b, "sv"),
    );
  }
  return tagsByLink;
}

// The only place that lists links on a public profile. Later private group
// links must stay out of this query so they never appear on profiles.
export async function listProfileLinks(
  ownerId: string,
  client?: SupabaseClient | null,
): Promise<ProfileLink[]> {
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("links")
    .select(
      "id, owner, url, title, description, score, created_at, preview_title, preview_description, preview_image_url, preview_site_name, preview_fetched_at",
    )
    .eq("owner", ownerId)
    .is("group_id", null)
    .is("hidden_at", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PROFILE_LINKS_LIMIT);
  if (error) {
    throw error;
  }

  const rows = data ?? [];
  const tagsByLink = await loadTagsForLinks(
    supabase,
    rows.map((row) => row.id),
  );

  return rows.map((row) => ({
    id: row.id,
    owner: row.owner,
    url: row.url,
    title: row.title,
    description: row.description ?? "",
    score: Number(row.score) || 0,
    created_at: row.created_at,
    tags: tagsByLink[row.id] ?? [],
    preview_title: row.preview_title ?? null,
    preview_description: row.preview_description ?? null,
    preview_image_url: row.preview_image_url ?? null,
    preview_site_name: row.preview_site_name ?? null,
    preview_fetched_at: row.preview_fetched_at ?? null,
  }));
}

export async function updateOwnProfile(
  userId: string,
  input: {
    username: string;
    display_name: string;
    bio: string;
    avatar: AvatarId;
  },
  client?: SupabaseClient | null,
): Promise<PublicProfile> {
  const supabase = requireClient(client);
  await setDisplayName(input.display_name, supabase);
  const { data, error } = await supabase
    .from("profiles")
    .update({
      username: input.username,
      bio: input.bio,
      avatar: input.avatar,
    })
    .eq("id", userId)
    .select("id, username, display_name, bio, avatar")
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new Error("profile not found or not owned by caller");
  }
  return asProfile(data);
}
