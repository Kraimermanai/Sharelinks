import { PREVIEW_UUID } from "./preview-limits";

export type PreviewLinkRow = {
  id: string;
  owner: string;
  url: string;
  group_id: string | null;
  hidden_at: string | null;
  preview_image_url: string | null;
};

export function isLinkId(value: string | null | undefined): value is string {
  return Boolean(value && PREVIEW_UUID.test(value));
}

export function bearerToken(header: string | null): string | null {
  if (!header) {
    return null;
  }
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export function canReadPreviewLink(
  row: PreviewLinkRow | null,
  options: { isMember: boolean; isAdmin: boolean },
): boolean {
  if (!row) {
    return false;
  }
  if (options.isAdmin) {
    return true;
  }
  if (row.hidden_at) {
    return false;
  }
  if (row.group_id && !options.isMember) {
    return false;
  }
  return true;
}

export function previewImageCacheControl(groupId: string | null): string {
  if (groupId) {
    return "private, max-age=300";
  }
  return "public, max-age=3600, stale-while-revalidate=86400";
}

export function needsAuthForPreviewImage(
  row: PreviewLinkRow | null,
): boolean {
  return Boolean(row?.group_id);
}
