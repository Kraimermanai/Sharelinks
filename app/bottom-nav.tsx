"use client";

import { type Ref } from "react";
import Link from "next/link";
import { CREATE_LINK_LABEL, isNavActive, isProfilePath } from "@/lib/nav";
import { CreateLinkButton } from "./create-link-button";
import { NavAvatar } from "./nav-avatar";

export function BottomNav({
  pathname,
  signedIn,
  displayName,
  avatar,
  profileOpen,
  profileMenuId,
  profileButtonRef,
  onCreateLink,
  onProfile,
}: {
  pathname: string;
  signedIn: boolean;
  displayName: string | null;
  avatar: string | null;
  profileOpen: boolean;
  profileMenuId: string;
  profileButtonRef?: Ref<HTMLButtonElement>;
  onCreateLink: () => void;
  onProfile: () => void;
}) {
  const feedActive = isNavActive(pathname, "/");
  const groupsActive = isNavActive(pathname, "/groups");
  const bookmarksActive = isNavActive(pathname, "/bookmarks");
  const profileActive = signedIn && isProfilePath(pathname);

  return (
    <nav
      className="sl-bottom-nav md:hidden"
      aria-label="Huvudnavigering"
    >
      <Link
        href="/"
        className={`sl-bottom-nav-item ${feedActive ? "is-active" : ""}`}
        aria-current={feedActive ? "page" : undefined}
      >
        <span className="sl-bottom-nav-marker" aria-hidden="true" />
        Flöde
      </Link>
      <Link
        href="/groups"
        className={`sl-bottom-nav-item ${groupsActive ? "is-active" : ""}`}
        aria-current={groupsActive ? "page" : undefined}
      >
        <span className="sl-bottom-nav-marker" aria-hidden="true" />
        Grupper
      </Link>
      <div className="flex items-start justify-center">
        <CreateLinkButton onClick={onCreateLink} size="lg" />
        <span className="sr-only">{CREATE_LINK_LABEL}</span>
      </div>
      <Link
        href="/bookmarks"
        className={`sl-bottom-nav-item ${bookmarksActive ? "is-active" : ""}`}
        aria-current={bookmarksActive ? "page" : undefined}
      >
        <span className="sl-bottom-nav-marker" aria-hidden="true" />
        Bokmärken
      </Link>
      {signedIn ? (
        <button
          ref={profileButtonRef}
          type="button"
          className={`sl-bottom-nav-item ${profileActive || profileOpen ? "is-active" : ""}`}
          aria-current={profileActive ? "page" : undefined}
          aria-expanded={profileOpen}
          aria-controls={profileMenuId}
          aria-haspopup="dialog"
          onClick={onProfile}
        >
          <span className="sl-bottom-nav-marker" aria-hidden="true" />
          <NavAvatar displayName={displayName} avatar={avatar} />
          Profil
        </button>
      ) : (
        <button
          ref={profileButtonRef}
          type="button"
          className="sl-bottom-nav-item"
          onClick={onProfile}
        >
          <span className="sl-bottom-nav-marker" aria-hidden="true" />
          Profil
        </button>
      )}
    </nav>
  );
}
