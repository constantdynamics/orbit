// Collision-safe id factory. Replaces the per-module counters in the old data/*.
let counter = 0;

export function makeId(prefix: string): string {
  counter = (counter + 1) % 1_000_000;
  const time = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 1296).toString(36);
  return `${prefix}-${time}-${counter.toString(36)}${rand}`;
}

// UUID v4 (for cloud rows). Uses crypto when available, falls back to Math.random.
export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
