import { isMockMode } from "@/lib/mock-mode";
import { MOCK_PREVIEW_PNG, mockPreviewFor } from "@/lib/mock-preview";
import {
  bearerToken,
  isLinkId,
  previewImageCacheControl,
} from "@/lib/preview-access";
import { fetchPreviewImage } from "@/lib/safe-fetch";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { parseYouTubeId, youtubeThumbnailUrl } from "@/lib/youtube";

async function loadLink(
  linkId: string,
  token: string | null,
) {
  const supabase = createServerSupabaseClient(token);
  if (!supabase) {
    return { error: "unconfigured" as const, row: null };
  }
  const { data, error } = await supabase
    .from("links")
    .select("id, owner, url, group_id, hidden_at, preview_image_url")
    .eq("id", linkId)
    .maybeSingle();
  if (error) {
    return { error: "lookup failed" as const, row: null };
  }
  return { error: null, row: data };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.has("url") || url.searchParams.has("src")) {
    return new Response("not found", { status: 404 });
  }
  const linkId = url.searchParams.get("linkId");
  if (!isLinkId(linkId)) {
    return new Response("not found", { status: 404 });
  }

  if (isMockMode()) {
    const mock = mockPreviewFor(linkId);
    if (!mock) {
      return new Response("not found", { status: 404 });
    }
    return new Response(new Uint8Array(MOCK_PREVIEW_PNG), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": previewImageCacheControl(mock.group_id),
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const token = bearerToken(request.headers.get("authorization"));
  let loaded = await loadLink(linkId, null);
  if (!loaded.row && token) {
    loaded = await loadLink(linkId, token);
  }
  if (loaded.error === "unconfigured") {
    return new Response("unconfigured", { status: 503 });
  }
  if (!loaded.row) {
    return new Response("not found", { status: 404 });
  }

  const youtubeId = parseYouTubeId(loaded.row.url);
  const imageUrl =
    loaded.row.preview_image_url ||
    (youtubeId ? youtubeThumbnailUrl(youtubeId) : null);
  if (!imageUrl) {
    return new Response("not found", { status: 404 });
  }

  try {
    const image = await fetchPreviewImage(imageUrl);
    return new Response(new Uint8Array(image.body), {
      status: 200,
      headers: {
        "Content-Type": image.contentType,
        "Cache-Control": previewImageCacheControl(loaded.row.group_id),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("not found", { status: 404 });
  }
}
