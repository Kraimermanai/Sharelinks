"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthPanel } from "../../auth-panel";
import { SiteNav } from "../../site-nav";
import { UsernameLink } from "../../username-link";
import { useSession } from "../../use-session";
import { SeenToggle } from "../../seen-toggle";
import { VoteButtons } from "../../vote-buttons";
import { commentCountLabel, loadCommentCounts } from "@/lib/comments";
import { swedishError } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import { loadOwnVotes, loadProfileNames, type ProfileName } from "@/lib/feed-data";
import {
  addGroupMember,
  deleteOwnGroup,
  listGroupLinks,
  listGroupMembers,
  loadGroup,
  removeGroupMember,
  type GroupMember,
  type ShareGroup,
} from "@/lib/groups";
import type { ListedLink } from "@/lib/links";
import { deleteOwnLink } from "@/lib/links";
import { listOwnSeenIds, postLink } from "@/lib/moderation";
import { FORMAT_TAGS, TOPIC_TAGS, tagLabel, visiblePredefinedTags } from "@/lib/tags";
import { displayHost, safeExternalUrl } from "@/lib/safe-url";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import {
  validateLinkForm,
  validateMemberUsername,
  validatePostTags,
  type FieldErrors,
} from "@/lib/validation";
import { type VoteValue } from "@/lib/vote";

function promptSignIn(message: string) {
  const target = document.getElementById("logga-in");
  target?.scrollIntoView({ behavior: "smooth", block: "center" });
  const email = target?.querySelector("input");
  if (email instanceof HTMLInputElement) {
    email.focus();
  }
  return message;
}

