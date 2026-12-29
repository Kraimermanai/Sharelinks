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
