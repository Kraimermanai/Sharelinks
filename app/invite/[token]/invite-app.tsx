"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "../../use-session";
import { rememberAuthNextPath } from "@/lib/auth-callback";
import { swedishError } from "@/lib/errors";
import { acceptGroupInvite } from "@/lib/groups";
import { getBrowserSupabaseClient } from "@/lib/supabase";

const GENERIC_INVITE_ERROR = "Inbjudan är ogiltig eller har gått ut.";

export function InviteApp({ token }: { token: string }) {
  const session = useSession();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function askToSignIn() {
    rememberAuthNextPath(`/invite/${token}`);
    window.dispatchEvent(new Event("sharelinks-open-auth"));
    const target = document.getElementById("logga-in");
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
    const email = target?.querySelector("input");
    if (email instanceof HTMLInputElement) {
      email.focus();
    }
  }

  async function onJoin() {
    if (!getBrowserSupabaseClient()) {
      setError("Supabase är inte konfigurerat.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const groupId = await acceptGroupInvite(token);
      router.push(`/groups/${groupId}`);
    } catch (caught) {
      setError(swedishError(caught, GENERIC_INVITE_ERROR));
      setPending(false);
    }
  }

  return (
    <div className="sl-shell">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Inbjudan</h1>
        <p className="max-w-xl sl-muted">
          Om länken är giltig kan du gå med i gruppen. Sidan visar inget
          gruppnamn innan du har gått med.
        </p>
      </header>

      {session.status === "unconfigured" ? (
        <p className="text-sm sl-muted">
          Lägg till Supabase-URL och anon-nyckel för att använda inbjudan.
        </p>
      ) : null}

      {session.status === "loading" ? (
        <p className="text-sm sl-muted">Laddar…</p>
      ) : null}

      {session.status === "signed-out" ? (
        <section className="flex flex-col gap-3 sl-card p-4">
          <p>Logga in för att gå med i gruppen.</p>
          <p className="text-sm sl-muted">
            Efter inloggningen kommer du tillbaka hit om webbläsaren sparar
            returvägen. Annars öppnar du inbjudningslänken igen.
          </p>
          <button type="button" className="sl-btn-primary w-fit" onClick={askToSignIn}>
            Logga in
          </button>
        </section>
      ) : null}

      {session.status === "signed-in" ? (
        <section className="flex flex-col gap-3 sl-card p-4">
          <button
            type="button"
            disabled={pending}
            onClick={() => void onJoin()}
            className="sl-btn-primary w-fit"
          >
            {pending ? "Går med…" : "Gå med i gruppen"}
          </button>
          {error ? <p className="text-sm sl-error">{error}</p> : null}
        </section>
      ) : null}

      <p className="text-sm">
        <Link href="/" className="underline-offset-2 hover:underline">
          Tillbaka till startsidan
        </Link>
      </p>
    </div>
  );
}
