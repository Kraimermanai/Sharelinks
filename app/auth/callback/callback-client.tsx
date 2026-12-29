"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  authCallbackCode,
  authCallbackErrorMessage,
} from "@/lib/auth-callback";
import { getBrowserSupabaseClient } from "@/lib/supabase";

export function AuthCallbackClient() {
  const router = useRouter();
  const [message, setMessage] = useState("Slutför inloggning…");

  useEffect(() => {
    const errorMessage = authCallbackErrorMessage(
      window.location.search,
      window.location.hash,
    );
    if (errorMessage) {
      queueMicrotask(() => setMessage(errorMessage));
      return;
    }

    const maybeClient = getBrowserSupabaseClient();
    if (!maybeClient) {
      queueMicrotask(() => setMessage("Supabase är inte konfigurerat."));
      return;
    }
    const client = maybeClient;
    const code = authCallbackCode(window.location.search);

    let cancelled = false;

    async function finish() {
      if (code) {
        const { error } = await client.auth.exchangeCodeForSession(code);
        if (cancelled) {
          return;
        }
        if (error) {
          setMessage("Inloggningen misslyckades. Försök igen.");
          return;
        }
      } else {
        const { data } = await client.auth.getSession();
        if (cancelled) {
          return;
        }
        if (!data.session) {
          setMessage("Inloggningskoden saknas.");
          return;
        }
      }
      router.replace("/");
    }

    void finish();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-6 py-16">
      <p className="text-zinc-700 dark:text-zinc-300">{message}</p>
    </main>
  );
}
