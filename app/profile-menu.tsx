"use client";

import { type RefObject } from "react";
import Link from "next/link";
import { ThemeToggle } from "./theme-toggle";

export function ProfileMenu({
  id,
  open,
  variant,
  isAdmin,
  profileHref,
  menuRef,
  signOutError,
  onSelect,
  onSignOut,
}: {
  id: string;
  open: boolean;
  variant: "sheet" | "menu";
  isAdmin: boolean;
  profileHref: string;
  menuRef: RefObject<HTMLDivElement | null>;
  signOutError: string | null;
  onSelect: () => void;
  onSignOut: () => void;
}) {
  if (!open) {
    return null;
  }

  const panelClass =
    variant === "sheet"
      ? "sl-card sl-profile-sheet flex flex-col gap-1 p-3"
      : "sl-card absolute right-0 mt-2 flex min-w-56 flex-col gap-1 p-2";

  return (
    <>
      {variant === "sheet" ? (
        <div className="sl-sheet-backdrop md:hidden" aria-hidden="true" />
      ) : null}
      <div
        ref={menuRef}
        id={id}
        role={variant === "sheet" ? "dialog" : "menu"}
        aria-modal={variant === "sheet" ? true : undefined}
        aria-label="Profil"
        className={panelClass}
      >
        <Link
          role={variant === "menu" ? "menuitem" : undefined}
          href={profileHref}
          className="flex min-h-11 items-center rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]"
          onClick={onSelect}
        >
          Min profil
        </Link>
        {variant === "sheet" && isAdmin ? (
          <Link
            href="/admin"
            className="flex min-h-11 items-center rounded-md px-3 py-2 hover:bg-[var(--bg-muted)]"
            onClick={onSelect}
          >
            Administration
          </Link>
        ) : null}
        <div className="px-1 py-1" onClick={onSelect}>
          <ThemeToggle />
        </div>
        <button
          type="button"
          role={variant === "menu" ? "menuitem" : undefined}
          className="min-h-11 rounded-md px-3 py-2 text-left hover:bg-[var(--bg-muted)]"
          onClick={onSignOut}
        >
          Logga ut
        </button>
        {signOutError ? <p className="sl-error px-3 py-1">{signOutError}</p> : null}
      </div>
    </>
  );
}
