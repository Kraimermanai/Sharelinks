"use client";

import { FormEvent, useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { currentUserIsAdmin } from "@/lib/moderation";
import { profilePath } from "@/lib/profile-path";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import { validateSearch } from "@/lib/validation";
import { AuthPanel } from "./auth-panel";
import { ThemeToggle } from "./theme-toggle";
import { useSession } from "./use-session";

export function SiteHeader() {
  const session = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const menuId = useId();
  const [admin, setAdmin] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [signOutError, setSignOutError] = useState<string | null>(null);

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

  useEffect(() => {
    function openAuth() {
      setAuthOpen(true);
      setMenuOpen(true);
    }
    window.addEventListener("sharelinks-open-auth", openAuth);
    return () => window.removeEventListener("sharelinks-open-auth", openAuth);
  }, []);

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const error = validateSearch(searchInput);
    if (error) {
      setSearchError(error);
      return;
    }
    setSearchError(null);
    const next = searchInput.trim();
    const params = new URLSearchParams();
    if (next) {
      params.set("q", next);
    }
    const query = params.toString();
    router.push(query ? `/?${query}` : "/");
  }

  function goShare() {
    setMenuOpen(false);
    if (pathname === "/") {
      window.dispatchEvent(new Event("sharelinks-open-share"));
      window.setTimeout(() => {
        document.getElementById("dela-lank")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 0);
      return;
    }
    router.push("/#dela-lank");
  }

  async function signOut() {
    const supabase = getBrowserSupabaseClient();
    if (!supabase) {
      return;
    }
    setSignOutError(null);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setSignOutError("Kunde inte logga ut. Försök igen.");
      return;
    }
    setProfileOpen(false);
    setMenuOpen(false);
  }

  const profileHref =
    session.status === "signed-in" && session.username
      ? profilePath(session.username)
      : "/";

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--bg)_92%,transparent)] backdrop-blur">
      <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2 font-semibold tracking-tight"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 32 32"
              className="h-8 w-8 shrink-0"
            >
              <rect width="32" height="32" rx="8" fill="var(--accent)" />
              <path
                d="M9 16.5 14 21l9-11"
                fill="none"
                stroke="var(--accent-fg)"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="truncate text-lg">ShareLinks</span>
          </Link>

          <form
            onSubmit={onSearch}
            className="ml-auto hidden min-w-0 flex-1 items-center gap-2 md:flex"
            role="search"
          >
            <label className="sr-only" htmlFor="header-sok">
              Sök
            </label>
            <input
              id="header-sok"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Sök länkar"
              className="sl-input"
            />
            <button type="submit" className="sl-btn shrink-0">
              Sök
            </button>
          </form>

          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <button type="button" className="sl-btn-primary hidden whitespace-nowrap md:inline-flex" onClick={goShare}>
              Dela länk
            </button>
            <ThemeToggle />
            {session.status === "signed-in" ? (
              <div className="relative hidden md:block">
                <button
                  type="button"
                  className="sl-btn"
                  aria-expanded={profileOpen}
                  aria-haspopup="menu"
                  onClick={() => setProfileOpen((open) => !open)}
                >
                  Profil
                </button>
                {profileOpen ? (
                  <div
                    role="menu"
                    className="sl-card absolute right-0 mt-2 flex min-w-48 flex-col p-2"
                  >
                    <Link role="menuitem" href={profileHref} className="rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]">
                      Profil
                    </Link>
                    <Link role="menuitem" href="/bookmarks" className="rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]">
                      Mina bokmärken
                    </Link>
                    {admin ? (
                      <Link role="menuitem" href="/admin" className="rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]">
                        Administration
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      className="rounded-md px-3 py-2 text-left hover:bg-[var(--bg-muted)]"
                      onClick={() => void signOut()}
                    >
                      Logga ut
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className="sl-btn hidden md:inline-flex"
                aria-expanded={authOpen}
                onClick={() => setAuthOpen((open) => !open)}
              >
                Logga in
              </button>
            )}
            <button
              type="button"
              className="sl-btn md:hidden"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              aria-label={menuOpen ? "Stäng meny" : "Öppna meny"}
              onClick={() => setMenuOpen((open) => !open)}
            >
              Meny
            </button>
          </div>
        </div>

        <form onSubmit={onSearch} className="flex min-w-0 gap-2 md:hidden" role="search">
          <label className="sr-only" htmlFor="header-sok-mobil">
            Sök
          </label>
          <input
            id="header-sok-mobil"
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Sök länkar"
            className="sl-input"
          />
          <button type="submit" className="sl-btn shrink-0">
            Sök
          </button>
        </form>
        {searchError ? <p className="sl-error">{searchError}</p> : null}
        {signOutError ? <p className="sl-error">{signOutError}</p> : null}

        {menuOpen ? (
          <nav
            id={menuId}
            className="flex flex-col gap-2 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--bg-elevated)] p-3 md:hidden"
          >
            <Link href="/" className="rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]">
              Publikt flöde
            </Link>
            <Link href="/groups" className="rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]">
              Grupper
            </Link>
            <button type="button" className="sl-btn-primary" onClick={goShare}>
              Dela länk
            </button>
            {session.status === "signed-in" ? (
              <>
                <Link href={profileHref} className="rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]">
                  Profil
                </Link>
                <Link href="/bookmarks" className="rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]">
                  Mina bokmärken
                </Link>
                {admin ? (
                  <Link href="/admin" className="rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]">
                    Administration
                  </Link>
                ) : null}
                <button type="button" className="sl-btn" onClick={() => void signOut()}>
                  Logga ut
                </button>
              </>
            ) : (
              <button
                type="button"
                className="sl-btn"
                onClick={() => setAuthOpen(true)}
              >
                Logga in
              </button>
            )}
          </nav>
        ) : null}

        {session.status !== "signed-in" ? (
          <div
            id="logga-in"
            className={
              authOpen || menuOpen
                ? "rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--bg-elevated)] p-3"
                : "sr-only"
            }
          >
            <AuthPanel session={session} />
          </div>
        ) : null}

        <nav className="hidden flex-wrap gap-3 text-sm md:flex">
          <Link href="/" className="hover:underline">
            Publikt flöde
          </Link>
          <Link href="/groups" className="hover:underline">
            Grupper
          </Link>
        </nav>
      </div>
    </header>
  );
}
