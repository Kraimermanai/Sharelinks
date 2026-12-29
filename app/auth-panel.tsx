"use client";

import { FormEvent, useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase";

type SessionState =
  | { status: "loading" }
  | { status: "unconfigured" }
  | { status: "signed-out" }
  | { status: "signed-in"; email: string; username: string | null };

export function AuthPanel() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [session, setSession] = useState<SessionState>(() =>
    getBrowserSupabaseClient() ? { status: "loading" } : { status: "unconfigured" },
  );

  useEffect(() => {
    const maybeClient = getBrowserSupabaseClient();
    if (!maybeClient) {
      return;
    }
    const client = maybeClient;

    let cancelled = false;

    async function loadSession() {
      const { data } = await client.auth.getSession();
      if (cancelled) {
        return;
      }
      const user = data.session?.user;
      if (!user) {
        setSession({ status: "signed-out" });
        return;
      }
      const { data: profile } = await client
        .from("profiles")
        .select("username")
        .eq("id", user.id)
        .maybeSingle();
      if (cancelled) {
        return;
      }
      setSession({
        status: "signed-in",
        email: user.email ?? "",
        username: profile?.username ?? null,
      });
    }

    void loadSession();
    const { data: subscription } = client.auth.onAuthStateChange(() => {
      void loadSession();
    });

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getBrowserSupabaseClient();
    if (!supabase) {
      setMessage("Supabase is not configured.");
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
    setMessage("Check your email for the sign-in link.");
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
      setMessage(error.message);
      return;
    }
    setSession({ status: "signed-out" });
  }

  if (session.status === "loading") {
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">Loading…</p>;
  }

  if (session.status === "unconfigured") {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Add Supabase URL and anon key to enable magic-link sign-in.
      </p>
    );
  }

  if (session.status === "signed-in") {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-zinc-700 dark:text-zinc-300">
          Signed in as {session.username ?? "unknown user"}
          {session.email ? ` (${session.email})` : ""}.
        </p>
        <button
          type="button"
          onClick={() => void onSignOut()}
          disabled={pending}
          className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
        >
          Sign out
        </button>
        {message ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{message}</p>
        ) : null}
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm">
        Email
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
        Send magic link
      </button>
      {message ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">{message}</p>
      ) : null}
    </form>
  );
}
