import type { SupabaseClient } from "@supabase/supabase-js";
import type { ListedLink } from "./links";
import { getBrowserSupabaseClient } from "./supabase";

export type ShareGroup = {
  id: string;
  name: string;
  owner: string;
  created_at: string;
};

export type GroupMember = {
  user_id: string;
  username: string;
  display_name: string;
};

export const GROUP_FEED_PAGE_SIZE = 20;

function requireClient(client?: SupabaseClient | null): SupabaseClient {
  const resolved = client ?? getBrowserSupabaseClient();
  if (!resolved) {
    throw new Error("Supabase is not configured.");
  }
  return resolved;
}

export async function listOwnGroups(
  client?: SupabaseClient | null,
): Promise<ShareGroup[]> {
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("groups")
    .select("id, name, owner, created_at")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) {
    throw error;
  }
  return (data ?? []) as ShareGroup[];
}

export async function loadGroup(
  groupId: string,
  client?: SupabaseClient | null,
): Promise<ShareGroup | null> {
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("groups")
    .select("id, name, owner, created_at")
    .eq("id", groupId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return data ? (data as ShareGroup) : null;
}

export async function createGroup(
  name: string,
  client?: SupabaseClient | null,
): Promise<ShareGroup> {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("create_group", {
    p_name: name,
  });
  if (error) {
    throw error;
  }
  return data as ShareGroup;
}

export async function deleteOwnGroup(
  groupId: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("delete_own_group", {
    p_group_id: groupId,
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function addGroupMember(
  groupId: string,
  username: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("add_group_member", {
    p_group_id: groupId,
    p_username: username,
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function removeGroupMember(
  groupId: string,
  username: string,
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("remove_group_member", {
    p_group_id: groupId,
    p_username: username,
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function listGroupMembers(
  groupId: string,
  client?: SupabaseClient | null,
): Promise<GroupMember[]> {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("list_group_members", {
    p_group_id: groupId,
  });
  if (error) {
    throw error;
  }
  return ((data ?? []) as GroupMember[]).map((row) => ({
    ...row,
    display_name: row.display_name ?? "",
  }));
}

export async function listGroupLinks(
  groupId: string,
  options: { limit?: number; offset?: number } = {},
  client?: SupabaseClient | null,
): Promise<{ items: ListedLink[]; total: number }> {
  const supabase = requireClient(client);
  const limit = options.limit ?? GROUP_FEED_PAGE_SIZE;
  const offset = options.offset ?? 0;
  const { data, error } = await supabase.rpc("list_group_links", {
    p_group_id: groupId,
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
  return {
    items,
    total: items[0]?.total_count ?? 0,
  };
}

export async function createGroupLink(
  input: {
    groupId: string;
    url: string;
    title: string;
    description?: string;
    tags?: string[];
  },
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("create_group_link", {
    p_group_id: input.groupId,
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

export async function shareLinkToGroups(
  linkId: string,
  groupIds: string[],
  client?: SupabaseClient | null,
) {
  const supabase = requireClient(client);
  const { data, error } = await supabase.rpc("share_link_to_groups", {
    p_link_id: linkId,
    p_group_ids: groupIds,
  });
  if (error) {
    throw error;
  }
  return data;
}
