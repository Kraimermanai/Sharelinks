export function seenToggleLabel(seen: boolean): string {
  return seen ? "Markera som osedd" : "Markera som sedd";
}

export function showCommentReport(canWrite: boolean): boolean {
  return canWrite;
}
