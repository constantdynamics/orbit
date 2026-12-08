import { describe, expect, it } from "vitest";
import { b64uLength, concat, fromB64u, fromUtf8, randomBytes, toB64u, utf8 } from "../bytes";

const nodeB64u = (u: Uint8Array) => Buffer.from(u).toString("base64url");

describe("base64url (RFC 4648 §5, no padding, strict)", () => {
  it("encodes the RFC 4648 test vectors", () => {
    const vectors: [string, string][] = [
      ["", ""],
      ["f", "Zg"],
      ["fo", "Zm8"],
      ["foo", "Zm9v"],
      ["foob", "Zm9vYg"],
      ["fooba", "Zm9vYmE"],
      ["foobar", "Zm9vYmFy"],
    ];
    for (const [plain, enc] of vectors) {
      expect(toB64u(utf8(plain))).toBe(enc);
      expect(fromUtf8(fromB64u(enc)!)).toBe(plain);
    }
  });

  it("uses the url-safe alphabet and round-trips every length 0..80 like Node's encoder", () => {
    expect(toB64u(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe("-_-_");
    for (let n = 0; n <= 80; n++) {
      const u = randomBytes(n);
      const s = toB64u(u);
      expect(s).toBe(nodeB64u(u));
      expect(fromB64u(s)).toEqual(u);
      expect(fromB64u(s, n)).toEqual(u);
    }
  });

  it("maps byte lengths to char lengths exactly (12→16, 16→22, 32→43, 64→86)", () => {
    expect([12, 16, 32, 64].map(b64uLength)).toEqual([16, 22, 43, 86]);
  });

  it("rejects padding, the standard alphabet, whitespace and other characters", () => {
    for (const bad of ["Zg==", "Zg=", "+/8", "ab/c", "Zm9v\n", " Zm9v", "Zm 9v", "Zm9v!", "Zm9v.", "ÿÿ"]) {
      expect(fromB64u(bad), bad).toBeNull();
    }
  });

  it("rejects non-canonical encodings (non-zero trailing bits) and impossible lengths", () => {
    // "f" is "Zg"; "Zh".."Zv" decode to the same byte with non-zero leftover bits.
    expect(fromB64u("Zg")).toEqual(utf8("f"));
    for (const c of "hijklmnopqrstuv") expect(fromB64u(`Z${c}`), `Z${c}`).toBeNull();
    // "fo" is "Zm8"; "Zm9" has non-zero trailing bits.
    expect(fromB64u("Zm9")).toBeNull();
    // A length of 1 (mod 4) can never be produced by an encoder.
    expect(fromB64u("A")).toBeNull();
    expect(fromB64u("AAAAA")).toBeNull();
  });

  it("enforces the exact expected length", () => {
    const k32 = toB64u(randomBytes(32));
    expect(k32).toHaveLength(43);
    expect(fromB64u(k32, 32)).not.toBeNull();
    expect(fromB64u(k32.slice(0, 42), 32)).toBeNull();
    expect(fromB64u(`${k32}A`, 32)).toBeNull();
    expect(fromB64u(k32, 31)).toBeNull();
    expect(fromB64u(toB64u(randomBytes(12)), 12)).toHaveLength(12);
    expect(fromB64u(toB64u(randomBytes(64)), 64)).toHaveLength(64);
  });

  it("never decodes non-strings", () => {
    for (const v of [null, undefined, 42, {}, [], true]) expect(fromB64u(v as unknown)).toBeNull();
  });
});

describe("utf8 helpers", () => {
  it("round-trips non-ASCII text", () => {
    const s = "Taak één: crème brûlée — ✓ 🚀";
    expect(fromUtf8(utf8(s))).toBe(s);
  });

  it("decodes strictly (invalid UTF-8 throws instead of inserting U+FFFD)", () => {
    expect(() => fromUtf8(new Uint8Array([0xc3, 0x28]))).toThrow(TypeError);
    expect(() => fromUtf8(new Uint8Array([0xff]))).toThrow(TypeError);
  });

  it("concat joins byte arrays in order", () => {
    expect(concat(new Uint8Array([1, 2]), new Uint8Array([]), new Uint8Array([3]))).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("randomBytes draws fresh bytes from getRandomValues", () => {
    const a = randomBytes(32);
    const b = randomBytes(32);
    expect(a).toHaveLength(32);
    expect(toB64u(a)).not.toBe(toB64u(b));
  });
});
