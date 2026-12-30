import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isAvatarId, normalizeAvatar } from "../lib/avatars.ts";
import { swedishError } from "../lib/errors.ts";
import {
  applyListPage,
  emptyFeedState,
  isCurrentFeedRequest,
  shouldApplyTagFilter,
} from "../lib/feed.ts";
import { profilePath } from "../lib/profile-path.ts";
import {
  faviconDomain,
  faviconFallbackLetter,
  faviconSrc,
  safeExternalUrl,
} from "../lib/safe-url.ts";
import { formatRelativeTime } from "../lib/format-date.ts";
import { isMockMode } from "../lib/mock-mode.ts";
import {
  readStoredTheme,
  resolveTheme,
  themeToggleLabel,
  writeStoredTheme,
} from "../lib/theme.ts";
import { seenToggleLabel, showCommentReport } from "../lib/ui-copy.ts";
import {
  parseTagInput,
  validateCommentBody,
  validateDisplayName,
  validateGroupName,
  validateLinkForm,
  validateMemberUsername,
  validatePostTags,
  validateProfileForm,
  validateReportReason,
  validateSearch,
} from "../lib/validation.ts";
import { visiblePredefinedTags } from "../lib/tags.ts";
import {
  applyVoteToScore,
  nextVoteValue,
  scoreAfterVoteSave,
  voteClickUpdate,
} from "../lib/vote.ts";

function listed(id, total, score = 0) {
  return {
    id,
    owner: "owner",
    url: "https://example.com/",
    title: id,
    description: "",
    score,
    created_at: "2026-12-29T00:00:00Z",
    tags: [],
    total_count: total,
  };
}

describe("feed pagination", () => {
  test("keeps the previous total when offset is past the last result", () => {
    const previous = {
      items: [listed("a", 2), listed("b", 2)],
      total: 2,
      reachedEnd: false,
    };
    const next = applyListPage(previous, {
      items: [],
      total: 0,
      limit: 20,
      offset: 2,
    });
    assert.equal(next.total, 2);
    assert.equal(next.items.length, 2);
    assert.equal(next.reachedEnd, true);
  });

  test("treats an empty first page as a real empty result", () => {
    const next = applyListPage(emptyFeedState(), {
      items: [],
      total: 0,
      limit: 20,
      offset: 0,
    });
    assert.equal(next.total, 0);
    assert.equal(next.items.length, 0);
    assert.equal(next.reachedEnd, true);
  });

  test("appends a later page and stops when every row is loaded", () => {
    const first = applyListPage(emptyFeedState(), {
      items: [listed("a", 3), listed("b", 3)],
      total: 3,
      limit: 2,
      offset: 0,
    });
    assert.equal(first.reachedEnd, false);
    const second = applyListPage(first, {
      items: [listed("c", 3)],
      total: 3,
      limit: 2,
      offset: 2,
    });
    assert.deepEqual(
      second.items.map((item) => item.id),
      ["a", "b", "c"],
    );
    assert.equal(second.total, 3);
    assert.equal(second.reachedEnd, true);
  });

  test("does not reload when the already active tag is clicked", () => {
    assert.equal(shouldApplyTagFilter("nyheter", "nyheter"), false);
    assert.equal(shouldApplyTagFilter("nyheter", "sverige"), true);
    assert.equal(shouldApplyTagFilter("", ""), false);
  });

  test("ignores a stale feed or extras response", () => {
    assert.equal(isCurrentFeedRequest(3, 3), true);
    assert.equal(isCurrentFeedRequest(3, 4), false);
  });
});

