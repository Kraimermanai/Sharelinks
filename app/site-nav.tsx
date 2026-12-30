import Link from "next/link";

export function SiteNav() {
  return (
    <nav className="flex flex-wrap gap-3 text-sm">
      <Link href="/" className="underline-offset-2 hover:underline">
        Publikt flöde
      </Link>
      <Link href="/groups" className="underline-offset-2 hover:underline">
        Grupper
      </Link>
    </nav>
  );
}
