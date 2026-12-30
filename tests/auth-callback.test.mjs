import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  authCallbackCode,
  authCallbackErrorMessage,
  googleSignInErrorMessage,
  magicLinkErrorMessage,
  safeAuthNextPath,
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

  test("returns a Swedish message for other callback errors", () => {
    assert.equal(
      authCallbackErrorMessage("", "#error=server_error&error_description=Nope"),
      "Inloggningen misslyckades. Försök igen.",
    );
    assert.equal(
      authCallbackErrorMessage("", "#error=server_error"),
      "Inloggningen misslyckades. Försök igen.",
    );
  });

  test("reports a cancelled Google login without calling it an expired magic link", () => {
    assert.equal(
      authCallbackErrorMessage(
        "?error=access_denied&error_description=The+user+cancelled+the+login",
        "",
      ),
      "Inloggningen med Google avbröts.",
    );
    assert.equal(
      authCallbackErrorMessage("", "#error=access_denied"),
      "Inloggningen med Google avbröts.",
    );
    assert.equal(
      authCallbackErrorMessage(
        "?error=access_denied&error_code=access_denied",
        "",
      ),
      "Inloggningen med Google avbröts.",
    );
  });

  test("keeps an expired magic link distinct from a cancelled OAuth login", () => {
    assert.equal(
      authCallbackErrorMessage(
        "?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
        "",
      ),
      "Den här inloggningslänken har gått ut eller redan använts. Begär en ny.",
    );
  });

  test("returns a Swedish message when Google sign-in fails on the callback", () => {
    assert.equal(
      authCallbackErrorMessage(
        "?error=server_error&error_description=Unable+to+exchange+external+code+with+Google",
        "",
      ),
      "Kunde inte logga in med Google. Försök igen.",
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

describe("Google sign-in errors", () => {
  test("maps a cancelled Google login to Swedish", () => {
    assert.equal(
      googleSignInErrorMessage({ message: "User cancelled the login" }),
      "Inloggningen med Google avbröts.",
    );
  });

  test("maps other Google sign-in failures to Swedish", () => {
    assert.equal(
      googleSignInErrorMessage({ message: "Unsupported provider: provider is not enabled" }),
      "Kunde inte logga in med Google. Försök igen.",
    );
  });
});

describe("magic-link errors", () => {
  test("maps network failures to Swedish", () => {
    assert.equal(
      magicLinkErrorMessage(new TypeError("Failed to fetch")),
      "Kunde inte nå servern. Kontrollera nätverket och försök igen.",
    );
    assert.equal(
      magicLinkErrorMessage({ message: "NetworkError when attempting to fetch resource." }),
      "Kunde inte nå servern. Kontrollera nätverket och försök igen.",
    );
  });

  test("maps rate limits to Swedish and never returns the raw English text", () => {
    assert.equal(
      magicLinkErrorMessage({
        message: "Email rate limit exceeded",
        status: 429,
      }),
      "För många inloggningsförsök. Vänta en stund och försök igen.",
    );
    assert.equal(
      magicLinkErrorMessage({ message: "over_email_send_rate_limit" }),
      "För många inloggningsförsök. Vänta en stund och försök igen.",
    );
    assert.equal(
      magicLinkErrorMessage({ message: "Unable to send email" }),
      "Kunde inte skicka inloggningslänken. Försök igen.",
    );
  });
});

describe("auth return path", () => {
  test("allows only invite paths after login", () => {
    assert.equal(safeAuthNextPath("/invite/abc_DEF-123"), "/invite/abc_DEF-123");
    assert.equal(safeAuthNextPath("/"), null);
    assert.equal(safeAuthNextPath("https://evil.example/invite/x"), null);
    assert.equal(safeAuthNextPath("/invite/../groups"), null);
    assert.equal(safeAuthNextPath("/invite/foo/bar"), null);
  });
});
