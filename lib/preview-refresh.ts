import { PREVIEW_FRESH_MS } from "./preview-limits";

export type StoredPreview = {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  siteName: string | null;
  fetchedAt: string | null;
};

export function isPreviewFresh(
  fetchedAt: string | null | undefined,
  now = Date.now(),
): boolean {
  if (!fetchedAt) {
    return false;
  }
  const timestamp = Date.parse(fetchedAt);
  if (!Number.isFinite(timestamp)) {
    return false;
  }
  const age = now - timestamp;
  return age >= 0 && age < PREVIEW_FRESH_MS;
}

export async function loadOrFetchPreview(options: {
  stored: StoredPreview;
  fetchPreview: () => Promise<StoredPreview>;
  now?: number;
}): Promise<{ preview: StoredPreview; fetched: boolean }> {
  if (isPreviewFresh(options.stored.fetchedAt, options.now)) {
    return { preview: options.stored, fetched: false };
  }
  return { preview: await options.fetchPreview(), fetched: true };
}
