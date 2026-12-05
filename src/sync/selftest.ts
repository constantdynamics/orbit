// Cross-runtime known-answer test (PROTOCOL §3, §9): recomputes the doc-layer
// KAT of src/sync/kat.ts with THIS runtime's WebCrypto (Chromium, the Android
// WebView, Node) and compares it with the pinned values; then the pairing KAT
// of src/sync/pairing/kat.ts (CPace, key confirmation, box). It catches HMAC
// key-length defaults, base64url and AAD/JSON canonicalisation differences.
//
// How to run it in a browser (no UI involved):
//   boot() registers `window.orbitSelfTest` in every build (web + APK). From
//   Playwright, after the app has loaded:
//     const r = await page.evaluate(() => window.orbitSelfTest());
//     // r.ok === true; r.checks lists every comparison
//   In the Android WebView use chrome://inspect → console: `await orbitSelfTest()`.
// The KAT uses a fixed PUBLIC test key; it touches no user data, no storage
// and no network.
import type { CollName } from "@/domain/types";
import type { AnyDoc } from "@/store/store";
import { fromB64u } from "./bytes";
import { aadFor, open, opaqueKey, seal } from "./codec";
import { KAT_AUTH, KAT_DOCS, KAT_IV, KAT_MASTER } from "./kat";
import { cryptoAvailable, forgetKeys, keysFor } from "./keys";
import { runPairingKat } from "./pairing/kat";

export type SelfTestCheck = { name: string; ok: boolean; got: string; want: string };
export type SelfTestResult = { ok: boolean; runtime: string; checks: SelfTestCheck[]; error?: string };

export async function runSelfTest(): Promise<SelfTestResult> {
  const runtime = typeof navigator !== "undefined" && navigator.userAgent ? navigator.userAgent : "node";
  const checks: SelfTestCheck[] = [];
  const check = (name: string, got: string, want: string) => checks.push({ name, ok: got === want, got, want });
  try {
    if (!cryptoAvailable()) return { ok: false, runtime, checks, error: "unsupported" };
    const keys = await keysFor(KAT_MASTER);
    check("auth", keys.auth, KAT_AUTH);
    const iv = fromB64u(KAT_IV, 12);
    if (!iv) throw new Error("bad KAT iv");
    for (const v of KAT_DOCS) {
      const tag = `${v.coll}/${v.doc.id}`;
      const k = await opaqueKey(keys, v.coll, v.doc.id);
      check(`${tag} k`, k, v.k);
      check(`${tag} aad`, aadFor(k, v.doc.updatedAt), v.aad);
      const wire = await seal(keys, v.coll as CollName, v.doc as unknown as AnyDoc, { iv });
      check(`${tag} blob`, wire.blob, v.blob);
      const opened = await open(keys, { k: v.k, updated_at: v.doc.updatedAt, blob: v.blob });
      check(`${tag} open`, opened.ok ? JSON.stringify({ c: opened.coll, d: opened.doc }) : `fail:${opened.why}`, JSON.stringify({ c: v.coll, d: v.doc }));
      // A one-character change of the AAD-bound timestamp must fail authentication.
      const tampered = await open(keys, { k: v.k, updated_at: v.doc.updatedAt.replace(/.Z$/, (m) => (m[0] === "0" ? "1Z" : "0Z")), blob: v.blob });
      check(`${tag} tamper`, tampered.ok ? "ok" : tampered.why, "tag");
    }
    forgetKeys(KAT_MASTER);
    // Pairing (PROTOCOL §6.2): CPace with BigInt + noble, key confirmation and the box (package S3).
    checks.push(...(await runPairingKat()));
    return { ok: checks.every((c) => c.ok), runtime, checks };
  } catch (e) {
    return { ok: false, runtime, checks, error: e instanceof Error ? e.name : "error" };
  }
}
