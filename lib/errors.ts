function messageOf(error: unknown): string {
  if (!error) {
    return "";
  }
  if (typeof error === "string") {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === "string" ? message : "";
  }
  return "";
}

export function swedishError(error: unknown, fallback: string): string {
  const message = messageOf(error);
  const lower = message.toLowerCase();

  if (!message) {
    return fallback;
  }
  if (lower.includes("not authenticated") || lower.includes("jwt")) {
    return "Logga in för att fortsätta.";
  }
  if (lower.includes("supabase is not configured")) {
    return "Supabase är inte konfigurerat.";
  }
  if (lower.includes("title is required") || lower.includes("links_title_len")) {
    return "Titeln måste vara 1–200 tecken.";
  }
  if (lower.includes("links_description_len")) {
    return "Beskrivningen får vara högst 2000 tecken.";
  }
  if (
    lower.includes("url must start with http") ||
    lower.includes("url is required") ||
    lower.includes("url is invalid") ||
    lower.includes("url host") ||
    lower.includes("links_url")
  ) {
    return "URL:en måste vara en giltig http- eller https-adress.";
  }
  if (lower.includes("tag name is required") || lower.includes("tags_name")) {
    return "Taggar får bara innehålla a–z, 0–9, å, ä, ö och bindestreck.";
  }
  if (lower.includes("at most 10 tags")) {
    return "En länk kan ha högst 10 taggar.";
  }
  if (lower.includes("reason is required") || lower.includes("reports_reason_len")) {
    return "Anledningen måste vara 1–500 tecken.";
  }
  if (
    lower.includes("link already reported") ||
    lower.includes("reports_one_per_user_per_link")
  ) {
    return "Du har redan rapporterat den här länken.";
  }
  if (lower.includes("rate limit exceeded for links")) {
    return "Du har nått gränsen för att publicera länkar. Försök igen senare.";
  }
  if (lower.includes("rate limit exceeded for tags")) {
    return "Du har nått gränsen för att skapa nya taggar. Försök igen senare.";
  }
  if (lower.includes("rate limit exceeded for reports")) {
    return "Du har nått gränsen för att rapportera länkar. Försök igen senare.";
  }
  if (lower.includes("rate limit exceeded for comments")) {
    return "Du har nått gränsen för att kommentera. Försök igen senare.";
  }
  if (
    lower.includes("comment is required") ||
    lower.includes("comments_body_len")
  ) {
    return "Kommentaren måste vara 1–2000 tecken.";
  }
  if (lower.includes("comment not found or not owned")) {
    return "Du kan bara ta bort dina egna kommentarer.";
  }
  if (lower.includes("link not found or not owned")) {
    return "Du kan bara ta bort dina egna länkar.";
  }
  if (lower.includes("link not found")) {
    return "Länken finns inte längre.";
  }
  if (lower.includes("search must be at most")) {
    return "Sökningen får vara högst 200 tecken.";
  }
  if (lower.includes("vote value must be")) {
    return "Rösten kunde inte sparas.";
  }

  return fallback;
}
