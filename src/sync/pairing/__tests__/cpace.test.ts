// CPace (PROTOCOL §6.2): every ristretto255 + SHA-512 vector of draft-irtf-cfrg-cpace-21 (copied verbatim from
// the verified lab file, scratchpad crypto/cpace-lab/cpace.test.ts), the Orbit KAT with sid = nonceA, key
// confirmation, the box, and invalid shares.
import { describe, expect, it } from "vitest";
import { ristretto255 } from "@noble/curves/ed25519.js";
import { bytesToNumberLE } from "@noble/curves/utils.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, randomBytes } from "@noble/hashes/utils.js";
import {
  CPaceError, DSI, DSI_ISK, H_S_IN_BYTES, calculateGenerator, createShare, generatorString, initiatorIsk, isk, lvCat,
  prependLen, responderIsk, sampleScalar, scalarMult, scalarMultVfy, transcriptIr,
  AD_A, AD_B, CI, MAX_BOX, macKey, openBox, prsBytes, sealBox, tagB, verifyTagB,
} from "../cpace";
import { toB64u } from "../../bytes";
import { PAIR_KAT, runPairingKat } from "../kat";

// draft-irtf-cfrg-cpace-21 (unchanged since -19), appendix "Test vector for CPace using group ristretto255 and hash SHA-512".
const TV = {
  PRS: "50617373776f7264", // b"Password"
  CI: "0b415f696e69746961746f720b425f726573706f6e646572", // b"\x0bA_initiator\x0bB_responder"
  sid: "7e4b4791d6a8ef019b936c79fb7f2c57",
  ADa: "414461", // b"ADa"
  ADb: "414462", // b"ADb"
  generatorString:
    "11" + "435061636552697374726574746f323535" + "08" + "50617373776f7264" + "64" + "00".repeat(100) +
    "18" + "0b415f696e69746961746f720b425f726573706f6e646572" + "10" + "7e4b4791d6a8ef019b936c79fb7f2c57",
  generatorHash:
    "da6d3ddc8802fca9058755ffd3ebde08a9c2c74945901a258482a288b6663af06bf645c93cd1c51512307199c80e84908916d983b34af77205f90851a657ee27",
  g: "222b6b195fe84b1652badb6f6a3ae3d24341e7306967f0b8115b40d5698c7e56",
  ya: "da3d23700a9e5699258aef94dc060dfda5ebb61f02a5ea77fad53f4ff0976d08", // little endian
  Ya: "d6bac480f2c386c394efc7c47adb9925dcd2630b64f240c50f8d0eec482b9157",
  yb: "d2316b454718c35362d83d69df6320f38578ed5984651435e2949762d900b80d", // little endian
  Yb: "3ea7e0b19560d7c0b0f5734f63b955286dfa8232b5ebe63324e2d9e7433f7258",
  K: "80b69a8a76457ab6a4d7f887a4bf6b55a2f80ac19c333f917a05fc9887c8b40f",
  transcriptIr:
    "20d6bac480f2c386c394efc7c47adb9925dcd2630b64f240c50f8d0eec482b915703414461203ea7e0b19560d7c0b0f5734f63b955286dfa8232b5ebe63324e2d9e7433f725803414462",
  DSI_ISK: "435061636552697374726574746f3235355f49534b", // b"CPaceRistretto255_ISK"
  iskInputIr:
    "15435061636552697374726574746f3235355f49534b107e4b4791d6a8ef019b936c79fb7f2c572080b69a8a76457ab6a4d7f887a4bf6b55a2f80ac19c333f917a05fc9887c8b40f20d6bac480f2c386c394efc7c47adb9925dcd2630b64f240c50f8d0eec482b915703414461203ea7e0b19560d7c0b0f5734f63b955286dfa8232b5ebe63324e2d9e7433f725803414462",
  ISK_IR:
    "b69effbf61b51d56401c0f65601abe428de8206feaaf0e32198896dcae7b35cd2b38950a39dfd5d4a79164614c2984f7daa460b588c1e80c3fa2068af7900447",
  transcriptOc:
    "6f6320d6bac480f2c386c394efc7c47adb9925dcd2630b64f240c50f8d0eec482b915703414461203ea7e0b19560d7c0b0f5734f63b955286dfa8232b5ebe63324e2d9e7433f725803414462",
  ISK_SY:
    "544199d71f62f8d9a1fee55727e24fe4a45844593c2b6013c4fa3969d0e5debb2244675c0b43397cbb68d342b01fc0f98fc961469a25134de9f0f813c1a57476",
  sidOutputIr:
    "bb1c449b35f0ea79a65c209f329a693d475e0ce2387bed9fe4b78f60b2a27c219813fb2cfe175ef40d2222d9261e66da7d78f7c55a303b1b8611dcdfab880c47",
  sidOutputOc:
    "10d5941d4933497fe31b9188d690b84465e2a2d158332a7267284a071a8d0876fc5c8c329dc735d59a9f8ef6623ee23924704a2f929dd631ca981227ee82fff2",
  multS: "7cd0e075fa7955ba52c02759a6c90dbbfc10e6d40aea8d283e407d88cf538a05", // little endian
  multX: "2c3c6b8c4f3800e7aef6864025b4ed79bd599117e427c41bd47d93d654b4a51c",
  multSX: "7c13645fe790a468f62c39beb7388e541d8405d1ade69d1778c5fe3e7f6b600e", // scalar_mult(s,decode(X)) = scalar_mult_vfy(s,X)
  invalidY1: "2b3c6b8c4f3800e7aef6864025b4ed79bd599117e427c41bd47d93d654b4a51c", // does not decode
  invalidY2: "0000000000000000000000000000000000000000000000000000000000000000", // G.I (identity)
};

