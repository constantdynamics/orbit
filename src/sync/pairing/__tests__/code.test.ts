// Code parsing (PROTOCOL §6.1) and pairing links / boot capture.
import { describe, expect, it } from "vitest";
import { CODE_ALPHABET, formatCode, isLookup, parseCode, randomPrs } from "../code";
import { captureKoppelLink, pairLink, parseScanned, pendingKoppel, PUBLIC_URL, setPendingKoppel } from "../link";

describe("parseCode", () => {
  it("normalises case, whitespace and dashes", () => {
    for (const input of ["K7PQM3TZ", "k7pq-m3tz", " K7PQ M3TZ ", "K7PQ–M3TZ", "k7p qm3 tz", "K-7-P-Q-M-3-T-Z"]) {
      expect(parseCode(input)).toEqual({ code: "K7PQM3TZ", lookup: "K7P", prs: "QM3TZ" });
    }
  });

  it("rejects O, 0, I, 1, other characters and wrong lengths (no mapping)", () => {
    for (const input of ["K7PQM3TO", "K7PQM3T0", "K7PQM3TI", "K7PQM3T1", "K7PQ_M3TZ", "K7PQ.M3TZ", "K7PQM3T", "K7PQM3TZA", "", "Ä7PQM3TZ", "K7PQM3TZ\u0000"]) {
      expect(parseCode(input)).toBeNull();
    }
    expect(parseCode(12345678)).toBeNull();
    expect(parseCode("K".repeat(80))).toBeNull();
  });

  it("formats as XXXX-XXXX and validates lookups", () => {
    expect(formatCode("K7PQM3TZ")).toBe("K7PQ-M3TZ");
    expect(formatCode("ABC")).toBe("ABC");
    expect(isLookup("K7P")).toBe(true);
    for (const l of ["K7", "K7PQ", "K0P", "k7p", "I7P"]) expect(isLookup(l)).toBe(false);
  });

  it("randomPrs draws 5 symbols from the alphabet, roughly uniformly", () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i++) {
      const p = randomPrs();
      expect(p).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
      for (const c of p) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    expect(counts.size).toBe(32);
    expect(CODE_ALPHABET).toHaveLength(32);
    for (const n of counts.values()) expect(n).toBeGreaterThan(400); // expected 625 each
  });
});

describe("pairing links", () => {
  it("builds the koppel link with the code only", () => {
    expect(pairLink("K7PQM3TZ")).toBe(`${PUBLIC_URL}/#/koppel?c=K7PQM3TZ`);
    expect(PUBLIC_URL).toBe("https://constantdynamics.github.io/orbit");
  });

  it("parseScanned accepts a link or a bare code; old links are outdated; anything else is invalid", () => {
    const code = { kind: "code", code: { code: "K7PQM3TZ", lookup: "K7P", prs: "QM3TZ" } };
    expect(parseScanned(pairLink("K7PQM3TZ"))).toEqual(code);
    expect(parseScanned("http://localhost:3000/orbit/#/koppel?c=k7pq-m3tz")).toEqual(code);
    expect(parseScanned("K7PQ-M3TZ")).toEqual(code);
    expect(parseScanned("  k7pqm3tz\n")).toEqual(code);
    expect(parseScanned(`${PUBLIC_URL}/#/koppel?s=00000000-0000-0000-0000-000000000000&k=abc`)).toEqual({ kind: "outdated" });
    expect(parseScanned(`${PUBLIC_URL}/#/koppel?c=K7PQM3T0`)).toEqual({ kind: "invalid" });
    for (const t of ["https://example.com/", "hallo", `${PUBLIC_URL}/#/vandaag?c=K7PQM3TZ`, "", null]) expect(parseScanned(t)).toEqual({ kind: "invalid" });
  });

  it("captureKoppelLink keeps the code in memory and strips it from the URL", () => {
    setPendingKoppel(null);
    const calls: unknown[][] = [];
    const hist = { replaceState: (...a: unknown[]) => void calls.push(a) };
    expect(captureKoppelLink({ hash: "#/koppel?c=K7PQ-M3TZ" }, hist)).toBe(true);
    expect(calls).toEqual([[null, "", "#/koppel"]]);
    expect(pendingKoppel()).toEqual({ kind: "code", code: { code: "K7PQM3TZ", lookup: "K7P", prs: "QM3TZ" } });

    calls.length = 0;
    expect(captureKoppelLink({ hash: "#/koppel?s=x&k=y" }, hist)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(pendingKoppel()).toEqual({ kind: "outdated" });

    setPendingKoppel(null);
    calls.length = 0;
    expect(captureKoppelLink({ hash: "#/koppel" }, hist)).toBe(false); // nothing to strip
    expect(captureKoppelLink({ hash: "#/meer/sync" }, hist)).toBe(false);
    expect(calls).toHaveLength(0);
    expect(pendingKoppel()).toBeNull();
    expect(captureKoppelLink(undefined, undefined)).toBe(false);
  });
});
