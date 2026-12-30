import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserSupabaseClient } from "./supabase";

export type LinkComment = {
  id: string;
  user_id: string;
  link_id: string;
  body: string;
  created_at: string;
  hidden_at: string | null;
};

function requireClient(client?: SupabaseClient | null): SupabaseClient {
  const resolved = client ?? getBrowserSupabaseClient();
  if (!resolved) {
    throw new Error("Supabase is not configured.");
  }
  return resolved;
}

export async function loadLink(
  linkId: string,
  client?: SupabaseClient | null,
): Promise<{
  id: string;
  owner: string;
  url: string;
  title: string;
  description: string;
  score: number;
  created_at: string;
  tags: string[];
  group_id: string | null;
  hidden_at: string | null;
  preview_title: string | null;
  preview_description: string | null;
  preview_image_url: string | null;
  preview_site_name: string | null;
  preview_fetched_at: string | null;
} | null> {
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("links")
    .select(
      "id, owner, url, title, description, score, created_at, group_id, hidden_at, preview_title, preview_description, preview_image_url, preview_site_name, preview_fetched_at",
    )
    .eq("id", linkId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    return null;
  }

  const joins = await supabase
    .from("link_tags")
    .select("tag_id")
    .eq("link_id", linkId);
  if (joins.error) {
    throw joins.error;
  }
  const tagIds = (joins.data ?? []).map((row) => row.tag_id).filter(Boolean);
  let tags: string[] = [];
  if (tagIds.length > 0) {
    const tagRows = await supabase.from("tags").select("name").in("id", tagIds);
    if (tagRows.error) {
      throw tagRows.error;
    }
    tags = (tagRows.data ?? [])
      .map((row) => row.name)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "sv"));
  }

  return {
    id: data.id,
    owner: data.owner,
    url: data.url,
    title: data.title,
    description: data.description ?? "",
    score: Number(data.score) || 0,
    created_at: data.created_at,
    tags,
    group_id: data.group_id ?? null,
    hidden_at: data.hidden_at ?? null,
    preview_title: data.preview_title ?? null,
    preview_description: data.preview_description ?? null,
    preview_image_url: data.preview_image_url ?? null,
    preview_site_name: data.preview_site_name ?? null,
    preview_fetched_at: data.preview_fetched_at ?? null,
  };
}

export async function listComments(
  linkId: string,
  client?: SupabaseClient | null,
): Promise<LinkComment[]> {
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("comments")
    .select("id, user_id, link_id, body, created_at, hidden_at")
    .eq("link_id", linkId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    throw error;
  }
  return ((data ?? []) as LinkComment[]).map((row) => ({
    ...row,
    hidden_at: row.hidden_at ?? null,
  }));
}

export async function loadCommentCounts(
  linkIds: string[],
  client?: SupabaseClient | null,
): Promise<Record<string, number>> {
  const unique = [...new Set(linkIds.filter(Boolean))];
  const counts: Record<string, number> = {};
  for (const id of unique) {
    counts[id] = 0;
  }
  if (unique.length === 0) {
    return counts;
  }

  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("comments")
    .select("link_id")
    .in("link_id", unique);
  if (error) {
    throw error;
  }
  for (const row of data ?? []) {
    counts[row.link_id] = (counts[row.link_id] ?? 0) + 1;
  }
  return counts;
}

export async function createComment(
  linkId: string,
  body: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("create_comment", {
    p_link_id: linkId,
    p_body: body,
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function deleteOwnComment(
  commentId: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("delete_own_comment", {
    p_comment_id: commentId,
  });
  if (error) {
    throw error;
  }
  return data;
}

export function commentCountLabel(count: number): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return n === 1 ? "1 kommentar" : `${n} kommentarer`;
}
