export const CREATE_LINK_LABEL = "Skapa länk";
export const CREATE_LINK_HASH = "skapa-lank";
export const LEGACY_CREATE_LINK_HASH = "dela-lank";
export const LOGIN_BOX_ID = "logga-in";
export const LOGIN_HREF = `/#${LOGIN_BOX_ID}`;
export const CREATE_LINK_SECTION_ID = CREATE_LINK_HASH;
export const GROUP_CREATE_LINK_HEADING = "Skapa länk i gruppen";

export const BOTTOM_NAV_LABELS = [
  "Flöde",
  "Grupper",
  CREATE_LINK_LABEL,
  "Bokmärken",
  "Profil",
] as const;

export function normalizeHash(hash: string): string {
  return hash.startsWith("#") ? hash.slice(1) : hash;
}

export function isCreateLinkHash(hash: string): boolean {
  const value = normalizeHash(hash);
  return value === CREATE_LINK_HASH || value === LEGACY_CREATE_LINK_HASH;
}

export function isLoginHash(hash: string): boolean {
  return normalizeHash(hash) === LOGIN_BOX_ID;
}

export function headerAuthMode(
  status: "loading" | "unconfigured" | "signed-out" | "signed-in",
): "placeholder" | "signed-in" | "signed-out" {
  if (status === "loading") {
    return "placeholder";
  }
  if (status === "signed-in") {
    return "signed-in";
  }
  return "signed-out";
}

export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") {
    return pathname === "/";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isProfilePath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/u/");
}

export function displayInitials(
  displayName: string | null | undefined,
): string {
  const parts = (displayName ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return "?";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toLocaleUpperCase("sv-SE");
  }
  const first = parts[0][0] ?? "";
  const last = parts[parts.length - 1][0] ?? "";
  return `${first}${last}`.toLocaleUpperCase("sv-SE");
}

export function signedInAsText(
  displayName: string | null | undefined,
): string {
  const name = displayName?.trim() || "användare";
  return `Inloggad som ${name}`;
}

export function shouldShowStartLogin(
  status: "loading" | "unconfigured" | "signed-out" | "signed-in",
): boolean {
  return status === "signed-out";
}

export type MenuDismissEvent =
  | { type: "select" }
  | { type: "escape" }
  | { type: "outside" }
  | { type: "toggle" };

export function nextMenuOpen(
  open: boolean,
  event: MenuDismissEvent,
): boolean {
  if (event.type === "toggle") {
    return !open;
  }
  if (event.type === "select" || event.type === "escape" || event.type === "outside") {
    return false;
  }
  return open;
}

export function desktopNavLinks(isAdmin: boolean): { href: string; label: string }[] {
  const links = [
    { href: "/", label: "Flöde" },
    { href: "/groups", label: "Grupper" },
    { href: "/bookmarks", label: "Bokmärken" },
  ];
  if (isAdmin) {
    links.push({ href: "/admin", label: "Administration" });
  }
  return links;
}

export function mobileProfileActions(isAdmin: boolean): string[] {
  const items = ["Min profil"];
  if (isAdmin) {
    items.push("Administration");
  }
  items.push("Tema", "Logga ut");
  return items;
}