const h = hexToBytes;
const hex = bytesToHex;
const le = (s: string) => bytesToNumberLE(h(s));
const utf8 = (s: string) => new TextEncoder().encode(s);
// Symmetric-mode transcript (not used by Orbit), only to reproduce ISK_SY and sid_output_oc.
const larger = (a: Uint8Array, b: Uint8Array) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] > b[i];
  return a.length > b.length;
};
const oCat = (a: Uint8Array, b: Uint8Array) => (larger(a, b) ? concatBytes(utf8("oc"), a, b) : concatBytes(utf8("oc"), b, a));
const transcriptOc = (Ya: Uint8Array, ADa: Uint8Array, Yb: Uint8Array, ADb: Uint8Array) => oCat(lvCat(Ya, ADa), lvCat(Yb, ADb));

describe("CPace string utilities (draft vectors)", () => {
  it("prepend_len / lv_cat / transcript_ir / transcript_oc", () => {
    const r = (n: number) => Uint8Array.from({ length: n }, (_, i) => i);
    expect(hex(prependLen(new Uint8Array(0)))).toBe("00");
    expect(hex(prependLen(h("31323334")))).toBe("0431323334");
    expect(hex(prependLen(r(127)))).toBe("7f" + hex(r(127)));
    expect(hex(prependLen(r(128)))).toBe("8001" + hex(r(128)));
    expect(hex(lvCat(h("31323334"), h("35"), new Uint8Array(0), h("363738")))).toBe("043132333401350003363738");
    expect(hex(transcriptIr(utf8("123"), utf8("PartyA"), utf8("234"), utf8("PartyB")))).toBe("03313233065061727479410332333406506172747942");
    expect(hex(transcriptIr(utf8("3456"), utf8("PartyA"), utf8("2345"), utf8("PartyB")))).toBe("043334353606506172747941043233343506506172747942");
    expect(hex(oCat(utf8("ABCD"), utf8("BCD")))).toBe("6f6342434441424344");
    expect(hex(oCat(utf8("BCD"), utf8("ABCDE")))).toBe("6f634243444142434445");
    expect(hex(transcriptOc(utf8("123"), utf8("PartyA"), utf8("234"), utf8("PartyB")))).toBe("6f6303323334065061727479420331323306506172747941");
  });
});