describe("link form validation", () => {
  test("accepts a valid link and normalizes tags", () => {
    const result = validateLinkForm({
      url: " https://example.com/artikel ",
      title: "  En titel  ",
      description: "Text",
      tags: "Nyheter, åland, nyheter",
    });
    assert.equal(result.errors.url, undefined);
    assert.deepEqual(result.values, {
      url: "https://example.com/artikel",
      title: "En titel",
      description: "Text",
      tags: ["nyheter", "åland"],
    });
  });

  test("returns field errors for empty, unsafe, and invalid values", () => {
    const result = validateLinkForm({
      url: "javascript:alert(1)",
      title: "   ",
      description: "x".repeat(2001),
      tags: "inte giltig, ok_tag",
    });
    assert.equal(result.values, null);
    assert.match(result.errors.url ?? "", /http/);
    assert.match(result.errors.title ?? "", /titel/i);
    assert.match(result.errors.description ?? "", /2000/);
    assert.match(result.errors.tags ?? "", /Taggar/);
  });

  test("rejects more than ten tags", () => {
    const tags = Array.from({ length: 11 }, (_, index) => `t${index}`).join(",");
    const result = validateLinkForm({
      url: "https://example.com/",
      title: "Titel",
      description: "",
      tags,
    });
    assert.match(result.errors.tags ?? "", /10/);
  });

  test("parses comma-separated tags and drops blanks", () => {
    assert.deepEqual(parseTagInput(" a, ,B, a "), ["a", "b"]);
  });

  test("validates search length and report reasons", () => {
    assert.equal(validateSearch("ok"), null);
    assert.match(validateSearch("x".repeat(201)) ?? "", /200/);
    assert.match(validateReportReason("   ") ?? "", /anledning/i);
    assert.equal(validateReportReason("spam"), null);
  });

  test("validates comment length and empty bodies", () => {
    assert.match(validateCommentBody("   ") ?? "", /kommentar/i);
    assert.equal(validateCommentBody("Hej"), null);
    assert.match(validateCommentBody("x".repeat(2001)) ?? "", /2000/);
  });
});

describe("voting helpers", () => {
  test("changes, keeps, and undoes a vote", () => {
    assert.equal(nextVoteValue(0, 1), 1);
    assert.equal(nextVoteValue(1, 1), 0);
    assert.equal(nextVoteValue(1, -1), -1);
    assert.equal(nextVoteValue(-1, -1), 0);
  });

  test("updates the visible score from the previous and next vote", () => {
    assert.equal(applyVoteToScore(0, 0, 1), 1);
    assert.equal(applyVoteToScore(1, 1, 0), 0);
    assert.equal(applyVoteToScore(1, 1, -1), -1);
  });

  test("keeps the optimistic score when a saved vote cannot be refreshed", () => {
    assert.equal(scoreAfterVoteSave(1, 4), 4);
    assert.equal(scoreAfterVoteSave(1, null), 1);
  });

  test("updates the visible score when a vote button is clicked", () => {
    assert.deepEqual(voteClickUpdate(0, 0, 1), { ownVote: 1, score: 1 });
    assert.deepEqual(voteClickUpdate(1, 1, 1), { ownVote: 0, score: 0 });
    assert.deepEqual(voteClickUpdate(1, 1, -1), { ownVote: -1, score: -1 });
    assert.deepEqual(voteClickUpdate(-1, -1, -1), { ownVote: 0, score: 0 });
  });
});

describe("safe external URLs", () => {
  test("allows http and https and rejects other schemes", () => {
    assert.equal(
      safeExternalUrl("https://example.com/a"),
      "https://example.com/a",
    );
    assert.equal(safeExternalUrl("javascript:alert(1)"), null);
    assert.equal(safeExternalUrl("https://example.com/\nattack"), null);
  });
});

