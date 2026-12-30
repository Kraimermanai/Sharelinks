import type { SupabaseClient } from "@supabase/supabase-js";
import type { ListedLink } from "./links";
import { getBrowserSupabaseClient } from "./supabase";

export type OpenReport = {
  report_id: string;
  kind: "link" | "comment";
  target_id: string;
  link_id: string;
  reason: string;
  created_at: string;
  reporter_username: string;
  reporter_display_name: string;
  author_username: string;
  author_display_name: string;
  target_preview: string;
};

function requireClient(client?: SupabaseClient | null): SupabaseClient {
  const resolved = client ?? getBrowserSupabaseClient();
  if (!resolved) {
    throw new Error("Supabase is not configured.");
  }
  return resolved;
}

export async function currentUserIsAdmin(
  client?: SupabaseClient | null,
): Promise<boolean> {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("current_user_is_admin");
  if (error) {
    throw error;
  }
  return Boolean(data);
}

export async function listOpenReports(
  client?: SupabaseClient | null,
): Promise<OpenReport[]> {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("list_open_reports");
  if (error) {
    throw error;
  }
  return (data ?? []) as OpenReport[];
}

export async function adminHideLink(
  linkId: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { error } = await supabase.rpc("admin_hide_link", { p_link_id: linkId });
  if (error) {
    throw error;
  }
}

export async function adminDeleteLink(
  linkId: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { error } = await supabase.rpc("admin_delete_link", {
    p_link_id: linkId,
  });
  if (error) {
    throw error;
  }
}

export async function adminHideComment(
  commentId: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { error } = await supabase.rpc("admin_hide_comment", {
    p_comment_id: commentId,
  });
  if (error) {
    throw error;
  }
}

export async function adminDeleteComment(
  commentId: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { error } = await supabase.rpc("admin_delete_comment", {
    p_comment_id: commentId,
  });
  if (error) {
    throw error;
  }
}

export async function adminDismissReport(
  kind: "link" | "comment",
  reportId: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { error } = await supabase.rpc("admin_dismiss_report", {
    p_kind: kind,
    p_report_id: reportId,
  });
  if (error) {
    throw error;
  }
}

export async function reportComment(
  commentId: string,
  reason: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("report_comment", {
    p_comment_id: commentId,
    p_reason: reason,
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function markLinkSeen(
  linkId: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { error } = await supabase.rpc("mark_link_seen", { p_link_id: linkId });
  if (error) {
    throw error;
  }
}

export async function setLinkSeen(
  linkId: string,
  seen: boolean,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { error } = await supabase.rpc("set_link_seen", {
    p_link_id: linkId,
    p_seen: seen,
  });
  if (error) {
    throw error;
  }
}

export async function canWriteLink(
  linkId: string,
  client?: SupabaseClient | null,
): Promise<boolean> {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("can_write_link", {
    p_link_id: linkId,
  });
  if (error) {
    throw error;
  }
  return Boolean(data);
}

export async function setLinkBookmark(
  linkId: string,
  bookmarked: boolean,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { error } = await supabase.rpc("set_link_bookmark", {
    p_link_id: linkId,
    p_bookmarked: bookmarked,
  });
  if (error) {
    throw error;
  }
}

export async function listOwnBookmarks(
  options: { limit?: number; offset?: number } = {},
  client?: SupabaseClient | null,
): Promise<{ items: ListedLink[]; total: number }> {
  const supabase = requireClient(client);
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;
  const { data, error } = await supabase.rpc("list_own_bookmarks", {
    p_limit: limit,
    p_offset: offset,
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
  return { items, total: items[0]?.total_count ?? 0 };
}

export async function listOwnSeenIds(
  linkIds: string[],
  client?: SupabaseClient | null,
): Promise<Set<string>> {
  if (linkIds.length === 0) {
    return new Set();
  }
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("list_own_seen_ids", {
    p_link_ids: linkIds,
  });
  if (error) {
    throw error;
  }
  return new Set((data ?? []) as string[]);
}

export async function listOwnBookmarkIds(
  linkIds: string[],
  client?: SupabaseClient | null,
): Promise<Set<string>> {
  if (linkIds.length === 0) {
    return new Set();
  }
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("list_own_bookmark_ids", {
    p_link_ids: linkIds,
  });
  if (error) {
    throw error;
  }
  return new Set((data ?? []) as string[]);
}

export async function setDisplayName(
  displayName: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("set_display_name", {
    p_display_name: displayName,
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function postLink(
  input: {
    url: string;
    title: string;
    description?: string;
    topic: string;
    formats?: string[];
    isPublic?: boolean;
    groupIds?: string[];
  },
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("post_link", {
    p_url: input.url,
    p_title: input.title,
    p_description: input.description ?? "",
    p_topic: input.topic,
    p_formats: input.formats ?? [],
    p_public: input.isPublic ?? true,
    p_group_ids: input.groupIds ?? [],
  });
  if (error) {
    throw error;
  }
  return data;
}
