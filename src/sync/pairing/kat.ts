// Orbit pairing known-answer test (PROTOCOL §6.2). NOT from the draft: self-generated for Orbit's parameters
// (sid = nonceA, 16 bytes; CI = "orbit2/pair/v1"; PRS = ASCII of symbols 4–8; ADa = "A", ADb = "B") with the
// verified cpace.ts + WebCrypto, and reproduced independently with libsodium 1.0.22 group operations and
// node:crypto HMAC/HKDF/AES-GCM (scratchpad crypto/cpace-lab/tools/orbit-kat-v2.mjs). The scalars are the
// draft's ya/yb; the box uses a fixed IV for this test ONLY.
// Pinned in vitest (pairing/__tests__/cpace.test.ts) and recomputed in browsers by runPairingSelfTest().
import { bytesToNumberLE, hexToBytes } from "@noble/curves/utils.js";
import { fromB64u, toB64u } from "../bytes";
import { AD_A, AD_B, CI, calculateGenerator, initiatorIsk, macKey, openBox, prsBytes, responderIsk, scalarMult, sealBox, tagB, verifyTagB } from "./cpace";

export const PAIR_KAT = {
  code: "K7PQM3TZ", // shown as K7PQ-M3TZ; L = "K7P", PRS = "QM3TZ"
  nonceA: "000102030405060708090a0b0c0d0e0f", // = sid
  ya: "da3d23700a9e5699258aef94dc060dfda5ebb61f02a5ea77fad53f4ff0976d08", // little endian (draft's ya)
  yb: "d2316b454718c35362d83d69df6320f38578ed5984651435e2949762d900b80d", // little endian (draft's yb)
  g: "9282fbedc8b152c0276cddb4d94f20523dd428252167617bb3c4e8438eb07610",
  Ya: "065a65236692882a3417b3441fdd0c1f6f49787ed938a42581965c7a8f545812",
  Yb: "ecf24af019f35512cafdad92ea9fb9f19ef9af4e8b15aea89e0451f616ce5d7a",
  K: "20d4e66546c1596d897199324f3afc31d41d42406fb3e51507753029f36e6e17",
  ISK: "cd1aa569722eb3c6d2a271e9620f78f3eb9c45dc748d031cd443fd257d2fdbf60ec4fbdec5e385cb3a45999268df7e34cbac0a615c94a93b84043316466006a4",
  macKey: "4993e29988ffe151ca4d0e4cbf2709ca6f8d2cc069f455f545c34932bb0531ad3b534a97d644ea92960ad0c8feb5b2ae6994409f9d41380fdf38d941dfe481c9",
  tagB: "3d12ec4ec4f85bf45a315faf0d89ef06fd1d8adb1b17080a9f7dcfca5de9db6386a2aec022b758a5939179807e7d88f750096811e4aa0dfb0eb198ff3cc6482c",
  wire: {
    nonce: "AAECAwQFBgcICQoLDA0ODw",
    msgA: "BlplI2aSiCo0F7NEH90MH29JeH7ZOKQlgZZceo9UWBI",
    msgB: "7PJK8BnzVRLK_a2S6p-58Z75r06LFa6ongRR9hbOXXo",
    tagB: "PRLsTsT4W_RaMV-vDYnvBv0ditsbFwgKn33Pyl3p22OGoq7AIrdYpZOReYB-fYj3UAloEeSqDfsOsZj_PMZILA",
  },
  space: "0f1e2d3c-4b5a-4987-a6b5-c4d3e2f10123",
  master: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
  iv: "000102030405060708090a0b",
  box: "1.AAECAwQFBgcICQoLdpvkU-Aoz6vZGzxfatA_A9ov-t0uUhfp82doEMJBEQfE6qSgZmx0Xy_pPYdLiQ8SmVTeY_sHTCEbsvZelYdni7nrZNyoLM8BKb7_3LCEXB9VDsdV-gAkpCtjlKte-YAKg_BwoEzvGD1iSqn-hCl3ikg4qwj9E7vT5WSAJx0",
} as const;

const hex = (u: Uint8Array) => [...u].map((b) => b.toString(16).padStart(2, "0")).join("");

export type PairCheck = { name: string; ok: boolean; got: string; want: string };

/** Names of the checks runPairingKat() reports, in order. */
export const PAIR_CHECK_NAMES = [
  "pair g",
  "pair msg_a",
  "pair msg_b",
  "pair ISK (A)",
  "pair ISK (B)",
  "pair mac_key",
  "pair tag_b",
  "pair tag_b verify",
  "pair box",
  "pair box open",
  "pair box wrong lookup",
] as const;

/** Recompute the pairing KAT in this runtime (BigInt + noble + WebCrypto). Uses only public test values. */
export async function runPairingKat(): Promise<PairCheck[]> {
  const k = PAIR_KAT;
  const out: PairCheck[] = [];
  const check = (name: string, got: string, want: string) => out.push({ name, ok: got === want, got, want });
  const sid = hexToBytes(k.nonceA);
  const L = k.code.slice(0, 3);
  const g = calculateGenerator(prsBytes(k.code.slice(3)), CI, sid);
  check("pair g", hex(g.toBytes()), k.g);
  const Ya = scalarMult(bytesToNumberLE(hexToBytes(k.ya)), g);
  const Yb = scalarMult(bytesToNumberLE(hexToBytes(k.yb)), g);
  check("pair msg_a", toB64u(Ya), k.wire.msgA);
  check("pair msg_b", toB64u(Yb), k.wire.msgB);
  const iskA = initiatorIsk(bytesToNumberLE(hexToBytes(k.ya)), sid, Ya, AD_A, Yb, AD_B);
  const iskB = responderIsk(bytesToNumberLE(hexToBytes(k.yb)), sid, Ya, AD_A, Yb, AD_B);
  check("pair ISK (A)", hex(iskA), k.ISK);
  check("pair ISK (B)", hex(iskB), k.ISK);
  check("pair mac_key", hex(macKey(sid, iskA)), k.macKey);
  check("pair tag_b", toB64u(await tagB(sid, iskB, Yb)), k.wire.tagB);
  const tag = fromB64u(k.wire.tagB, 64);
  check("pair tag_b verify", String(!!tag && (await verifyTagB(sid, iskA, Yb, tag))), "true");
  check("pair box", await sealBox(iskA, L, { space: k.space, master: k.master }, { iv: hexToBytes(k.iv) }), k.box);
  const opened = await openBox(iskB, L, k.box);
  check("pair box open", JSON.stringify(opened), JSON.stringify({ space: k.space, master: k.master }));
  check("pair box wrong lookup", String(await openBox(iskB, "K7Q", k.box)), "null");
  return out;
}