describe("Swedish backend errors", () => {
  test("maps known backend messages", () => {
    assert.equal(
      swedishError({ message: "not authenticated" }, "fallback"),
      "Logga in för att fortsätta.",
    );
    assert.equal(
      swedishError({ message: "title is required" }, "fallback"),
      "Titeln måste vara 1–200 tecken.",
    );
    assert.equal(swedishError({ message: "something else" }, "fallback"), "fallback");
  });

  test("maps rate-limit and duplicate-report errors", () => {
    assert.equal(
      swedishError({ message: "rate limit exceeded for links" }, "fallback"),
      "Du har nått gränsen för att publicera länkar. Försök igen senare.",
    );
    assert.equal(
      swedishError({ message: "rate limit exceeded for tags" }, "fallback"),
      "Du har nått gränsen för att skapa nya taggar. Försök igen senare.",
    );
    assert.equal(
      swedishError({ message: "rate limit exceeded for reports" }, "fallback"),
      "Du har nått gränsen för att rapportera länkar. Försök igen senare.",
    );
    assert.equal(
      swedishError({ message: "rate limit exceeded for comments" }, "fallback"),
      "Du har nått gränsen för att kommentera. Försök igen senare.",
    );
    assert.equal(
      swedishError({ message: "comment is required" }, "fallback"),
      "Kommentaren måste vara 1–2000 tecken.",
    );
    assert.equal(
      swedishError({ message: "link already reported" }, "fallback"),
      "Du har redan rapporterat den här länken.",
    );
    assert.equal(
      swedishError(
        {
          message:
            'duplicate key value violates unique constraint "reports_one_per_user_per_link"',
        },
        "fallback",
      ),
      "Du har redan rapporterat den här länken.",
    );
  });

  test("maps taken username and profile limit errors", () => {
    assert.equal(
      swedishError(
        {
          message:
            'duplicate key value violates unique constraint "profiles_username_lower_key"',
        },
        "fallback",
      ),
      "Användarnamnet är upptaget.",
    );
    assert.equal(
      swedishError({ message: "profiles_bio_len" }, "fallback"),
      "Bion får vara högst 280 tecken.",
    );
    assert.equal(
      swedishError({ message: "profiles_avatar_allowed" }, "fallback"),
      "Välj en avatar från listan.",
    );
  });

  test("maps group membership errors", () => {
    assert.equal(
      swedishError({ message: "group not found" }, "fallback"),
      "Gruppen finns inte eller så är du inte medlem.",
    );
    assert.equal(
      swedishError({ message: "user already in group" }, "fallback"),
      "Användaren är redan medlem i gruppen.",
    );
    assert.equal(
      swedishError({ message: "group owner cannot be removed" }, "fallback"),
      "Gruppägaren kan inte tas bort.",
    );
    assert.equal(
      swedishError({ message: "group owner cannot leave" }, "fallback"),
      "Som ägare kan du inte lämna gruppen. Ta bort gruppen i stället.",
    );
    assert.equal(
      swedishError({ message: "invite is invalid or expired" }, "fallback"),
      "Inbjudan är ogiltig eller har gått ut.",
    );
    assert.equal(
      swedishError(
        { message: "rate limit exceeded for group invites" },
        "fallback",
      ),
      "Du har nått gränsen för att använda inbjudningar. Försök igen senare.",
    );
  });
});

