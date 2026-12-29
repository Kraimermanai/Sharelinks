import {
  AVATAR_LABELS,
  normalizeAvatar,
  type AvatarId,
} from "@/lib/avatars";

const AVATAR_STYLE: Record<
  AvatarId,
  { background: string; mark: string }
> = {
  fox: { background: "#c2410c", mark: "Rä" },
  owl: { background: "#3f3f46", mark: "Ug" },
  cat: { background: "#a16207", mark: "Ka" },
  bear: { background: "#7c2d12", mark: "Bj" },
  rabbit: { background: "#0f766e", mark: "Kn" },
  panda: { background: "#1e3a8a", mark: "Pa" },
};

export function ProfileAvatar({
  avatar,
  size = "md",
}: {
  avatar: string | null | undefined;
  size?: "sm" | "md" | "lg";
}) {
  const id = normalizeAvatar(avatar);
  const style = AVATAR_STYLE[id];
  const sizeClass =
    size === "lg"
      ? "h-16 w-16 text-lg"
      : size === "sm"
        ? "h-8 w-8 text-xs"
        : "h-12 w-12 text-sm";

  return (
    <span
      aria-hidden="true"
      title={AVATAR_LABELS[id]}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-medium text-white ${sizeClass}`}
      style={{ backgroundColor: style.background }}
    >
      {style.mark}
    </span>
  );
}
