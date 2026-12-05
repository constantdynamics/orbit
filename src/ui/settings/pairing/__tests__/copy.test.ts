// Computed pairing copy (PROTOCOL §5.7 preview sentence) and the QR markup (SPEC §5.15).
import { describe, expect, it } from "vitest";
import { previewSentence, spelled, timeLeft } from "../copy";
import { qrMarkup } from "../qr";

describe("pairing copy", () => {
  it("preview sentence with counts and up to 5 list names", () => {
    expect(previewSentence({ counts: { tasks: 412, moments: 37, lists: 7 }, listNames: ["Werk", "Privé", "Boodschappen", "Huis", "Sport"] })).toBe(
      "In je andere apparaat: 412 taken, 37 afspraken, 7 lijsten (Werk, Privé, Boodschappen, Huis, Sport, …). Samenvoegen met de gegevens op dit apparaat?",
    );
    expect(previewSentence({ counts: { tasks: 1, moments: 1, lists: 1 }, listNames: ["Werk"] })).toBe(
      "In je andere apparaat: 1 taak, 1 afspraak, 1 lijst (Werk). Samenvoegen met de gegevens op dit apparaat?",
    );
    expect(previewSentence({ counts: { tasks: 0, moments: 2, lists: 0 }, listNames: [] })).toBe(
      "In je andere apparaat: 0 taken, 2 afspraken, 0 lijsten. Samenvoegen met de gegevens op dit apparaat?",
    );
  });

  it("time left on a code", () => {
    expect(timeLeft(600_000)).toBe("10:00");
    expect(timeLeft(581_200)).toBe("9:42");
    expect(timeLeft(9_001)).toBe("0:10");
    expect(timeLeft(-5)).toBe("0:00");
  });

  it("spells a code for screen readers", () => {
    expect(spelled("K7PQ-M3TZ")).toBe("K 7 P Q M 3 T Z");
  });

  it("QR: whole-pixel modules inside the 168 px tile with at least 14 px quiet zone", () => {
    const link = "https://constantdynamics.example/orbit/#/koppel?c=K7PQM3TZ";
    const { svg, px } = qrMarkup(link);
    expect(px).toBeLessThanOrEqual(168 - 2 * 14);
    expect(px).toBeGreaterThanOrEqual(100);
    expect(svg).toContain(`width="${px}"`);
    expect(svg).toContain('fill="#0A0C14"');
    expect(svg).toContain('fill="#F1EFFF"');
  });
});
