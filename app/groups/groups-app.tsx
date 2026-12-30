"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { AuthPanel } from "../auth-panel";
import { SiteNav } from "../site-nav";
import { useSession } from "../use-session";
import { swedishError } from "@/lib/errors";
import { createGroup, listOwnGroups, type ShareGroup } from "@/lib/groups";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import { validateGroupName } from "@/lib/validation";

export function GroupsApp() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const configured = session.status !== "unconfigured";

  const [groups, setGroups] = useState<ShareGroup[]>([]);
  const [loading, setLoading] = useState(() =>
    Boolean(getBrowserSupabaseClient()),
  );
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!getBrowserSupabaseClient()) {
      return;
    }
    let cancelled = false;

    async function run() {
      if (!signedIn) {
        setGroups([]);
        setLoading(false);
        setError(null);
        return;
      }
      try {
        const rows = await listOwnGroups();
        if (cancelled) {
          return;
        }
        setGroups(rows);
        setError(null);
      } catch (caught) {
        if (cancelled) {
          return;
        }
        setError(swedishError(caught, "Kunde inte hämta grupper. Försök igen."));
        setGroups([]);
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
  }, [reloadKey, signedIn, session.status]);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!signedIn) {
      return;
    }
    const nameError = validateGroupName(name);
    setFormError(nameError);
    if (nameError) {
      return;
    }
    setPending(true);
    try {
      await createGroup(name.trim());
      setName("");
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setFormError(swedishError(caught, "Kunde inte skapa gruppen."));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-6 dark:border-zinc-800 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <SiteNav />
          <h1 className="text-3xl font-semibold tracking-tight">Grupper</h1>
          <p className="max-w-xl text-zinc-600 dark:text-zinc-400">
            Privata grupper syns bara för medlemmar. Namn visas som vanlig text.
          </p>
        </div>
        <AuthPanel session={session} />
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Lägg till Supabase-URL och anon-nyckel för att visa grupper.
        </p>
      ) : null}

      {configured && session.status === "signed-out" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Logga in för att skapa grupper och se grupper du är med i.
        </p>
      ) : null}

      {configured && signedIn ? (
        <>
          <section className="flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            <h2 className="text-lg font-medium">Skapa en grupp</h2>
            <form
              onSubmit={(event) => void onCreate(event)}
              className="flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1 text-sm">
                Namn
                <input
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
                />
              </label>
              <button
                type="submit"
                disabled={pending}
                className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
              >
                {pending ? "Skapar…" : "Skapa grupp"}
              </button>
              {formError ? (
                <p className="text-sm text-red-700 dark:text-red-400">{formError}</p>
              ) : null}
            </form>
          </section>

          {loading ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Laddar grupper…
            </p>
          ) : null}
          {error ? (
            <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
          ) : null}
          {!loading && !error && groups.length === 0 ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Du är inte med i någon grupp ännu.
            </p>
          ) : null}
          <ul className="flex flex-col gap-3">
            {groups.map((group) => (
              <li
                key={group.id}
                className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
              >
                <Link
                  href={`/groups/${group.id}`}
                  className="text-lg font-medium underline-offset-2 hover:underline"
                >
                  {group.name}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
