import { supabase } from "@/integrations/supabase/client";

/** Returns true only when a signed-in, unexpired session exists (refreshing if needed), so DCF calls are never sent signed out. */
export async function hasActiveSession(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return false;
  if ((session.expires_at ?? 0) * 1000 > Date.now() + 30_000) return true;
  const { data: refreshed, error } = await supabase.auth.refreshSession();
  return !error && Boolean(refreshed.session);
}
