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
  if (
    lower.includes("profiles_username_lower_key") ||
    lower.includes("profiles_username_key") ||
    (lower.includes("duplicate key") && lower.includes("username"))
  ) {
    return "Användarnamnet är upptaget.";
  }
  if (
    lower.includes("profiles_username_len") ||
    lower.includes("profiles_username_format")
  ) {
    return "Användarnamnet måste vara 3–32 tecken och får bara innehålla a–z, A–Z, 0–9 och understreck.";
  }
  if (lower.includes("profiles_display_name_len")) {
    return "Visningsnamnet får vara högst 50 tecken.";
  }
  if (lower.includes("display name is required")) {
    return "Ange ett visningsnamn.";
  }
  if (lower.includes("display name must be 2-40")) {
    return "Visningsnamnet måste vara 2–40 tecken.";
  }
  if (lower.includes("display name is invalid")) {
    return "Visningsnamnet får inte innehålla kontrolltecken.";
  }
  if (lower.includes("topic is required") || lower.includes("topic is invalid")) {
    return "Välj ett ämne.";
  }
  if (lower.includes("format is invalid") || lower.includes("at most 2 formats")) {
    return "Välj högst två giltiga format.";
  }
  if (lower.includes("comment already reported")) {
    return "Du har redan rapporterat den här kommentaren.";
  }
  if (lower.includes("comment not found")) {
    return "Kommentaren finns inte längre.";
  }
  if (lower.includes("admin required")) {
    return "Du har inte behörighet till den här sidan.";
  }
  if (lower.includes("is_admin cannot be changed")) {
    return "Administratörsrollen kan inte ändras här.";
  }
  if (lower.includes("profiles_bio_len")) {
    return "Bion får vara högst 280 tecken.";
  }
  if (lower.includes("profiles_avatar_allowed")) {
    return "Välj en avatar från listan.";
  }
  if (lower.includes("profile not found or not owned")) {
    return "Du kan bara ändra din egen profil.";
  }
  if (
    lower.includes("group name is required") ||
    lower.includes("groups_name_len")
  ) {
    return "Gruppnamnet måste vara 1–80 tecken.";
  }
  if (lower.includes("group not found or not owned")) {
    return "Du kan bara ändra grupper som du äger.";
  }
  if (lower.includes("group not found")) {
    return "Gruppen finns inte eller så är du inte medlem.";
  }
  if (lower.includes("group owner cannot be removed")) {
    return "Gruppägaren kan inte tas bort.";
  }
  if (lower.includes("group owner cannot leave")) {
    return "Som ägare kan du inte lämna gruppen. Ta bort gruppen i stället.";
  }
  if (lower.includes("invite is invalid or expired")) {
    return "Inbjudan är ogiltig eller har gått ut.";
  }
  if (lower.includes("rate limit exceeded for group invites")) {
    return "Du har nått gränsen för att använda inbjudningar. Försök igen senare.";
  }
  if (lower.includes("invite expiry must be")) {
    return "Välj 1, 7 eller 30 dagar.";
  }
  if (lower.includes("invite not found or not owned")) {
    return "Du kan bara ändra inbjudningar för grupper som du äger.";
  }
  if (lower.includes("user already in group")) {
    return "Användaren är redan medlem i gruppen.";
  }
  if (lower.includes("user is not a group member")) {
    return "Användaren är inte medlem i gruppen.";
  }
  if (lower.includes("user not found") || lower.includes("username is required")) {
    return "Ingen användare med det namnet hittades.";
  }
  if (lower.includes("at least one group is required")) {
    return "Välj minst en grupp.";
  }
  if (lower.includes("at most 10 groups")) {
    return "En länk kan delas till högst 10 grupper.";
  }
  if (lower.includes("group_id cannot be changed")) {
    return "En länks grupp kan inte ändras.";
  }

  return fallback;
}
