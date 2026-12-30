"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { AuthPanel } from "./auth-panel";
import { SiteNav } from "./site-nav";
import { UsernameLink } from "./username-link";
import { useSession } from "./use-session";
import { VoteButtons } from "./vote-buttons";
import { commentCountLabel, loadCommentCounts } from "@/lib/comments";
import { swedishError } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import {
  applyListPage,
  emptyFeedState,
  FEED_PAGE_SIZE,
  isCurrentFeedRequest,
  shouldApplyTagFilter,
  type FeedPageState,
} from "@/lib/feed";
import {
  loadOwnVotes,
  loadProfileNames,
  type ProfileName,
} from "@/lib/feed-data";
import { listOwnGroups, type ShareGroup } from "@/lib/groups";
import {
  deleteOwnLink,
  listLinks,
  reportLink,
  type LinkSort,
  type ListedLink,
} from "@/lib/links";
import {
  listOwnBookmarkIds,
  listOwnSeenIds,
  markLinkSeen,
  postLink,
  setLinkBookmark,
} from "@/lib/moderation";
import {
  FORMAT_TAGS,
  TOPIC_TAGS,
  tagLabel,
  visiblePredefinedTags,
} from "@/lib/tags";
import { displayHost, safeExternalUrl } from "@/lib/safe-url";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import {
  GROUPS_PER_SHARE_MAX,
  validateLinkForm,
  validatePostTags,
  validateReportReason,
  validateSearch,
  type FieldErrors,
} from "@/lib/validation";
import { type VoteValue } from "@/lib/vote";

const SORTS: { value: LinkSort; label: string }[] = [
  { value: "latest", label: "Senaste" },
  { value: "top", label: "Högst betyg" },
  { value: "trending", label: "Trending" },
];

function promptSignIn(message: string) {
  const target = document.getElementById("logga-in");
  target?.scrollIntoView({ behavior: "smooth", block: "center" });
  const email = target?.querySelector("input");
  if (email instanceof HTMLInputElement) {
    email.focus();
  }
  return message;
}

