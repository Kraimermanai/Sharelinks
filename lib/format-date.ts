export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("sv-SE", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatRelativeTime(
  value: string,
  now: number = Date.now(),
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const diffMs = now - date.getTime();
  const future = diffMs < 0;
  const absSec = Math.round(Math.abs(diffMs) / 1000);
  if (absSec < 45) {
    return future ? "om en stund" : "nyss";
  }
  const minutes = Math.round(absSec / 60);
  if (minutes < 60) {
    const label = minutes === 1 ? "1 minut" : `${minutes} minuter`;
    return future ? `om ${label}` : `${label} sedan`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    const label = hours === 1 ? "1 timme" : `${hours} timmar`;
    return future ? `om ${label}` : `${label} sedan`;
  }
  const days = Math.round(hours / 24);
  if (days === 1) {
    return future ? "i morgon" : "i går";
  }
  if (days < 7) {
    const label = `${days} dagar`;
    return future ? `om ${label}` : `${label} sedan`;
  }
  return formatDate(value);
}
