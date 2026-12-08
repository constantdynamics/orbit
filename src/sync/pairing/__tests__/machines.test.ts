// Initiator (A) and responder (B) machines (PROTOCOL §6.4, §6.5, §9 "Pairing") against the fake relay
// (§6.3 semantics) on a FakeServer, real sync engines and a fake clock.
import { afterEach, describe, expect, it } from "vitest";
import { emptyCollections } from "@/domain/seed";
import { KEYS } from "@/store/persist";
import { createStore, type OutboxKey } from "@/store/store";
import { randomBytes, toB64u } from "../../bytes";
import { createSync } from "../../engine";
import { FakeClock } from "../../testing/fakeClock";
import { installRelay } from "../../testing/fakeRelay";
import { type Call, FAKE_URL, FakeServer } from "../../testing/fakeServer";
import { MemoryStorage } from "../../testing/memoryStorage";
import { createRpcClient } from "../../transport";
import { formatCode, parseCode } from "../code";
import { createInitiator, type InitiatorView, MAX_REJECTS } from "../initiator";
import { pairLink, parseScanned } from "../link";
import { createRelay, type Relay } from "../relay";
import { createResponder, HINT_MS, type ResponderView } from "../responder";

const MIN = 60_000;
const T0 = "2026-12-01T10:00:00.000Z";
const stops: (() => void)[] = [];
afterEach(() => stops.splice(0).forEach((f) => f()));

function world() {
  const clock = new FakeClock(Date.now());
  const server = new FakeServer();
  server.now = clock.now;
  const fake = installRelay(server);
  return { clock, server, fake };
}
type World = ReturnType<typeof world>;

function device(w: World, opts: { tasks?: string[]; lists?: string[]; keepalive?: (boolean | undefined)[] } = {}) {
  const store = createStore();
  const db = emptyCollections();
  for (const id of opts.tasks ?? []) db.tasks[id] = { id, createdAt: T0, updatedAt: T0, deletedAt: null, title: id, notes: "" } as never;
  for (const [i, name] of (opts.lists ?? []).entries())
    db.lists[`list-${i}`] = { id: `list-${i}`, createdAt: T0, updatedAt: T0, deletedAt: null, name, order: i } as never;
  store.hydrate(db);
  const outbox = new Set<OutboxKey>();
  store.onCommit((keys) => keys.forEach((k) => outbox.add(k)));
  const storage = new MemoryStorage();
  const client = createRpcClient({
    url: FAKE_URL,
    fetch: (input, init) => {
      if (/orbit2_pair_close$/.test(input)) opts.keepalive?.push(init.keepalive);
      return w.server.fetch(input, init);
    },
  });
  const engine = createSync({ store, outbox, persistOutbox: () => storage.setItem(KEYS.outbox, JSON.stringify([...outbox])), storage, transport: w.server.transport() });
  engine.start();
  stops.push(() => engine.stop());
  const relay = createRelay(client);
  return { store, storage, engine, relay };
}
type Device = ReturnType<typeof device>;

function initiator(w: World, d: Device, o: { relay?: Relay; awake?: boolean[] } = {}) {
  const a = createInitiator({ engine: d.engine, relay: o.relay ?? d.relay, clock: w.clock, keepAwake: (on) => o.awake?.push(on) });
  stops.push(() => a.cancel());
  return a;
}

function responder(w: World, d: Device, o: { relay?: Relay; ownCode?: () => string | null } = {}) {
  const b = createResponder({ engine: d.engine, relay: o.relay ?? d.relay, clock: w.clock, ownCode: o.ownCode });
  stops.push(() => b.cancel());
  return b;
}

async function pairedDevice(w: World, opts: Parameters<typeof device>[1] = {}) {
  const d = device(w, opts);
  await d.engine.createSpace();
  return d;
}

const calls = (w: World, fn: string) => w.server.log.filter((c) => c.fn === `orbit2_pair_${fn}`);
const phaseA = (a: { getView(): InitiatorView }) => a.getView().phase;
const phaseB = (b: { getView(): ResponderView }) => b.getView().phase;
function codeOf(a: { getView(): InitiatorView }): string {
  const v = a.getView();
  if (v.phase !== "showing" && v.phase !== "confirming") throw new Error(`no code shown (${v.phase})`);
  return v.code;
}

