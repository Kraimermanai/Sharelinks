export function isMockMode(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.NEXT_PUBLIC_SHARELINKS_MOCK === "1"
  );
}