export function ShareLinksApp() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const userId = signedIn ? session.userId : null;

  const [sort, setSort] = useState<LinkSort>("latest");
  const [tag, setTag] = useState("");
  const [unseenOnly, setUnseenOnly] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [feed, setFeed] = useState<FeedPageState>(emptyFeedState);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Record<string, ProfileName>>({});
  const [ownVotes, setOwnVotes] = useState<Record<string, VoteValue>>({});
  const [seenIds, setSeenIds] = useState<Set<string>>(new Set());
  const [bookmarkIds, setBookmarkIds] = useState<Set<string>>(new Set());
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>(
    {},
  );
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const requestId = useRef(0);

  const configured = session.status !== "unconfigured";

  const hydrateExtras = useCallback(
    async (
      items: ListedLink[],
      replace: boolean,
      startedRequest: number,
    ) => {
      const ids = items.map((item) => item.id);
      const [names, votes, counts, seen, bookmarks] = await Promise.all([
        loadProfileNames(items.map((item) => item.owner)),
        userId
          ? loadOwnVotes(userId, ids)
          : Promise.resolve({}),
        loadCommentCounts(ids).catch(() => ({})),
        userId ? listOwnSeenIds(ids).catch(() => new Set<string>()) : Promise.resolve(new Set<string>()),
        userId
          ? listOwnBookmarkIds(ids).catch(() => new Set<string>())
          : Promise.resolve(new Set<string>()),
      ]);
      if (!isCurrentFeedRequest(startedRequest, requestId.current)) {
        return;
      }
      setProfiles((current) => (replace ? names : { ...current, ...names }));
      setOwnVotes((current) => (replace ? votes : { ...current, ...votes }));
      setCommentCounts((current) =>
        replace ? counts : { ...current, ...counts },
      );
      setSeenIds((current) => (replace ? seen : new Set([...current, ...seen])));
      setBookmarkIds((current) =>
        replace ? bookmarks : new Set([...current, ...bookmarks]),
      );
    },
    [userId],
  );

  useEffect(() => {
    if (!getBrowserSupabaseClient()) {
      return;
    }
    const currentRequest = ++requestId.current;
    let cancelled = false;

    async function run() {
      try {
        const page = await listLinks({
          sort,
          tag: tag || null,
          search: search || null,
          limit: FEED_PAGE_SIZE,
          offset: 0,
          unseen: unseenOnly,
        });
        if (cancelled || currentRequest !== requestId.current) {
          return;
        }
        setFeed(applyListPage(emptyFeedState(), page));
        setFeedError(null);
        await hydrateExtras(page.items, true, currentRequest);
      } catch (error) {
        if (cancelled || !isCurrentFeedRequest(currentRequest, requestId.current)) {
          return;
        }
        setFeedError(
          swedishError(error, "Kunde inte hämta länkar. Försök igen."),
        );
        setFeed(emptyFeedState());
      } finally {
        if (
          !cancelled &&
          isCurrentFeedRequest(currentRequest, requestId.current)
        ) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [hydrateExtras, reloadKey, search, sort, tag, unseenOnly, userId]);

  function reloadFeed() {
    setLoading(true);
    setLoadingMore(false);
    setFeedError(null);
    setReloadKey((value) => value + 1);
  }

  function applyTagFilter(next: string) {
    if (!shouldApplyTagFilter(tag, next)) {
      return;
    }
    setLoading(true);
    setLoadingMore(false);
    setTag(next);
  }

  async function loadMore() {
    if (!getBrowserSupabaseClient() || loadingMore || feed.reachedEnd) {
      return;
    }
    const currentRequest = ++requestId.current;
    setLoadingMore(true);
    try {
      const page = await listLinks({
        sort,
        tag: tag || null,
        search: search || null,
        limit: FEED_PAGE_SIZE,
        offset: feed.items.length,
        unseen: unseenOnly,
      });
      if (currentRequest !== requestId.current) {
        return;
      }
      setFeed((previous) => applyListPage(previous, page));
      await hydrateExtras(page.items, false, currentRequest);
    } catch (error) {
      if (!isCurrentFeedRequest(currentRequest, requestId.current)) {
        return;
      }
      setFeedError(swedishError(error, "Kunde inte hämta fler länkar."));
    } finally {
      if (isCurrentFeedRequest(currentRequest, requestId.current)) {
        setLoadingMore(false);
      }
    }
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const error = validateSearch(searchInput);
    if (error) {
      setSearchError(error);
      return;
    }
    setSearchError(null);
    const next = searchInput.trim();
    if (next === search) {
      reloadFeed();
      return;
    }
    setLoading(true);
    setLoadingMore(false);
    setSearch(next);
  }

  const emptyLabel = useMemo(() => {
    if (search || tag || unseenOnly) {
      return "Inga länkar matchade.";
    }
    return "Inga länkar ännu.";
  }, [search, tag, unseenOnly]);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-6 dark:border-zinc-800 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <SiteNav />
          <h1 className="text-3xl font-semibold tracking-tight">ShareLinks</h1>
          <p className="max-w-xl text-zinc-600 dark:text-zinc-400">
            Dela, tagga, rösta och kommentera länkar. Utloggade kan läsa flödet.
          </p>
        </div>
        <AuthPanel session={session} />
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Lägg till Supabase-URL och anon-nyckel för att visa flödet.
        </p>
      ) : (
        <>
          <PostLinkForm
            signedIn={signedIn}
            sessionReady={session.status !== "loading"}
            onPosted={async () => {
              reloadFeed();
            }}
            onNeedSignIn={() =>
              setActionMessage(promptSignIn("Logga in för att publicera en länk."))
            }
          />

          <section className="flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                {SORTS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      if (sort === option.value) {
                        return;
                      }
                      setLoading(true);
                      setLoadingMore(false);
                      setSort(option.value);
                    }}
                    className={`rounded-md border px-3 py-2 text-sm ${
                      sort === option.value
                        ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                        : "border-zinc-300 dark:border-zinc-700"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                  Ämne eller format
                  <select
                    value={tag}
                    onChange={(event) => {
                      applyTagFilter(event.target.value);
                    }}
                    className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
                  >
                    <option value="">Alla</option>
                    <optgroup label="Ämne">
                      {TOPIC_TAGS.map((item) => (
                        <option key={item.slug} value={item.slug}>
                          {item.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Format">
                      {FORMAT_TAGS.map((item) => (
                        <option key={item.slug} value={item.slug}>
                          {item.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                {signedIn ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={unseenOnly}
                      onChange={(event) => {
                        setLoading(true);
                        setLoadingMore(false);
                        setUnseenOnly(event.target.checked);
                      }}
                    />
                    Osedda
                  </label>
                ) : null}
                <form
                  onSubmit={onSearch}
                  className="flex min-w-0 flex-[2] flex-col gap-1 text-sm"
                >
                  <label className="flex flex-col gap-1">
                    Sök
                    <span className="flex gap-2">
                      <input
                        type="search"
                        value={searchInput}
                        onChange={(event) => setSearchInput(event.target.value)}
                        className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
                      />
                      <button
                        type="submit"
                        className="rounded-md border border-zinc-300 px-3 py-2 dark:border-zinc-700"
                      >
                        Sök
                      </button>
                    </span>
                  </label>
                  {searchError ? (
                    <p className="text-sm text-red-700 dark:text-red-400">
                      {searchError}
                    </p>
                  ) : null}
                </form>
              </div>
            </div>

            {actionMessage ? (
              <p className="text-sm text-zinc-700 dark:text-zinc-300">
                {actionMessage}
              </p>
            ) : null}

            {loading ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Laddar länkar…
              </p>
            ) : null}

            {feedError ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-red-700 dark:text-red-400">{feedError}</p>
                <button
                  type="button"
                  onClick={() => reloadFeed()}
                  className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
                >
                  Försök igen
                </button>
              </div>
            ) : null}

            {!loading && !feedError && feed.items.length === 0 ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">{emptyLabel}</p>
            ) : null}

            <ul className="flex flex-col gap-4">
              {!loading
                ? feed.items.map((link) => (
                <LinkCard
                  key={link.id}
                  link={link}
                  username={profiles[link.owner]?.username ?? "okänd"}
                  displayName={profiles[link.owner]?.display_name ?? ""}
                  commentCount={commentCounts[link.id] ?? 0}
                  ownVote={ownVotes[link.id] ?? 0}
                  signedIn={signedIn}
                  isOwner={userId === link.owner}
                  seen={seenIds.has(link.id)}
                  bookmarked={bookmarkIds.has(link.id)}
                  onSeen={() =>
                    setSeenIds((current) => new Set([...current, link.id]))
                  }
                  onBookmark={(value) =>
                    setBookmarkIds((current) => {
                      const next = new Set(current);
                      if (value) {
                        next.add(link.id);
                      } else {
                        next.delete(link.id);
                      }
                      return next;
                    })
                  }
                  onNeedSignIn={(text) => setActionMessage(promptSignIn(text))}
                  onScore={(score) =>
                    setFeed((current) => ({
                      ...current,
                      items: current.items.map((item) =>
                        item.id === link.id ? { ...item, score } : item,
                      ),
                    }))
                  }
                  onOwnVote={(value) =>
                    setOwnVotes((current) => ({ ...current, [link.id]: value }))
                  }
                  onDeleted={() => {
                    setFeed((current) => ({
                      items: current.items.filter((item) => item.id !== link.id),
                      total: Math.max(0, current.total - 1),
                      reachedEnd: current.reachedEnd,
                    }));
                    setReloadKey((value) => value + 1);
                  }}
                  onTagClick={(name) => {
                    applyTagFilter(name);
                  }}
                />
              ))
                : null}
            </ul>

            {!loading && !feed.reachedEnd && feed.items.length > 0 ? (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-sm disabled:opacity-60 dark:border-zinc-700"
              >
                {loadingMore ? "Laddar…" : "Visa fler"}
              </button>
            ) : null}
          </section>
        </>
      )}

      {!configured ? null : session.status === "signed-out" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Logga in för att publicera, rösta, kommentera, rapportera eller ta
          bort egna länkar.
        </p>
      ) : null}
    </div>
  );
}

function PostLinkForm({
  signedIn,
  sessionReady,
  onPosted,
  onNeedSignIn,
}: {
  signedIn: boolean;
  sessionReady: boolean;
  onPosted: () => Promise<void>;
  onNeedSignIn: () => void;
}) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [topic, setTopic] = useState("");
  const [formats, setFormats] = useState<string[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [tagError, setTagError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [groups, setGroups] = useState<ShareGroup[]>([]);
  const [sharePublic, setSharePublic] = useState(true);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);

  useEffect(() => {
    if (!signedIn) {
      return;
    }
    let cancelled = false;
    async function run() {
      try {
        const rows = await listOwnGroups();
        if (!cancelled) {
          setGroups(rows);
        }
      } catch {
        if (!cancelled) {
          setGroups([]);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  const visibleGroups = signedIn ? groups : [];

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionReady) {
      return;
    }
    if (!signedIn) {
      onNeedSignIn();
      return;
    }

    const result = validateLinkForm({ url, title, description, tags: "" });
    const nextTagError = validatePostTags(topic, formats);
    setErrors(result.errors);
    setTagError(nextTagError);
    setFormError(null);
    setSuccess(null);
    if (!result.values || nextTagError) {
      return;
    }

    if (!sharePublic && selectedGroups.length === 0) {
      setFormError("Välj att publicera publikt eller i minst en grupp.");
      return;
    }
    if (selectedGroups.length > GROUPS_PER_SHARE_MAX) {
      setFormError(`En länk kan delas till högst ${GROUPS_PER_SHARE_MAX} grupper.`);
      return;
    }

    setPending(true);
    try {
      await postLink({
        url: result.values.url,
        title: result.values.title,
        description: result.values.description,
        topic,
        formats,
        isPublic: sharePublic,
        groupIds: selectedGroups,
      });
      setUrl("");
      setTitle("");
      setDescription("");
      setTopic("");
      setFormats([]);
      setSelectedGroups([]);
      setSharePublic(true);
      setSuccess(
        sharePublic
          ? "Länken publicerades."
          : "Länken delades till de valda grupperna.",
      );
      await onPosted();
    } catch (error) {
      setFormError(
        swedishError(error, "Kunde inte publicera länken. Kontrollera fälten."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <h2 className="text-lg font-medium">Publicera en länk</h2>
      {!signedIn && sessionReady ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Logga in för att publicera en länk.
        </p>
      ) : null}
      <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          URL
          <input
            type="text"
            inputMode="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
          />
          {errors.url ? (
            <span className="text-red-700 dark:text-red-400">{errors.url}</span>
          ) : null}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Titel
          <input
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
          />
          {errors.title ? (
            <span className="text-red-700 dark:text-red-400">{errors.title}</span>
          ) : null}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Beskrivning
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
          />
          {errors.description ? (
            <span className="text-red-700 dark:text-red-400">
              {errors.description}
            </span>
          ) : null}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Ämne
          <select
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
          >
            <option value="">Välj ämne</option>
            {TOPIC_TAGS.map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend>Format (högst två)</legend>
          {FORMAT_TAGS.map((item) => (
            <label key={item.slug} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={formats.includes(item.slug)}
                onChange={(event) => {
                  setFormats((current) => {
                    if (event.target.checked) {
                      if (current.length >= 2) {
                        return current;
                      }
                      return [...current, item.slug];
                    }
                    return current.filter((slug) => slug !== item.slug);
                  });
                }}
              />
              {item.label}
            </label>
          ))}
        </fieldset>
        {tagError ? (
          <span className="text-sm text-red-700 dark:text-red-400">{tagError}</span>
        ) : null}
        {signedIn ? (
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend>Synlighet</legend>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={sharePublic}
                onChange={(event) => setSharePublic(event.target.checked)}
              />
              Visa i det publika flödet
            </label>
            {visibleGroups.length > 0 ? (
              <div className="flex flex-col gap-1">
                <p>Dela även till grupper</p>
                {visibleGroups.map((group) => (
                  <label key={group.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedGroups.includes(group.id)}
                      onChange={(event) => {
                        setSelectedGroups((current) =>
                          event.target.checked
                            ? [...current, group.id]
                            : current.filter((id) => id !== group.id),
                        );
                      }}
                    />
                    {group.name}
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-zinc-600 dark:text-zinc-400">
                Skapa en grupp för att dela länkar privat.
              </p>
            )}
          </fieldset>
        ) : null}
        <button
          type="submit"
          disabled={pending || !sessionReady}
          className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {pending ? "Publicerar…" : "Publicera"}
        </button>
        {formError ? (
          <p className="text-sm text-red-700 dark:text-red-400">{formError}</p>
        ) : null}
        {success ? (
          <p className="text-sm text-zinc-700 dark:text-zinc-300">{success}</p>
        ) : null}
      </form>
    </section>
  );
}

function LinkCard({
  link,
  username,
  displayName,
  commentCount,
  ownVote,
  signedIn,
  isOwner,
  seen,
  bookmarked,
  onNeedSignIn,
  onScore,
  onOwnVote,
  onDeleted,
  onTagClick,
  onSeen,
  onBookmark,
}: {
  link: ListedLink;
  username: string;
  displayName: string;
  commentCount: number;
  ownVote: VoteValue;
  signedIn: boolean;
  isOwner: boolean;
  seen: boolean;
  bookmarked: boolean;
  onNeedSignIn: (message: string) => void;
  onScore: (score: number) => void;
  onOwnVote: (value: VoteValue) => void;
  onDeleted: () => void;
  onTagClick: (tag: string) => void;
  onSeen: () => void;
  onBookmark: (value: boolean) => void;
}) {
  const href = safeExternalUrl(link.url);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportPending, setReportPending] = useState(false);
  const [cardMessage, setCardMessage] = useState<string | null>(null);

  async function onDelete() {
    if (!signedIn || !isOwner) {
      return;
    }
    setDeletePending(true);
    setCardMessage(null);
    try {
      await deleteOwnLink(link.id);
      onDeleted();
    } catch (error) {
      setCardMessage(swedishError(error, "Kunde inte ta bort länken."));
      setDeletePending(false);
      setConfirmDelete(false);
    }
  }

  async function onReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!signedIn) {
      onNeedSignIn("Logga in för att rapportera en länk.");
      return;
    }
    const error = validateReportReason(reason);
    if (error) {
      setReportError(error);
      return;
    }
    setReportPending(true);
    setReportError(null);
    try {
      await reportLink(link.id, reason.trim());
      setReason("");
      setReportOpen(false);
      setCardMessage("Tack, rapporten är skickad.");
    } catch (error) {
      setReportError(swedishError(error, "Kunde inte skicka rapporten."));
    } finally {
      setReportPending(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800 sm:flex-row">
      <VoteButtons
        linkId={link.id}
        score={link.score}
        ownVote={ownVote}
        signedIn={signedIn}
        onNeedSignIn={onNeedSignIn}
        onScore={onScore}
        onOwnVote={onOwnVote}
      />

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-words text-lg font-medium underline-offset-2 hover:underline"
          >
            {link.title}
          </a>
        ) : (
          <p className="break-words text-lg font-medium">{link.title}</p>
        )}
        <p className="break-all text-sm text-zinc-600 dark:text-zinc-400">
          {href ? displayHost(href) : link.url}
        </p>
        {link.description ? (
          <p className="whitespace-pre-wrap break-words text-sm leading-6">
            {link.description}
          </p>
        ) : null}
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <UsernameLink username={username} displayName={displayName} /> ·{" "}
          {formatDate(link.created_at)}
        </p>
        <p className="text-sm">
          <Link
            href={`/links/${link.id}`}
            className="underline-offset-2 hover:underline"
          >
            {commentCountLabel(commentCount)}
          </Link>
        </p>
        {visiblePredefinedTags(link.tags).length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {visiblePredefinedTags(link.tags).map((item) => (
              <button
                key={item.slug}
                type="button"
                onClick={() => onTagClick(item.slug)}
                className="min-h-8 rounded-full border border-zinc-300 px-3 py-1 text-xs dark:border-zinc-700"
              >
                {tagLabel(item.slug)}
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 pt-1">
          {isOwner ? (
            confirmDelete ? (
              <>
                <button
                  type="button"
                  disabled={deletePending}
                  onClick={() => void onDelete()}
                  className="rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
                >
                  {deletePending ? "Tar bort…" : "Bekräfta borttagning"}
                </button>
                <button
                  type="button"
                  disabled={deletePending}
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
                >
                  Avbryt
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
              >
                Ta bort
              </button>
            )
          ) : null}
          <button
            type="button"
            onClick={() => {
              if (!signedIn) {
                onNeedSignIn("Logga in för att rapportera en länk.");
                return;
              }
              setReportOpen((open) => !open);
              setReportError(null);
            }}
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
          >
            Rapportera
          </button>
          {signedIn ? (
            <>
              <button
                type="button"
                disabled={seen}
                onClick={() => {
                  void markLinkSeen(link.id)
                    .then(onSeen)
                    .catch((error) =>
                      setCardMessage(
                        swedishError(error, "Kunde inte markera länken som sedd."),
                      ),
                    );
                }}
                className="rounded-md border border-zinc-300 px-3 py-2 text-sm disabled:opacity-60 dark:border-zinc-700"
              >
                {seen ? "Sedd" : "Markera som sedd"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !bookmarked;
                  void setLinkBookmark(link.id, next)
                    .then(() => onBookmark(next))
                    .catch((error) =>
                      setCardMessage(
                        swedishError(error, "Kunde inte uppdatera bokmärket."),
                      ),
                    );
                }}
                className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
              >
                {bookmarked ? "Ta bort bokmärke" : "Spara bokmärke"}
              </button>
            </>
          ) : null}
        </div>

        {reportOpen ? (
          <form
            onSubmit={(event) => void onReport(event)}
            className="flex flex-col gap-2"
          >
            <label className="flex flex-col gap-1 text-sm">
              Anledning
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={2}
                className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
              />
            </label>
            {reportError ? (
              <p className="text-sm text-red-700 dark:text-red-400">{reportError}</p>
            ) : null}
            <button
              type="submit"
              disabled={reportPending}
              className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {reportPending ? "Skickar…" : "Skicka rapport"}
            </button>
          </form>
        ) : null}

        {cardMessage ? (
          <p className="text-sm text-zinc-700 dark:text-zinc-300">{cardMessage}</p>
        ) : null}
      </div>
    </li>
  );
}
