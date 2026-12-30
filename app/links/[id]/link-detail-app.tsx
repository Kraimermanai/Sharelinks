"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Favicon } from "../../favicon";
import { LinkPreviewBlock } from "../../link-preview";
import { EmptyView, ErrorView, DetailSkeleton } from "../../status-views";
import { UsernameLink } from "../../username-link";
import { useSession } from "../../use-session";
import { SeenToggle } from "../../seen-toggle";
import { VoteButtons } from "../../vote-buttons";
import {
  createComment,
  deleteOwnComment,
  listComments,
  loadLink,
  type LinkComment,
} from "@/lib/comments";
import { swedishError } from "@/lib/errors";
import { loadOwnVotes, loadProfileNames, type ProfileName } from "@/lib/feed-data";
import {
  adminDeleteComment,
  adminDeleteLink,
  adminHideComment,
  adminHideLink,
  canWriteLink,
  currentUserIsAdmin,
  listOwnSeenIds,
  reportComment,
} from "@/lib/moderation";
import { reportLink } from "@/lib/links";
import { tagLabel, visiblePredefinedTags } from "@/lib/tags";
import { validateReportReason } from "@/lib/validation";
import { formatRelativeTime } from "@/lib/format-date";
import { safeExternalUrl } from "@/lib/safe-url";
import { showCommentReport } from "@/lib/ui-copy";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import { validateCommentBody } from "@/lib/validation";
import { type VoteValue } from "@/lib/vote";

type LoadedLink = NonNullable<Awaited<ReturnType<typeof loadLink>>>;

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

