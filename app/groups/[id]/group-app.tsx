"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Favicon } from "../../favicon";
import { LinkPreviewBlock } from "../../link-preview";
import { EmptyView, ErrorView, FeedSkeleton } from "../../status-views";
import { FormatPicker, TopicPicker } from "../../tag-picker";
import { UsernameLink } from "../../username-link";
import { useSession } from "../../use-session";
import { SeenToggle } from "../../seen-toggle";
import { VoteButtons } from "../../vote-buttons";
import { commentCountLabel, loadCommentCounts } from "@/lib/comments";
import { swedishError } from "@/lib/errors";
import { RelativeTime } from "../../relative-time";
import { loadOwnVotes, loadProfileNames, type ProfileName } from "@/lib/feed-data";
import {
  addGroupMember,
  createGroupInvite,
  deleteOwnGroup,
  leaveGroup,
  listGroupInvites,
  listGroupLinks,
  listGroupMembers,
  loadGroup,
  removeGroupMember,
  revokeGroupInvite,
  type GroupInvite,
  type GroupMember,
  type ShareGroup,
} from "@/lib/groups";
import type { ListedLink } from "@/lib/links";
import { deleteOwnLink } from "@/lib/links";
import { listOwnSeenIds, postLink } from "@/lib/moderation";
import {
  loadLinkPreviews,
  mergeLinkPreviews,
  postedLinkId,
  requestLinkPreview,
} from "@/lib/preview";
import { tagLabel, visiblePredefinedTags } from "@/lib/tags";
import { safeExternalUrl } from "@/lib/safe-url";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import {
  validateLinkForm,
  validateMemberUsername,
  validatePostTags,
  type FieldErrors,
} from "@/lib/validation";
import { type VoteValue } from "@/lib/vote";

