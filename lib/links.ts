import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserSupabaseClient } from "./supabase";

export type LinkSort = "latest" | "top" | "trending";

export type ListedLink = {
  id: string;
  owner: string;
  url: string;
  title: string;
  description: string;
  score: number;
  created_at: string;
  tags: string[];
  total_count: number;
};

export type ListLinksResult = {
  items: ListedLink[];
  total: number;
  limit: number;
  offset: number;
};

function requireClient(client?: SupabaseClient | null): SupabaseClient {
  const resolved = client ?? getBrowserSupabaseClient();
  if (!resolved) {
    throw new Error("Supabase is not configured.");
  }
  return resolved;
}

export async function createLink(
  input: {
    url: string;
    title: string;
    description?: string;
    tags?: string[];
  },
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("create_link", {
    p_url: input.url,
    p_title: input.title,
    p_description: input.description ?? "",
    p_tags: input.tags ?? [],
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function deleteOwnLink(
  linkId: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("delete_own_link", {
    p_link_id: linkId,
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function listLinks(
  options: {
    sort?: LinkSort;
    tag?: string | null;
    search?: string | null;
    limit?: number;
    offset?: number;
    unseen?: boolean;
  } = {},
  client?: SupabaseClient | null,
): Promise<ListLinksResult> {
  const supabase = requireClient(client);
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;
  const { data, error } = await supabase.rpc("list_links", {
    p_sort: options.sort ?? "latest",
    p_tag: options.tag ?? null,
    p_search: options.search ?? null,
    p_limit: limit,
    p_offset: offset,
    p_unseen: options.unseen ?? false,
  });
  if (error) {
    throw error;
  }
  const items = ((data ?? []) as ListedLink[]).map((item) => ({
    ...item,
    tags: Array.isArray(item.tags) ? item.tags : [],
    total_count: Number(item.total_count) || 0,
    score: Number(item.score) || 0,
  }));
  return {
    items,
    // An offset past the last row returns no items, so total_count is missing
    // and this becomes 0. Callers that paginate must keep the previous total.
    total: items[0]?.total_count ?? 0,
    limit,
    offset,
  };
}

export async function setOwnVote(
  linkId: string,
  value: -1 | 0 | 1,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("set_own_vote", {
    p_link_id: linkId,
    p_value: value,
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function reportLink(
  linkId: string,
  reason: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("report_link", {
    p_link_id: linkId,
    p_reason: reason,
  });
  if (error) {
    throw error;
  }
  return data;
}
