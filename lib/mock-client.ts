import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MOCK_BOOKMARK_IDS,
  MOCK_COMMENTS,
  MOCK_GROUP_ID,
  MOCK_GROUP_LINKS,
  MOCK_GROUPS,
  MOCK_INVITE_TOKEN,
  MOCK_LINKS,
  MOCK_MEMBERS,
  MOCK_PROFILE_NAMES,
  MOCK_PROFILES,
  MOCK_SEEN_IDS,
  MOCK_USER_ID,
  MOCK_VOTES,
} from "./mock-data";
import type { ListedLink } from "./links";

function mockSearchParam(name: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return new URLSearchParams(window.location.search).get(name);
}

function mockSignedOut(): boolean {
  return mockSearchParam("session") === "signed-out";
}

function mockAdmin(): boolean {
  return mockSearchParam("admin") === "1";
}

type Row = Record<string, unknown>;

type QueryResult = {
  data: unknown;
  error: null;
};

class MockQuery {
  private filters: Array<(row: Row) => boolean> = [];
  private orderings: Array<{ column: string; ascending: boolean }> = [];
  private limitCount: number | null = null;
  private selected = "*";

  constructor(private readonly table: string) {}

  select(columns = "*") {
    this.selected = columns;
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }

  in(column: string, values: unknown[]) {
    const set = new Set(values);
    this.filters.push((row) => set.has(row[column]));
    return this;
  }

  is(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }

  not(column: string, operator: string, value: unknown) {
    if (operator === "is") {
      this.filters.push((row) => row[column] !== value);
    }
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orderings.push({
      column,
      ascending: options?.ascending !== false,
    });
    return this;
  }

  limit(count: number) {
    this.limitCount = count;
    return this;
  }

