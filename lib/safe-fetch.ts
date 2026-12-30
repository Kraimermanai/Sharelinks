import http from "node:http";
import https from "node:https";
import type { LookupAddress, LookupFn } from "./ssrf";
import {
  PreviewUrlError,
  assertSafePreviewUrl,
  isBlockedIp,
} from "./ssrf";
import {
  PREVIEW_HTML_MAX_BYTES,
  PREVIEW_IMAGE_MAX_BYTES,
  PREVIEW_MAX_REDIRECTS,
  PREVIEW_TIMEOUT_MS,
  PREVIEW_USER_AGENT,
} from "./preview-limits";

export type SafeFetchKind = "html" | "image";

export type SafeFetchResult = {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
};

export type SafeFetchDeps = {
  lookup?: LookupFn;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  request?: typeof requestPinned;
};

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);

function contentTypeOf(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? "").split(";")[0].trim().toLowerCase();
}

function header(
  headers: http.IncomingHttpHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export function isAllowedHtmlType(contentType: string): boolean {
  return contentType === "text/html" || contentType === "application/xhtml+xml";
}

export function isAllowedImageType(contentType: string): boolean {
  if (!contentType.startsWith("image/")) {
    return false;
  }
  if (contentType === "image/svg+xml" || contentType.includes("svg")) {
    return false;
  }
  return ALLOWED_IMAGE_TYPES.has(contentType);
}

export async function readLimitedStream(
  stream: AsyncIterable<Uint8Array> & { destroy?: (error?: Error) => void },
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      stream.destroy?.(new Error("response too large"));
      throw new PreviewUrlError("response too large");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export function requestPinned(
  url: URL,
  address: LookupAddress,
  timeoutMs: number,
  accept: string,
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  stream: http.IncomingMessage;
}> {
  const lib = url.protocol === "https:" ? https : http;
  const port = url.port
    ? Number(url.port)
    : url.protocol === "https:"
      ? 443
      : 80;

  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        servername: url.hostname.replace(/^\[|\]$/g, ""),
        port,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        timeout: timeoutMs,
        headers: {
          Host: url.host,
          Accept: accept,
          "Accept-Encoding": "identity",
          "User-Agent": PREVIEW_USER_AGENT,
          Connection: "close",
        },
        lookup: (_hostname, _options, callback) => {
          callback(null, address.address, address.family);
        },
      },
      (res) => {
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          stream: res,
        });
      },
    );

    const timer = setTimeout(() => {
      req.destroy(new PreviewUrlError("timeout"));
    }, timeoutMs);

    req.on("timeout", () => {
      req.destroy(new PreviewUrlError("timeout"));
    });
    req.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    req.on("socket", (socket) => {
      socket.on("connect", () => {
        const remote = socket.remoteAddress;
        if (remote && isBlockedIp(remote.replace(/^::ffff:/, ""))) {
          req.destroy(new PreviewUrlError("address is not allowed"));
        }
      });
    });
    req.on("close", () => {
      clearTimeout(timer);
    });
    req.end();
  });
}

function redirectTarget(current: URL, location: string | undefined): string {
  if (!location) {
    throw new PreviewUrlError("redirect missing location");
  }
  return new URL(location, current).toString();
}

export async function safeFetch(
  rawUrl: string,
  kind: SafeFetchKind,
  deps: SafeFetchDeps = {},
): Promise<SafeFetchResult> {
  const timeoutMs = deps.timeoutMs ?? PREVIEW_TIMEOUT_MS;
  const maxBytes =
    deps.maxBytes ??
    (kind === "html" ? PREVIEW_HTML_MAX_BYTES : PREVIEW_IMAGE_MAX_BYTES);
  const maxRedirects = deps.maxRedirects ?? PREVIEW_MAX_REDIRECTS;
  const lookup = deps.lookup;
  const request = deps.request ?? requestPinned;
  const accept =
    kind === "html"
      ? "text/html,application/xhtml+xml;q=0.9"
      : "image/jpeg,image/png,image/gif,image/webp,image/avif,image/*;q=0.8";

  const deadline = Date.now() + timeoutMs;
  let current = rawUrl;
  let hops = 0;

  while (hops <= maxRedirects) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new PreviewUrlError("timeout");
    }
    const { url, address } = await assertSafePreviewUrl(current, lookup);
    const response = await request(url, address, remaining, accept);
    const status = response.status;

    if (status >= 300 && status < 400) {
      response.stream.resume();
      hops += 1;
      if (hops > maxRedirects) {
        throw new PreviewUrlError("too many redirects");
      }
      current = redirectTarget(url, header(response.headers, "location"));
      continue;
    }

    if (status < 200 || status >= 300) {
      response.stream.resume();
      throw new PreviewUrlError("unexpected status");
    }

    const contentType = contentTypeOf(response.headers["content-type"]);
    if (kind === "html" && !isAllowedHtmlType(contentType)) {
      response.stream.resume();
      throw new PreviewUrlError("content type is not html");
    }
    if (kind === "image" && !isAllowedImageType(contentType)) {
      response.stream.resume();
      throw new PreviewUrlError("content type is not an allowed image");
    }

    const body = await readLimitedStream(response.stream, maxBytes);
    return {
      url: url.toString(),
      status,
      contentType,
      body,
    };
  }

  throw new PreviewUrlError("too many redirects");
}

export async function fetchHtmlPreview(
  url: string,
  deps?: SafeFetchDeps,
): Promise<SafeFetchResult> {
  return safeFetch(url, "html", deps);
}

export async function fetchPreviewImage(
  url: string,
  deps?: SafeFetchDeps,
): Promise<SafeFetchResult> {
  return safeFetch(url, "image", deps);
}
