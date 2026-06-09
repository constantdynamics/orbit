import { store } from "@/store/instance";

export function isCloudConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

// Boots cloud sync when configured. No-op (local-only) otherwise.
// Full per-row Supabase sync (anon auth, pairing, e-mail, realtime) is wired here.
export async function initCloudSync(): Promise<void> {
  if (!isCloudConfigured()) {
    store.setSyncStatus("local");
    return;
  }
  try {
    const mod = await import("./cloud");
    await mod.startCloudSync();
  } catch {
    store.setSyncStatus("offline");
  }
}
