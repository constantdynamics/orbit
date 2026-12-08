import { describe, expect, it } from "vitest";
import { concat, randomBytes, toB64u, utf8 } from "../bytes";
import { aadFor, COLLS, isCanonicalTs, isColl, K_RE, KNOWN, MAX_BLOB, open, opaqueKey, seal } from "../codec";
import { keysFor, newMaster, type Keys } from "../keys";
import type { AnyDoc } from "@/store/store";

const task = (over: Partial<AnyDoc> = {}): AnyDoc => ({
  id: "t-42",
  createdAt: "2026-12-04T08:00:00.000Z",
  updatedAt: "2026-12-04T09:00:00.123Z",
  deletedAt: null,
  title: "Boodschappen ✓",
  notes: "",
  ...over,
});

/** Encrypt an arbitrary plaintext with the right AAD (to craft "shape" failures that pass the tag). */
async function sealRaw(keys: Keys, k: string, updatedAt: string, plaintext: string, version = "1"): Promise<string> {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(aadFor(k, updatedAt)) }, keys.enc, utf8(plaintext)));
  return `${version}.${toB64u(concat(iv, ct))}`;
}

describe("codec", () => {
  it("knows exactly the 15 synced collections", () => {
    expect([...COLLS].sort()).toEqual([
      "categories", "dayPlans", "exceptions", "goals", "lists", "moments", "notes", "prepChecks", "purchases", "rewards", "sessions", "settings", "tasks", "timer", "weeks",
    ]);
    expect(KNOWN).toBe(2);
    expect(isColl("meta")).toBe(false);
    expect(isColl("__proto__")).toBe(false);
  });

  it("isCanonicalTs accepts only real toISOString() output", () => {
    expect(isCanonicalTs("2026-12-04T09:00:00.123Z")).toBe(true);
    for (const bad of ["2026-12-04T09:00:00Z", "2026-12-04T09:00:00.123+00:00", "2026-13-45T09:00:00.000Z", "2026-02-30T00:00:00.000Z", " 2026-12-04T09:00:00.123Z", 0, null]) {
      expect(isCanonicalTs(bad), String(bad)).toBe(false);
    }
    // Year 0000 round-trips in JavaScript, but the server (Postgres has no year 0) refuses it as `invalid`.
    expect(isCanonicalTs("0000-01-01T00:00:00.000Z")).toBe(false);
    expect(isCanonicalTs("0001-01-01T00:00:00.000Z")).toBe(true);
  });

  it("opaque keys are 32 url-safe chars, per collection and id", async () => {
    const keys = await keysFor(newMaster());
    const a = await opaqueKey(keys, "tasks", "x");
    expect(a).toMatch(K_RE);
    expect(await opaqueKey(keys, "tasks", "x")).toBe(a);
    expect(await opaqueKey(keys, "moments", "x")).not.toBe(a);
    expect(await opaqueKey(keys, "tasks", "y")).not.toBe(a);
    // The NUL separator keeps ("tasks","1x") and ("tasks1","x")-style splits apart.
    expect(await opaqueKey(keys, "tasks", "s\u0000x")).not.toBe(await opaqueKey(keys, "taskss", "x"));
  });

  it("round-trips a doc with a fresh random IV every time", async () => {
    const keys = await keysFor(newMaster());
    const doc = task();
    const a = await seal(keys, "tasks", doc);
    const b = await seal(keys, "tasks", doc);
    expect(a.k).toBe(b.k);
    expect(a.blob).not.toBe(b.blob);
    expect(a.updated_at).toBe(doc.updatedAt);
    expect(a.blob).toMatch(/^1\.[A-Za-z0-9_-]+$/);
    expect(await open(keys, a)).toEqual({ ok: true, coll: "tasks", doc });
  });

  it("refuses to seal what it could not open later", async () => {
    const keys = await keysFor(newMaster());
    await expect(seal(keys, "tasks", task({ id: "" }))).rejects.toThrow(TypeError);
    await expect(seal(keys, "tasks", task({ updatedAt: "2026-12-04T09:00:00Z" }))).rejects.toThrow(TypeError);
    await expect(seal(keys, "nope" as never, task())).rejects.toThrow(TypeError);
  });

  it("tampering with k, updated_at, the version or the ciphertext fails authentication", async () => {
    const keys = await keysFor(newMaster());
    const w = await seal(keys, "tasks", task());
    const other = await opaqueKey(keys, "tasks", "t-43");
    expect(await open(keys, { ...w, k: other })).toEqual({ ok: false, why: "tag" });
    expect(await open(keys, { ...w, updated_at: "2026-12-04T09:00:00.124Z" })).toEqual({ ok: false, why: "tag" });
    // Flip one ciphertext character (keep it canonical base64url).
    const i = w.blob.length - 10;
    const flipped = w.blob.slice(0, i) + (w.blob[i] === "A" ? "B" : "A") + w.blob.slice(i + 1);
    expect(await open(keys, { ...w, blob: flipped })).toEqual({ ok: false, why: "tag" });
    // Another space's keys.
    expect(await open(await keysFor(newMaster()), w)).toEqual({ ok: false, why: "tag" });
  });

  it("reports a newer blob format instead of a decryption failure", async () => {
    const keys = await keysFor(newMaster());
    const w = await seal(keys, "tasks", task());
    expect(await open(keys, { ...w, blob: `2${w.blob.slice(1)}` })).toEqual({ ok: false, why: "newer-format" });
    expect(await open(keys, { ...w, blob: "17.anything-goes_here" })).toEqual({ ok: false, why: "newer-format" });
    // A build that reads format 2 treats "2." as its own (here: still format 1 bytes ⇒ bad-format).
    expect(await open(keys, { ...w, blob: `2${w.blob.slice(1)}` }, 2)).toEqual({ ok: false, why: "bad-format" });
  });

  it("classifies malformed blobs as bad-format", async () => {
    const keys = await keysFor(newMaster());
    const w = await seal(keys, "tasks", task());
    const body = w.blob.slice(2);
    for (const blob of ["", "1", "1.", "x.abc", "01." + body, "0." + body, "1." + body + "=", "1." + body.replace(/.$/, "+"), "1.AAAA", "1." + toB64u(randomBytes(27))]) {
      expect(await open(keys, { ...w, blob }), blob.slice(0, 12)).toEqual({ ok: false, why: "bad-format" });
    }
    // 28 bytes (IV + tag, empty ciphertext) is long enough to try, and then fails the tag.
    expect(await open(keys, { ...w, blob: "1." + toB64u(randomBytes(28)) })).toEqual({ ok: false, why: "tag" });
  });

  it("checks the decrypted shape (§3) and the singletons' fixed ids", async () => {
    const keys = await keysFor(newMaster());
    const at = "2026-12-04T09:00:00.123Z";
    const k = await opaqueKey(keys, "tasks", "t-42");
    const shapes: [string, string][] = [
      ["not json", "{c:"],
      ["array", JSON.stringify([1, 2])],
      ["null", "null"],
      ["unknown collection", JSON.stringify({ c: "meta", d: task() })],
      ["d not an object", JSON.stringify({ c: "tasks", d: "x" })],
      ["d an array", JSON.stringify({ c: "tasks", d: [] })],
      ["missing id", JSON.stringify({ c: "tasks", d: { ...task(), id: undefined } })],
      ["empty id", JSON.stringify({ c: "tasks", d: task({ id: "" }) })],
      ["numeric id", JSON.stringify({ c: "tasks", d: task({ id: 7 as unknown as string }) })],
      ["updatedAt mismatch", JSON.stringify({ c: "tasks", d: task({ updatedAt: "2026-12-04T09:00:00.124Z" }) })],
      ["settings with another id", JSON.stringify({ c: "settings", d: task({ id: "x" }) })],
      ["timer with another id", JSON.stringify({ c: "timer", d: task({ id: "settings" }) })],
    ];
    for (const [what, plain] of shapes) {
      const blob = await sealRaw(keys, k, at, plain);
      expect(await open(keys, { k, updated_at: at, blob }), what).toEqual({ ok: false, why: "shape" });
    }
    // Invalid UTF-8 inside a valid ciphertext is a shape failure too.
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(aadFor(k, at)) }, keys.enc, new Uint8Array([0xff, 0xfe])));
    expect(await open(keys, { k, updated_at: at, blob: `1.${toB64u(concat(iv, ct))}` })).toEqual({ ok: false, why: "shape" });
    // The well-formed singleton passes.
    const s = await sealRaw(keys, k, at, JSON.stringify({ c: "settings", d: task({ id: "settings" }) }));
    expect((await open(keys, { k, updated_at: at, blob: s })).ok).toBe(true);
  });

  it("reports a collection this build does not know (a newer Orbit, Tep) instead of a shape error", async () => {
    const keys = await keysFor(newMaster());
    const at = "2026-12-04T09:00:00.123Z";
    const k = await opaqueKey(keys, "tasks", "t-42");
    const unknown = await sealRaw(keys, k, at, JSON.stringify({ c: "habits", d: { id: "h1", updatedAt: at, name: "Lopen" } }));
    expect(await open(keys, { k, updated_at: at, blob: unknown })).toEqual({ ok: false, why: "unknown-coll" });
    for (const plain of [JSON.stringify({ c: "Habits", d: {} }), JSON.stringify({ c: "habits", d: "x" }), JSON.stringify({ c: "habit-log", d: {} }), JSON.stringify({ c: "meta", d: {} })]) {
      expect(await open(keys, { k, updated_at: at, blob: await sealRaw(keys, k, at, plain) }), plain).toEqual({ ok: false, why: "shape" });
    }
    // The new 2.2 collections open normally.
    const note = await sealRaw(keys, k, at, JSON.stringify({ c: "notes", d: { id: "n1", createdAt: at, updatedAt: at, deletedAt: null, text: "Hoi", source: "tep", taskId: null } }));
    expect(await open(keys, { k, updated_at: at, blob: note })).toMatchObject({ ok: true, coll: "notes" });
  });

  it("never throws, whatever the server sends", async () => {
    const keys = await keysFor(newMaster());
    const junk: unknown[] = [null, undefined, 0, "1.abc", [], {}, { k: 1, updated_at: 2, blob: 3 }, { k: "x", updated_at: "y" }, { k: "x", updated_at: "y", blob: "1." + "A".repeat(200_000) }];
    for (const w of junk) {
      const r = await open(keys, w);
      expect(r.ok).toBe(false);
    }
  });

  it("a 49 KB note still fits; a ~70 KB note does not (MAX_BLOB = 65 536 chars)", async () => {
    const keys = await keysFor(newMaster());
    const fits = await seal(keys, "tasks", task({ notes: "x".repeat(48_000) }));
    expect(fits.blob.length).toBeLessThanOrEqual(MAX_BLOB);
    const big = await seal(keys, "tasks", task({ notes: "x".repeat(70_000) }));
    expect(big.blob.length).toBeGreaterThan(MAX_BLOB);
  });
});