export function LinkDetailApp({ linkId }: { linkId: string }) {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const userId = signedIn ? session.userId : null;
  const configured = session.status !== "unconfigured";

  const [link, setLink] = useState<LoadedLink | null>(null);
  const [comments, setComments] = useState<LinkComment[]>([]);
  const [profiles, setProfiles] = useState<Record<string, ProfileName>>({});
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reportError, setReportError] = useState<string | null>(null);
  const [ownVote, setOwnVote] = useState<VoteValue>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const [canWrite, setCanWrite] = useState(false);
  const [seen, setSeen] = useState(false);
  const [confirmDeleteLink, setConfirmDeleteLink] = useState(false);

  useEffect(() => {
    if (!getBrowserSupabaseClient()) {
      return;
    }
    let cancelled = false;

    async function run() {
      try {
        const [loaded, rows] = await Promise.all([
          loadLink(linkId),
          listComments(linkId),
        ]);
        if (cancelled) {
          return;
        }
        if (!loaded) {
          setLink(null);
          setComments([]);
          setOwnVote(0);
          setMissing(true);
          setError(null);
          return;
        }
        const [names, votes, admin, writable, seenIds] = await Promise.all([
          loadProfileNames([
            loaded.owner,
            ...rows.map((row) => row.user_id),
          ]),
          userId
            ? loadOwnVotes(userId, [loaded.id])
            : Promise.resolve({} as Record<string, VoteValue>),
          userId ? currentUserIsAdmin().catch(() => false) : Promise.resolve(false),
          userId
            ? canWriteLink(loaded.id).catch(() => false)
            : Promise.resolve(!loaded.group_id && !loaded.hidden_at),
          userId
            ? listOwnSeenIds([loaded.id]).catch(() => new Set<string>())
            : Promise.resolve(new Set<string>()),
        ]);
        if (cancelled) {
          return;
        }
        setLink(loaded);
        setComments(rows);
        setProfiles(names);
        setOwnVote(votes[loaded.id] ?? 0);
        setIsAdmin(admin);
        setCanWrite(writable);
        setSeen(seenIds.has(loaded.id));
        setMissing(false);
        setError(null);
      } catch (caught) {
        if (cancelled) {
          return;
        }
        setError(swedishError(caught, "Kunde inte hämta länken. Försök igen."));
        setLink(null);
        setComments([]);
        setOwnVote(0);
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
  }, [linkId, reloadKey, userId]);

  function reload() {
    setLoading(true);
    setError(null);
    setMissing(false);
    setReloadKey((value) => value + 1);
  }

  const href = link ? safeExternalUrl(link.url) : null;

  return (
    <div className="sl-shell">
      <header className="flex flex-col gap-2">
        <p className="text-sm">
          <Link href="/" className="underline-offset-2 hover:underline">
            Tillbaka till flödet
          </Link>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Länk</h1>
        <p className="max-w-xl sl-muted">
          Kommentarer visas som vanlig text. Utloggade kan läsa dem.
        </p>
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm sl-muted">
          Lägg till Supabase-URL och anon-nyckel för att visa länken.
        </p>
      ) : (
        <>
          {loading ? <DetailSkeleton /> : null}

          {error ? <ErrorView message={error} onRetry={() => reload()} /> : null}

          {missing ? (
            <EmptyView title="Länken finns inte längre.">
              Den kan ha tagits bort eller så saknar du behörighet.
            </EmptyView>
          ) : null}

          {actionMessage && link && !loading ? (
            <p className="text-sm ">
              {actionMessage}
            </p>
          ) : null}

          {link && !loading ? (
            <article className="flex flex-col gap-3 sl-card p-4 sm:flex-row">
              {canWrite ? (
                <VoteButtons
                  linkId={link.id}
                  score={link.score}
                  ownVote={ownVote}
                  signedIn={signedIn}
                  onNeedSignIn={(text) => setActionMessage(promptSignIn(text))}
                  onScore={(score) =>
                    setLink((current) =>
                      current ? { ...current, score } : current,
                    )
                  }
                  onOwnVote={setOwnVote}
                />
              ) : (
                <p className="text-sm sl-muted">
                  {link.score}
                </p>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-3">
              {link.hidden_at ? (
                <p className="w-fit rounded-[var(--radius-md)] border border-[var(--warning)] bg-[var(--warning-bg)] px-2 py-1 text-sm text-[var(--warning)]">
                  Dold länk. Vanliga användare kan inte se den.
                </p>
              ) : null}
              <Favicon url={link.url} />
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-words text-2xl font-medium underline-offset-2 hover:underline"
                >
                  {link.title}
                </a>
              ) : (
                <h2 className="break-words text-2xl font-medium">{link.title}</h2>
              )}
              {link.description ? (
                <p className="whitespace-pre-wrap break-words text-sm leading-6">
                  {link.description}
                </p>
              ) : null}
              <LinkPreviewBlock
                linkId={link.id}
                url={link.url}
                groupId={link.group_id}
                preview={{
                  id: link.id,
                  group_id: link.group_id,
                  preview_title: link.preview_title,
                  preview_description: link.preview_description,
                  preview_image_url: link.preview_image_url,
                  preview_site_name: link.preview_site_name,
                  preview_fetched_at: link.preview_fetched_at,
                }}
              />
              <p className="text-sm sl-muted">
                <UsernameLink
                  username={profiles[link.owner]?.username ?? "okänd"}
                  displayName={profiles[link.owner]?.display_name}
                /> ·{" "}
                <time dateTime={link.created_at}>{formatRelativeTime(link.created_at)}</time>
              </p>
              {link.group_id ? (
                <p className="text-sm">
                  <Link
                    href={`/groups/${link.group_id}`}
                    className="underline-offset-2 hover:underline"
                  >
                    Visa gruppen
                  </Link>
                </p>
              ) : null}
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
                  onNeedSignIn={(text) => setActionMessage(promptSignIn(text))}
                  onChange={setSeen}
                  onError={setActionMessage}
                />
              ) : null}
              {canWrite ? (
              <button
                type="button"
                onClick={() => {
                  if (!signedIn) {
                    setActionMessage(promptSignIn("Logga in för att rapportera en länk."));
                    return;
                  }
                  setReportOpen((open) => !open);
                  setReportError(null);
                }}
                className="sl-btn w-fit"
              >
                Rapportera länk
              </button>
              ) : null}
              {isAdmin ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void adminHideLink(link.id)
                        .then(() => reload())
                        .catch((caught) =>
                          setActionMessage(
                            swedishError(caught, "Kunde inte dölja länken."),
                          ),
                        )
                    }
                    className="sl-btn"
                  >
                    Dölj länk
                  </button>
                  {confirmDeleteLink ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void adminDeleteLink(link.id)
                            .then(() => {
                              setLink(null);
                              setComments([]);
                              setMissing(true);
                              setConfirmDeleteLink(false);
                            })
                            .catch((caught) =>
                              setActionMessage(
                                swedishError(caught, "Kunde inte ta bort länken."),
                              ),
                            )
                        }
                        className="sl-btn-primary"
                      >
                        Bekräfta borttagning
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteLink(false)}
                        className="sl-btn"
                      >
                        Avbryt
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteLink(true)}
                      className="sl-btn"
                    >
                      Ta bort länk
                    </button>
                  )}
                </div>
              ) : null}
              {reportOpen ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const nextError = validateReportReason(reason);
                    setReportError(nextError);
                    if (nextError) {
                      return;
                    }
                    void reportLink(link.id, reason.trim())
                      .then(() => {
                        setReason("");
                        setReportOpen(false);
                        setActionMessage("Tack, rapporten är skickad.");
                      })
                      .catch((caught) =>
                        setReportError(
                          swedishError(caught, "Kunde inte skicka rapporten."),
                        ),
                      );
                  }}
                  className="flex flex-col gap-2"
                >
                  <label className="flex flex-col gap-1 text-sm">
                    Anledning
                    <textarea
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      rows={2}
                      className="sl-input"
                    />
                  </label>
                  {reportError ? (
                    <p className="text-sm sl-error">{reportError}</p>
                  ) : null}
                  <button
                    type="submit"
                    className="sl-btn-primary w-fit"
                  >
                    Skicka rapport
                  </button>
                </form>
              ) : null}
              </div>
            </article>
          ) : null}

          {link && !loading ? (
            <section className="flex flex-col gap-4">
              <h2 className="text-lg font-medium">Kommentarer</h2>
              {actionMessage ? (
                <p className="text-sm ">
                  {actionMessage}
                </p>
              ) : null}

              {canWrite ? (
              <CommentForm
                signedIn={signedIn}
                sessionReady={session.status !== "loading"}
                onNeedSignIn={() =>
                  setActionMessage(
                    promptSignIn("Logga in för att kommentera."),
                  )
                }
                onPosted={async () => {
                  const rows = await listComments(linkId);
                  const names = await loadProfileNames(
                    rows.map((row) => row.user_id),
                  );
                  setComments(rows);
                  setProfiles((current) => ({ ...current, ...names }));
                }}
                linkId={linkId}
              />
              ) : signedIn ? (
                <p className="text-sm sl-muted">
                  Du kan läsa den här länken, men inte rösta eller kommentera.
                </p>
              ) : null}

              {comments.length === 0 ? (
                <EmptyView title="Inga kommentarer ännu.">
                  Bli först med att skriva en kommentar.
                </EmptyView>
              ) : (
                <ul className="flex flex-col gap-3">
                  {comments.map((comment) => (
                    <CommentItem
                      key={comment.id}
                      comment={comment}
                      username={profiles[comment.user_id]?.username ?? "okänd"}
                      displayName={profiles[comment.user_id]?.display_name ?? ""}
                      signedIn={signedIn}
                      canWrite={canWrite}
                      canDelete={userId === comment.user_id}
                      isAdmin={isAdmin}
                      onHidden={() => reload()}
                      onNeedSignIn={() =>
                        setActionMessage(
                          promptSignIn("Logga in för att rapportera en kommentar."),
                        )
                      }
                      onDeleted={() => {
                        setComments((current) =>
                          current.filter((item) => item.id !== comment.id),
                        );
                      }}
                    />
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </>
      )}

      {!configured ? null : session.status === "signed-out" ? (
        <p className="text-sm sl-muted">
          Logga in för att rösta eller kommentera.
        </p>
      ) : null}
    </div>
  );
}

function CommentForm({
  linkId,
  signedIn,
  sessionReady,
  onPosted,
  onNeedSignIn,
}: {
  linkId: string;
  signedIn: boolean;
  sessionReady: boolean;
  onPosted: () => Promise<void>;
  onNeedSignIn: () => void;
}) {
  const [body, setBody] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitLock = useRef(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionReady) {
      return;
    }
    if (!signedIn) {
      onNeedSignIn();
      return;
    }
    if (submitLock.current) {
      return;
    }

    const error = validateCommentBody(body);
    setFormError(error);
    if (error) {
      return;
    }

    submitLock.current = true;
    setPending(true);
    try {
      await createComment(linkId, body.trim());
      setBody("");
      await onPosted();
    } catch (caught) {
      setFormError(
        swedishError(caught, "Kunde inte spara kommentaren. Försök igen."),
      );
    } finally {
      submitLock.current = false;
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 sl-card p-4">
      {!signedIn && sessionReady ? (
        <p className="text-sm sl-muted">
          Logga in för att kommentera.
        </p>
      ) : null}
      <form
        onSubmit={(event) => void onSubmit(event)}
        className="flex flex-col gap-3"
      >
        <label className="flex flex-col gap-1 text-sm">
          Kommentar
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={3}
            className="sl-input"
          />
        </label>
        <button
          type="submit"
          disabled={pending || !sessionReady}
          className="sl-btn-primary w-fit"
        >
          {pending ? "Skickar…" : "Kommentera"}
        </button>
        {formError ? (
          <p className="text-sm sl-error">{formError}</p>
        ) : null}
      </form>
    </section>
  );
}

function CommentItem({
  comment,
  username,
  displayName,
  signedIn,
  canWrite,
  canDelete,
  isAdmin,
  onDeleted,
  onHidden,
  onNeedSignIn,
}: {
  comment: LinkComment;
  username: string;
  displayName: string;
  signedIn: boolean;
  canWrite: boolean;
  canDelete: boolean;
  isAdmin: boolean;
  onDeleted: () => void;
  onHidden: () => void;
  onNeedSignIn: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmAdminDelete, setConfirmAdminDelete] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportMessage, setReportMessage] = useState<string | null>(null);
  const deleteLock = useRef(false);

  async function onDelete() {
    if (!canDelete || deleteLock.current) {
      return;
    }
    deleteLock.current = true;
    setPending(true);
    setError(null);
    try {
      await deleteOwnComment(comment.id);
      onDeleted();
    } catch (caught) {
      setError(swedishError(caught, "Kunde inte ta bort kommentaren."));
      setPending(false);
      setConfirmDelete(false);
      deleteLock.current = false;
    }
  }

  return (
    <li className="flex flex-col gap-2 sl-card p-4">
      <p className="text-sm sl-muted">
        <UsernameLink username={username} displayName={displayName} /> ·{" "}
        <time dateTime={comment.created_at}>{formatRelativeTime(comment.created_at)}</time>
      </p>
      {comment.hidden_at ? (
        <p className="w-fit rounded-[var(--radius-md)] border border-[var(--warning)] bg-[var(--warning-bg)] px-2 py-1 text-sm text-[var(--warning)]">
          Dold kommentar. Vanliga användare kan inte se den.
        </p>
      ) : null}
      <p className="whitespace-pre-wrap break-words text-sm leading-6">
        {comment.body}
      </p>
      {showCommentReport(canWrite) ? (
      <button
        type="button"
        onClick={() => {
          if (!signedIn) {
            onNeedSignIn();
            return;
          }
          setReportOpen((open) => !open);
          setReportError(null);
        }}
        className="sl-btn w-fit"
      >
        Rapportera
      </button>
      ) : null}
      {reportOpen && showCommentReport(canWrite) ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const nextError = validateReportReason(reason);
            setReportError(nextError);
            if (nextError) {
              return;
            }
            void reportComment(comment.id, reason.trim())
              .then(() => {
                setReason("");
                setReportOpen(false);
                setReportMessage("Tack, rapporten är skickad.");
              })
              .catch((caught) =>
                setReportError(
                  swedishError(caught, "Kunde inte skicka rapporten."),
                ),
              );
          }}
          className="flex flex-col gap-2"
        >
          <label className="flex flex-col gap-1 text-sm">
            Anledning
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={2}
              className="sl-input"
            />
          </label>
          {reportError ? (
            <p className="text-sm sl-error">{reportError}</p>
          ) : null}
          <button
            type="submit"
            className="sl-btn-primary w-fit"
          >
            Skicka rapport
          </button>
        </form>
      ) : null}
      {reportMessage ? (
        <p className="text-sm ">{reportMessage}</p>
      ) : null}
      {canDelete ? (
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
      {isAdmin ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              void adminHideComment(comment.id)
                .then(onHidden)
                .catch((caught) =>
                  setError(swedishError(caught, "Kunde inte dölja kommentaren.")),
                )
            }
            className="sl-btn"
          >
            Dölj kommentar
          </button>
          {confirmAdminDelete ? (
            <>
              <button
                type="button"
                onClick={() =>
                  void adminDeleteComment(comment.id)
                    .then(onDeleted)
                    .catch((caught) =>
                      setError(
                        swedishError(caught, "Kunde inte ta bort kommentaren."),
                      ),
                    )
                }
                className="sl-btn-primary"
              >
                Bekräfta borttagning
              </button>
              <button
                type="button"
                onClick={() => setConfirmAdminDelete(false)}
                className="sl-btn"
              >
                Avbryt
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmAdminDelete(true)}
              className="sl-btn"
            >
              Ta bort som admin
            </button>
          )}
        </div>
      ) : null}
      {error ? (
        <p className="text-sm sl-error">{error}</p>
      ) : null}
    </li>
  );
}
