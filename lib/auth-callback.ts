const EXPIRED_LINK_MESSAGE =
  "Den här inloggningslänken har gått ut eller redan använts. Begär en ny.";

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

  const combined = `${errorCode ?? ""} ${description ?? ""} ${error ?? ""}`;
  if (
    errorCode === "otp_expired" ||
    /expired|already been used|invalid or has expired/i.test(combined)
  ) {
    return EXPIRED_LINK_MESSAGE;
  }

  if (description) {
    return description;
  }

  return "Inloggningen misslyckades. Begär en ny magisk länk.";
}

export function authCallbackCode(search: string): string | null {
  return paramsFrom(search, "?").get("code");
}