describe("CPace ristretto255 + SHA-512 (draft-irtf-cfrg-cpace-21 vectors)", () => {
  const [PRS, CI, sid, ADa, ADb] = [TV.PRS, TV.CI, TV.sid, TV.ADa, TV.ADb].map(h);
  const [Ya, Yb, K] = [TV.Ya, TV.Yb, TV.K].map(h);

  it("generator_string, hash, generator g", () => {
    expect(hex(DSI)).toBe(hex(utf8("CPaceRistretto255")));
    expect(hex(DSI_ISK)).toBe(TV.DSI_ISK);
    expect(hex(generatorString(DSI, PRS, CI, sid, H_S_IN_BYTES))).toBe(TV.generatorString);
    expect(hex(sha512(h(TV.generatorString)))).toBe(TV.generatorHash);
    expect(hex(calculateGenerator(PRS, CI, sid).toBytes())).toBe(TV.g);
  });

  it("Ya, Yb, K", () => {
    const g = calculateGenerator(PRS, CI, sid);
    expect(hex(scalarMult(le(TV.ya), g))).toBe(TV.Ya);
    expect(hex(scalarMult(le(TV.yb), g))).toBe(TV.Yb);
    expect(hex(scalarMultVfy(le(TV.ya), Yb))).toBe(TV.K);
    expect(hex(scalarMultVfy(le(TV.yb), Ya))).toBe(TV.K);
  });

  it("ISK initiator/responder", () => {
    expect(hex(transcriptIr(Ya, ADa, Yb, ADb))).toBe(TV.transcriptIr);
    expect(hex(concatBytes(lvCat(DSI_ISK, sid, K), transcriptIr(Ya, ADa, Yb, ADb)))).toBe(TV.iskInputIr);
    expect(hex(isk(sid, K, Ya, ADa, Yb, ADb))).toBe(TV.ISK_IR);
    expect(hex(initiatorIsk(le(TV.ya), sid, Ya, ADa, Yb, ADb))).toBe(TV.ISK_IR);
    expect(hex(responderIsk(le(TV.yb), sid, Ya, ADa, Yb, ADb))).toBe(TV.ISK_IR);
  });

  it("ISK parallel mode and sid_output (completeness of the vector set)", () => {
    expect(hex(transcriptOc(Ya, ADa, Yb, ADb))).toBe(TV.transcriptOc);
    expect(hex(sha512(concatBytes(lvCat(DSI_ISK, sid, K), transcriptOc(Ya, ADa, Yb, ADb))))).toBe(TV.ISK_SY);
    expect(hex(sha512(concatBytes(utf8("CPaceSidOutput"), transcriptIr(Ya, ADa, Yb, ADb))))).toBe(TV.sidOutputIr);
    expect(hex(sha512(concatBytes(utf8("CPaceSidOutput"), transcriptOc(Ya, ADa, Yb, ADb))))).toBe(TV.sidOutputOc);
  });

  it("scalar_mult / scalar_mult_vfy: valid input, Y_i1 (bad encoding) and Y_i2 (identity) abort", () => {
    expect(hex(scalarMult(le(TV.multS), ristretto255.Point.fromHex(TV.multX)))).toBe(TV.multSX);
    expect(hex(scalarMultVfy(le(TV.multS), h(TV.multX)))).toBe(TV.multSX);
    expect(() => scalarMultVfy(le(TV.multS), h(TV.invalidY1))).toThrow(CPaceError);
    expect(() => scalarMultVfy(le(TV.multS), h(TV.invalidY2))).toThrow(CPaceError);
  });
});

// ---- Orbit (PROTOCOL v2 §6.2) ----------------------------------------------------------------------------

