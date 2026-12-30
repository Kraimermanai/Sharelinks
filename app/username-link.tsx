import Link from "next/link";
import { profilePath } from "@/lib/profile-path";

export function UsernameLink({
  username,
  displayName,
  className,
}: {
  username: string | null | undefined;
  displayName?: string | null;
  className?: string;
}) {
  const handle = username?.trim() ?? "";
  const label = (displayName?.trim() || handle).trim();
  if (!handle || handle === "okänd" || handle === "okänd användare") {
    return <span className={className}>{label || "okänd"}</span>;
  }

  return (
    <Link
      href={profilePath(handle)}
      className={className ?? "font-medium text-[var(--accent)] underline-offset-2 hover:underline"}
    >
      {label}
    </Link>
  );
}
