import { describe, expect, it } from "vitest";
import { encodeWeekPayload, type WeekPayload } from "../../../domain/weekimport";
import { parseWeekHash, urlWithoutHash } from "../weekLink";

// Neutral example data (never a real schedule).
const sample: WeekPayload = {
  v: 1,
  from: "2027-01-04",
  cats: [{ id: "werk", name: "Werk", color: "#7AA2FF", icon: "briefcase" }],
  blocks: [{ id: "werk", t: "Werk", c: "werk", d: [0, 1, 2, 3, 4], s: "09:00", e: "17:00", i: "none" }],
};

describe("parseWeekHash", () => {
  const d = encodeWeekPayload(sample);

  it("accepts #/week?d=, #/week/?d= and #week?d=", () => {
    expect(parseWeekHash(`#/week?d=${d}`)).toBe(d);
    expect(parseWeekHash(`#/week/?d=${d}`)).toBe(d);
    expect(parseWeekHash(`#week?d=${d}`)).toBe(d);
    expect(parseWeekHash(`#/week?x=1&d=${d}`)).toBe(d);
  });

  it("keeps an empty or broken payload (the sheet explains the error)", () => {
    expect(parseWeekHash("#/week?d=")).toBe("");
    expect(parseWeekHash("#/week?d=abc%21")).toBe("abc!");
  });

  it("ignores other routes and a week route without d", () => {
    expect(parseWeekHash("")).toBeNull();
    expect(parseWeekHash("#/week")).toBeNull();
    expect(parseWeekHash("#/week?span=5")).toBeNull();
    expect(parseWeekHash(`#/weekx?d=${d}`)).toBeNull();
    expect(parseWeekHash(`#/meer/week?d=${d}`)).toBeNull();
    expect(parseWeekHash("#/koppel?s=a&k=b")).toBeNull();
  });
});

describe("urlWithoutHash", () => {
  it("keeps path and query, drops the fragment", () => {
    expect(urlWithoutHash({ pathname: "/orbit/", search: "" })).toBe("/orbit/");
    expect(urlWithoutHash({ pathname: "/orbit/index.html", search: "?a=1" })).toBe("/orbit/index.html?a=1");
  });
});