describe("Orbit KAT (self-generated, cross-checked with libsodium + node:crypto; sid = nonceA)", () => {
  const k = PAIR_KAT;
  const sid = h(k.nonceA);
  const [L, prs] = [k.code.slice(0, 3), utf8(k.code.slice(3))];

  it("generator, shares, K and ISK", () => {
    expect(sid.length).toBe(16);
    expect(hex(CI)).toBe(hex(utf8("orbit2/pair/v1")));
    expect(hex(prsBytes("QM3TZ"))).toBe("514d33545a");
    const g = calculateGenerator(prs, CI, sid);
    expect(hex(g.toBytes())).toBe(k.g);
    expect(hex(scalarMult(le(k.ya), g))).toBe(k.Ya);
    expect(hex(scalarMult(le(k.yb), g))).toBe(k.Yb);
    expect(hex(scalarMultVfy(le(k.ya), h(k.Yb)))).toBe(k.K);
    expect(hex(scalarMultVfy(le(k.yb), h(k.Ya)))).toBe(k.K);
    expect(hex(initiatorIsk(le(k.ya), sid, h(k.Ya), AD_A, h(k.Yb), AD_B))).toBe(k.ISK);
    expect(hex(responderIsk(le(k.yb), sid, h(k.Ya), AD_A, h(k.Yb), AD_B))).toBe(k.ISK);
  });

  it("wire encodings (nonce 22, Y 43, tag 86 chars)", () => {
    expect(toB64u(sid)).toBe(k.wire.nonce);
    expect(toB64u(h(k.Ya))).toBe(k.wire.msgA);
    expect(toB64u(h(k.Yb))).toBe(k.wire.msgB);
    expect(k.wire.nonce).toHaveLength(22);
    expect(k.wire.msgA).toHaveLength(43);
    expect(k.wire.tagB).toHaveLength(86);
  });

  it("key confirmation: mac_key = SHA-512(CPaceMac || sid || ISK), tag_b = HMAC-SHA-512(mac_key, lv_cat(Yb, B))", async () => {
    const iskBytes = h(k.ISK);
    expect(hex(macKey(sid, iskBytes))).toBe(k.macKey);
    const tag = await tagB(sid, iskBytes, h(k.Yb));
    expect(hex(tag)).toBe(k.tagB);
    expect(toB64u(tag)).toBe(k.wire.tagB);
    expect(await verifyTagB(sid, iskBytes, h(k.Yb), tag)).toBe(true);
    const flipped = h(k.tagB);
    flipped[0] ^= 1;
    expect(await verifyTagB(sid, iskBytes, h(k.Yb), flipped)).toBe(false);
    expect(await verifyTagB(sid, iskBytes, h(k.Yb), flipped.subarray(0, 63))).toBe(false);
  });

  it("box: fixed-IV known answer, round trip, AAD bound to L", async () => {
    const iskBytes = h(k.ISK);
    const box = await sealBox(iskBytes, L, { space: k.space, master: k.master }, { iv: h(k.iv) });
    expect(box).toBe(k.box);
    expect(box.length).toBeLessThanOrEqual(MAX_BOX);
    expect(await openBox(iskBytes, L, box)).toEqual({ space: k.space, master: k.master });
    expect(await openBox(iskBytes, "K7Q", box)).toBeNull(); // the AAD binds the lookup
    const other = await sealBox(iskBytes, L, { space: k.space, master: k.master });
    expect(other).not.toBe(box); // random IV
    expect(await openBox(iskBytes, L, other)).toEqual({ space: k.space, master: k.master });
  });

  it("runPairingKat (the browser self-test) passes in Node", async () => {
    const checks = await runPairingKat();
    expect(checks.length).toBeGreaterThan(8);
    expect(checks.filter((c) => !c.ok)).toEqual([]);
  });
});

