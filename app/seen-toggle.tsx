"use client";

import { useState } from "react";
import { swedishError } from "@/lib/errors";
import { setLinkSeen } from "@/lib/moderation";

export function SeenToggle({
  linkId,
  seen,
  signedIn,
  onNeedSignIn,
  onChange,
  onError,
}: {
  linkId: string;
  seen: boolean;
  signedIn: boolean;
  onNeedSignIn: (message: string) => void;
  onChange: (seen: boolean) => void;
  onError: (message: string) => void;
}) {
  const [pending, setPending] = useState(false);

  async function toggle() {
    if (!signedIn) {
      onNeedSignIn("Logga in för att markera länken som sedd eller osedd.");
      return;
    }
    if (pending) {
      return;
    }
    const next = !seen;
    setPending(true);
    try {
      await setLinkSeen(linkId, next);
      onChange(next);
    } catch (caught) {
      onError(
        swedishError(
          caught,
          next
            ? "Kunde inte markera länken som sedd."
            : "Kunde inte markera länken som osedd.",
        ),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => void toggle()}
      className="rounded-md border border-zinc-300 px-3 py-2 text-sm disabled:opacity-60 dark:border-zinc-700"
    >
      {seen ? "Sedd" : "Osedd"}
    </button>
  );
}