  maybeSingle() {
    const rows = this.rows();
    return Promise.resolve({ data: rows[0] ?? null, error: null });
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?:
      | ((value: QueryResult) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return Promise.resolve({ data: this.rows(), error: null }).then(
      onfulfilled,
      onrejected,
    );
  }

  private rows(): Row[] {
    let rows = tableRows(this.table).filter((row) =>
      this.filters.every((filter) => filter(row)),
    );
    for (const ordering of [...this.orderings].reverse()) {
      rows = [...rows].sort((a, b) => {
        const left = String(a[ordering.column] ?? "");
        const right = String(b[ordering.column] ?? "");
        return ordering.ascending
          ? left.localeCompare(right)
          : right.localeCompare(left);
      });
    }
    if (this.limitCount !== null) {
      rows = rows.slice(0, this.limitCount);
    }
    if (this.selected === "*") {
      return rows;
    }
    const columns = this.selected.split(",").map((part) => part.trim());
    return rows.map((row) => {
      const next: Row = {};
      for (const column of columns) {
        next[column] = row[column];
      }
      return next;
    });
  }
}

function tableRows(table: string): Row[] {
  if (table === "profiles") {
    return Object.values(MOCK_PROFILES).map((profile) => ({ ...profile }));
  }
  if (table === "links") {
    return [...MOCK_LINKS, ...MOCK_GROUP_LINKS].map((link) => ({
      ...link,
      group_id: MOCK_GROUP_LINKS.some((item) => item.id === link.id)
        ? MOCK_GROUP_ID
        : null,
      hidden_at: null,
    }));
  }
  if (table === "comments") {
    return Object.values(MOCK_COMMENTS).flatMap((rows) =>
      rows.map((row) => ({ ...row })),
    );
  }
  if (table === "votes") {
    return Object.entries(MOCK_VOTES).map(([link_id, value]) => ({
      user_id: MOCK_USER_ID,
      link_id,
      value,
    }));
  }
  if (table === "groups") {
    return MOCK_GROUPS.map((group) => ({ ...group }));
  }
  if (table === "group_members") {
    return MOCK_GROUPS.flatMap((group) =>
      MOCK_MEMBERS.map((member) => ({
        group_id: group.id,
        user_id: member.user_id,
      })),
    );
  }
  if (table === "link_tags") {
    return [...MOCK_LINKS, ...MOCK_GROUP_LINKS].flatMap((link) =>
      link.tags.map((tag) => ({ link_id: link.id, tag_id: tag, name: tag })),
    );
  }
  if (table === "tags") {
    const names = new Set(
      [...MOCK_LINKS, ...MOCK_GROUP_LINKS].flatMap((link) => link.tags),
    );
    return [...names].map((name) => ({
      id: name,
      name,
      slug: name,
      kind: "topic",
    }));
  }
  return [];
}

function listedPage(
  items: ListedLink[],
  limit: number,
  offset: number,
): ListedLink[] {
  const total = items.length;
  return items.slice(offset, offset + limit).map((item) => ({
    ...item,
    total_count: total,
  }));
}

function filterPublicLinks(options: {
  sort?: string;
  tag?: string | null;
  search?: string | null;
  unseen?: boolean;
}): ListedLink[] {
  let items = [...MOCK_LINKS];
  if (options.tag) {
    items = items.filter((item) => item.tags.includes(options.tag as string));
  }
  if (options.search) {
    const needle = options.search.toLowerCase();
    items = items.filter(
      (item) =>
        item.title.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle) ||
        item.url.toLowerCase().includes(needle),
    );
  }
  if (options.unseen) {
    items = items.filter((item) => !MOCK_SEEN_IDS.has(item.id));
  }
  if (options.sort === "top") {
    items.sort((a, b) => b.score - a.score);
  } else if (options.sort === "trending") {
    items.sort((a, b) => b.score - a.score);
  } else {
    items.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  return items;
}

async function rpc(name: string, args: Record<string, unknown> = {}) {
  if (name === "list_links") {
    const items = filterPublicLinks({
      sort: String(args.p_sort ?? "latest"),
      tag: (args.p_tag as string | null) ?? null,
      search: (args.p_search as string | null) ?? null,
      unseen: Boolean(args.p_unseen),
    });
    return {
      data: listedPage(
        items,
        Number(args.p_limit ?? 20),
        Number(args.p_offset ?? 0),
      ),
      error: null,
    };
  }
  if (name === "list_group_links") {
    const groupId = String(args.p_group_id ?? "");
    const items = groupId === MOCK_GROUP_ID ? MOCK_GROUP_LINKS : [];
    return {
      data: listedPage(
        items,
        Number(args.p_limit ?? 20),
        Number(args.p_offset ?? 0),
      ),
      error: null,
    };
  }
  if (name === "list_own_bookmarks") {
    const items = MOCK_LINKS.filter((item) => MOCK_BOOKMARK_IDS.has(item.id));
    return {
      data: listedPage(
        items,
        Number(args.p_limit ?? 20),
        Number(args.p_offset ?? 0),
      ),
      error: null,
    };
  }
  if (name === "list_own_seen_ids") {
    const ids = (args.p_link_ids as string[]) ?? [];
    return {
      data: ids.filter((id) => MOCK_SEEN_IDS.has(id)),
      error: null,
    };
  }
  if (name === "list_own_bookmark_ids") {
    const ids = (args.p_link_ids as string[]) ?? [];
    return {
      data: ids.filter((id) => MOCK_BOOKMARK_IDS.has(id)),
      error: null,
    };
  }
  if (name === "get_profile_by_username") {
    const username = String(args.p_username ?? "").toLowerCase();
    const profile = Object.values(MOCK_PROFILES).find(
      (row) => row.username.toLowerCase() === username,
    );
    return { data: profile ?? null, error: null };
  }
  if (name === "current_user_is_admin") {
    return { data: mockAdmin(), error: null };
  }
  if (name === "can_write_link") {
    return { data: true, error: null };
  }
  if (name === "set_link_preview") {
    return { data: { id: args.p_link_id }, error: null };
  }
  if (name === "post_link") {
    return {
      data: { id: MOCK_LINKS[0].id },
      error: null,
    };
  }
  if (name === "list_group_members") {
    return { data: MOCK_MEMBERS, error: null };
  }
  if (name === "list_group_invites") {
    return {
      data: [
        {
          id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
          created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
          expires_at: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      error: null,
    };
  }
  if (name === "create_group_invite") {
    return {
      data: [
        {
          id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd2",
          token: MOCK_INVITE_TOKEN,
          created_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      error: null,
    };
  }
  if (name === "revoke_group_invite" || name === "leave_group") {
    return { data: true, error: null };
  }
  if (name === "accept_group_invite") {
    const token = String(args.p_token ?? "");
    if (token === MOCK_INVITE_TOKEN) {
      return { data: MOCK_GROUP_ID, error: null };
    }
    return { data: null, error: null };
  }
  if (name === "list_open_reports") {
    return { data: [], error: null };
  }
  return { data: null, error: null };
}

export function createMockSupabaseClient(): SupabaseClient {
  const client = {
    from(table: string) {
      return new MockQuery(table);
    },
    rpc,
    auth: {
      async getSession() {
        if (mockSignedOut()) {
          return { data: { session: null }, error: null };
        }
        return {
          data: {
            session: {
              access_token: "mock-access-token",
              user: {
                id: MOCK_USER_ID,
                email: "ada@example.com",
              },
            },
          },
          error: null,
        };
      },
      onAuthStateChange() {
        return {
          data: { subscription: { unsubscribe() {} } },
        };
      },
      async signOut() {
        return { error: null };
      },
      async signInWithOtp() {
        return { error: null };
      },
      async signInWithOAuth() {
        return { error: null };
      },
    },
  };
  return client as unknown as SupabaseClient;
}

export { MOCK_PROFILE_NAMES };
