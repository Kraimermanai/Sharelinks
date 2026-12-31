import { ProfileAvatar } from "./profile-avatar";
import { displayInitials } from "@/lib/nav";

export function NavAvatar({
  displayName,
  avatar,
  size = "sm",
}: {
  displayName: string | null | undefined;
  avatar?: string | null;
  size?: "sm" | "md";
}) {
  if (avatar) {
    return <ProfileAvatar avatar={avatar} size={size === "md" ? "md" : "sm"} />;
  }

  const sizeClass = size === "md" ? "h-11 w-11 text-sm" : "h-8 w-8 text-xs";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-semibold text-[var(--fg)] ${sizeClass}`}
    >
      {displayInitials(displayName)}
    </span>
  );
}
