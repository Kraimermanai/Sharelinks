const HTTP_URL = /^https?:\/\//i;

export function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (!HTTP_URL.test(trimmed) || /[\s\u0000-\u001f]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function displayHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const HOSTNAME =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6 = /^\[[0-9a-f:.]+\]$/i;

export function faviconDomain(url: string | null | undefined): string | null {
  const safe = safeExternalUrl(url);
  if (!safe) {
    return null;
  }
  try {
    const parsed = new URL(safe);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    const host = parsed.hostname.trim().toLowerCase();
    if (!host || host.length > 253) {
      return null;
    }
    if (IPV6.test(host) || IPV4.test(host) || HOSTNAME.test(host)) {
      return host;
    }
    return null;
  } catch {
    return null;
  }
}

export function faviconSrc(url: string | null | undefined): string | null {
  const domain = faviconDomain(url);
  if (!domain) {
    return null;
  }
  return `https://${domain}/favicon.ico`;
}

export function faviconFallbackLetter(url: string | null | undefined): string {
  const domain = faviconDomain(url);
  if (!domain) {
    return "?";
  }
  const letter = domain.replace(/^\[/, "").charAt(0);
  return letter ? letter.toUpperCase() : "?";
}