describe("CPace exchange with Orbit parameters", () => {
  const session = (code: string) => ({ prs: utf8(code.slice(3)), sid: randomBytes(16) });

  it("same code: equal ISK and the tag verifies; one wrong PRS symbol: the tag fails", async () => {
    const { prs, sid } = session("ABCDEFGH");
    const a = createShare(prs, CI, sid);
    const b = createShare(prs, CI, sid);
    const iskA = initiatorIsk(a.y, sid, a.Y, AD_A, b.Y, AD_B);
    const iskB = responderIsk(b.y, sid, a.Y, AD_A, b.Y, AD_B);
    expect(iskA.length).toBe(64);
    expect(hex(iskB)).toBe(hex(iskA));
    expect(await verifyTagB(sid, iskA, b.Y, await tagB(sid, iskB, b.Y))).toBe(true);

    const wrong = createShare(utf8("DEFGJ"), CI, sid); // B typed one symbol wrong
    const iskWrongB = responderIsk(wrong.y, sid, a.Y, AD_A, wrong.Y, AD_B);
    const iskWrongA = initiatorIsk(a.y, sid, a.Y, AD_A, wrong.Y, AD_B);
    expect(hex(iskWrongB)).not.toBe(hex(iskWrongA));
    expect(await verifyTagB(sid, iskWrongA, wrong.Y, await tagB(sid, iskWrongB, wrong.Y))).toBe(false);
  });

  it("a box sealed with a wrong ISK, a tampered box or a malformed box does not open", async () => {
    const isk1 = randomBytes(64);
    const isk2 = randomBytes(64);
    const payload = { space: PAIR_KAT.space, master: PAIR_KAT.master };
    const box = await sealBox(isk1, "ABC", payload);
    expect(await openBox(isk2, "ABC", box)).toBeNull();
    const flipped = box.slice(0, 40) + (box[40] === "A" ? "B" : "A") + box.slice(41);
    expect(await openBox(isk1, "ABC", flipped)).toBeNull();
    for (const bad of ["", "2." + box.slice(2), box.slice(2), "1.", "1.AAAA", "1." + "A".repeat(600)]) expect(await openBox(isk1, "ABC", bad)).toBeNull();
  });

  it("the box payload is validated: v 1, canonical space, 32-byte master", async () => {
    const isk1 = randomBytes(64);
    const sealRaw = async (plain: string) => {
      // Seal arbitrary JSON with the real box key derivation.
      const ikm = await crypto.subtle.importKey("raw", isk1, "HKDF", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: CI, info: utf8("box") }, ikm, 256);
      const key = await crypto.subtle.importKey("raw", bits, { name: "AES-GCM" }, false, ["encrypt"]);
      const iv = randomBytes(12);
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8("orbit2/pair/v1|box|ABC") }, key, utf8(plain)));
      return "1." + toB64u(concatBytes(iv, ct));
    };
    const good = { v: 1, space: PAIR_KAT.space, master: PAIR_KAT.master };
    expect(await openBox(isk1, "ABC", await sealRaw(JSON.stringify(good)))).toEqual({ space: good.space, master: good.master });
    for (const bad of [
      { ...good, v: 2 },
      { ...good, space: good.space.toUpperCase() },
      { ...good, space: "not-a-uuid" },
      { ...good, master: good.master.slice(1) },
      { ...good, master: good.master.slice(0, 42) + "9" }, // non-canonical trailing bits
      [good],
    ])
      expect(await openBox(isk1, "ABC", await sealRaw(JSON.stringify(bad)))).toBeNull();
    expect(await openBox(isk1, "ABC", await sealRaw("not json"))).toBeNull();
  });

  it("rejects identity, undecodable, non-canonical and wrong-length shares on both sides", () => {
    const { prs, sid } = session("ABCDEFGH");
    const a = createShare(prs, CI, sid);
    const highBit = h(TV.Ya);
    highBit[31] |= 0x80;
    const bad = [new Uint8Array(32), h(TV.invalidY1), highBit, h("edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f"), h(TV.Ya).subarray(0, 31)];
    for (const Y of bad) {
      expect(() => initiatorIsk(a.y, sid, a.Y, AD_A, Y, AD_B)).toThrow(CPaceError);
      expect(() => responderIsk(a.y, sid, Y, AD_A, a.Y, AD_B)).toThrow(CPaceError);
    }
  });

  it("sample_scalar stays in [1, 2^252)", () => {
    const max = BigInt(1) << BigInt(252);
    for (let i = 0; i < 200; i++) {
      const y = sampleScalar();
      expect(y > BigInt(0) && y < max).toBe(true);
    }
  });
});
