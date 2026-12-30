import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MOCK_GROUP_LINKS, MOCK_LINKS } from "./mock-data";

export const MOCK_PREVIEW_PNG = readFileSync(
  join(process.cwd(), "public/mock-preview.png"),
);

export function mockPreviewFor(linkId: string) {
  const link = [...MOCK_LINKS, ...MOCK_GROUP_LINKS].find((row) => row.id === linkId);
  if (!link) {
    return null;
  }
  return {
    id: link.id,
    owner: link.owner,
    url: link.url,
    group_id: MOCK_GROUP_LINKS.some((row) => row.id === link.id)
      ? "33333333-3333-4333-8333-333333333333"
      : null,
    hidden_at: null,
    preview_title: link.preview_title ?? link.title,
    preview_description: link.preview_description ?? link.description,
    preview_image_url: link.preview_image_url ?? "https://example.com/preview.png",
    preview_site_name: link.preview_site_name ?? "Exempel",
    preview_fetched_at: new Date().toISOString(),
  };
}
