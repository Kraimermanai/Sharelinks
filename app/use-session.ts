"use client";

import { useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase";

export type SessionState =
  | { status: "loading" }
  | { status: "unconfigured" }
  | { status: "signed-out" }
  | {
      status: "signed-in";
      userId: string;
      email: string;
      username: string | null;
      displayName: string | null;
      avatar: string | null;
    };

export function useSession(): SessionState {
  const [session, setSession] = useState<SessionState>(() =>
    getBrowserSupabaseClient()
      ? { status: "loading" }
      : { status: "unconfigured" },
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
        .select("username, display_name, avatar")
        .eq("id", user.id)
        .maybeSingle();
      if (cancelled) {
        return;
      }
      setSession({
        status: "signed-in",
        userId: user.id,
        email: user.email ?? "",
        username: profile?.username ?? null,
        displayName: profile?.display_name ?? null,
        avatar: profile?.avatar ?? null,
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

  return session;
}
