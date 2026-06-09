import { getSupabase } from "./client";
import { getSpaceId, getUserId, resyncSpace } from "./cloud";

function genCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous chars
  let s = "";
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export async function createPairingCode(): Promise<{ code: string; expiresAt: string }> {
  const supabase = getSupabase();
  const spaceId = getSpaceId();
  if (!supabase || !spaceId) throw new Error("Cloud-sync is niet actief");
  const code = genCode();
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  const { error } = await supabase.from("orbit_pairing_codes").insert({ code, space_id: spaceId, expires_at: expiresAt, created_by: getUserId() });
  if (error) throw error;
  return { code, expiresAt };
}

export async function redeemPairingCode(code: string): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Cloud-sync is niet actief");
  const { data, error } = await supabase.rpc("orbit_redeem_pairing_code", { code: code.trim().toUpperCase() });
  if (error) throw error;
  if (!data) throw new Error("Ongeldige of verlopen code");
  await resyncSpace(String(data));
}