/** Drop the response of the first matching call AFTER the server handled it (a lost response). */
function loseFirstResponse(w: World, match: (c: Call, body: Record<string, unknown>) => boolean) {
  let lost = false;
  return w.server.use(async (call, next) => {
    const res = await next();
    if (lost) return res;
    const body = (await res.clone().json()) as Record<string, unknown>;
    if (!match(call, body)) return res;
    lost = true;
    throw new TypeError("fetch failed");
  });
}

/** Replace a field in the responses of one function (a malicious or broken server). */
function rewrite(w: World, fn: string, patch: (body: Record<string, unknown>) => Record<string, unknown>) {
  return w.server.use(async (call, next) => {
    const res = await next();
    if (call.fn !== `orbit2_pair_${fn}`) return res;
    const body = (await res.json()) as Record<string, unknown>;
    return new Response(JSON.stringify(patch(body)), { status: res.status, headers: { "Content-Type": "application/json" } });
  });
}

/** A wrong symbol in the password half of a code (the lookup stays right). */
function typo(code: string): string {
  const c = code[7] === "A" ? "B" : "A";
  return code.slice(0, 7) + c;
}

async function completeB(w: World, b: ReturnType<typeof responder>) {
  await w.clock.until(() => phaseB(b) === "preview");
  await b.confirm();
  await w.clock.until(() => phaseB(b) === "done");
}

