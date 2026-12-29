import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  authCallbackCode,
  authCallbackErrorMessage,
} from "../lib/auth-callback.ts";

describe("auth callback errors", () => {
  test("reads an expired magic-link error from the URL fragment", () => {
    const message = authCallbackErrorMessage(
      "",
      "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
    );
    assert.equal(
      message,
      "Den här inloggningslänken har gått ut eller redan använts. Begär en ny.",
    );
  });

  test("reads the same error from the query string", () => {
    const message = authCallbackErrorMessage(
      "?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
      "",
    );
    assert.equal(
      message,
      "Den här inloggningslänken har gått ut eller redan använts. Begär en ny.",
    );
  });

  test("returns a clear message for other callback errors", () => {
    assert.equal(
      authCallbackErrorMessage("", "#error=server_error&error_description=Nope"),
      "Nope",
    );
    assert.equal(
      authCallbackErrorMessage("", "#error=access_denied"),
      "Inloggningen misslyckades. Begär en ny magisk länk.",
    );
  });

  test("returns null when the callback has no error", () => {
    assert.equal(authCallbackErrorMessage("?code=abc", ""), null);
    assert.equal(authCallbackErrorMessage("", "#access_token=tok"), null);
  });

  test("reads the PKCE code from the query string", () => {
    assert.equal(authCallbackCode("?code=pkce-code"), "pkce-code");
    assert.equal(authCallbackCode(""), null);
  });
});
