import {
  PREVIEW_DESCRIPTION_MAX,
  PREVIEW_IMAGE_URL_MAX,
  PREVIEW_SITE_NAME_MAX,
  PREVIEW_TITLE_MAX,
} from "./preview-limits";

export type OpenGraphPreview = {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  siteName: string | null;
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeHtmlEntities(value: string): string {
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi,
    (match, entity: string) => {
      if (entity[0] === "#") {
        const hex = entity[1] === "x" || entity[1] === "X";
        const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) {
          return "";
        }
        try {
          return String.fromCodePoint(code);
        } catch {
          return "";
        }
      }
      return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    },
  );
}

export function sanitizePreviewText(
  value: string | null | undefined,
  max: number,
): string | null {
  if (!value) {
    return null;
  }
  const stripped = decodeHtmlEntities(value)
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) {
    return null;
  }
  return stripped.length > max ? stripped.slice(0, max) : stripped;
}

export function sanitizePreviewImageUrl(
  value: string | null | undefined,
  baseUrl?: string,
): string | null {
  if (!value) {
    return null;
  }
  const trimmed = decodeHtmlEntities(value).trim();
  if (!trimmed || trimmed.length > PREVIEW_IMAGE_URL_MAX) {
    return null;
  }
  try {
    const parsed = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (!parsed.hostname) {
      return null;
    }
    const href = parsed.toString();
    return href.length > PREVIEW_IMAGE_URL_MAX ? null : href;
  } catch {
    return null;
  }
}

function readTag(html: string, start: number): { tag: string; end: number } | null {
  if (html.slice(start, start + 5).toLowerCase() !== "<meta") {
    return null;
  }
  let i = start + 5;
  let quote: string | null = null;
  while (i < html.length) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return { tag: html.slice(start, i + 1), end: i + 1 };
    }
    i += 1;
  }
  return null;
}

function attr(tag: string, name: string): string | null {
  const pattern = new RegExp(
    `${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  );
  const match = tag.match(pattern);
  if (!match) {
    return null;
  }
  return match[1] ?? match[2] ?? match[3] ?? null;
}

function metaContent(
  html: string,
  key: string,
  attrName: "property" | "name",
): string | null {
  const lower = html.toLowerCase();
  let from = 0;
  while (from < html.length) {
    const start = lower.indexOf("<meta", from);
    if (start === -1) {
      return null;
    }
    const parsed = readTag(html, start);
    if (!parsed) {
      from = start + 5;
      continue;
    }
    from = parsed.end;
    const found = attr(parsed.tag, attrName);
    if (found && found.toLowerCase() === key) {
      return attr(parsed.tag, "content");
    }
  }
  return null;
}

function htmlTitle(html: string): string | null {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return match ? match[1] : null;
}

export function parseOpenGraph(
  html: string,
  pageUrl: string,
): OpenGraphPreview {
  const source = html.slice(0, 1_000_000);
  const title =
    sanitizePreviewText(
      metaContent(source, "og:title", "property"),
      PREVIEW_TITLE_MAX,
    ) ?? sanitizePreviewText(htmlTitle(source), PREVIEW_TITLE_MAX);
  const description =
    sanitizePreviewText(
      metaContent(source, "og:description", "property"),
      PREVIEW_DESCRIPTION_MAX,
    ) ??
    sanitizePreviewText(
      metaContent(source, "description", "name"),
      PREVIEW_DESCRIPTION_MAX,
    );
  const imageUrl = sanitizePreviewImageUrl(
    metaContent(source, "og:image", "property"),
    pageUrl,
  );
  const siteName = sanitizePreviewText(
    metaContent(source, "og:site_name", "property"),
    PREVIEW_SITE_NAME_MAX,
  );
  return { title, description, imageUrl, siteName };
}