describe("pairing: happy paths", () => {
  it("typed code: A shows a code, B joins, A confirms and delivers, B previews and merges", async () => {
    const w = world();
    const awake: boolean[] = [];
    const devA = await pairedDevice(w, { tasks: ["t-1", "t-2", "t-3"], lists: ["Werk", "Privé"] });
    const devB = device(w, { tasks: ["b-1"] });
    const A = initiator(w, devA, { awake });
    const B = responder(w, devB);

    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const v = A.getView();
    if (v.phase !== "showing") throw new Error();
    expect(v.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(v.link).toBe(pairLink(v.code));
    expect(v.expiresAt - w.clock.now()).toBe(600_000);
    expect(awake).toEqual([true]);

    void B.submit(formatCode(v.code).toLowerCase());
    await w.clock.until(() => phaseB(B) === "preview");
    const p = B.getView();
    if (p.phase !== "preview") throw new Error();
    expect(p.preview.counts).toEqual({ tasks: 3, moments: 0, lists: expect.any(Number) });
    expect(p.preview.listNames).toEqual(expect.arrayContaining(["Werk", "Privé"]));
    expect(p.preview.empty).toBe(false);
    expect(devB.engine.pairedSpace()).toBeNull(); // nothing stored before the explicit confirm

    await B.confirm();
    await w.clock.until(() => phaseB(B) === "done" && phaseA(A) === "done");
    const space = devA.engine.pairedSpace();
    expect(devB.engine.pairedSpace()).toBe(space);
    expect(JSON.parse(devB.storage.getItem(KEYS.sync)!).master).toBe(JSON.parse(devA.storage.getItem(KEYS.sync)!).master);
    expect(Object.keys(devB.store.getState().db.tasks).sort()).toEqual(["b-1", "t-1", "t-2", "t-3"]);
    expect(awake).toEqual([true, false]);
    expect([...w.fake.rows.values()][0].state).toBe("fetched");
    expect(calls(w, "close")).toHaveLength(0); // never closed after fetched (B may fetch again)
    // The master never reaches the server: not in any call.
    const master = JSON.parse(devA.storage.getItem(KEYS.sync)!).master as string;
    expect(JSON.stringify(w.server.log)).not.toContain(master);
  });

  it("QR: the scanned link carries the same code and leads to the same flow", async () => {
    const w = world();
    const devA = await pairedDevice(w, { tasks: ["t-1"] });
    const devB = device(w);
    const A = initiator(w, devA);
    const B = responder(w, devB);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const v = A.getView();
    if (v.phase !== "showing") throw new Error();
    const scanned = parseScanned(v.link);
    if (scanned.kind !== "code") throw new Error("not a code");
    void B.submit(scanned.code.code);
    await completeB(w, B);
    await w.clock.until(() => phaseA(A) === "done");
    expect(devB.engine.pairedSpace()).toBe(devA.engine.pairedSpace());
  });

  it("an unpaired A creates the space first and shows the code only after its push", async () => {
    const w = world();
    const devA = device(w, { tasks: ["t-1"] });
    const A = initiator(w, devA);
    const seen: string[] = [];
    A.subscribe(() => seen.push(A.getView().phase));
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    expect(seen).toContain("creating");
    const space = devA.engine.pairedSpace()!;
    const pushedBeforeOpen = w.server.log.findIndex((c) => c.fn === "orbit2_push") < w.server.log.findIndex((c) => c.fn === "orbit2_pair_open");
    expect(pushedBeforeOpen).toBe(true);
    expect(w.server.rows(space).length).toBeGreaterThan(0);
  });

  it("after a failed first push, Nieuwe code pushes before it shows a code (B never sees an empty space)", async () => {
    const w = world();
    const devA = device(w, { tasks: ["t-1", "t-2", "t-3"] });
    let failPush = true;
    w.server.use(async (call, next) => {
      if (failPush && call.fn === "orbit2_push") return new Response(JSON.stringify({ code: "XX000" }), { status: 500 });
      return next();
    });
    const A = initiator(w, devA);
    void A.start();
    await w.clock.until(() => phaseA(A) === "failed");
    expect(A.getView()).toEqual({ phase: "failed", error: "server" });
    expect(devA.engine.pairedSpace()).not.toBeNull(); // the space exists, its first push did not land
    // Still failing: the retry shows the push error again, never a code.
    void A.start();
    await w.clock.until(() => phaseA(A) === "failed");
    expect(calls(w, "open")).toHaveLength(0);
    // Server back: the retry pushes first, then shows a code; B's preview has A's data.
    failPush = false;
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const devB = device(w);
    const B = responder(w, devB);
    void B.submit(codeOf(A));
    await w.clock.until(() => phaseB(B) === "preview");
    const p = B.getView();
    if (p.phase !== "preview") throw new Error();
    expect(p.preview.empty).toBe(false);
    expect(p.preview.counts.tasks).toBe(3);
  });

  it("an empty space previews as empty and joins with Koppelen", async () => {
    const w = world();
    const devA = device(w);
    const devB = device(w, { tasks: ["b-1"] });
    const A = initiator(w, devA);
    const B = responder(w, devB);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    void B.submit(codeOf(A));
    await w.clock.until(() => phaseB(B) === "preview");
    const p = B.getView();
    expect(p.phase === "preview" && p.preview.empty).toBe(true);
    await B.confirm();
    await w.clock.until(() => phaseB(B) === "done" && phaseA(A) === "done");
    await devB.engine.idle();
    expect(w.server.rows(devB.engine.pairedSpace()!).length).toBeGreaterThan(2); // B's own data went up
  });
});

describe("pairing: wrong codes", () => {
  it("wrong PRS: A rejects and shows a new code by itself; B is told to type the new code", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const devB = device(w);
    const A = initiator(w, devA);
    const B = responder(w, devB);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const first = codeOf(A);
    void B.submit(typo(first));
    await w.clock.until(() => {
      const v = A.getView();
      return v.phase === "showing" && v.code !== first;
    });
    const v = A.getView();
    expect(v.phase === "showing" && v.notice).toBe("rejected");
    expect(w.fake.rows.get(first.slice(0, 3))!.state).toBe("rejected");
    await w.clock.until(() => phaseB(B) === "entry");
    expect(B.getView()).toEqual({ phase: "entry", prefill: "", error: "code-rejected", clear: true });
    // The new code works.
    void B.submit(codeOf(A));
    await completeB(w, B);
    await w.clock.until(() => phaseA(A) === "done");
    expect(devB.engine.pairedSpace()).toBe(devA.engine.pairedSpace());
  });

  it(`after ${MAX_REJECTS} rejected attempts in a row A stops; a new start works again`, async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const devB = device(w);
    const A = initiator(w, devA);
    const B = responder(w, devB);
    void A.start();
    for (let i = 0; i < MAX_REJECTS; i++) {
      await w.clock.until(() => phaseA(A) === "showing");
      const code = codeOf(A);
      void B.submit(typo(code));
      await w.clock.until(() => phaseB(B) === "entry" && (phaseA(A) !== "showing" || codeOf(A) !== code));
    }
    expect(A.getView()).toEqual({ phase: "failed", error: "too-many" });
    expect(calls(w, "open")).toHaveLength(MAX_REJECTS);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    expect(A.getView()).toMatchObject({ phase: "showing", notice: null });
  });

  it("a typo in L: B hears 'gone' from peek and never joins (no guess used); A's code stays open", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const devB = device(w);
    const A = initiator(w, devA);
    const B = responder(w, devB);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const code = codeOf(A);
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const wrongL = [...alphabet].map((c) => c + code.slice(1, 3)).find((l) => !w.fake.rows.has(l))!;
    await B.submit(wrongL + code.slice(3));
    expect(B.getView()).toMatchObject({ phase: "entry", error: "code-gone", clear: false });
    expect(calls(w, "join")).toHaveLength(0);
    expect(w.fake.rows.get(code.slice(0, 3))!.state).toBe("open");
    expect(phaseA(A)).toBe("showing");
  });

  it("format errors are caught before any network call", async () => {
    const w = world();
    const B = responder(w, device(w));
    for (const input of ["K7PO-M3TZ", "1234", "K7PQ-M3T", ""]) {
      await B.submit(input);
      expect(B.getView()).toMatchObject({ phase: "entry", error: "code-format", prefill: input });
    }
    expect(w.server.log.filter((c) => c.fn.startsWith("orbit2_pair_"))).toHaveLength(0);
  });

  it("an invalid Ya (identity or undecodable) makes B refuse without joining", async () => {
    for (const bad of [toB64u(new Uint8Array(32)), "Kzxrjk84AOeu9oZAJbTtebxZkRfkJ8Qb1H2T1lS0pRw" /* draft Y_i1 */, "short"]) {
      const w = world();
      const devA = await pairedDevice(w);
      const A = initiator(w, devA);
      const B = responder(w, device(w));
      void A.start();
      await w.clock.until(() => phaseA(A) === "showing");
      const off = rewrite(w, "peek", (body) => ({ ...body, msg_a: bad }));
      await B.submit(codeOf(A));
      off();
      expect(B.getView()).toMatchObject({ phase: "entry", error: "code-gone" });
      expect(calls(w, "join")).toHaveLength(0);
    }
  });

  it("an invalid Yb counts as a wrong code: A rejects and opens a new one", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const A = initiator(w, devA);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const code = codeOf(A);
    const row = w.fake.rows.get(code.slice(0, 3))!;
    // A fake B joins with the identity element and garbage tag.
    const evil = createRelay(w.server.client());
    expect((await evil.join(row.lookup, row.nonce, toB64u(new Uint8Array(32)), toB64u(randomBytes(64)))).state).toBe("joined");
    await w.clock.until(() => phaseA(A) === "showing" && codeOf(A) !== code);
    expect(A.getView()).toMatchObject({ notice: "rejected" });
    expect(row.state).toBe("rejected");
  });
});

