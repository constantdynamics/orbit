import { describe, expect, it } from "vitest";
import { encodeWeekPayload, type WeekPayload } from "../../../domain/weekimport";
import { openWeekLink, parseWeekHash, urlWithoutHash, weekLinkPayload } from "../weekLink";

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

describe("weekLinkPayload / openWeekLink (pasted or scanned inside the app)", () => {
  const d = encodeWeekPayload(sample);

  it("takes the payload from a full link, a fragment, or a link wrapped over lines", () => {
    expect(weekLinkPayload(`https://constantdynamics.github.io/orbit/#/week?d=${d}`)).toBe(d);
    expect(weekLinkPayload(`  #/week?d=${d}\n`)).toBe(d);
    expect(weekLinkPayload(`/week?d=${d}`)).toBe(d);
    expect(weekLinkPayload(`https://constantdynamics.github.io/orbit/#/week?d=${d.slice(0, 20)}\n${d.slice(20)}`)).toBe(d);
  });

  it("refuses anything that is not a week link with a payload", () => {
    expect(weekLinkPayload("")).toBeNull();
    expect(weekLinkPayload("hallo")).toBeNull();
    expect(weekLinkPayload("https://constantdynamics.github.io/orbit/#/week?d=")).toBeNull();
    expect(weekLinkPayload("https://constantdynamics.github.io/orbit/#/koppel?s=a&k=b")).toBeNull();
    expect(openWeekLink("geen link")).toBe(false);
  });

  it("opens the sheet for a valid link", () => {
    expect(openWeekLink(`https://constantdynamics.github.io/orbit/#/week?d=${d}`)).toBe(true);
  });
});
