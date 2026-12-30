"use client";

import { useEffect, useState } from "react";
import { AuthPanel } from "../auth-panel";
import { SiteNav } from "../site-nav";
import { useSession } from "../use-session";
import { swedishError } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import {
  adminDeleteComment,
  adminDeleteLink,
  adminDismissReport,
  adminHideComment,
  adminHideLink,
  currentUserIsAdmin,
  listOpenReports,
  type OpenReport,
} from "@/lib/moderation";
import { getBrowserSupabaseClient } from "@/lib/supabase";

export function AdminApp() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  const [allowed, setAllowed] = useState(false);
  const [reports, setReports] = useState<OpenReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (session.status === "loading") {
        return;
      }
      if (!getBrowserSupabaseClient() || session.status === "unconfigured") {
        if (!cancelled) {
          setAllowed(false);
          setLoading(false);
        }
        return;
      }
      if (!signedIn) {
        if (!cancelled) {
          setAllowed(false);
          setReports([]);
          setLoading(false);
        }
        return;
      }
      try {
        const isAdmin = await currentUserIsAdmin();
        if (cancelled) {
          return;
        }
        setAllowed(isAdmin);
        if (!isAdmin) {
          setReports([]);
          setError(null);
          return;
        }
        const rows = await listOpenReports();
        if (!cancelled) {
          setReports(rows);
          setError(null);
        }
      } catch (caught) {
        if (!cancelled) {
          setAllowed(false);
          setReports([]);
          setError(swedishError(caught, "Kunde inte hämta rapporterna."));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [reloadKey, session.status, signedIn]);

  async function runAction(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setError(swedishError(caught, "Åtgärden kunde inte genomföras."));
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-col gap-4 border-b border-zinc-200 pb-6 dark:border-zinc-800 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <SiteNav />
          <h1 className="text-3xl font-semibold tracking-tight">Administration</h1>
          <p className="max-w-xl text-zinc-600 dark:text-zinc-400">
            Öppna rapporter. Bara administratörer kan se och hantera dem.
          </p>
        </div>
        <AuthPanel session={session} />
      </header>

      {loading ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Laddar…</p>
      ) : null}
      {session.status === "unconfigured" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Lägg till Supabase-URL och anon-nyckel för att visa administrationen.
        </p>
      ) : null}
      {!loading && session.status !== "unconfigured" && !allowed ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Du har inte behörighet till den här sidan.
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
      ) : null}
      {allowed && !loading && reports.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Inga öppna rapporter.
        </p>
      ) : null}
      <ul className="flex flex-col gap-4">
        {reports.map((report) => (
          <li
            key={`${report.kind}-${report.report_id}`}
            className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
          >
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {report.kind === "link" ? "Länk" : "Kommentar"} · rapport från{" "}
              {report.reporter_display_name?.trim() || report.reporter_username} ·
              författare{" "}
              {report.author_display_name?.trim() || report.author_username} ·{" "}
              {formatDate(report.created_at)}
            </p>
            <p className="whitespace-pre-wrap break-words text-sm">
              {report.target_preview}
            </p>
            <p className="text-sm">Anledning: {report.reason}</p>
            <div className="flex flex-wrap gap-2">
              {report.kind === "link" ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(() => adminHideLink(report.target_id))
                    }
                    className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
                  >
                    Dölj länk
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(() => adminDeleteLink(report.target_id))
                    }
                    className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
                  >
                    Ta bort länk
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(() => adminHideComment(report.target_id))
                    }
                    className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
                  >
                    Dölj kommentar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(() => adminDeleteComment(report.target_id))
                    }
                    className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
                  >
                    Ta bort kommentar
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  void runAction(() =>
                    adminDismissReport(report.kind, report.report_id),
                  )
                }
                className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
              >
                Avfärda rapport
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
