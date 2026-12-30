"use client";

import { useState } from "react";
import { swedishError } from "@/lib/errors";
import { setLinkSeen } from "@/lib/moderation";
import { seenToggleLabel } from "@/lib/ui-copy";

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
  const label = seenToggleLabel(seen);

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
      aria-pressed={seen}
      aria-label={label}
      onClick={() => void toggle()}
      className="sl-btn w-fit disabled:opacity-60"
    >
      {label}
    </button>
  );
}
