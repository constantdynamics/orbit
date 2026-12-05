// In-memory Storage for tests (no jsdom), plus a hub that simulates several
// windows of one origin: they share one map, and every write dispatches a
// `storage` event to the OTHER windows only (browser semantics).

export class MemoryStorage implements Storage {
  constructor(
    private readonly map: Map<string, string> = new Map(),
    private readonly onWrite?: (key: string | null, oldValue: string | null, newValue: string | null) => void,
  ) {}

  [name: string]: unknown;

  get length(): number {
    return this.map.size;
  }

  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    const old = this.getItem(key);
    this.map.set(key, String(value));
    this.onWrite?.(key, old, String(value));
  }

  removeItem(key: string): void {
    if (!this.map.has(key)) return;
    const old = this.getItem(key);
    this.map.delete(key);
    this.onWrite?.(key, old, null);
  }

  clear(): void {
    this.map.clear();
    this.onWrite?.(null, null, null);
  }
}

export type FakeWindow = {
  storage: MemoryStorage;
  /** Event target receiving `storage` events (pass it to the engine as env.window). */
  window: EventTarget;
};

/** Several "windows" over one shared localStorage. */
export function createStorageHub() {
  const map = new Map<string, string>();
  const windows: FakeWindow[] = [];
  return {
    map,
    window(): FakeWindow {
      const target = new EventTarget();
      const self: FakeWindow = {
        window: target,
        storage: new MemoryStorage(map, (key, oldValue, newValue) => {
          for (const w of windows) {
            if (w === self) continue;
            const ev = Object.assign(new Event("storage"), { key, oldValue, newValue, storageArea: w.storage });
            w.window.dispatchEvent(ev);
          }
        }),
      };
      windows.push(self);
      return self;
    },
  };
}
