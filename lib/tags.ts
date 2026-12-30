export type TagKind = "topic" | "format";

export type PredefinedTag = {
  slug: string;
  label: string;
  kind: TagKind;
};

export const TOPIC_TAGS: PredefinedTag[] = [
  { slug: "tech-it", label: "Tech & IT", kind: "topic" },
  { slug: "ai-data", label: "AI & Data", kind: "topic" },
  { slug: "utveckling", label: "Utveckling", kind: "topic" },
  { slug: "design-ux", label: "Design & UX", kind: "topic" },
  { slug: "produktivitet", label: "Produktivitet", kind: "topic" },
  { slug: "nyheter", label: "Nyheter", kind: "topic" },
  { slug: "ekonomi-karriar", label: "Ekonomi & Karriär", kind: "topic" },
  { slug: "vetenskap", label: "Vetenskap", kind: "topic" },
  { slug: "kultur-noje", label: "Kultur & Nöje", kind: "topic" },
  { slug: "ovrigt", label: "Övrigt", kind: "topic" },
];

export const FORMAT_TAGS: PredefinedTag[] = [
  { slug: "verktyg", label: "Verktyg", kind: "format" },
  { slug: "guide-tutorial", label: "Guide / Tutorial", kind: "format" },
  { slug: "artikel", label: "Artikel", kind: "format" },
  { slug: "video-podcast", label: "Video / Podcast", kind: "format" },
  { slug: "diskussion", label: "Diskussion", kind: "format" },
];

export const PREDEFINED_TAGS: PredefinedTag[] = [...TOPIC_TAGS, ...FORMAT_TAGS];

const BY_SLUG = new Map(PREDEFINED_TAGS.map((tag) => [tag.slug, tag]));

export function predefinedTag(slug: string): PredefinedTag | undefined {
  return BY_SLUG.get(slug);
}

export function tagLabel(slug: string): string {
  return BY_SLUG.get(slug)?.label ?? slug;
}

export function visiblePredefinedTags(slugs: string[]): PredefinedTag[] {
  const seen = new Set<string>();
  const tags: PredefinedTag[] = [];
  for (const slug of slugs) {
    const tag = BY_SLUG.get(slug);
    if (!tag || seen.has(tag.slug)) {
      continue;
    }
    seen.add(tag.slug);
    tags.push(tag);
  }
  return tags.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === "topic" ? -1 : 1;
    }
    return a.label.localeCompare(b.label, "sv");
  });
}

export function isTopicSlug(slug: string): boolean {
  return BY_SLUG.get(slug)?.kind === "topic";
}

export function isFormatSlug(slug: string): boolean {
  return BY_SLUG.get(slug)?.kind === "format";
}
