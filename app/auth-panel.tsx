"use client";

import { FormEvent, useState } from "react";
import { googleSignInErrorMessage } from "@/lib/auth-callback";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import { UsernameLink } from "./username-link";
import type { SessionState } from "./use-session";

export function AuthPanel({ session }: { session: SessionState }) {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getBrowserSupabaseClient();
    if (!supabase) {
      setMessage("Supabase är inte konfigurerat.");
      return;
    }

    setPending(true);
    setMessage(null);
    const redirectTo = `${window.location.origin}/auth/callback`;
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo },
    });
    setPending(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage("Kolla din e-post efter inloggningslänken.");
  }

  async function onGoogleSignIn() {
    const supabase = getBrowserSupabaseClient();
    if (!supabase) {
      setMessage("Supabase är inte konfigurerat.");
      return;
    }

    setPending(true);
    setMessage(null);
    const redirectTo = `${window.location.origin}/auth/callback`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    if (error) {
      setPending(false);
      setMessage(googleSignInErrorMessage(error));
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
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">Laddar…</p>;
  }

  if (session.status === "unconfigured") {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Lägg till Supabase-URL och anon-nyckel för att aktivera inloggning med
        Google eller magisk länk.
      </p>
    );
  }

  if (session.status === "signed-in") {
    return (
      <div className="flex flex-col gap-2 sm:items-end">
        <p className="text-sm text-zinc-700 dark:text-zinc-300">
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
          className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          Logga ut
        </button>
        {message ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{message}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div
      id="logga-in"
      className="flex w-full flex-col gap-3 sm:max-w-xs"
    >
      <button
        type="button"
        onClick={() => void onGoogleSignIn()}
        disabled={pending}
        className="w-fit rounded-md border border-zinc-300 px-3 py-2 text-sm disabled:opacity-60 dark:border-zinc-700"
      >
        Logga in med Google
      </button>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">eller</p>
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
            className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700"
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          Skicka magisk länk
        </button>
      </form>
      {message ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{message}</p>
      ) : null}
    </div>
  );
}
