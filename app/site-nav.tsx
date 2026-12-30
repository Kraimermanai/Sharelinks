"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { currentUserIsAdmin } from "@/lib/moderation";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import { useSession } from "./use-session";

export function SiteNav() {
  const session = useSession();
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (session.status !== "signed-in" || !getBrowserSupabaseClient()) {
        if (!cancelled) {
          setAdmin(false);
        }
        return;
      }
      try {
        const value = await currentUserIsAdmin();
        if (!cancelled) {
          setAdmin(value);
        }
      } catch {
        if (!cancelled) {
          setAdmin(false);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [session.status]);

  return (
    <nav className="flex flex-wrap gap-3 text-sm">
      <Link href="/" className="underline-offset-2 hover:underline">
        Publikt flöde
      </Link>
      <Link href="/groups" className="underline-offset-2 hover:underline">
        Grupper
      </Link>
      {session.status === "signed-in" ? (
        <Link href="/bookmarks" className="underline-offset-2 hover:underline">
          Mina bokmärken
        </Link>
      ) : null}
      {admin ? (
        <Link href="/admin" className="underline-offset-2 hover:underline">
          Administration
        </Link>
      ) : null}
    </nav>
  );
}
