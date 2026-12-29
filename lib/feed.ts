import type { ListedLink, ListLinksResult } from "./links";

export const FEED_PAGE_SIZE = 20;

export type FeedPageState = {
  items: ListedLink[];
  total: number;
  reachedEnd: boolean;
};

export function applyListPage(
  previous: FeedPageState,
  page: ListLinksResult,
): FeedPageState {
  // list_links uses count(*) over (), so an offset past the last row returns
  // no items and listLinks reports total 0. Keep the already loaded feed.
  if (page.offset > 0 && page.items.length === 0) {
    return {
      items: previous.items,
      total: previous.total,
      reachedEnd: true,
    };
  }

  const incoming = page.items.map(normalizeListedLink);
  const items =
    page.offset === 0 ? incoming : mergeUniqueLinks(previous.items, incoming);
  const total =
    incoming.length > 0
      ? incoming[0].total_count
      : page.offset === 0
        ? 0
        : previous.total;
  const reachedEnd =
    incoming.length === 0 || items.length >= total || incoming.length < page.limit;

  return { items, total, reachedEnd };
}

export function mergeUniqueLinks(
  existing: ListedLink[],
  incoming: ListedLink[],
): ListedLink[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (seen.has(item.id)) {
      continue;
    }
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}

export function normalizeListedLink(item: ListedLink): ListedLink {
  return {
    ...item,
    tags: Array.isArray(item.tags) ? item.tags : [],
    total_count: Number(item.total_count) || 0,
    score: Number(item.score) || 0,
  };
}

export function emptyFeedState(): FeedPageState {
  return { items: [], total: 0, reachedEnd: true };
}

export function shouldApplyTagFilter(current: string, next: string): boolean {
  return current !== next;
}

export function isCurrentFeedRequest(
  started: number,
  current: number,
): boolean {
  return started === current;
}
