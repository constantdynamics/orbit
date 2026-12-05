import { describe, expect, it } from "vitest";
import { ang, arc, blockArc, clampMin, midAngle, pt } from "../orbit";

// Reference output from SPEC-PLANETARIUM §6a (phone dial: centre 136, R 118, demo day, now 08:12).
const C = 136;
const R = 118;
const m = (h: number, min = 0) => h * 60 + min;

describe("orbit geometry (day dial 06:00–24:00)", () => {
  it("maps minutes to angles", () => {
    expect(ang(m(6))).toBe(210);
    expect(ang(m(15))).toBe(360);
    expect(ang(m(24))).toBe(510);
    expect(ang(m(8, 12))).toBeCloseTo(246.67, 2);
  });

  it("draws the track and the elapsed arc", () => {
    expect(arc(C, R, 210, 510)).toBe("M 77.00 238.19 A 118 118 0 1 1 195.00 238.19");
    expect(arc(C, R, 210, ang(m(8, 12)))).toBe("M 77.00 238.19 A 118 118 0 0 1 27.65 182.74");
  });

  it("draws block arcs with a 4.2° inset", () => {
    expect(blockArc(C, R, m(9), m(12, 30), 4.2)).toBe("M 18.60 147.92 A 118 118 0 0 1 51.31 53.83");
    expect(blockArc(C, R, m(12, 30), m(13, 15), 4.2)).toBe("M 64.22 42.34 A 118 118 0 0 1 71.10 37.45");
    expect(blockArc(C, R, m(13, 15), m(17), 4.2)).toBe("M 86.19 29.03 A 118 118 0 0 1 193.45 32.93");
    expect(blockArc(C, R, m(18, 30), m(19, 30), 4.2)).toBe("M 240.70 81.57 A 118 118 0 0 1 247.44 97.19");
    expect(blockArc(C, R, m(22, 45), m(24), 4.2)).toBe("M 221.78 217.03 A 118 118 0 0 1 202.33 233.60");
  });

  it("places hour labels, dots and the satellite", () => {
    const at = (min: number, r: number) => pt(C, ang(min), r).map((v) => v.toFixed(1));
    expect(at(m(6), 88)).toEqual(["92.0", "212.2"]);
    expect(at(m(15), 88)).toEqual(["136.0", "48.0"]);
    expect(at(m(21), 88)).toEqual(["222.7", "151.3"]);
    expect(at(m(8, 15), 102)).toEqual(["41.8", "175.0"]);
    expect(at(m(17, 30), 102)).toEqual(["203.8", "59.8"]);
    expect(at(m(8, 12), R)).toEqual(["27.7", "182.7"]);
  });

  it("clamps to the range and gives up on blocks that are too short", () => {
    expect(clampMin(m(5))).toBe(m(6));
    expect(clampMin(m(25))).toBe(m(24));
    expect(blockArc(C, R, m(3), m(5), 4.2)).toBeNull();
    expect(blockArc(C, R, m(10), m(10, 15), 4.2)).toBeNull();
    expect(midAngle(m(10), m(10, 30))).toBeCloseTo(ang(m(10, 15)), 6);
  });

  it("accepts a custom range and an [x, y] centre", () => {
    expect(ang(m(12), { from: m(0), to: m(24), start: 0, sweep: 360 })).toBe(180);
    const [x, y] = pt([10, 20], 90, 5);
    expect(x).toBeCloseTo(15, 6);
    expect(y).toBeCloseTo(20, 6);
  });
});
