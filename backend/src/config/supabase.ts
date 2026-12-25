
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { fetchWithTimeout } from "../utils/fetch-timeout.js";

dotenv.config({ quiet: true });

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !supabaseSecretKey) {
  throw new Error("Missing Supabase environment variables");
}

// Server-side administrative client.
// Never expose this client or its key to the frontend.
export const supabase = createClient(
  supabaseUrl,
  supabaseSecretKey,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    },
    global: { fetch: (input, init) => fetchWithTimeout(input, init, 15_000) }
  }
);
