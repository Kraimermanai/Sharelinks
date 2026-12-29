import Link from "next/link";
import { profilePath } from "@/lib/profile-path";

export function UsernameLink({
  username,
  className,
}: {
  username: string | null | undefined;
  className?: string;
}) {
  const name = username?.trim() ?? "";
  if (!name || name === "okänd" || name === "okänd användare") {
    return <span className={className}>{name || "okänd"}</span>;
  }

  return (
    <Link
      href={profilePath(name)}
      className={className ?? "underline-offset-2 hover:underline"}
    >
      {name}
    </Link>
  );
}
