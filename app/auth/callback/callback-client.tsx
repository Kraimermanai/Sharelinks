"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  authCallbackCode,
  authCallbackErrorMessage,
  consumeAuthNextPath,
} from "@/lib/auth-callback";
import { getBrowserSupabaseClient } from "@/lib/supabase";

export function AuthCallbackClient() {
  const router = useRouter();
  const [message, setMessage] = useState("Slutför inloggning…");
  const [failed, setFailed] = useState(false);

  function showFailure(text: string) {
    setMessage(text);
    setFailed(true);
  }

  useEffect(() => {
    const errorMessage = authCallbackErrorMessage(
      window.location.search,
      window.location.hash,
    );
    if (errorMessage) {
      queueMicrotask(() => showFailure(errorMessage));
      return;
    }

    const maybeClient = getBrowserSupabaseClient();
    if (!maybeClient) {
      queueMicrotask(() => showFailure("Supabase är inte konfigurerat."));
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
          showFailure("Inloggningen misslyckades. Försök igen.");
          return;
        }
      } else {
        const { data } = await client.auth.getSession();
        if (cancelled) {
          return;
        }
        if (!data.session) {
          showFailure("Inloggningskoden saknas.");
          return;
        }
      }
      router.replace(consumeAuthNextPath());
    }

    void finish();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-6 py-16">
      <p>{message}</p>
      {failed ? (
        <p>
          <Link href="/" className="underline-offset-2 hover:underline">
            Tillbaka till startsidan
          </Link>
        </p>
      ) : null}
    </main>
  );
}
