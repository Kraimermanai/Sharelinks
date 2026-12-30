const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function hostnameOf(url: URL): string {
  return url.hostname.trim().toLowerCase().replace(/\.$/, "");
}

function isYouTubeHost(host: string): boolean {
  return (
    host === "youtube.com" ||
    host === "www.youtube.com" ||
    host === "m.youtube.com" ||
    host === "youtu.be" ||
    host === "www.youtu.be"
  );
}

function validId(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return YOUTUBE_ID.test(value) ? value : null;
}

export function parseYouTubeId(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  const host = hostnameOf(parsed);
  if (!isYouTubeHost(host)) {
    return null;
  }

  if (host === "youtu.be" || host === "www.youtu.be") {
    const id = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    return validId(id);
  }

  if (parsed.pathname === "/watch" || parsed.pathname === "/watch/") {
    return validId(parsed.searchParams.get("v"));
  }

  const shorts = parsed.pathname.match(/^\/shorts\/([^/]+)\/?$/);
  if (shorts) {
    return validId(shorts[1]);
  }

  return null;
}

export function youtubeThumbnailUrl(id: string): string | null {
  if (!YOUTUBE_ID.test(id)) {
    return null;
  }
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

export function youtubeEmbedUrl(id: string): string | null {
  if (!YOUTUBE_ID.test(id)) {
    return null;
  }
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`;
}
