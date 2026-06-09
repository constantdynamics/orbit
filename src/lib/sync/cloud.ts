import { store } from "@/store/instance";

// Placeholder for full Supabase cloud sync (wired in the cloud build wave):
// anonymous auth → resolve space → loadAll reconcile → per-row commit diff → realtime.
export async function startCloudSync(): Promise<void> {
  store.setSyncStatus("local");
}
