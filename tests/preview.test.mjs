import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseOpenGraph, sanitizePreviewText } from "../lib/og-parse.ts";
import {
  canReadPreviewLink,
  needsAuthForPreviewImage,
  previewImageCacheControl,
} from "../lib/preview-access.ts";
import { PREVIEW_FRESH_MS } from "../lib/preview-limits.ts";
import { isPreviewFresh, loadOrFetchPreview } from "../lib/preview-refresh.ts";
import { readLimitedStream, safeFetch } from "../lib/safe-fetch.ts";
import {
  PreviewUrlError,
  assertSafePreviewUrl,
  isBlockedIp,
  parsePreviewUrl,
} from "../lib/ssrf.ts";
import {
  parseYouTubeId,
  youtubeEmbedUrl,
  youtubeThumbnailUrl,
} from "../lib/youtube.ts";

function publicLookup(hostname) {
  if (hostname === "example.com" || hostname === "cdn.example.com") {
    return Promise.resolve([{ address: "1.1.1.1", family: 4 }]);
  }
  if (hostname === "rebind.example") {
    return Promise.resolve([{ address: "127.0.0.1", family: 4 }]);
  }
  return Promise.reject(new Error("unexpected host"));
}

describe("preview URL validation and SSRF guard", () => {
  test("allows public http and https on ports 80 and 443", () => {
    assert.equal(parsePreviewUrl("https://example.com/a").hostname, "example.com");
    assert.equal(parsePreviewUrl("http://example.com:80/a").protocol, "http:");
    assert.equal(parsePreviewUrl("https://example.com:443/a").protocol, "https:");
  });

  test("rejects non-http schemes, credentials, and odd ports", () => {
    assert.throws(() => parsePreviewUrl("file:///etc/passwd"), PreviewUrlError);
    assert.throws(() => parsePreviewUrl("ftp://example.com/"), PreviewUrlError);
    assert.throws(() => parsePreviewUrl("javascript:alert(1)"), PreviewUrlError);
    assert.throws(
      () => parsePreviewUrl("https://user:pass@example.com/"),
      PreviewUrlError,
    );
    assert.throws(
      () => parsePreviewUrl("https://example.com:8443/"),
      PreviewUrlError,
    );
    assert.throws(
      () => parsePreviewUrl("http://example.com:8080/"),
      PreviewUrlError,
    );
  });

  test("blocks private, loopback, metadata, and special IPv4 addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "192.168.1.9",
      "172.16.0.4",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
    ]) {
      assert.equal(isBlockedIp(ip), true, ip);
    }
    assert.equal(isBlockedIp("1.1.1.1"), false);
  });

  test("blocks IPv6 loopback, ULA, link-local, and IPv4-mapped addresses", () => {
    for (const ip of [
      "::1",
      "::",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:10.0.0.1",
    ]) {
      assert.equal(isBlockedIp(ip), true, ip);
    }
  });

  test("blocks NAT64, 6to4, and Teredo addresses that embed private IPv4", () => {
    for (const ip of [
      "64:ff9b::7f00:1",
      "64:ff9b::a9fe:a9fe",
      "64:ff9b:1:7f00:0:100::",
      "2002:7f00:1::",
      "2002:a9fe:a9fe::",
      "2002:0a00:0001::",
      "2001::1",
      "2001:0:4136:e378:8000:63bf:3fff:fdd2",
    ]) {
      assert.equal(isBlockedIp(ip), true, ip);
    }
    assert.equal(isBlockedIp("64:ff9b::808:808"), false);
    assert.equal(isBlockedIp("2002:808:808::"), false);
  });

  test("rejects decimal and octal loopback forms after URL parsing", async () => {
    await assert.rejects(
      () => assertSafePreviewUrl("http://2130706433/"),
      PreviewUrlError,
    );
    await assert.rejects(
      () => assertSafePreviewUrl("http://0177.0.0.1/"),
      PreviewUrlError,
    );
    await assert.rejects(
      () => assertSafePreviewUrl("http://127.0.0.1/"),
      PreviewUrlError,
    );
    await assert.rejects(
      () => assertSafePreviewUrl("http://169.254.169.254/latest/meta-data"),
      PreviewUrlError,
    );
  });

  test("rejects a hostname that resolves to a private address", async () => {
    await assert.rejects(
      () => assertSafePreviewUrl("https://rebind.example/", publicLookup),
      PreviewUrlError,
    );
    const ok = await assertSafePreviewUrl("https://example.com/story", publicLookup);
    assert.equal(ok.address.address, "1.1.1.1");
  });
});

