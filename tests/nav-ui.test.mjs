import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BottomNav } from "../app/bottom-nav.tsx";
import { CreateLinkButton } from "../app/create-link-button.tsx";
import { DesktopNav } from "../app/desktop-nav.tsx";
import { ProfileMenu } from "../app/profile-menu.tsx";
import { StartLogin } from "../app/start-login.tsx";
import {
  BOTTOM_NAV_LABELS,
  CREATE_LINK_LABEL,
  desktopNavLinks,
  displayInitials,
  isNavActive,
  mobileProfileActions,
  nextMenuOpen,
  shouldShowStartLogin,
  signedInAsText,
} from "../lib/nav.ts";

const ROOT = new URL("..", import.meta.url).pathname;

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === ".git") {
      continue;
    }
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      walk(path, files);
    } else if (/\.(ts|tsx|mjs|js|css|md)$/.test(entry)) {
      files.push(path);
    }
  }
  return files;
}

function render(element) {
  return renderToStaticMarkup(element);
}

describe("bottom bar", () => {
  test("renders five items and no Meny button", () => {
    const html = render(
      createElement(BottomNav, {
        pathname: "/",
        signedIn: true,
        displayName: "Ada Lovelace",
        avatar: "owl",
        profileOpen: false,
        profileMenuId: "profile-sheet",
        onCreateLink() {},
        onProfile() {},
      }),
    );
    for (const label of BOTTOM_NAV_LABELS) {
      if (label === CREATE_LINK_LABEL) {
        assert.match(html, /aria-label="Skapa länk"/);
      } else {
        assert.match(html, new RegExp(`>${label}<`));
      }
    }
    assert.equal(BOTTOM_NAV_LABELS.length, 5);
    assert.doesNotMatch(html, />Meny</);
    assert.doesNotMatch(html, /Öppna meny/);
  });

  test("marks the active page with aria-current and the lime accent", () => {
    const html = render(
      createElement(BottomNav, {
        pathname: "/groups",
        signedIn: true,
        displayName: "Ada Lovelace",
        avatar: null,
        profileOpen: false,
        profileMenuId: "profile-sheet",
        onCreateLink() {},
        onProfile() {},
      }),
    );
    assert.match(html, /href="\/groups"[^>]*aria-current="page"/);
    assert.match(html, /sl-bottom-nav-item is-active/);
    assert.doesNotMatch(html, /href="\/"[^>]*aria-current="page"/);
    assert.equal(isNavActive("/groups/abc", "/groups"), true);
    assert.equal(displayInitials("Ada Lovelace"), "AL");
  });
});

describe("profile menu", () => {
  const menuRef = { current: null };

  test("shows Administration only for admins", () => {
    const adminHtml = render(
      createElement(ProfileMenu, {
        id: "profile-sheet",
        open: true,
        variant: "sheet",
        isAdmin: true,
        profileHref: "/u/ada",
        menuRef,
        signOutError: null,
        onSelect() {},
        onSignOut() {},
      }),
    );
    const memberHtml = render(
      createElement(ProfileMenu, {
        id: "profile-sheet",
        open: true,
        variant: "sheet",
        isAdmin: false,
        profileHref: "/u/ada",
        menuRef,
        signOutError: null,
        onSelect() {},
        onSignOut() {},
      }),
    );
    assert.match(adminHtml, /Min profil/);
    assert.match(adminHtml, /Administration/);
    assert.match(adminHtml, /Logga ut/);
    assert.match(memberHtml, /Min profil/);
    assert.doesNotMatch(memberHtml, /Administration/);
    assert.deepEqual(mobileProfileActions(true), [
      "Min profil",
      "Administration",
      "Tema",
      "Logga ut",
    ]);
    assert.deepEqual(mobileProfileActions(false), [
      "Min profil",
      "Tema",
      "Logga ut",
    ]);
  });

  test("closes on select, outside click and Esc", () => {
    assert.equal(nextMenuOpen(true, { type: "select" }), false);
    assert.equal(nextMenuOpen(true, { type: "outside" }), false);
    assert.equal(nextMenuOpen(true, { type: "escape" }), false);
    const closed = render(
      createElement(ProfileMenu, {
        id: "profile-sheet",
        open: false,
        variant: "sheet",
        isAdmin: true,
        profileHref: "/u/ada",
        menuRef,
        signOutError: null,
        onSelect() {},
        onSignOut() {},
      }),
    );
    assert.equal(closed, "");
  });
});

describe("desktop nav", () => {
  test("marks the active page and lists admin links only for admins", () => {
    const html = render(
      createElement(DesktopNav, { pathname: "/bookmarks", isAdmin: false }),
    );
    assert.match(html, />Flöde</);
    assert.match(html, />Grupper</);
    assert.match(html, /href="\/bookmarks"[^>]*aria-current="page"/);
    assert.doesNotMatch(html, /Administration/);
    const adminHtml = render(
      createElement(DesktopNav, { pathname: "/admin", isAdmin: true }),
    );
    assert.match(adminHtml, /href="\/admin"[^>]*aria-current="page"/);
    assert.deepEqual(
      desktopNavLinks(true).map((item) => item.label),
      ["Flöde", "Grupper", "Bokmärken", "Administration"],
    );
  });

  test("shows Inloggad som with the display name", () => {
    assert.equal(signedInAsText("Ada Lovelace"), "Inloggad som Ada Lovelace");
    const source = readFileSync(join(ROOT, "app/site-header.tsx"), "utf8");
    assert.match(source, /signedInAsText/);
    assert.match(source, /Inloggad som|signedInAsText\(displayName\)/);
  });
});

describe("start page login", () => {
  test("shows the login box when signed out and hides it when signed in", () => {
    const signedOut = render(
      createElement(StartLogin, { session: { status: "signed-out" } }),
    );
    const signedIn = render(
      createElement(StartLogin, {
        session: {
          status: "signed-in",
          userId: "user",
          email: "ada@example.com",
          username: "ada",
          displayName: "Ada Lovelace",
          avatar: "owl",
        },
      }),
    );
    assert.equal(shouldShowStartLogin("signed-out"), true);
    assert.equal(shouldShowStartLogin("signed-in"), false);
    assert.match(signedOut, /id="logga-in"/);
    assert.match(signedOut, /Logga in med Google/);
    assert.match(signedOut, /Skicka magisk länk/);
    assert.equal(signedIn, "");
    const home = readFileSync(join(ROOT, "app/sharelinks-app.tsx"), "utf8");
    assert.match(home, /<StartLogin session=\{session\} \/>/);
  });
});

describe("create link copy", () => {
  test("removes Dela länk and labels the plus button Skapa länk", () => {
    const leftovers = [];
    for (const file of [...walk(join(ROOT, "app")), ...walk(join(ROOT, "lib"))]) {
      const text = readFileSync(file, "utf8");
      if (text.includes("Dela länk")) {
        leftovers.push(file);
      }
    }
    assert.deepEqual(leftovers, []);

    const html = render(
      createElement(CreateLinkButton, { onClick() {} }),
    );
    assert.match(html, /aria-label="Skapa länk"/);
    assert.match(html, /title="Skapa länk"/);
    const header = readFileSync(join(ROOT, "app/site-header.tsx"), "utf8");
    const bottom = readFileSync(join(ROOT, "app/bottom-nav.tsx"), "utf8");
    assert.match(header, /CreateLinkButton/);
    assert.match(bottom, /CreateLinkButton/);
    assert.doesNotMatch(header, />Meny</);
  });
});
