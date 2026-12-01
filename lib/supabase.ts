// Supabase client (cloud library, WAV-27). The publishable key is safe to ship
// in the bundle. Unlike the Expo app there is NO sign-in yet — the anon key has
// full access to the one shared personal library (RLS policies are permissive).
// Adding auth later means porting use-auth.tsx and tightening the policies.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// Cloud sync is optional: without the env vars the studio runs guest/in-memory,
// exactly like the pre-cloud build.
export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, { auth: { persistSession: false } })
    : null;
