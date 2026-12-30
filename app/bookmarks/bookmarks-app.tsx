"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Favicon } from "../favicon";
import { EmptyView, ErrorView, FeedSkeleton } from "../status-views";
import { UsernameLink } from "../username-link";
import { useSession } from "../use-session";
import { swedishError } from "@/lib/errors";
import { loadProfileNames, type ProfileName } from "@/lib/feed-data";
import { formatRelativeTime } from "@/lib/format-date";
import type { ListedLink } from "@/lib/links";
import { listOwnBookmarks, setLinkBookmark } from "@/lib/moderation";
import { safeExternalUrl } from "@/lib/safe-url";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import { tagLabel, visiblePredefinedTags } from "@/lib/tags";

export function BookmarksApp() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const [items, setItems] = useState<ListedLink[]>([]);
  const [profiles, setProfiles] = useState<Record<string, ProfileName>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (session.status === "loading") {
        return;
      }
      if (!getBrowserSupabaseClient() || session.status === "unconfigured") {
        if (!cancelled) {
          setLoading(false);
        }
        return;
      }
      if (!signedIn) {
        if (!cancelled) {
          setItems([]);
          setLoading(false);
        }
        return;
      }
      try {
        const page = await listOwnBookmarks({ limit: 50, offset: 0 });
        const names = await loadProfileNames(page.items.map((item) => item.owner));
        if (cancelled) {
          return;
        }
        setItems(page.items);
        setProfiles(names);
        setError(null);
      } catch (caught) {
        if (!cancelled) {
          setError(swedishError(caught, "Kunde inte hämta bokmärken."));
          setItems([]);
        }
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
  }, [session.status, signedIn]);

  return (
    <div className="sl-shell">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Mina bokmärken</h1>
        <p className="max-w-xl sl-muted">
          Bokmärken är privata. Länkar du inte längre får läsa visas inte.
        </p>
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm sl-muted">
          Lägg till Supabase-URL och anon-nyckel för att visa bokmärken.
        </p>
      ) : null}
      {session.status === "signed-out" ? (
        <p className="text-sm sl-muted">
          Logga in för att se dina bokmärken.
        </p>
      ) : null}
      {loading ? <FeedSkeleton label="Laddar bokmärken…" /> : null}
      {error ? <ErrorView message={error} /> : null}
      {!loading && signedIn && items.length === 0 && !error ? (
        <EmptyView title="Du har inga bokmärken ännu.">
          Spara en länk från flödet så dyker den upp här.
        </EmptyView>
      ) : null}
      <ul className="flex flex-col gap-4">
        {items.map((link) => {
          const href = safeExternalUrl(link.url);
          const profile = profiles[link.owner];
          return (
            <li
              key={link.id}
              className="flex flex-col gap-2 sl-card p-4"
            >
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
              <p className="text-sm sl-muted">
                <UsernameLink
                  username={profile?.username ?? "okänd"}
                  displayName={profile?.display_name}
                />{" "}
                · <time dateTime={link.created_at}>{formatRelativeTime(link.created_at)}</time>
              </p>
              <p className="text-sm">
                <Link
                  href={`/links/${link.id}`}
                  className="underline-offset-2 hover:underline"
                >
                  Visa länk och kommentarer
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
              <button
                type="button"
                onClick={() => {
                  void setLinkBookmark(link.id, false)
                    .then(() => {
                      setError(null);
                      setItems((current) =>
                        current.filter((item) => item.id !== link.id),
                      );
                    })
                    .catch((caught) => {
                      setError(
                        swedishError(
                          caught,
                          "Kunde inte ta bort bokmärket. Försök igen.",
                        ),
                      );
                    });
                }}
                className="sl-btn w-fit"
              >
                Ta bort bokmärke
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
