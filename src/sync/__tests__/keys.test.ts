// Keys (§2) and the doc-layer known-answer test (§3, §9). The expected values in
// src/sync/kat.ts were computed independently with Node WebCrypto + Buffer
// base64url (work/S1/tools/kat.mjs); the last test recomputes them here the
// same independent way, so a wrong pin cannot pass silently.
import { describe, expect, it } from "vitest";
import { fromB64u } from "../bytes";
import { aadFor, open, opaqueKey, seal } from "../codec";
import { KAT_AUTH, KAT_DOCS, KAT_IV, KAT_MASTER } from "../kat";
import { canonicalSpace, cryptoAvailable, deriveSession, forgetKeys, isMaster, keysFor, newMaster, READER } from "../keys";
import { PAIR_CHECK_NAMES } from "../pairing/kat";
import { runSelfTest } from "../selftest";
import type { CollName } from "@/domain/types";
import type { AnyDoc } from "@/store/store";

describe("master secret and space id", () => {
  it("newMaster draws 32 fresh random bytes as 43 base64url chars", () => {
    const a = newMaster();
    const b = newMaster();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(fromB64u(a, 32)).toHaveLength(32);
    expect(a).not.toBe(b);
    expect(isMaster(a)).toBe(true);
  });

  it("isMaster accepts only canonical 43-char / 32-byte values", () => {
    expect(isMaster(KAT_MASTER)).toBe(true);
    expect(isMaster(KAT_MASTER.slice(0, 42))).toBe(false);
    expect(isMaster(`${KAT_MASTER}A`)).toBe(false);
    expect(isMaster(`${KAT_MASTER.slice(0, 42)}h`)).toBe(false); // non-zero trailing bits
    expect(isMaster("x".repeat(43).replace(/x/, "+"))).toBe(false);
    expect(isMaster(null)).toBe(false);
    expect(isMaster(42)).toBe(false);
  });

  it("canonicalSpace accepts only lowercase 8-4-4-4-12", () => {
    const ok = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";
    expect(canonicalSpace(ok)).toBe(ok);
    for (const bad of [ok.toUpperCase(), `{${ok}}`, ok.replace(/-/g, ""), ` ${ok}`, `${ok}\n`, "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a1", 42, null]) {
      expect(canonicalSpace(bad), String(bad)).toBeNull();
    }
  });

  it("cryptoAvailable is true in Node 24 (WebCrypto, getRandomValues, BigInt)", () => {
    expect(cryptoAvailable()).toBe(true);
  });

  it("READER is the blob format this build reads", () => {
    expect(READER).toBe(1);
  });
});

