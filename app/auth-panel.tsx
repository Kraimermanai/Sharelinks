"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  googleSignInErrorMessage,
  magicLinkErrorMessage,
  rememberAuthNextPath,
} from "@/lib/auth-callback";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import { UsernameLink } from "./username-link";
import type { SessionState } from "./use-session";

export function AuthPanel({ session }: { session: SessionState }) {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    function resetPending() {
      setPending(false);
    }
    resetPending();
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        resetPending();
      }
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getBrowserSupabaseClient();
    if (!supabase) {
      setMessage("Supabase är inte konfigurerat.");
      return;
    }

    setPending(true);
    setMessage(null);
    rememberAuthNextPath(window.location.pathname);
    const redirectTo = `${window.location.origin}/auth/callback`;
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: redirectTo },
      });
      setPending(false);
      if (error) {
        setMessage(magicLinkErrorMessage(error));
        return;
      }
      setMessage("Kolla din e-post efter inloggningslänken.");
    } catch (caught) {
      setPending(false);
      setMessage(magicLinkErrorMessage(caught));
    }
  }

  async function onGoogleSignIn() {
    const supabase = getBrowserSupabaseClient();
    if (!supabase) {
      setMessage("Supabase är inte konfigurerat.");
      return;
    }

    setPending(true);
    setMessage(null);
    rememberAuthNextPath(window.location.pathname);
    const redirectTo = `${window.location.origin}/auth/callback`;
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo },
      });
      if (error) {
        setPending(false);
        setMessage(googleSignInErrorMessage(error));
      }
    } catch (caught) {
      setPending(false);
      setMessage(googleSignInErrorMessage(caught));
    }
  }

  async function onSignOut() {
    const supabase = getBrowserSupabaseClient();
    if (!supabase) {
      return;
    }
    setPending(true);
    setMessage(null);
    const { error } = await supabase.auth.signOut();
    setPending(false);
    if (error) {
      setMessage("Kunde inte logga ut. Försök igen.");
    }
  }

  if (session.status === "loading") {
    return <p className="text-sm sl-muted">Laddar…</p>;
  }

  if (session.status === "unconfigured") {
    return (
      <p className="text-sm sl-muted">
        Lägg till Supabase-URL och anon-nyckel för att aktivera inloggning med
        Google eller magisk länk.
      </p>
    );
  }

  if (session.status === "signed-in") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm">
          Inloggad som{" "}
          <UsernameLink
            username={session.username ?? "okänd användare"}
            displayName={session.displayName}
          />
          {session.email ? ` (${session.email})` : ""}.
        </p>
        <button
          type="button"
          onClick={() => void onSignOut()}
          disabled={pending}
          className="sl-btn-primary w-fit"
        >
          Logga ut
        </button>
        {message ? <p className="text-sm sl-muted">{message}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <button
        type="button"
        onClick={() => void onGoogleSignIn()}
        disabled={pending}
        className="sl-btn w-fit"
      >
        Logga in med Google
      </button>
      <p className="text-sm sl-muted">eller</p>
      <form
        onSubmit={(event) => void onSubmit(event)}
        className="flex w-full flex-col gap-3"
      >
        <label className="flex flex-col gap-1 text-sm">
          E-post
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="sl-input"
          />
        </label>
        <button type="submit" disabled={pending} className="sl-btn-primary w-fit">
          Skicka magisk länk
        </button>
      </form>
      {message ? <p className="text-sm sl-muted">{message}</p> : null}
    </div>
  );
}
