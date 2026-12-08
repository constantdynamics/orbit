// Cross-runtime check (package S4): the self-test result a browser produced (window.orbitSelfTest(), saved as JSON)
// must equal the same KAT recomputed here in Node, check by check (name, value, verdict).
//
// Off by default. Produce the JSON with Playwright against a static build, e.g.
//   const r = await page.evaluate(() => window.orbitSelfTest()); fs.writeFileSync(file, JSON.stringify(r));
// then: ORBIT_BROWSER_SELFTEST=/path/to/result.json npx vitest run src/sync/__tests__/selftest.it.test.ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runSelfTest, type SelfTestResult } from "../selftest";

const FILE = process.env.ORBIT_BROWSER_SELFTEST ?? "";

describe.runIf(!!FILE)("browser self-test matches the Node KAT", () => {
  it("every check has the same name, value and verdict in the browser as in Node", async () => {
    const browser = JSON.parse(readFileSync(FILE, "utf8")) as SelfTestResult;
    const node = await runSelfTest();
    expect(node.ok).toBe(true);
    expect(browser.error).toBeUndefined();
    expect(browser.ok).toBe(true);
    expect(browser.runtime).not.toBe("node");
    const pick = (r: SelfTestResult) => r.checks.map(({ name, got, ok }) => ({ name, got, ok }));
    expect(pick(browser)).toEqual(pick(node));
    expect(browser.checks.length).toBeGreaterThanOrEqual(22);
  });
});
