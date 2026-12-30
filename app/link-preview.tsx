"use client";

import { useEffect, useState } from "react";
import { getAccessToken, previewImagePath, type LinkPreview } from "@/lib/preview";
import {
  parseYouTubeId,
  youtubeEmbedUrl,
  youtubeThumbnailUrl,
} from "@/lib/youtube";

function PreviewImage({
  linkId,
  groupId,
  alt,
}: {
  linkId: string;
  groupId: string | null;
  alt: string;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!groupId) {
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;

    async function run() {
      try {
        const token = await getAccessToken();
        if (!token) {
          setFailed(true);
          return;
        }
        const response = await fetch(previewImagePath(linkId), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) {
          throw new Error("preview image failed");
        }
        const blob = await response.blob();
        if (cancelled) {
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setBlobUrl(objectUrl);
      } catch {
        if (!cancelled) {
          setFailed(true);
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [groupId, linkId]);

  if (failed) {
    return null;
  }

  const src = groupId ? blobUrl : previewImagePath(linkId);
  if (!src) {
    return (
      <div
        className="aspect-video w-full rounded-[var(--radius-md)] bg-[var(--bg-muted)]"
        aria-hidden="true"
      />
    );
  }

  return (
    // Preview images come from our proxy or a blob URL, so next/image is not used.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className="aspect-video w-full rounded-[var(--radius-md)] bg-[var(--bg-muted)] object-cover"
      onError={() => setFailed(true)}
    />
  );
}

export function LinkPreviewBlock({
  linkId,
  url,
  groupId = null,
  preview,
}: {
  linkId: string;
  url: string;
  groupId?: string | null;
  preview?: LinkPreview | null;
}) {
  const youtubeId = parseYouTubeId(url);
  const [playing, setPlaying] = useState(false);
  const embed = youtubeId ? youtubeEmbedUrl(youtubeId) : null;
  const youtubeThumb = youtubeId ? youtubeThumbnailUrl(youtubeId) : null;
  const title = preview?.preview_title ?? null;
  const description = preview?.preview_description ?? null;
  const siteName = preview?.preview_site_name ?? (youtubeId ? "YouTube" : null);
  const hasImage = Boolean(preview?.preview_image_url || youtubeThumb);

  if (!youtubeId && !title && !description && !siteName && !hasImage) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-muted)] p-3">
      {youtubeId && embed ? (
        playing ? (
          <div className="aspect-video w-full overflow-hidden rounded-[var(--radius-md)] bg-black">
            <iframe
              src={embed}
              title={title || "YouTube-video"}
              className="h-full w-full"
              sandbox="allow-scripts allow-same-origin allow-presentation"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className="relative block w-full overflow-hidden rounded-[var(--radius-md)]"
            aria-label="Spela upp YouTube-video"
          >
            {youtubeThumb ? (
              // Fixed i.ytimg.com URL built from a validated video id.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={youtubeThumb}
                alt=""
                loading="lazy"
                decoding="async"
                className="aspect-video w-full bg-[var(--bg-muted)] object-cover"
              />
            ) : (
              <div className="aspect-video w-full bg-[var(--bg-muted)]" />
            )}
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow)]">
                <span aria-hidden="true" className="ml-1 text-2xl leading-none">
                  ▶
                </span>
              </span>
            </span>
          </button>
        )
      ) : hasImage ? (
        <PreviewImage
          linkId={linkId}
          groupId={groupId ?? preview?.group_id ?? null}
          alt={title || "Förhandsbild"}
        />
      ) : null}
      {siteName ? (
        <p className="text-xs font-semibold uppercase tracking-wide sl-muted">
          {siteName}
        </p>
      ) : null}
      {title ? (
        <p className="break-words text-sm font-medium">{title}</p>
      ) : null}
      {description ? (
        <p className="break-words text-sm leading-6 sl-muted">{description}</p>
      ) : null}
    </div>
  );
}
