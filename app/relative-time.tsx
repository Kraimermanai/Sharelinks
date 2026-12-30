import { formatRelativeTime } from "@/lib/format-date";

export function RelativeTime({ value }: { value: string }) {
  return (
    <time dateTime={value} suppressHydrationWarning>
      {formatRelativeTime(value)}
    </time>
  );
}
