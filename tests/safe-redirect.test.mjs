import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { safeInternalPath } from "../lib/safe-redirect.ts";

describe("auth callback redirects", () => {
  test("allows same-origin relative paths", () => {
    assert.equal(safeInternalPath("/"), "/");
    assert.equal(safeInternalPath("/links"), "/links");
    assert.equal(safeInternalPath("/auth/callback?ok=1"), "/auth/callback?ok=1");
  });

  test("falls back when next is missing", () => {
    assert.equal(safeInternalPath(null), "/");
    assert.equal(safeInternalPath(undefined), "/");
    assert.equal(safeInternalPath(""), "/");
  });

  test("rejects absolute and protocol-relative URLs", () => {
    assert.equal(safeInternalPath("https://evil.example/phish"), "/");
    assert.equal(safeInternalPath("http://evil.example"), "/");
    assert.equal(safeInternalPath("//evil.example"), "/");
    assert.equal(safeInternalPath("/\\evil.example"), "/");
    assert.equal(safeInternalPath("\\evil.example"), "/");
  });

  test("rejects encoded open redirects", () => {
    assert.equal(safeInternalPath("/%2f%2fevil.example"), "/");
    assert.equal(safeInternalPath("%2f%2fevil.example"), "/");
    assert.equal(safeInternalPath("/%5cevil.example"), "/");
  });
});
