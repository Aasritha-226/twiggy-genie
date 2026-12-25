
import { createClient } from "@supabase/supabase-js";
import { supabase } from "../config/supabase.js";
import { fetchWithTimeout } from "../utils/fetch-timeout.js";

export function createAuthClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    throw new Error("Missing Supabase authentication configuration");
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false
    },
    global: { fetch: (input, init) => fetchWithTimeout(input, init, 15_000) }
  });
}

export async function verifyAccessToken(token: string) {
  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    return null;
  }

  return data.user;
}
