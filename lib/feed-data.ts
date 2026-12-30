import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserSupabaseClient } from "./supabase";
import type { VoteValue } from "./vote";
import { asVoteValue } from "./vote";

function requireClient(client?: SupabaseClient | null): SupabaseClient {
  const resolved = client ?? getBrowserSupabaseClient();
  if (!resolved) {
    throw new Error("Supabase is not configured.");
  }
  return resolved;
}

export type ProfileName = {
  username: string;
  display_name: string;
};

export async function loadUsernames(
  ownerIds: string[],
  client?: SupabaseClient | null,
): Promise<Record<string, string>> {
  const profiles = await loadProfileNames(ownerIds, client);
  const names: Record<string, string> = {};
  for (const [id, profile] of Object.entries(profiles)) {
    names[id] = profile.display_name || profile.username;
  }
  return names;
}

export async function loadProfileNames(
  ownerIds: string[],
  client?: SupabaseClient | null,
): Promise<Record<string, ProfileName>> {
  const unique = [...new Set(ownerIds.filter(Boolean))];
  if (unique.length === 0) {
    return {};
  }
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("profiles")
    .select("id, username, display_name")
    .in("id", unique);
  if (error) {
    throw error;
  }
  const names: Record<string, ProfileName> = {};
  for (const row of data ?? []) {
    names[row.id] = {
      username: row.username,
      display_name: row.display_name ?? "",
    };
  }
  return names;
}

export async function loadOwnVotes(
  userId: string,
  linkIds: string[],
  client?: SupabaseClient | null,
): Promise<Record<string, VoteValue>> {
  if (!userId || linkIds.length === 0) {
    return {};
  }
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("votes")
    .select("link_id, value")
    .eq("user_id", userId)
    .in("link_id", linkIds);
  if (error) {
    throw error;
  }
  const votes: Record<string, VoteValue> = {};
  for (const row of data ?? []) {
    votes[row.link_id] = asVoteValue(row.value);
  }
  return votes;
}

export async function loadTagNames(
  client?: SupabaseClient | null,
): Promise<string[]> {
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("tags")
    .select("name, kind, slug")
    .not("kind", "is", null)
    .order("name");
  if (error) {
    throw error;
  }
  return (data ?? [])
    .map((row) => (row.slug as string | null) || (row.name as string))
    .filter(Boolean);
}

export async function loadLinkScore(
  linkId: string,
  client?: SupabaseClient | null,
): Promise<number | null> {
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("links")
    .select("score")
    .eq("id", linkId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data ? Number(data.score) : null;
}
