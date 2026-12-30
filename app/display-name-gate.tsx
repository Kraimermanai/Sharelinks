"use client";

import { FormEvent, useState, type ReactNode } from "react";
import { setDisplayName } from "@/lib/moderation";
import { swedishError } from "@/lib/errors";
import { validateDisplayName } from "@/lib/validation";
import { useSession } from "./use-session";

export function DisplayNameGate({ children }: { children: ReactNode }) {
  const session = useSession();
  const [displayName, setDisplayNameValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);

  if (session.status !== "signed-in") {
    return children;
  }

  const current = session.displayName?.trim() ?? "";
  const missing = !saved && validateDisplayName(current) !== null;
  if (!missing) {
    return children;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextError = validateDisplayName(displayName);
    setError(nextError);
    if (nextError) {
      return;
    }
    setPending(true);
    try {
      await setDisplayName(displayName.trim());
      setSaved(true);
      window.location.reload();
    } catch (caught) {
      setError(swedishError(caught, "Kunde inte spara visningsnamnet."));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-lg flex-col justify-center gap-4 px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Välj visningsnamn</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Visningsnamnet syns i flödet, kommentarer och grupper. Det måste vara
        2–40 tecken.
      </p>
      <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Visningsnamn
          <input
            type="text"
            value={displayName}
            onChange={(event) => setDisplayNameValue(event.target.value)}
            className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
          />
        </label>
        {error ? (
          <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
        ) : null}
        <button
          type="submit"
          disabled={pending}
          className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {pending ? "Sparar…" : "Spara visningsnamn"}
        </button>
      </form>
    </div>
  );
}
