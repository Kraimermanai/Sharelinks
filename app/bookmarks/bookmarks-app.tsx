"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthPanel } from "../auth-panel";
import { SiteNav } from "../site-nav";
import { UsernameLink } from "../username-link";
import { useSession } from "../use-session";
import { swedishError } from "@/lib/errors";
import { loadProfileNames, type ProfileName } from "@/lib/feed-data";
import { formatDate } from "@/lib/format-date";
import type { ListedLink } from "@/lib/links";
import { listOwnBookmarks, setLinkBookmark } from "@/lib/moderation";
import { displayHost, safeExternalUrl } from "@/lib/safe-url";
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
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-6 dark:border-zinc-800 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <SiteNav />
          <h1 className="text-3xl font-semibold tracking-tight">Mina bokmärken</h1>
          <p className="max-w-xl text-zinc-600 dark:text-zinc-400">
            Bokmärken är privata. Länkar du inte längre får läsa visas inte.
          </p>
        </div>
        <AuthPanel session={session} />
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Lägg till Supabase-URL och anon-nyckel för att visa bokmärken.
        </p>
      ) : null}
      {session.status === "signed-out" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Logga in för att se dina bokmärken.
        </p>
      ) : null}
      {loading ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Laddar bokmärken…</p>
      ) : null}
      {error ? (
        <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
      ) : null}
      {!loading && signedIn && items.length === 0 && !error ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Du har inga bokmärken ännu.
        </p>
      ) : null}
      <ul className="flex flex-col gap-4">
        {items.map((link) => {
          const href = safeExternalUrl(link.url);
          const profile = profiles[link.owner];
          return (
            <li
              key={link.id}
              className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
            >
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
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                <UsernameLink
                  username={profile?.username ?? "okänd"}
                  displayName={profile?.display_name}
                />{" "}
                · {formatDate(link.created_at)}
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
                      className="min-h-8 rounded-full border border-zinc-300 px-3 py-1 text-xs dark:border-zinc-700"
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
                className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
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
