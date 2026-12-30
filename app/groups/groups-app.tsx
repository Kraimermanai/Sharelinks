"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { EmptyView, ErrorView, FeedSkeleton } from "../status-views";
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
    <div className="sl-shell">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Grupper</h1>
        <p className="max-w-xl sl-muted">
          Privata grupper syns bara för medlemmar. Namn visas som vanlig text.
        </p>
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm sl-muted">
          Lägg till Supabase-URL och anon-nyckel för att visa grupper.
        </p>
      ) : null}

      {configured && session.status === "signed-out" ? (
        <p className="text-sm sl-muted">
          Logga in för att skapa grupper och se grupper du är med i.
        </p>
      ) : null}

      {configured && signedIn ? (
        <>
          <section className="flex flex-col gap-3 sl-card p-4">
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
                  className="sl-input"
                />
              </label>
              <button
                type="submit"
                disabled={pending}
                className="sl-btn-primary w-fit"
              >
                {pending ? "Skapar…" : "Skapa grupp"}
              </button>
              {formError ? (
                <p className="text-sm sl-error">{formError}</p>
              ) : null}
            </form>
          </section>

          {loading ? <FeedSkeleton label="Laddar grupper…" /> : null}
          {error ? <ErrorView message={error} /> : null}
          {!loading && !error && groups.length === 0 ? (
            <EmptyView title="Du är inte med i någon grupp ännu.">
              Skapa en grupp för att dela länkar privat.
            </EmptyView>
          ) : null}
          <ul className="flex flex-col gap-3">
            {groups.map((group) => (
              <li
                key={group.id}
                className="sl-card p-4"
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
