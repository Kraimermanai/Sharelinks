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

export async function loadUsernames(
  ownerIds: string[],
  client?: SupabaseClient | null,
): Promise<Record<string, string>> {
  const unique = [...new Set(ownerIds.filter(Boolean))];
  if (unique.length === 0) {
    return {};
  }
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("profiles")
    .select("id, username")
    .in("id", unique);
  if (error) {
    throw error;
  }
  const names: Record<string, string> = {};
  for (const row of data ?? []) {
    names[row.id] = row.username;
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
    .select("name")
    .order("name");
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => row.name);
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
