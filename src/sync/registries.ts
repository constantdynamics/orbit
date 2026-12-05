// Local-only sync registries (PROTOCOL §5.4), persisted in one localStorage key:
//   skips     k → {rev, why, at}   server rows this device could not open
//   unsynced  outbox key → item    pushes the server rejected as `invalid`
//   tooLarge  outbox key → item    docs whose blob exceeds 65 536 chars (kept in the outbox)
// The record is bound to a space; another space starts empty.
import type { CollName } from "@/domain/types";
import { KEYS } from "@/store/persist";
import type { OpenWhy } from "./codec";
import type { KV } from "./creds";

export type Skip = { rev: number; why: OpenWhy; /** updated_at of the unreadable row */ at: string; /** repair already attempted */ tried?: boolean };
export type ItemRef = { coll: CollName; id: string; title: string };
export type RegistrySummary = { skipped: number; newerFormat: boolean; tooLarge: ItemRef[]; unsynced: number };

type Data = { v: 1; space: string | null; skips: Record<string, Skip>; unsynced: Record<string, ItemRef>; tooLarge: Record<string, ItemRef> };

const empty = (space: string | null): Data => ({ v: 1, space, skips: {}, unsynced: {}, tooLarge: {} });
const REPAIRABLE: ReadonlySet<OpenWhy> = new Set<OpenWhy>(["tag", "bad-format", "shape"]);

export class Registries {
  private data: Data;
  private dirty = false;
  private memo: RegistrySummary | null = null;

  constructor(
    private readonly storage: KV,
    private readonly key: string = KEYS.syncRegistry,
  ) {
    this.data = empty(null);
  }

  /** Load the persisted record for `space` (another space's record is discarded). */
  load(space: string): this {
    let d: Data | null = null;
    try {
      const raw = this.storage.getItem(this.key);
      const p = raw ? (JSON.parse(raw) as Partial<Data>) : null;
      if (p && p.v === 1 && p.space === space && p.skips && p.unsynced && p.tooLarge) d = p as Data;
    } catch {
      /* corrupt registry: start empty */
    }
    this.data = d ?? empty(space);
    this.memo = null;
    this.dirty = !d;
    return this;
  }

  /** Start empty for `space`, optionally keeping the too-large list (rotate: same docs, new space). */
  reset(space: string | null, keep: { tooLarge?: boolean } = {}): void {
    const tooLarge = keep.tooLarge ? this.data.tooLarge : {};
    this.data = { ...empty(space), tooLarge };
    this.memo = null;
    this.dirty = true;
  }

  /** Forget everything (leave). */
  clear(): void {
    this.data = empty(null);
    this.memo = null;
    this.dirty = false;
    try {
      this.storage.removeItem(this.key);
    } catch {
      /* ignore */
    }
  }

  save(): void {
    if (!this.dirty) return;
    try {
      this.storage.setItem(this.key, JSON.stringify(this.data));
      this.dirty = false;
    } catch {
      /* quota: keep it in memory */
    }
  }

  private touch() {
    this.dirty = true;
    this.memo = null;
  }

  // ---- skips ---------------------------------------------------------------
  skip(k: string, s: Skip): void {
    const cur = this.data.skips[k];
    if (cur && cur.rev === s.rev && cur.why === s.why && cur.at === s.at) return;
    this.data.skips[k] = { rev: s.rev, why: s.why, at: s.at };
    this.touch();
  }

  unskip(k: string): void {
    if (!(k in this.data.skips)) return;
    delete this.data.skips[k];
    this.touch();
  }

  clearSkips(): void {
    if (!Object.keys(this.data.skips).length) return;
    this.data.skips = {};
    this.touch();
  }

  skips(): Readonly<Record<string, Skip>> {
    return this.data.skips;
  }

  /** Skips the P2 repair may act on: tag | bad-format | shape, not tried yet. Never newer-format. */
  repairable(): [string, Skip][] {
    return Object.entries(this.data.skips).filter(([, s]) => REPAIRABLE.has(s.why) && !s.tried);
  }

  markTried(k: string): void {
    const s = this.data.skips[k];
    if (!s || s.tried) return;
    this.data.skips[k] = { ...s, tried: true };
    this.touch();
  }

  // ---- unsynced / tooLarge -------------------------------------------------
  setUnsynced(key: string, ref: ItemRef): void {
    this.data.unsynced[key] = ref;
    this.touch();
  }

  clearUnsynced(key: string): void {
    if (!(key in this.data.unsynced)) return;
    delete this.data.unsynced[key];
    this.touch();
  }

  setTooLarge(key: string, ref: ItemRef): void {
    const cur = this.data.tooLarge[key];
    if (cur && cur.title === ref.title) return;
    this.data.tooLarge[key] = ref;
    this.touch();
  }

  clearTooLarge(key: string): void {
    if (!(key in this.data.tooLarge)) return;
    delete this.data.tooLarge[key];
    this.touch();
  }

  isTooLarge(key: string): boolean {
    return key in this.data.tooLarge;
  }

  /** Counts for the status line; the same object until something changes. */
  summary(): RegistrySummary {
    if (!this.memo) {
      const skips = Object.values(this.data.skips);
      this.memo = {
        skipped: skips.filter((s) => s.why !== "newer-format").length,
        newerFormat: skips.some((s) => s.why === "newer-format"),
        tooLarge: Object.values(this.data.tooLarge),
        unsynced: Object.keys(this.data.unsynced).length,
      };
    }
    return this.memo;
  }
}