function promptSignIn(message: string) {
  window.dispatchEvent(new Event("sharelinks-open-auth"));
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
        const previews = await loadLinkPreviews(
          feed.items.map((item) => item.id),
        ).catch(() => ({}));
        const items = mergeLinkPreviews(feed.items, previews);
        const ids = items.map((item) => item.id);
        const [names, votes, counts, seen] = await Promise.all([
          loadProfileNames(items.map((item) => item.owner)),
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
        setLinks(items);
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
    <div className="sl-shell">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          {group ? group.name : "Grupp"}
        </h1>
        <p className="max-w-xl sl-muted">
          Gruppens länkar, röster och kommentarer syns bara för medlemmar.
        </p>
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm sl-muted">
          Lägg till Supabase-URL och anon-nyckel för att visa gruppen.
        </p>
      ) : null}

      {configured && session.status === "signed-out" ? (
        <p className="text-sm sl-muted">
          Logga in för att se gruppen.
        </p>
      ) : null}

      {configured && loading ? <FeedSkeleton label="Laddar grupp…" /> : null}

      {error ? <ErrorView message={error} onRetry={() => reload()} /> : null}

      {missing && !loading ? (
        <EmptyView title="Gruppen finns inte eller så är du inte medlem.">
          Be gruppägaren lägga till dig om du ska ha åtkomst.
        </EmptyView>
      ) : null}

      {group && !loading ? (
        <>
          {isOwner ? (
            <>
              <MemberAdmin
                groupId={group.id}
                members={members}
                ownerId={group.owner}
                onChanged={() => reload()}
              />
              <InviteAdmin groupId={group.id} />
            </>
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
            <p className="text-sm sl-muted">
              Du kan läsa gruppen som administratör, men inte publicera här.
            </p>
          )}

          <section className="flex flex-col gap-4">
            <h2 className="text-lg font-medium">Gruppflöde</h2>
            {actionMessage ? (
              <p className="text-sm ">
                {actionMessage}
              </p>
            ) : null}
            {links.length === 0 ? (
              <EmptyView title="Inga länkar i gruppen ännu.">
                Dela den första länken med gruppen.
              </EmptyView>
            ) : (
              <ul className="flex flex-col gap-4">
                {links.map((link) => (
                  <GroupLinkCard
                    key={link.id}
                    groupId={group.id}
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
            <>
              <p className="text-sm sl-muted">
                Som ägare kan du inte lämna gruppen. Ta bort gruppen i stället.
              </p>
              <DeleteGroupButton groupId={group.id} />
            </>
          ) : isMember ? (
            <LeaveGroupButton groupId={group.id} />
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
    <section className="flex flex-col gap-3 sl-card p-4">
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
              <span className="sl-muted">Ägare</span>
            ) : (
              <button
                type="button"
                onClick={() => void onRemove(member.username)}
                className="sl-btn"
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
            className="sl-input"
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="sl-btn-primary w-fit"
        >
          {pending ? "Lägger till…" : "Lägg till"}
        </button>
        {formError ? (
          <p className="text-sm sl-error">{formError}</p>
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
      const posted = await postLink({
        url: result.values.url,
        title: result.values.title,
        description: result.values.description,
        topic,
        formats,
        isPublic: false,
        groupIds: [groupId],
      });
      const postedId = postedLinkId(posted);
      if (postedId) {
        void requestLinkPreview(postedId)
          .then(() => onPosted())
          .catch(() => undefined);
      }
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
    <section className="flex flex-col gap-3 sl-card p-4">
      <h2 className="text-lg font-medium">Dela en länk i gruppen</h2>
      <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          URL
          <input
            type="text"
            inputMode="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            className="sl-input"
          />
          {errors.url ? (
            <span className="sl-error">{errors.url}</span>
          ) : null}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Titel
          <input
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="sl-input"
          />
          {errors.title ? (
            <span className="sl-error">{errors.title}</span>
          ) : null}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Beskrivning
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            className="sl-input"
          />
        </label>
        <TopicPicker topic={topic} onChange={setTopic} />
        <FormatPicker formats={formats} onChange={setFormats} />
        {tagError ? (
          <span className="text-sm sl-error">{tagError}</span>
        ) : null}
        <button
          type="submit"
          disabled={pending}
          className="sl-btn-primary w-fit"
        >
          {pending ? "Publicerar…" : "Publicera i gruppen"}
        </button>
        {formError ? (
          <p className="text-sm sl-error">{formError}</p>
        ) : null}
      </form>
    </section>
  );
}

function GroupLinkCard({
  groupId,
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
  groupId: string;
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
    <li className="flex flex-col gap-3 sl-card p-4 sm:flex-row">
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
        <p className="text-sm sl-muted">{link.score}</p>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
      <Favicon url={link.url} />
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
      {link.description ? (
        <p className="whitespace-pre-wrap break-words text-sm leading-6">
          {link.description}
        </p>
      ) : null}
      <LinkPreviewBlock
        linkId={link.id}
        url={link.url}
        groupId={groupId}
        preview={{
          id: link.id,
          group_id: groupId,
          preview_title: link.preview_title ?? null,
          preview_description: link.preview_description ?? null,
          preview_image_url: link.preview_image_url ?? null,
          preview_site_name: link.preview_site_name ?? null,
          preview_fetched_at: link.preview_fetched_at ?? null,
        }}
      />
      <p className="text-sm sl-muted">
        <UsernameLink username={username} displayName={displayName} /> ·{" "}
        <RelativeTime value={link.created_at} />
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
              className="sl-chip"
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
              className="sl-btn-primary"
            >
              {pending ? "Tar bort…" : "Bekräfta borttagning"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirmDelete(false)}
              className="sl-btn"
            >
              Avbryt
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="sl-btn w-fit"
          >
            Ta bort
          </button>
        )
      ) : null}
      {message ? (
        <p className="text-sm ">{message}</p>
      ) : null}
      </div>
    </li>
  );
}

function InviteAdmin({ groupId }: { groupId: string }) {
  const [invites, setInvites] = useState<GroupInvite[]>([]);
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  async function refresh() {
    const rows = await listGroupInvites(groupId);
    setInvites(rows);
  }

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const rows = await listGroupInvites(groupId);
        if (!cancelled) {
          setInvites(rows);
        }
      } catch (caught) {
        if (!cancelled) {
          setError(swedishError(caught, "Kunde inte hämta inbjudningarna."));
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [groupId]);

  async function onCreate() {
    setPending(true);
    setError(null);
    setCopied(false);
    try {
      const created = await createGroupInvite(groupId, days);
      const url = `${window.location.origin}/invite/${created.token}`;
      setCreatedUrl(url);
      setDialogOpen(true);
      await refresh();
    } catch (caught) {
      setError(swedishError(caught, "Kunde inte skapa inbjudningslänken."));
    } finally {
      setPending(false);
    }
  }

  async function onCopy() {
    if (!createdUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(createdUrl);
      setCopied(true);
    } catch {
      setError("Kunde inte kopiera länken. Markera texten och kopiera själv.");
    }
  }

  async function onRevoke(inviteId: string) {
    setError(null);
    try {
      await revokeGroupInvite(inviteId);
      await refresh();
    } catch (caught) {
      setError(swedishError(caught, "Kunde inte återkalla inbjudan."));
    }
  }

  return (
    <section className="flex flex-col gap-3 sl-card p-4">
      <h2 className="text-lg font-medium">Inbjudningslänkar</h2>
      <p className="text-sm sl-muted">
        Länken visas bara när den skapas. Spara den då, den går inte att visa igen.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Giltig i
        <select
          className="sl-select"
          value={days}
          onChange={(event) =>
            setDays(Number(event.target.value) as 1 | 7 | 30)
          }
        >
          <option value={1}>1 dag</option>
          <option value={7}>7 dagar</option>
          <option value={30}>30 dagar</option>
        </select>
      </label>
      <button
        type="button"
        disabled={pending}
        onClick={() => void onCreate()}
        className="sl-btn-primary w-fit"
      >
        {pending ? "Skapar…" : "Skapa inbjudningslänk"}
      </button>
      {dialogOpen && createdUrl ? (
        <div
          role="dialog"
          aria-labelledby="invite-dialog-title"
          className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-muted)] p-3"
        >
          <h3 id="invite-dialog-title" className="font-medium">
            Ny inbjudningslänk
          </h3>
          <p className="break-all text-sm">{createdUrl}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="sl-btn" onClick={() => void onCopy()}>
              {copied ? "Kopierad" : "Kopiera länk"}
            </button>
            <button
              type="button"
              className="sl-btn"
              onClick={() => {
                setDialogOpen(false);
                setCreatedUrl(null);
              }}
            >
              Stäng
            </button>
          </div>
        </div>
      ) : null}
      {invites.length === 0 ? (
        <p className="text-sm sl-muted">Inga aktiva inbjudningar.</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {invites.map((invite) => (
            <li
              key={invite.id}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <span>
                Skapad {new Date(invite.created_at).toLocaleString("sv-SE")} · går
                ut {new Date(invite.expires_at).toLocaleString("sv-SE")}
              </span>
              <button
                type="button"
                className="sl-btn"
                onClick={() => void onRevoke(invite.id)}
              >
                Återkalla
              </button>
            </li>
          ))}
        </ul>
      )}
      {error ? <p className="text-sm sl-error">{error}</p> : null}
    </section>
  );
}

function LeaveGroupButton({ groupId }: { groupId: string }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onLeave() {
    setPending(true);
    try {
      await leaveGroup(groupId);
      router.push("/groups");
    } catch (caught) {
      setError(swedishError(caught, "Kunde inte lämna gruppen."));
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
            onClick={() => void onLeave()}
            className="sl-btn-danger"
          >
            {pending ? "Lämnar…" : "Bekräfta att du lämnar gruppen"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => setConfirm(false)}
            className="sl-btn"
          >
            Avbryt
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirm(true)}
          className="sl-btn w-fit"
        >
          Lämna grupp
        </button>
      )}
      {error ? <p className="text-sm sl-error">{error}</p> : null}
    </section>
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
            className="sl-btn-primary"
          >
            {pending ? "Tar bort…" : "Bekräfta borttagning av gruppen"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => setConfirm(false)}
            className="sl-btn"
          >
            Avbryt
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirm(true)}
          className="sl-btn w-fit"
        >
          Ta bort gruppen
        </button>
      )}
      {error ? (
        <p className="text-sm sl-error">{error}</p>
      ) : null}
    </section>
  );
}
