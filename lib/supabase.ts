import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | null | undefined;

export function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return null;
  }

  return createClient(url, anonKey);
}

export function getBrowserSupabaseClient(): SupabaseClient | null {
  if (typeof window === "undefined") {
    return getSupabaseClient();
  }
  if (browserClient !== undefined) {
    return browserClient;
  }
  browserClient = getSupabaseClient();
  return browserClient;
}