describe("pairing: network trouble and patience", () => {
  it("lost responses for join, deliver and fetch are retried idempotently", async () => {
    const w = world();
    const devA = await pairedDevice(w, { tasks: ["t-1"] });
    const devB = device(w);
    const A = initiator(w, devA);
    const B = responder(w, devB);
    loseFirstResponse(w, (c) => c.fn === "orbit2_pair_join");
    loseFirstResponse(w, (c) => c.fn === "orbit2_pair_deliver");
    loseFirstResponse(w, (c, body) => c.fn === "orbit2_pair_fetch" && body.state === "fetched");
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    void B.submit(codeOf(A));
    await completeB(w, B);
    await w.clock.until(() => phaseA(A) === "done");
    expect(calls(w, "join")).toHaveLength(2);
    expect(calls(w, "deliver").length).toBeGreaterThanOrEqual(2);
    expect(devB.engine.pairedSpace()).toBe(devA.engine.pairedSpace());
  });

  it("A stops polling for 6 minutes (screen off) and resumes before expiry: pairing still completes", async () => {
    const w = world();
    const devA = await pairedDevice(w, { tasks: ["t-1"] });
    const devB = device(w);
    let frozenUntil = 0;
    const base = devA.relay;
    const sleepy: Relay = {
      ...base,
      poll: async (...args) => {
        if (w.clock.now() < frozenUntil) await w.clock.sleep(frozenUntil - w.clock.now());
        return base.poll(...args);
      },
    };
    const A = initiator(w, devA, { relay: sleepy });
    const B = responder(w, devB);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const t0 = w.clock.now();
    frozenUntil = t0 + 6 * MIN;
    void B.submit(codeOf(A));
    await w.clock.until(() => phaseB(B) === "waiting");
    await w.clock.until(() => w.clock.now() >= t0 + MIN);
    expect(B.getView()).toMatchObject({ phase: "waiting", hint: true });
    await w.clock.until(() => phaseB(B) === "preview");
    expect(w.clock.now()).toBeGreaterThanOrEqual(t0 + 6 * MIN);
    await B.confirm();
    await w.clock.until(() => phaseB(B) === "done" && phaseA(A) === "done");
  });

  it("B waits until the server's expiry (not a fixed 90 s), then says the code is gone", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const base = devA.relay;
    const never: Relay = { ...base, poll: () => new Promise(() => {}) }; // A's screen stays off
    const A = initiator(w, devA, { relay: never });
    const B = responder(w, device(w));
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const t0 = w.clock.now();
    void B.submit(codeOf(A));
    await w.clock.until(() => phaseB(B) === "waiting");
    await w.clock.until(() => w.clock.now() >= t0 + HINT_MS - 1500);
    expect(B.getView()).toMatchObject({ phase: "waiting" });
    await w.clock.until(() => w.clock.now() >= t0 + 5 * MIN);
    expect(B.getView()).toMatchObject({ phase: "waiting", hint: true });
    await w.clock.until(() => phaseB(B) === "entry");
    expect(B.getView()).toMatchObject({ error: "code-gone" });
    expect(w.clock.now()).toBeGreaterThanOrEqual(t0 + 10 * MIN);
    expect(w.clock.now()).toBeLessThan(t0 + 11 * MIN);
  });

  it("network errors while polling back off and recover; A keeps its code", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const A = initiator(w, devA);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const code = codeOf(A);
    let down = true;
    w.server.use(async (call, next) => {
      if (down && call.fn === "orbit2_pair_poll") throw new TypeError("fetch failed");
      return next();
    });
    await w.clock.until(() => A.getView().phase === "showing" && (A.getView() as { retrying: boolean }).retrying);
    const failedPolls = () => w.server.log.filter((c) => c.fn === "orbit2_pair_poll").length;
    const before = failedPolls();
    await w.clock.advance(30_000);
    expect(failedPolls()).toBe(before); // the failing polls never reached the handler
    down = false;
    await w.clock.until(() => A.getView().phase === "showing" && !(A.getView() as { retrying: boolean }).retrying);
    expect(codeOf(A)).toBe(code);
  });

  it("a failed staging pull can be retried without joining again", async () => {
    const w = world();
    const devA = await pairedDevice(w, { tasks: ["t-1"] });
    const devB = device(w);
    const A = initiator(w, devA);
    const B = responder(w, devB);
    let failCheck = true;
    w.server.use(async (call, next) => {
      if (failCheck && call.fn === "orbit2_check") {
        failCheck = false;
        throw new TypeError("fetch failed");
      }
      return next();
    });
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    void B.submit(codeOf(A));
    await w.clock.until(() => phaseB(B) === "failed");
    expect(B.getView()).toEqual({ phase: "failed", error: "offline", canRetry: true });
    await B.retry();
    await w.clock.until(() => phaseB(B) === "preview");
    await B.confirm();
    await w.clock.until(() => phaseB(B) === "done");
    expect(calls(w, "join")).toHaveLength(1);
  });

  it("wake() polls at once instead of waiting for the next interval", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const A = initiator(w, devA);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    await w.clock.settle();
    const n = calls(w, "poll").length;
    A.wake();
    await w.clock.settle(12);
    expect(calls(w, "poll").length).toBe(n + 1);
  });
});

