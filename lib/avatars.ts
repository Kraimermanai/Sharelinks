export const AVATAR_IDS = [
  "fox",
  "owl",
  "cat",
  "bear",
  "rabbit",
  "panda",
] as const;

export type AvatarId = (typeof AVATAR_IDS)[number];

export const DEFAULT_AVATAR: AvatarId = "fox";

export const AVATAR_LABELS: Record<AvatarId, string> = {
  fox: "Räv",
  owl: "Uggla",
  cat: "Katt",
  bear: "Björn",
  rabbit: "Kanin",
  panda: "Panda",
};

export function isAvatarId(value: string | null | undefined): value is AvatarId {
  return AVATAR_IDS.includes(value as AvatarId);
}

export function normalizeAvatar(value: string | null | undefined): AvatarId {
  return isAvatarId(value) ? value : DEFAULT_AVATAR;
}