export function GroupApp({ groupId }: { groupId: string }) {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const userId = signedIn ? session.userId : null;
  const configured = session.status !== "unconfigured";

  const [group, setGroup] = useState<ShareGroup | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [links, setLinks] = useState<ListedLink[]>([]);
  const [profiles, setProfiles] = useState<Record<string, ProfileName>>({});
  const [ownVotes, setOwnVotes] = useState<Record<string, VoteValue>>({});
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>(
    {},
  );
  const [seenIds, setSeenIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(() =>
    Boolean(getBrowserSupabaseClient()),
  );
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const isOwner = Boolean(group && userId && group.owner === userId);
  const isMember = Boolean(
    userId && members.some((member) => member.user_id === userId),
  );

  useEffect(() => {
    if (!getBrowserSupabaseClient()) {
      return;
    }
    let cancelled = false;

    async function run() {
      if (!signedIn) {
        setGroup(null);
        setMembers([]);
        setLinks([]);
        setMissing(true);
        setLoading(false);
        return;
      }
      try {
        const loaded = await loadGroup(groupId);
        if (cancelled) {
          return;
        }
        if (!loaded) {
          setGroup(null);
          setMembers([]);
          setLinks([]);
          setMissing(true);
          setError(null);
          return;
        }
        const [memberRows, feed] = await Promise.all([
          listGroupMembers(groupId),
          listGroupLinks(groupId),
        ]);
        const ids = feed.items.map((item) => item.id);
        const [names, votes, counts, seen] = await Promise.all([
          loadProfileNames(feed.items.map((item) => item.owner)),
          userId ? loadOwnVotes(userId, ids) : Promise.resolve({}),
          loadCommentCounts(ids).catch(() => ({})),
          userId
            ? listOwnSeenIds(ids).catch(() => new Set<string>())
            : Promise.resolve(new Set<string>()),
        ]);
        if (cancelled) {
          return;
        }
        setGroup(loaded);
        setMembers(memberRows);
        setLinks(feed.items);
        setProfiles(names);
        setOwnVotes(votes);
        setCommentCounts(counts);
        setSeenIds(seen);
        setMissing(false);
        setError(null);
      } catch (caught) {
        if (cancelled) {
          return;
        }
        setError(swedishError(caught, "Kunde inte hämta gruppen. Försök igen."));
        setGroup(null);
        setLinks([]);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [groupId, reloadKey, signedIn, userId]);

  function reload() {
    setLoading(true);
    setError(null);
    setMissing(false);
    setReloadKey((value) => value + 1);
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-6 dark:border-zinc-800 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <SiteNav />
          <h1 className="text-3xl font-semibold tracking-tight">
            {group ? group.name : "Grupp"}
          </h1>
          <p className="max-w-xl text-zinc-600 dark:text-zinc-400">
            Gruppens länkar, röster och kommentarer syns bara för medlemmar.
          </p>
        </div>
        <AuthPanel session={session} />
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Lägg till Supabase-URL och anon-nyckel för att visa gruppen.
        </p>
      ) : null}

      {configured && session.status === "signed-out" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Logga in för att se gruppen.
        </p>
      ) : null}

      {configured && loading ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Laddar grupp…</p>
      ) : null}

      {error ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
          <button
            type="button"
            onClick={() => reload()}
            className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
          >
            Försök igen
          </button>
        </div>
      ) : null}

      {missing && !loading ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Gruppen finns inte eller så är du inte medlem.
        </p>
      ) : null}

      {group && !loading ? (
        <>
          {isOwner ? (
            <MemberAdmin
              groupId={group.id}
              members={members}
              ownerId={group.owner}
              onChanged={() => reload()}
            />
          ) : (
            <section className="flex flex-col gap-2">
              <h2 className="text-lg font-medium">Medlemmar</h2>
              <ul className="flex flex-col gap-1 text-sm">
                {members.map((member) => (
                  <li key={member.user_id}>
                    <UsernameLink
                      username={member.username}
                      displayName={member.display_name}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {isMember ? (
            <GroupPostForm groupId={group.id} onPosted={() => reload()} />
          ) : (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Du kan läsa gruppen som administratör, men inte publicera här.
            </p>
          )}

          <section className="flex flex-col gap-4">
            <h2 className="text-lg font-medium">Gruppflöde</h2>
            {actionMessage ? (
              <p className="text-sm text-zinc-700 dark:text-zinc-300">
                {actionMessage}
              </p>
            ) : null}
            {links.length === 0 ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Inga länkar i gruppen ännu.
              </p>
            ) : (
              <ul className="flex flex-col gap-4">
                {links.map((link) => (
                  <GroupLinkCard
                    key={link.id}
                    link={link}
                    username={profiles[link.owner]?.username ?? "okänd"}
                    displayName={profiles[link.owner]?.display_name ?? ""}
                    commentCount={commentCounts[link.id] ?? 0}
                    ownVote={ownVotes[link.id] ?? 0}
                    signedIn={signedIn}
                    canWrite={isMember}
                    isOwner={userId === link.owner}
                    seen={seenIds.has(link.id)}
                    onSeenChange={(value) =>
                      setSeenIds((current) => {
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
                      setLinks((current) =>
                        current.map((item) =>
                          item.id === link.id ? { ...item, score } : item,
                        ),
                      )
                    }
                    onOwnVote={(value) =>
                      setOwnVotes((current) => ({ ...current, [link.id]: value }))
                    }
                    onDeleted={() => reload()}
                  />
                ))}
              </ul>
            )}
          </section>

          {isOwner ? (
            <DeleteGroupButton groupId={group.id} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function MemberAdmin({
  groupId,
  members,
  ownerId,
  onChanged,
}: {
  groupId: string;
  members: GroupMember[];
  ownerId: string;
  onChanged: () => void;
}) {
  const [username, setUsername] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const error = validateMemberUsername(username);
    setFormError(error);
    if (error) {
      return;
    }
    setPending(true);
    try {
      await addGroupMember(groupId, username.trim());
      setUsername("");
      onChanged();
    } catch (caught) {
      setFormError(swedishError(caught, "Kunde inte lägga till medlemmen."));
    } finally {
      setPending(false);
    }
  }

  async function onRemove(memberUsername: string) {
    setFormError(null);
    try {
      await removeGroupMember(groupId, memberUsername);
      onChanged();
    } catch (caught) {
      setFormError(swedishError(caught, "Kunde inte ta bort medlemmen."));
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <h2 className="text-lg font-medium">Medlemmar</h2>
      <ul className="flex flex-col gap-2 text-sm">
        {members.map((member) => (
          <li
            key={member.user_id}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <UsernameLink
              username={member.username}
              displayName={member.display_name}
            />
            {member.user_id === ownerId ? (
              <span className="text-zinc-600 dark:text-zinc-400">Ägare</span>
            ) : (
              <button
                type="button"
                onClick={() => void onRemove(member.username)}
                className="rounded-md border border-zinc-300 px-3 py-1 text-sm dark:border-zinc-700"
              >
                Ta bort
              </button>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={(event) => void onAdd(event)} className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-sm">
          Lägg till via användarnamn
          <input
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {pending ? "Lägger till…" : "Lägg till"}
        </button>
        {formError ? (
          <p className="text-sm text-red-700 dark:text-red-400">{formError}</p>
        ) : null}
      </form>
    </section>
  );
}

function GroupPostForm({
  groupId,
  onPosted,
}: {
  groupId: string;
  onPosted: () => void;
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

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateLinkForm({ url, title, description, tags: "" });
    const nextTagError = validatePostTags(topic, formats);
    setErrors(result.errors);
    setTagError(nextTagError);
    setFormError(null);
    if (!result.values || nextTagError) {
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
        isPublic: false,
        groupIds: [groupId],
      });
      setUrl("");
      setTitle("");
      setDescription("");
      setTopic("");
      setFormats([]);
      onPosted();
    } catch (caught) {
      setFormError(
        swedishError(caught, "Kunde inte publicera länken i gruppen."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <h2 className="text-lg font-medium">Dela en länk i gruppen</h2>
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
        <button
          type="submit"
          disabled={pending}
          className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {pending ? "Publicerar…" : "Publicera i gruppen"}
        </button>
        {formError ? (
          <p className="text-sm text-red-700 dark:text-red-400">{formError}</p>
        ) : null}
      </form>
    </section>
  );
}

function GroupLinkCard({
  link,
  username,
  displayName,
  commentCount,
  ownVote,
  signedIn,
  canWrite,
  isOwner,
  seen,
  onNeedSignIn,
  onScore,
  onOwnVote,
  onDeleted,
  onSeenChange,
}: {
  link: ListedLink;
  username: string;
  displayName: string;
  commentCount: number;
  ownVote: VoteValue;
  signedIn: boolean;
  canWrite: boolean;
  isOwner: boolean;
  seen: boolean;
  onNeedSignIn: (message: string) => void;
  onScore: (score: number) => void;
  onOwnVote: (value: VoteValue) => void;
  onDeleted: () => void;
  onSeenChange: (seen: boolean) => void;
}) {
  const href = safeExternalUrl(link.url);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function onDelete() {
    setPending(true);
    try {
      await deleteOwnLink(link.id);
      onDeleted();
    } catch (caught) {
      setMessage(swedishError(caught, "Kunde inte ta bort länken."));
      setPending(false);
      setConfirmDelete(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800 sm:flex-row">
      {canWrite ? (
        <VoteButtons
          linkId={link.id}
          score={link.score}
          ownVote={ownVote}
          signedIn={signedIn}
          onNeedSignIn={onNeedSignIn}
          onScore={onScore}
          onOwnVote={onOwnVote}
        />
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{link.score}</p>
      )}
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
            <span
              key={item.slug}
              className="min-h-8 rounded-full border border-zinc-300 px-3 py-1 text-xs dark:border-zinc-700"
            >
              {tagLabel(item.slug)}
            </span>
          ))}
        </div>
      ) : null}
      {signedIn && canWrite ? (
        <SeenToggle
          linkId={link.id}
          seen={seen}
          signedIn={signedIn}
          onNeedSignIn={onNeedSignIn}
          onChange={onSeenChange}
          onError={setMessage}
        />
      ) : null}
      {isOwner ? (
        confirmDelete ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => void onDelete()}
              className="rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {pending ? "Tar bort…" : "Bekräfta borttagning"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirmDelete(false)}
              className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
            >
              Avbryt
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
          >
            Ta bort
          </button>
        )
      ) : null}
      {message ? (
        <p className="text-sm text-zinc-700 dark:text-zinc-300">{message}</p>
      ) : null}
      </div>
    </li>
  );
}

function DeleteGroupButton({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onDelete() {
    setPending(true);
    try {
      await deleteOwnGroup(groupId);
      router.push("/groups");
    } catch (caught) {
      setError(swedishError(caught, "Kunde inte ta bort gruppen."));
      setPending(false);
      setConfirm(false);
    }
  }

  return (
    <section className="flex flex-col gap-2">
      {confirm ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => void onDelete()}
            className="rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {pending ? "Tar bort…" : "Bekräfta borttagning av gruppen"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => setConfirm(false)}
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
          >
            Avbryt
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirm(true)}
          className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
        >
          Ta bort gruppen
        </button>
      )}
      {error ? (
        <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
      ) : null}
    </section>
  );
}