describe("pairing: ends and guards", () => {
  it("superseded: another window of the same space makes a new code", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const A1 = initiator(w, devA);
    const A2 = initiator(w, devA);
    void A1.start();
    await w.clock.until(() => phaseA(A1) === "showing");
    void A2.start();
    await w.clock.until(() => phaseA(A1) === "failed" && phaseA(A2) === "showing");
    expect(A1.getView()).toEqual({ phase: "failed", error: "superseded" });
  });

  it("expiry: nobody joins within 10 minutes; Nieuwe code opens a fresh one", async () => {
    const w = world();
    const awake: boolean[] = [];
    const devA = await pairedDevice(w);
    const A = initiator(w, devA, { awake });
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const first = codeOf(A);
    const t0 = w.clock.now();
    await w.clock.until(() => phaseA(A) === "failed");
    expect(A.getView()).toEqual({ phase: "failed", error: "expired" });
    expect(w.clock.now() - t0).toBeGreaterThanOrEqual(10 * MIN);
    expect(w.clock.now() - t0).toBeLessThan(10 * MIN + 5_000);
    expect(awake).toEqual([true, false]);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    expect(codeOf(A)).not.toBe(first);
  });

  it("loopback: B refuses the code this device is showing, before any network call", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const A = initiator(w, devA);
    const B = responder(w, device(w), { ownCode: () => A.currentCode() });
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    await B.submit(formatCode(codeOf(A)));
    expect(B.getView()).toMatchObject({ phase: "entry", error: "loopback" });
    expect(calls(w, "peek")).toHaveLength(0);
  });

  it("already paired: B refuses without asking the server", async () => {
    const w = world();
    const B = responder(w, await pairedDevice(w));
    await B.submit("K7PQ-M3TZ");
    expect(B.getView()).toMatchObject({ phase: "entry", error: "already-paired" });
    expect(calls(w, "peek")).toHaveLength(0);
  });

  it("StrictMode-style double start and double subscribe open exactly one session", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    const A = initiator(w, devA);
    const un1 = A.subscribe(() => {});
    const un2 = A.subscribe(() => {});
    un1();
    void A.start();
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    void A.start();
    await w.clock.settle();
    expect(calls(w, "open")).toHaveLength(1);
    un2();
  });

  it("cancel closes the open row; pagehide closes with keepalive", async () => {
    const w = world();
    const keepalive: (boolean | undefined)[] = [];
    const devA = await pairedDevice(w, { keepalive });
    const A = initiator(w, devA);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const l1 = codeOf(A).slice(0, 3);
    A.cancel();
    expect(A.getView()).toEqual({ phase: "idle" });
    await w.clock.settle();
    expect(w.fake.rows.get(l1)!.state).toBe("closed");
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    const l2 = codeOf(A).slice(0, 3);
    A.cancel({ keepalive: true });
    await w.clock.settle();
    expect(w.fake.rows.get(l2)!.state).toBe("closed");
    expect(keepalive).toEqual([false, true]);
    // A cancelled A never polls again.
    const n = calls(w, "poll").length;
    await w.clock.advance(MIN);
    expect(calls(w, "poll")).toHaveLength(n);
  });

  it("B cancelled in the preview drops the staging area and stores nothing", async () => {
    const w = world();
    const devA = await pairedDevice(w, { tasks: ["t-1"] });
    const devB = device(w);
    const A = initiator(w, devA);
    const B = responder(w, devB);
    void A.start();
    await w.clock.until(() => phaseA(A) === "showing");
    void B.submit(codeOf(A));
    await w.clock.until(() => phaseB(B) === "preview");
    B.cancel();
    expect(B.getView()).toEqual({ phase: "idle" });
    await expect(devB.engine.commitJoin()).rejects.toMatchObject({ kind: "pair-failed" });
    expect(devB.engine.pairedSpace()).toBeNull();
    expect(devB.store.getState().db.tasks["t-1"]).toBeUndefined();
  });

  it("server-outdated (relay functions missing) is reported, not retried forever", async () => {
    const w = world();
    const devA = await pairedDevice(w);
    w.server.define("orbit2_pair_open", ["nope"], () => ({}));
    const A = initiator(w, devA);
    await A.start();
    expect(A.getView()).toEqual({ phase: "failed", error: "server-outdated" });
    const B = responder(w, device(w));
    w.server.define("orbit2_pair_peek", ["nope"], () => ({}));
    await B.submit("K7PQ-M3TZ");
    expect(B.getView()).toMatchObject({ phase: "entry", error: "server-outdated" });
  });

  it("parseCode is what both sides agree on", () => {
    expect(parseCode("k7pq m3tz")?.code).toBe("K7PQM3TZ");
  });
});
