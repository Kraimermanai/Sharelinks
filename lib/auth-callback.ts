const EXPIRED_LINK_MESSAGE =
  "Den här inloggningslänken har gått ut eller redan använts. Begär en ny.";
const OAUTH_CANCELLED_MESSAGE = "Inloggningen med Google avbröts.";
const OAUTH_FAILED_MESSAGE =
  "Kunde inte logga in med Google. Försök igen.";
const SIGN_IN_FAILED_MESSAGE = "Inloggningen misslyckades. Försök igen.";

function paramsFrom(value: string, prefix: "?" | "#"): URLSearchParams {
  const trimmed = value.startsWith(prefix) ? value.slice(1) : value;
  return new URLSearchParams(trimmed);
}

function firstParam(
  query: URLSearchParams,
  hash: URLSearchParams,
  key: string,
): string | null {
  return query.get(key) ?? hash.get(key);
}

function combinedErrorText(
  error: string | null,
  errorCode: string | null,
  description: string | null,
): string {
  return `${errorCode ?? ""} ${description ?? ""} ${error ?? ""}`;
}

function isExpiredMagicLink(errorCode: string | null, combined: string): boolean {
  return (
    errorCode === "otp_expired" ||
    /expired|already been used|invalid or has expired/i.test(combined)
  );
}

function isCancelledOAuth(
  error: string | null,
  errorCode: string | null,
  combined: string,
): boolean {
  if (errorCode === "otp_expired") {
    return false;
  }
  if (/cancelled|canceled|user denied|denied the request|avbröt/i.test(combined)) {
    return true;
  }
  return error === "access_denied" || errorCode === "access_denied";
}

function looksLikeOAuthFailure(combined: string): boolean {
  return /oauth|google|provider|consent/i.test(combined);
}

export function authCallbackErrorMessage(
  search: string,
  hash: string,
): string | null {
  const query = paramsFrom(search, "?");
  const fragment = paramsFrom(hash, "#");
  const error = firstParam(query, fragment, "error");
  const errorCode = firstParam(query, fragment, "error_code");
  const description = firstParam(query, fragment, "error_description");

  if (!error && !errorCode && !description) {
    return null;
  }

  const combined = combinedErrorText(error, errorCode, description);
  if (isExpiredMagicLink(errorCode, combined)) {
    return EXPIRED_LINK_MESSAGE;
  }

  if (isCancelledOAuth(error, errorCode, combined)) {
    return OAUTH_CANCELLED_MESSAGE;
  }

  if (looksLikeOAuthFailure(combined)) {
    return OAUTH_FAILED_MESSAGE;
  }

  return SIGN_IN_FAILED_MESSAGE;
}

export function authCallbackCode(search: string): string | null {
  return paramsFrom(search, "?").get("code");
}

const AUTH_NEXT_STORAGE_KEY = "sharelinks-auth-next";

export function safeAuthNextPath(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (!value.startsWith("/invite/")) {
    return null;
  }
  if (value.includes("://") || value.includes("\\") || value.includes("..")) {
    return null;
  }
  const token = value.slice("/invite/".length);
  if (!token || token.includes("/") || token.includes("?") || token.includes("#")) {
    return null;
  }
  return `/invite/${token}`;
}

export function rememberAuthNextPath(path: string): void {
  const safe = safeAuthNextPath(path);
  if (!safe) {
    return;
  }
  try {
    sessionStorage.setItem(AUTH_NEXT_STORAGE_KEY, safe);
  } catch {
    // Ignore blocked storage; the invite page still asks the user to log in.
  }
}

export function consumeAuthNextPath(): string {
  try {
    const stored = sessionStorage.getItem(AUTH_NEXT_STORAGE_KEY);
    sessionStorage.removeItem(AUTH_NEXT_STORAGE_KEY);
    return safeAuthNextPath(stored) ?? "/";
  } catch {
    return "/";
  }
}

function errorText(error: unknown): string {
  if (!error) {
    return "";
  }
  if (typeof error === "string") {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === "string" ? message : "";
  }
  return "";
}

function errorStatus(error: unknown): number | null {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === "number" ? status : null;
  }
  return null;
}

export function magicLinkErrorMessage(error: unknown): string {
  const message = errorText(error).toLowerCase();
  const status = errorStatus(error);
  if (
    status === 429 ||
    message.includes("rate limit") ||
    message.includes("too many") ||
    message.includes("over_email_send_rate_limit") ||
    message.includes("over_request_rate_limit")
  ) {
    return "För många inloggningsförsök. Vänta en stund och försök igen.";
  }
  if (
    message.includes("failed to fetch") ||
    message.includes("network") ||
    message.includes("offline") ||
    message.includes("fetch") ||
    message.includes("load failed")
  ) {
    return "Kunde inte nå servern. Kontrollera nätverket och försök igen.";
  }
  return "Kunde inte skicka inloggningslänken. Försök igen.";
}

export function googleSignInErrorMessage(error: unknown): string {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : error && typeof error === "object" && "message" in error
          ? String((error as { message?: unknown }).message ?? "")
          : "";
  const lower = message.toLowerCase();
  if (
    lower.includes("cancel") ||
    lower.includes("denied") ||
    lower.includes("access_denied")
  ) {
    return OAUTH_CANCELLED_MESSAGE;
  }
  return OAUTH_FAILED_MESSAGE;
}
