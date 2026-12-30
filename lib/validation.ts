export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 2000;
export const URL_MIN = 10;
export const URL_MAX = 2048;
export const TAG_MAX = 32;
export const TAGS_PER_LINK_MAX = 10;
export const SEARCH_MAX = 200;
export const REPORT_REASON_MAX = 500;
export const COMMENT_MAX = 2000;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 32;
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 40;
export const DISPLAY_NAME_LEGACY_MAX = 50;
export const BIO_MAX = 280;
export const GROUP_NAME_MAX = 80;
export const GROUPS_PER_SHARE_MAX = 10;

const USERNAME_FORMAT = /^[A-Za-z0-9_]+$/;
const ALLOWED_AVATARS = new Set([
  "fox",
  "owl",
  "cat",
  "bear",
  "rabbit",
  "panda",
]);

const TAG_FORMAT = /^[a-z0-9åäö]+(?:-[a-z0-9åäö]+)*$/;

export type LinkFormInput = {
  url: string;
  title: string;
  description: string;
  tags: string;
};

export type LinkFormValues = {
  url: string;
  title: string;
  description: string;
  tags: string[];
};

export type FieldErrors = Partial<Record<keyof LinkFormInput, string>>;

export function parseTagInput(raw: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of raw.split(",")) {
    const name = part.trim().toLowerCase();
    if (!name || seen.has(name)) {
      continue;
    }
    seen.add(name);
    tags.push(name);
  }
  return tags;
}

export function validateLinkForm(input: LinkFormInput): {
  values: LinkFormValues | null;
  errors: FieldErrors;
} {
  const errors: FieldErrors = {};
  const url = input.url.trim();
  const title = input.title.trim();
  const description = input.description;
  const tags = parseTagInput(input.tags);

  if (!url) {
    errors.url = "Ange en URL.";
  } else if (url.length < URL_MIN || url.length > URL_MAX) {
    errors.url = `URL:en måste vara ${URL_MIN}–${URL_MAX} tecken.`;
  } else if (!/^https?:\/\//i.test(url) || /\s/.test(url)) {
    errors.url = "URL:en måste börja med http:// eller https://.";
  } else {
    try {
      const parsed = new URL(url);
      if (
        (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
        !parsed.hostname
      ) {
        errors.url = "URL:en är ogiltig.";
      }
    } catch {
      errors.url = "URL:en är ogiltig.";
    }
  }

  if (!title) {
    errors.title = "Ange en titel.";
  } else if (title.length > TITLE_MAX) {
    errors.title = `Titeln får vara högst ${TITLE_MAX} tecken.`;
  }

  if (description.length > DESCRIPTION_MAX) {
    errors.description = `Beskrivningen får vara högst ${DESCRIPTION_MAX} tecken.`;
  }

  if (tags.length > TAGS_PER_LINK_MAX) {
    errors.tags = `En länk kan ha högst ${TAGS_PER_LINK_MAX} taggar.`;
  } else {
    for (const tag of tags) {
      if (tag.length > TAG_MAX) {
        errors.tags = `Varje tagg får vara högst ${TAG_MAX} tecken.`;
        break;
      }
      if (!TAG_FORMAT.test(tag)) {
        errors.tags =
          "Taggar får bara innehålla a–z, 0–9, å, ä, ö och bindestreck.";
        break;
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return { values: null, errors };
  }

  return {
    values: { url, title, description, tags },
    errors: {},
  };
}

export function validateSearch(raw: string): string | null {
  if (raw.trim().length > SEARCH_MAX) {
    return `Sökningen får vara högst ${SEARCH_MAX} tecken.`;
  }
  return null;
}

export function validateReportReason(raw: string): string | null {
  const reason = raw.trim();
  if (!reason) {
    return "Ange en anledning.";
  }
  if (reason.length > REPORT_REASON_MAX) {
    return `Anledningen får vara högst ${REPORT_REASON_MAX} tecken.`;
  }
  return null;
}

export function validateGroupName(raw: string): string | null {
  const name = raw.trim();
  if (!name) {
    return "Ange ett gruppnamn.";
  }
  if (name.length > GROUP_NAME_MAX) {
    return `Gruppnamnet får vara högst ${GROUP_NAME_MAX} tecken.`;
  }
  return null;
}

export function validateMemberUsername(raw: string): string | null {
  const username = raw.trim();
  if (!username) {
    return "Ange ett användarnamn.";
  }
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    return `Användarnamnet måste vara ${USERNAME_MIN}–${USERNAME_MAX} tecken.`;
  }
  if (!USERNAME_FORMAT.test(username)) {
    return "Användarnamnet får bara innehålla a–z, A–Z, 0–9 och understreck.";
  }
  return null;
}

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/;

export function validateDisplayName(raw: string): string | null {
  const name = raw.trim();
  if (!name) {
    return "Ange ett visningsnamn.";
  }
  if (CONTROL_CHARS.test(name)) {
    return "Visningsnamnet får inte innehålla kontrolltecken.";
  }
  if (name.length < DISPLAY_NAME_MIN || name.length > DISPLAY_NAME_MAX) {
    return `Visningsnamnet måste vara ${DISPLAY_NAME_MIN}–${DISPLAY_NAME_MAX} tecken.`;
  }
  return null;
}

export function validatePostTags(topic: string, formats: string[]): string | null {
  if (!topic) {
    return "Välj ett ämne.";
  }
  if (formats.length > 2) {
    return "Välj högst två format.";
  }
  return null;
}

export function validateCommentBody(raw: string): string | null {
  const body = raw.trim();
  if (!body) {
    return "Skriv en kommentar.";
  }
  if (body.length > COMMENT_MAX) {
    return `Kommentaren får vara högst ${COMMENT_MAX} tecken.`;
  }
  return null;
}

export type ProfileFormInput = {
  username: string;
  display_name: string;
  bio: string;
  avatar: string;
};

export type ProfileFormValues = {
  username: string;
  display_name: string;
  bio: string;
  avatar: string;
};

export type ProfileFieldErrors = Partial<Record<keyof ProfileFormInput, string>>;

export function validateProfileForm(input: ProfileFormInput): {
  values: ProfileFormValues | null;
  errors: ProfileFieldErrors;
} {
  const errors: ProfileFieldErrors = {};
  const username = input.username.trim();
  const display_name = input.display_name.trim();
  const bio = input.bio.trim();
  const avatar = input.avatar.trim();

  if (!username) {
    errors.username = "Ange ett användarnamn.";
  } else if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    errors.username = `Användarnamnet måste vara ${USERNAME_MIN}–${USERNAME_MAX} tecken.`;
  } else if (!USERNAME_FORMAT.test(username)) {
    errors.username =
      "Användarnamnet får bara innehålla a–z, A–Z, 0–9 och understreck.";
  }

  const displayNameError = validateDisplayName(display_name);
  if (displayNameError) {
    errors.display_name = displayNameError;
  }

  if (bio.length > BIO_MAX) {
    errors.bio = `Bion får vara högst ${BIO_MAX} tecken.`;
  }

  if (!ALLOWED_AVATARS.has(avatar)) {
    errors.avatar = "Välj en avatar från listan.";
  }

  if (Object.keys(errors).length > 0) {
    return { values: null, errors };
  }

  return {
    values: { username, display_name, bio, avatar },
    errors: {},
  };
}
