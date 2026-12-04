// Export / import of all data as one JSON file. Import merges: every incoming
// document is written as a fresh edit (so it also syncs to other devices).
import { migrateV1 } from "@/domain/migrate-v1";
import { normalizeSettings, SCHEMA_VERSION } from "@/domain/seed";
import type { Collections, Settings } from "@/domain/types";
import { store } from "./instance";
import { normalizeDb } from "./persist";

const DOC_COLLS = ["tasks", "lists", "categories", "moments", "exceptions", "prepChecks", "dayPlans", "sessions"] as const;

export function exportBackup(db: Collections): string {
  return JSON.stringify({ app: "orbit", schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(), db }, null, 1);
}

export function importBackup(text: string): { ok: true; count: number } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Dit is geen geldig Orbit-bestand." };
  }
  if (!raw || typeof raw !== "object") return { ok: false, error: "Dit is geen geldig Orbit-bestand." };
  const obj = raw as { app?: string; db?: unknown; state?: unknown };
  let incoming: Collections | null = null;
  if (obj.app === "orbit" && obj.db) incoming = normalizeDb(obj.db as Partial<Collections>);
  else {
    // A v1 export (or v1 state blob).
    const v1 = migrateV1(obj.state ?? obj);
    if (v1) incoming = v1.collections;
  }
  if (!incoming) return { ok: false, error: "Dit bestand bevat geen Orbit-gegevens." };
  let count = 0;
  store.transact(
    (tx) => {
      for (const coll of DOC_COLLS) {
        for (const doc of Object.values(incoming![coll] as Record<string, { id: string }>)) {
          if (!doc?.id) continue;
          tx.put(coll, doc as never);
          count++;
        }
      }
      tx.setSettings(normalizeSettings(incoming!.meta.settings as Partial<Settings>));
    },
    { undo: "Gegevens geïmporteerd" },
  );
  return { ok: true, count };
}