describe("profile helpers", () => {
  test("accepts a valid profile and trims fields", () => {
    const result = validateProfileForm({
      username: "  Alice_1  ",
      display_name: "  Alice  ",
      bio: "  Hej  ",
      avatar: "owl",
    });
    assert.deepEqual(result.values, {
      username: "Alice_1",
      display_name: "Alice",
      bio: "Hej",
      avatar: "owl",
    });
  });

  test("returns Swedish field errors for invalid profile values", () => {
    const result = validateProfileForm({
      username: "no spaces",
      display_name: "n".repeat(51),
      bio: "b".repeat(281),
      avatar: "upload.png",
    });
    assert.equal(result.values, null);
    assert.match(result.errors.username ?? "", /användarnamn/i);
    assert.match(result.errors.display_name ?? "", /40/);
    assert.match(result.errors.bio ?? "", /280/);
    assert.match(result.errors.avatar ?? "", /avatar/i);
  });

  test("validates group names and member usernames", () => {
    assert.equal(validateGroupName("  Hemligt  "), null);
    assert.match(validateGroupName("   ") ?? "", /gruppnamn/i);
    assert.match(validateGroupName("x".repeat(81)) ?? "", /80/);
    assert.equal(validateMemberUsername("Alice_1"), null);
    assert.match(validateMemberUsername("no spaces") ?? "", /användarnamn/i);
  });

  test("builds a profile path and normalizes unknown avatars", () => {
    assert.equal(profilePath("Alice_1"), "/u/Alice_1");
    assert.equal(isAvatarId("panda"), true);
    assert.equal(isAvatarId("upload.png"), false);
    assert.equal(normalizeAvatar("nope"), "fox");
  });

  test("requires a trimmed display name of 2-40 characters", () => {
    assert.equal(validateDisplayName("  Ada  "), null);
    assert.match(validateDisplayName(" ") ?? "", /visningsnamn/i);
    assert.match(validateDisplayName("A") ?? "", /2/);
    assert.match(validateDisplayName("n".repeat(41)) ?? "", /40/);
    assert.match(validateDisplayName("Ada\nLovelace") ?? "", /kontrolltecken/);
  });

  test("requires one topic and at most two formats", () => {
    assert.equal(validatePostTags("nyheter", ["artikel"]), null);
    assert.match(validatePostTags("", []) ?? "", /ämne/i);
    assert.match(validatePostTags("nyheter", ["artikel", "verktyg", "diskussion"]) ?? "", /två/);
  });

  test("hides legacy free-text tags from the visible tag list", () => {
    assert.deepEqual(
      visiblePredefinedTags(["nyheter", "sverige", "artikel"]).map((tag) => tag.slug),
      ["nyheter", "artikel"],
    );
  });
});

describe("design B helpers", () => {
  test("derives a favicon URL only from a safe http(s) domain", () => {
    assert.equal(faviconDomain("https://Example.COM/artikel"), "example.com");
    assert.equal(
      faviconSrc("https://sv.wikipedia.org/wiki/Tillgänglighet"),
      "https://sv.wikipedia.org/favicon.ico",
    );
    assert.equal(faviconSrc("javascript:alert(1)"), null);
    assert.equal(faviconSrc("https://user:pass@example.com/"), null);
    assert.equal(faviconFallbackLetter("https://github.com/"), "G");
    assert.equal(faviconFallbackLetter("not-a-url"), "?");
  });

  test("formats relative time in Swedish", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    assert.equal(formatRelativeTime("2026-12-30T11:59:40Z", now), "nyss");
    assert.equal(formatRelativeTime("2026-12-30T11:00:00Z", now), "1 timme sedan");
    assert.equal(formatRelativeTime("2026-12-29T12:00:00Z", now), "i går");
    assert.equal(formatRelativeTime("2026-12-27T12:00:00Z", now), "3 dagar sedan");
  });

  test("describes the seen click and gates comment reports", () => {
    assert.equal(seenToggleLabel(false), "Markera som sedd");
    assert.equal(seenToggleLabel(true), "Markera som osedd");
    assert.equal(showCommentReport(true), true);
    assert.equal(showCommentReport(false), false);
  });

  test("defaults to dark theme and labels the toggle in Swedish", () => {
    assert.equal(resolveTheme(null), "dark");
    assert.equal(resolveTheme("light"), "light");
    assert.equal(themeToggleLabel("dark"), "Byt till ljust läge");
    assert.equal(themeToggleLabel("light"), "Byt till mörkt läge");
  });

  test("falls back to the dark theme when localStorage throws", () => {
    const original = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem() {
          throw new Error("blocked");
        },
        setItem() {
          throw new Error("blocked");
        },
      },
    });
    try {
      assert.equal(readStoredTheme(), "dark");
      writeStoredTheme("light");
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: original,
      });
    }
  });

  test("keeps relative time stable when now is passed in", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    assert.equal(formatRelativeTime("2026-12-30T11:59:40Z", now), "nyss");
    assert.equal(
      formatRelativeTime("2026-12-30T11:59:40Z", now),
      formatRelativeTime("2026-12-30T11:59:40Z", now),
    );
  });

  test("keeps mock mode off unless the dev flag is set", () => {
    assert.equal(isMockMode(), false);
  });
});