describe("key derivation", () => {
  it("derives the pinned auth from the KAT master", async () => {
    const keys = await keysFor(KAT_MASTER);
    expect(keys.auth).toBe(KAT_AUTH);
    expect(keys.auth).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(keys.enc.algorithm.name).toBe("AES-GCM");
    expect(keys.enc.extractable).toBe(false);
    expect((keys.name.algorithm as HmacKeyAlgorithm).length).toBe(256);
    expect(keys.name.usages).toEqual(["sign"]);
  });

  it("memoises by master and re-derives after forgetKeys", async () => {
    const m = newMaster();
    const p1 = keysFor(m);
    expect(keysFor(m)).toBe(p1);
    const k1 = await p1;
    forgetKeys(m);
    const k2 = await keysFor(m);
    expect(k2).not.toBe(k1);
    expect(k2.auth).toBe(k1.auth);
  });

  it("different masters give different auth values", async () => {
    const [a, b] = await Promise.all([keysFor(newMaster()), keysFor(newMaster())]);
    expect(a.auth).not.toBe(b.auth);
  });

  it("deriveSession rejects a non-canonical space or master", async () => {
    await expect(deriveSession("NOT-A-SPACE", KAT_MASTER, 1)).rejects.toThrow(TypeError);
    await expect(deriveSession("a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", "short", 1)).rejects.toThrow(TypeError);
    const s = await deriveSession("a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", KAT_MASTER, 7);
    expect(s).toMatchObject({ epoch: 7, space: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", master: KAT_MASTER, auth: KAT_AUTH });
    expect(Object.isFrozen(s)).toBe(true);
  });
});

describe("doc-layer known-answer test (§3)", () => {
  it("pins the KAT inputs: M = 0x00..0x1f, IV = 0x00..0x0b", () => {
    expect(fromB64u(KAT_MASTER, 32)).toEqual(Uint8Array.from({ length: 32 }, (_, i) => i));
    expect(fromB64u(KAT_IV, 12)).toEqual(Uint8Array.from({ length: 12 }, (_, i) => i));
  });

  for (const v of KAT_DOCS) {
    it(`${v.coll}/${v.doc.id}: k, AAD and blob match the pinned values`, async () => {
      const keys = await keysFor(KAT_MASTER);
      const k = await opaqueKey(keys, v.coll, v.doc.id);
      expect(k).toBe(v.k);
      expect(aadFor(k, v.doc.updatedAt)).toBe(v.aad);
      const wire = await seal(keys, v.coll as CollName, v.doc as unknown as AnyDoc, { iv: fromB64u(KAT_IV, 12)! });
      expect(wire).toEqual({ k: v.k, updated_at: v.doc.updatedAt, blob: v.blob });
      const opened = await open(keys, { k: v.k, updated_at: v.doc.updatedAt, blob: v.blob });
      expect(opened).toEqual({ ok: true, coll: v.coll, doc: v.doc });
    });
  }

  it("matches an independent computation with plain WebCrypto + Buffer base64url", async () => {
    const s = crypto.subtle;
    const te = new TextEncoder();
    const b64u = (u: Uint8Array) => Buffer.from(u).toString("base64url");
    const M = Uint8Array.from({ length: 32 }, (_, i) => i);
    const IV = Uint8Array.from({ length: 12 }, (_, i) => i);
    const base = await s.importKey("raw", M, "HKDF", false, ["deriveBits"]);
    const bits = async (label: string) =>
      new Uint8Array(await s.deriveBits({ name: "HKDF", hash: "SHA-256", salt: te.encode("orbit2/v1"), info: te.encode(label) }, base, 256));
    expect(b64u(await bits("auth"))).toBe(KAT_AUTH);
    const enc = await s.importKey("raw", await bits("data"), { name: "AES-GCM" }, false, ["encrypt"]);
    const name = await s.importKey("raw", await bits("name"), { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]);
    for (const v of KAT_DOCS) {
      const k = b64u(new Uint8Array(await s.sign("HMAC", name, te.encode(`${v.coll}\u0000${v.doc.id}`)))).slice(0, 32);
      expect(k).toBe(v.k);
      const ct = new Uint8Array(
        await s.encrypt({ name: "AES-GCM", iv: IV, additionalData: te.encode(`orbit2/v1|1|${k}|${v.doc.updatedAt}`) }, enc, te.encode(JSON.stringify({ c: v.coll, d: v.doc }))),
      );
      expect(`1.${b64u(Buffer.concat([IV, ct]))}`).toBe(v.blob);
    }
  });

  it("runSelfTest() (the browser self-test) passes in Node and reports every check", async () => {
    const r = await runSelfTest();
    expect(r.error).toBeUndefined();
    expect(r.ok).toBe(true);
    expect(r.checks.map((c) => c.name)).toEqual([
      "auth",
      "tasks/t-1 k",
      "tasks/t-1 aad",
      "tasks/t-1 blob",
      "tasks/t-1 open",
      "tasks/t-1 tamper",
      "settings/settings k",
      "settings/settings aad",
      "settings/settings blob",
      "settings/settings open",
      "settings/settings tamper",
      ...PAIR_CHECK_NAMES,
    ]);
  });
});
