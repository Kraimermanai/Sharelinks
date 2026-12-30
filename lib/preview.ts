import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserSupabaseClient } from "./supabase";
import { PREVIEW_UUID } from "./preview-limits";

export type LinkPreview = {
  id: string;
  group_id: string | null;
  preview_title: string | null;
  preview_description: string | null;
  preview_image_url: string | null;
  preview_site_name: string | null;
  preview_fetched_at: string | null;
};

function requireClient(client?: SupabaseClient | null): SupabaseClient {
  const resolved = client ?? getBrowserSupabaseClient();
  if (!resolved) {
    throw new Error("Supabase is not configured.");
  }
  return resolved;
}

export function mergeLinkPreviews<T extends { id: string }>(
  items: T[],
  previews: Record<string, LinkPreview>,
): Array<T & Partial<LinkPreview>> {
  return items.map((item) => ({
    ...item,
    ...(previews[item.id] ?? {}),
  }));
}

export function hasPreviewContent(preview: {
  preview_title?: string | null;
  preview_description?: string | null;
  preview_image_url?: string | null;
  preview_site_name?: string | null;
} | null | undefined): boolean {
  if (!preview) {
    return false;
  }
  return Boolean(
    preview.preview_title ||
      preview.preview_description ||
      preview.preview_image_url ||
      preview.preview_site_name,
  );
}

export async function loadLinkPreviews(
  linkIds: string[],
  client?: SupabaseClient | null,
): Promise<Record<string, LinkPreview>> {
  const unique = [...new Set(linkIds.filter((id) => PREVIEW_UUID.test(id)))];
  if (unique.length === 0) {
    return {};
  }
  const supabase = requireClient(client);
  const { data, error } = await supabase
    .from("links")
    .select(
      "id, group_id, preview_title, preview_description, preview_image_url, preview_site_name, preview_fetched_at",
    )
    .in("id", unique);
  if (error) {
    throw error;
  }
  const previews: Record<string, LinkPreview> = {};
  for (const row of data ?? []) {
    previews[row.id] = {
      id: row.id,
      group_id: row.group_id ?? null,
      preview_title: row.preview_title ?? null,
      preview_description: row.preview_description ?? null,
      preview_image_url: row.preview_image_url ?? null,
      preview_site_name: row.preview_site_name ?? null,
      preview_fetched_at: row.preview_fetched_at ?? null,
    };
  }
  return previews;
}

export async function getAccessToken(
  client?: SupabaseClient | null,
): Promise<string | null> {
  const supabase = requireClient(client);
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function requestLinkPreview(linkId: string): Promise<void> {
  if (!PREVIEW_UUID.test(linkId)) {
    return;
  }
  const token = await getAccessToken().catch(() => null);
  if (!token) {
    return;
  }
  await fetch("/api/preview", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ linkId }),
  });
}

export function previewImagePath(linkId: string): string {
  return `/api/preview-image?linkId=${encodeURIComponent(linkId)}`;
}

export function postedLinkId(data: unknown): string | null {
  if (!data || typeof data !== "object") {
    return null;
  }
  const id = (data as { id?: unknown }).id;
  return typeof id === "string" && PREVIEW_UUID.test(id) ? id : null;
}
