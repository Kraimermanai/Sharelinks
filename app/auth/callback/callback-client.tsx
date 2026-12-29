"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeInternalPath } from "@/lib/safe-redirect";
import { getBrowserSupabaseClient } from "@/lib/supabase";

export function AuthCallbackClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const errorDescription = searchParams.get("error_description");
  const [message, setMessage] = useState(
    errorDescription ?? "Finishing sign-in…",
  );

  useEffect(() => {
    const nextPath = safeInternalPath(searchParams.get("next"));
    const code = searchParams.get("code");

    if (errorDescription) {
      return;
    }

    const maybeClient = getBrowserSupabaseClient();
    if (!maybeClient) {
      queueMicrotask(() => setMessage("Supabase is not configured."));
      return;
    }
    const client = maybeClient;

    let cancelled = false;

    async function finish() {
      if (code) {
        const { error } = await client.auth.exchangeCodeForSession(code);
        if (cancelled) {
          return;
        }
        if (error) {
          setMessage(error.message);
          return;
        }
      } else {
        const { data } = await client.auth.getSession();
        if (cancelled) {
          return;
        }
        if (!data.session) {
          setMessage("Missing sign-in code.");
          return;
        }
      }
      router.replace(nextPath);
    }

    void finish();
    return () => {
      cancelled = true;
    };
  }, [errorDescription, router, searchParams]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-6 py-16">
      <p className="text-zinc-700 dark:text-zinc-300">{message}</p>
    </main>
  );
}
