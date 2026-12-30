import { parseOpenGraph } from "@/lib/og-parse";
import { fetchHtmlPreview } from "@/lib/safe-fetch";
import { isMockMode } from "@/lib/mock-mode";
import { mockPreviewFor } from "@/lib/mock-preview";
import { bearerToken, isLinkId } from "@/lib/preview-access";
import { loadOrFetchPreview } from "@/lib/preview-refresh";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { parseYouTubeId, youtubeThumbnailUrl } from "@/lib/youtube";

type PreviewBody = {
  linkId?: unknown;
};

async function savePreview(
  supabase: NonNullable<ReturnType<typeof createServerSupabaseClient>>,
  linkId: string,
  preview: {
    title: string | null;
    description: string | null;
    imageUrl: string | null;
    siteName: string | null;
  },
) {
  const { error } = await supabase.rpc("set_link_preview", {
    p_link_id: linkId,
    p_title: preview.title,
    p_description: preview.description,
    p_image_url: preview.imageUrl,
    p_site_name: preview.siteName,
  });
  if (error) {
    throw error;
  }
}

export async function POST(request: Request) {
  let body: PreviewBody;
  try {
    body = (await request.json()) as PreviewBody;
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  const linkId = typeof body.linkId === "string" ? body.linkId : "";
  if (!isLinkId(linkId)) {
    return Response.json({ error: "invalid link" }, { status: 400 });
  }

  if (isMockMode()) {
    const mock = mockPreviewFor(linkId);
    if (!mock) {
      return Response.json({ error: "not found" }, { status: 404 });
    }
    return Response.json({ ok: true, preview: mock });
  }

  const token = bearerToken(request.headers.get("authorization"));
  if (!token) {
    return Response.json({ error: "not authenticated" }, { status: 401 });
  }

  const supabase = createServerSupabaseClient(token);
  if (!supabase) {
    return Response.json({ error: "unconfigured" }, { status: 503 });
  }

  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  const userId = userData.user?.id;
  if (userError || !userId) {
    return Response.json({ error: "not authenticated" }, { status: 401 });
  }

  const { data: link, error: linkError } = await supabase
    .from("links")
    .select(
      "id, owner, url, preview_title, preview_description, preview_image_url, preview_site_name, preview_fetched_at",
    )
    .eq("id", linkId)
    .maybeSingle();
  if (linkError) {
    return Response.json({ error: "lookup failed" }, { status: 500 });
  }
  if (!link || link.owner !== userId) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const stored = {
    title: link.preview_title ?? null,
    description: link.preview_description ?? null,
    imageUrl: link.preview_image_url ?? null,
    siteName: link.preview_site_name ?? null,
    fetchedAt: link.preview_fetched_at ?? null,
  };

  const refreshed = await loadOrFetchPreview({
    stored,
    fetchPreview: async () => {
      let preview = {
        title: null as string | null,
        description: null as string | null,
        imageUrl: null as string | null,
        siteName: null as string | null,
        fetchedAt: new Date().toISOString(),
      };

      const youtubeId = parseYouTubeId(link.url);
      if (youtubeId) {
        preview = {
          ...preview,
          imageUrl: youtubeThumbnailUrl(youtubeId),
          siteName: "YouTube",
        };
      }

      try {
        const page = await fetchHtmlPreview(link.url);
        const parsed = parseOpenGraph(page.body.toString("utf8"), page.url);
        preview = {
          title: parsed.title ?? preview.title,
          description: parsed.description ?? preview.description,
          imageUrl: parsed.imageUrl ?? preview.imageUrl,
          siteName: parsed.siteName ?? preview.siteName,
          fetchedAt: preview.fetchedAt,
        };
      } catch {
        // Posting already succeeded. Keep YouTube fallback data when present.
      }
      return preview;
    },
  });

  if (!refreshed.fetched) {
    return Response.json({ ok: true, preview: refreshed.preview, cached: true });
  }

  try {
    await savePreview(supabase, link.id, refreshed.preview);
    const { data: siblings } = await supabase
      .from("links")
      .select("id")
      .eq("owner", userId)
      .eq("url", link.url)
      .neq("id", link.id);
    for (const sibling of siblings ?? []) {
      await savePreview(supabase, sibling.id, refreshed.preview).catch(
        () => undefined,
      );
    }
  } catch {
    return Response.json({ ok: false }, { status: 200 });
  }

  return Response.json({ ok: true, preview: refreshed.preview });
}
