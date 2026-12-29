const DEFAULT_PATH = "/";

function decodeRepeatedly(value: string): string | null {
  let current = value;
  for (let i = 0; i < 3; i += 1) {
    try {
      const decoded = decodeURIComponent(current);
      if (decoded === current) {
        return current;
      }
      current = decoded;
    } catch {
      return null;
    }
  }
  return current;
}

export function safeInternalPath(
  candidate: string | null | undefined,
): string {
  if (!candidate) {
    return DEFAULT_PATH;
  }

  const decoded = decodeRepeatedly(candidate.trim());
  if (!decoded) {
    return DEFAULT_PATH;
  }

  if (!decoded.startsWith("/")) {
    return DEFAULT_PATH;
  }
  if (decoded.startsWith("//") || decoded.startsWith("/\\")) {
    return DEFAULT_PATH;
  }
  if (decoded.includes("\\") || decoded.includes("://")) {
    return DEFAULT_PATH;
  }
  if (/[\u0000-\u001F\u007F]/.test(decoded)) {
    return DEFAULT_PATH;
  }

  return decoded;
}