describe("safe fetch limits and redirects", () => {
  test("aborts when a mocked response exceeds the size cap", async () => {
    async function* chunks() {
      yield Buffer.alloc(40);
      yield Buffer.alloc(40);
    }
    await assert.rejects(
      () => readLimitedStream(chunks(), 50),
      /too large/,
    );
  });

  test("fails when a mocked request exceeds the timeout", async () => {
    await assert.rejects(
      () =>
        safeFetch("https://example.com/", "html", {
          lookup: publicLookup,
          timeoutMs: 30,
          request: (_url, _address, timeoutMs) =>
            new Promise((_, reject) => {
              setTimeout(() => reject(new PreviewUrlError("timeout")), timeoutMs);
            }),
        }),
      /timeout/,
    );
  });

  test("rejects a redirect to a private IP", async () => {
    await assert.rejects(
      () =>
        safeFetch("https://example.com/start", "html", {
          lookup: publicLookup,
          request: async () => ({
            status: 302,
            headers: { location: "http://127.0.0.1/secret" },
            stream: { resume() {}, async *[Symbol.asyncIterator]() {} },
          }),
        }),
      PreviewUrlError,
    );
  });

  test("rejects a redirect whose host resolves privately", async () => {
    await assert.rejects(
      () =>
        safeFetch("https://example.com/start", "html", {
          lookup: publicLookup,
          request: async () => ({
            status: 302,
            headers: { location: "https://rebind.example/next" },
            stream: { resume() {}, async *[Symbol.asyncIterator]() {} },
          }),
        }),
      PreviewUrlError,
    );
  });

  test("requires text/html and rejects SVG images", async () => {
    await assert.rejects(
      () =>
        safeFetch("https://example.com/", "html", {
          lookup: publicLookup,
          request: async () => ({
            status: 200,
            headers: { "content-type": "application/json" },
            stream: {
              resume() {},
              async *[Symbol.asyncIterator]() {
                yield Buffer.from("{}");
              },
            },
          }),
        }),
      /html/,
    );
    await assert.rejects(
      () =>
        safeFetch("https://example.com/icon.svg", "image", {
          lookup: publicLookup,
          request: async () => ({
            status: 200,
            headers: { "content-type": "image/svg+xml" },
            stream: {
              resume() {},
              async *[Symbol.asyncIterator]() {
                yield Buffer.from("<svg></svg>");
              },
            },
          }),
        }),
      /image/,
    );
  });
});

describe("Open Graph parsing", () => {
  test("reads og tags and falls back to title and meta description", () => {
    const html = `
      <html>
        <head>
          <title>Fallback title</title>
          <meta name="description" content="Fallback description">
          <meta property="og:title" content="OG title">
          <meta property="og:description" content="OG description">
          <meta property="og:image" content="/cover.png">
          <meta property="og:site_name" content="Example">
        </head>
      </html>
    `;
    const preview = parseOpenGraph(html, "https://example.com/story");
    assert.equal(preview.title, "OG title");
    assert.equal(preview.description, "OG description");
    assert.equal(preview.imageUrl, "https://example.com/cover.png");
    assert.equal(preview.siteName, "Example");

    const fallback = parseOpenGraph(
      `<title>Only title</title><meta name="description" content="Only desc">`,
      "https://example.com/",
    );
    assert.equal(fallback.title, "Only title");
    assert.equal(fallback.description, "Only desc");
  });

  test("strips markup, ignores javascript images, and truncates long fields", () => {
    const long = "x".repeat(400);
    const html = `
      <meta property="og:title" content="<script>alert(1)</script>${long}">
      <meta property="og:description" content="<img src=x onerror=alert(1)>Hej">
      <meta property="og:image" content="javascript:alert(1)">
      <meta property="og:site_name" content="<b>Site</b>">
    `;
    const preview = parseOpenGraph(html, "https://example.com/");
    assert.equal(preview.title?.includes("<"), false);
    assert.equal(preview.title?.includes("script"), false);
    assert.equal(preview.title?.startsWith("alert(1)"), true);
    assert.equal(preview.title?.length, 200);
    assert.equal(preview.description, "Hej");
    assert.equal(preview.imageUrl, null);
    assert.equal(preview.siteName, "Site");
    assert.equal(sanitizePreviewText("<b>Hej</b>", 10), "Hej");
  });
});

