import { getSupabase } from "./client";

// Attach an e-mail to the (anonymous) account so it can be recovered on any device.
export async function linkEmail(email: string): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Cloud-sync is niet actief");
  const { error } = await supabase.auth.updateUser({ email: email.trim() });
  if (error) throw error;
}

// Send a magic link to sign in on a fresh device (no pairing code needed).
export async function signInWithEmail(email: string): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Cloud-sync is niet actief");
  const emailRedirectTo = typeof window !== "undefined" ? window.location.href : undefined;
  const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo } });
  if (error) throw error;
}

export async function signOutCloud(): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;
  await supabase.auth.signOut();
  if (typeof window !== "undefined") window.location.reload();
}
