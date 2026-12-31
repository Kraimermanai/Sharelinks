"use client";

import { CREATE_LINK_LABEL } from "@/lib/nav";

export function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className ?? "h-6 w-6"}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function CreateLinkButton({
  onClick,
  size = "md",
}: {
  onClick: () => void;
  size?: "md" | "lg";
}) {
  const sizeClass =
    size === "lg"
      ? "h-14 w-14 min-h-11 min-w-11 -mt-5 rounded-full shadow-[var(--shadow)]"
      : "h-11 w-11 min-h-11 min-w-11 rounded-full";

  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-strong)] ${sizeClass}`}
      aria-label={CREATE_LINK_LABEL}
      title={CREATE_LINK_LABEL}
      onClick={onClick}
    >
      <PlusIcon className={size === "lg" ? "h-7 w-7" : "h-6 w-6"} />
    </button>
  );
}
