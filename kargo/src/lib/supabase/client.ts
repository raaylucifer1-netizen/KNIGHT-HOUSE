import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    "https://hryfpadvwlvqxalfueoz.supabase.co";
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "sb_publishable_BRTHHwx4ktUWcPe_HJ4cLg_uL5IPQqy";
  return createBrowserClient(url, anonKey);
}
