"use client";

import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { currentUserIsAdmin } from "@/lib/moderation";
import {
  CREATE_LINK_HASH,
  LOGIN_HREF,
  headerAuthMode,
  signedInAsText,
} from "@/lib/nav";
import { profilePath } from "@/lib/profile-path";
import { getBrowserSupabaseClient } from "@/lib/supabase";
import { validateSearch } from "@/lib/validation";
import { BottomNav } from "./bottom-nav";
import { openLoginBox } from "./open-login";
import { CreateLinkButton } from "./create-link-button";
import { DesktopNav } from "./desktop-nav";
import { NavAvatar } from "./nav-avatar";
import { ProfileMenu } from "./profile-menu";
import { ThemeToggle } from "./theme-toggle";
import { useDismissableLayer } from "./use-dismissable-layer";
import { useSession } from "./use-session";

export function SiteHeader() {
  const session = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const profileMenuId = useId();
  const desktopMenuId = useId();
  const [admin, setAdmin] = useState(false);
  const [profileMenuPath, setProfileMenuPath] = useState<string | null>(null);
  const [desktopMenuPath, setDesktopMenuPath] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const profileTriggerRef = useRef<HTMLButtonElement | null>(null);
  const desktopTriggerRef = useRef<HTMLButtonElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const desktopMenuRef = useRef<HTMLDivElement | null>(null);

  const signedIn = session.status === "signed-in";
  const displayName = signedIn ? session.displayName : null;
  const avatar = signedIn ? session.avatar : null;
  const authMode = headerAuthMode(session.status);
  const profileOpen = profileMenuPath === pathname;
  const desktopMenuOpen = desktopMenuPath === pathname;

  const closeProfile = useCallback(() => {
    setProfileMenuPath(null);
  }, []);
  const closeDesktopMenu = useCallback(() => {
    setDesktopMenuPath(null);
  }, []);

  useDismissableLayer({
    open: profileOpen,
    onClose: closeProfile,
    containerRef: profileMenuRef,
    triggerRef: profileTriggerRef,
  });
  useDismissableLayer({
    open: desktopMenuOpen,
    onClose: closeDesktopMenu,
    containerRef: desktopMenuRef,
    triggerRef: desktopTriggerRef,
  });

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

  const goCreateLink = useCallback(() => {
    setProfileMenuPath(null);
    setDesktopMenuPath(null);
    if (!signedIn) {
      if (pathname === "/") {
        window.setTimeout(() => openLoginBox(), 0);
        return;
      }
      router.push(LOGIN_HREF);
      return;
    }
    if (pathname === "/") {
      window.dispatchEvent(new Event("sharelinks-open-share"));
      window.setTimeout(() => {
        document.getElementById(CREATE_LINK_HASH)?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 0);
      return;
    }
    router.push(`/#${CREATE_LINK_HASH}`);
  }, [pathname, router, signedIn]);

  const goLogin = useCallback(() => {
    setProfileMenuPath(null);
    setDesktopMenuPath(null);
    if (pathname === "/") {
      window.setTimeout(() => openLoginBox(), 0);
      return;
    }
    router.push(LOGIN_HREF);
  }, [pathname, router]);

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
    setProfileMenuPath(null);
    setDesktopMenuPath(null);
  }

  const profileHref =
    signedIn && session.username ? profilePath(session.username) : "/";

  return (
    <>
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

            <DesktopNav pathname={pathname} isAdmin={admin} />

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
              <div className="hidden md:block">
                <CreateLinkButton onClick={goCreateLink} />
              </div>
              {authMode === "placeholder" ? (
                <span
                  className="inline-block h-11 w-11 rounded-full bg-[var(--bg-muted)]"
                  aria-hidden="true"
                />
              ) : signedIn ? (
                <div className="relative hidden md:block">
                  <button
                    ref={desktopTriggerRef}
                    type="button"
                    className="sl-btn max-w-64"
                    aria-expanded={desktopMenuOpen}
                    aria-controls={desktopMenuId}
                    aria-haspopup="menu"
                    onClick={() =>
                      setDesktopMenuPath((current) =>
                        current === pathname ? null : pathname,
                      )
                    }
                  >
                    <NavAvatar displayName={displayName} avatar={avatar} />
                    <span className="flex min-w-0 flex-col items-start leading-tight">
                      <span className="truncate">
                        {displayName?.trim() || "Profil"}
                      </span>
                      <span className="truncate text-xs font-medium sl-muted">
                        {signedInAsText(displayName)}
                      </span>
                    </span>
                  </button>
                  <ProfileMenu
                    id={desktopMenuId}
                    open={desktopMenuOpen}
                    variant="menu"
                    isAdmin={admin}
                    profileHref={profileHref}
                    menuRef={desktopMenuRef}
                    signOutError={signOutError}
                    onSelect={closeDesktopMenu}
                    onSignOut={() => void signOut()}
                  />
                </div>
              ) : (
                <>
                  <ThemeToggle />
                  <a
                    href={LOGIN_HREF}
                    className="sl-btn"
                    onClick={(event) => {
                      if (pathname === "/") {
                        event.preventDefault();
                        goLogin();
                      }
                    }}
                  >
                    Logga in
                  </a>
                </>
              )}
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
          {signOutError && !profileOpen && !desktopMenuOpen ? (
            <p className="sl-error">{signOutError}</p>
          ) : null}
        </div>
      </header>

      <BottomNav
        pathname={pathname}
        signedIn={authMode === "signed-in"}
        displayName={displayName}
        avatar={avatar}
        profileOpen={profileOpen}
        profileMenuId={profileMenuId}
        profileButtonRef={profileTriggerRef}
        onCreateLink={goCreateLink}
        onProfile={() => {
          if (authMode !== "signed-in") {
            goLogin();
            return;
          }
          setProfileMenuPath((current) =>
            current === pathname ? null : pathname,
          );
        }}
      />
      <div className="md:hidden">
        <ProfileMenu
          id={profileMenuId}
          open={profileOpen}
          variant="sheet"
          isAdmin={admin}
          profileHref={profileHref}
          menuRef={profileMenuRef}
          signOutError={signOutError}
          onSelect={closeProfile}
          onSignOut={() => void signOut()}
        />
      </div>
    </>
  );
}