describe("YouTube parsing", () => {
  test("accepts watch, share, shorts, and mobile URLs with an 11-character id", () => {
    assert.equal(
      parseYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
      "dQw4w9WgXcQ",
    );
    assert.equal(parseYouTubeId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.equal(
      parseYouTubeId("https://youtube.com/shorts/dQw4w9WgXcQ"),
      "dQw4w9WgXcQ",
    );
    assert.equal(
      parseYouTubeId("https://m.youtube.com/watch?v=dQw4w9WgXcQ"),
      "dQw4w9WgXcQ",
    );
    assert.equal(
      youtubeThumbnailUrl("dQw4w9WgXcQ"),
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    );
    assert.equal(
      youtubeEmbedUrl("dQw4w9WgXcQ"),
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1",
    );
  });

  test("rejects invalid ids and unrelated hosts", () => {
    assert.equal(parseYouTubeId("https://www.youtube.com/watch?v=short"), null);
    assert.equal(parseYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQextra"), null);
    assert.equal(parseYouTubeId("https://example.com/watch?v=dQw4w9WgXcQ"), null);
    assert.equal(parseYouTubeId("https://youtu.be/not valid id"), null);
    assert.equal(youtubeThumbnailUrl("bad"), null);
    assert.equal(youtubeEmbedUrl("bad"), null);
  });
});

describe("preview freshness", () => {
  test("treats a timestamp within 24 hours as fresh", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    assert.equal(PREVIEW_FRESH_MS, 24 * 60 * 60 * 1000);
    assert.equal(isPreviewFresh("2026-12-30T11:00:00Z", now), true);
    assert.equal(isPreviewFresh("2026-12-29T11:00:00Z", now), false);
    assert.equal(isPreviewFresh(null, now), false);
  });

  test("a fresh timestamp makes no fetch", async () => {
    let fetches = 0;
    const stored = {
      title: "Cached title",
      description: "Cached description",
      imageUrl: "https://cdn.example.com/a.png",
      siteName: "Example",
      fetchedAt: new Date().toISOString(),
    };
    const result = await loadOrFetchPreview({
      stored,
      fetchPreview: async () => {
        fetches += 1;
        return { ...stored, title: "Fetched title" };
      },
    });
    assert.equal(fetches, 0);
    assert.equal(result.fetched, false);
    assert.equal(result.preview.title, "Cached title");
  });

  test("a stale timestamp still fetches", async () => {
    let fetches = 0;
    const stored = {
      title: "Old title",
      description: null,
      imageUrl: null,
      siteName: null,
      fetchedAt: "2020-01-01T00:00:00Z",
    };
    const result = await loadOrFetchPreview({
      stored,
      fetchPreview: async () => {
        fetches += 1;
        return { ...stored, title: "New title", fetchedAt: new Date().toISOString() };
      },
    });
    assert.equal(fetches, 1);
    assert.equal(result.fetched, true);
    assert.equal(result.preview.title, "New title");
  });
});

describe("preview image access", () => {
  const publicLink = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    owner: "owner",
    url: "https://example.com/",
    group_id: null,
    hidden_at: null,
    preview_image_url: "https://cdn.example.com/a.png",
  };
  const groupLink = { ...publicLink, group_id: "group-1" };

  test("lets anyone read a public preview row and hides group rows from non-members", () => {
    assert.equal(
      canReadPreviewLink(publicLink, { isMember: false, isAdmin: false }),
      true,
    );
    assert.equal(
      canReadPreviewLink(groupLink, { isMember: false, isAdmin: false }),
      false,
    );
    assert.equal(
      canReadPreviewLink(groupLink, { isMember: true, isAdmin: false }),
      true,
    );
    assert.equal(needsAuthForPreviewImage(groupLink), true);
    assert.equal(needsAuthForPreviewImage(publicLink), false);
    assert.match(previewImageCacheControl(null), /^public/);
    assert.match(previewImageCacheControl("group-1"), /^private/);
  });
});
