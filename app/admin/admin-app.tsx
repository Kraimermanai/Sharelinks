"use client";

import { useEffect, useState } from "react";
import { EmptyView, ErrorView, FeedSkeleton } from "../status-views";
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
    <div className="sl-shell">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Administration</h1>
        <p className="max-w-xl sl-muted">
          Öppna rapporter. Bara administratörer kan se och hantera dem.
        </p>
      </header>

      {loading ? <FeedSkeleton label="Laddar…" /> : null}
      {session.status === "unconfigured" ? (
        <p className="text-sm sl-muted">
          Lägg till Supabase-URL och anon-nyckel för att visa administrationen.
        </p>
      ) : null}
      {!loading && session.status !== "unconfigured" && !allowed ? (
        <p className="text-sm sl-muted">
          Du har inte behörighet till den här sidan.
        </p>
      ) : null}
      {error ? <ErrorView message={error} /> : null}
      {allowed && !loading && reports.length === 0 ? (
        <EmptyView title="Inga öppna rapporter.">
          Nya rapporter dyker upp här när de kommer in.
        </EmptyView>
      ) : null}
      <ul className="flex flex-col gap-4">
        {reports.map((report) => (
          <li
            key={`${report.kind}-${report.report_id}`}
            className="flex flex-col gap-2 sl-card p-4"
          >
            <p className="text-sm sl-muted">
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
                    className="sl-btn"
                  >
                    Dölj länk
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(() => adminDeleteLink(report.target_id))
                    }
                    className="sl-btn"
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
                    className="sl-btn"
                  >
                    Dölj kommentar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(() => adminDeleteComment(report.target_id))
                    }
                    className="sl-btn"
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
                className="sl-btn"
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
