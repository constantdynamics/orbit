// The RPC client (§5.3) and the in-memory fake server (§4 semantics).
import { describe, expect, it } from "vitest";
import { randomBytes, toB64u } from "../bytes";
import { type WireDoc } from "../codec";
import { SyncError } from "../errors";
import { newMaster, keysFor } from "../keys";
import { FAKE_URL, FakeServer, gate } from "../testing/fakeServer";
import { createRpcClient, createTransport, isAbortError, SUPABASE_ANON_KEY, SUPABASE_URL } from "../transport";

const auth = () => toB64u(randomBytes(32));
const k = (i: number) => `k${String(i).padStart(31, "0")}`;
const ts = (sec: number) => new Date(Date.UTC(2026, 11, 4, 8, 0, sec)).toISOString();
const doc = (i: number, sec = 0, blob = `1.${"A".repeat(40)}`): WireDoc => ({ k: k(i), updated_at: ts(sec), blob });

async function kindOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "resolved";
  } catch (e) {
    return e instanceof SyncError ? e.kind : isAbortError(e) ? "AbortError" : String(e);
  }
}

describe("RPC client", () => {
  it("POSTs JSON to <url>/rest/v1/rpc/<fn> with the anon key headers", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const client = createRpcClient({
      url: "https://example.test/",
      fetch: async (url, init) => {
        seen.push({ url, init });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });
    expect(await client.rpc("orbit2_check", { p_space: "s", p_auth: "a" })).toEqual({ ok: true });
    expect(seen[0].url).toBe("https://example.test/rest/v1/rpc/orbit2_check");
    expect(seen[0].init.method).toBe("POST");
    expect(JSON.parse(String(seen[0].init.body))).toEqual({ p_space: "s", p_auth: "a" });
    const h = seen[0].init.headers as Record<string, string>;
    expect(h.apikey).toBe(SUPABASE_ANON_KEY);
    expect(h.Authorization).toBe(`Bearer ${SUPABASE_ANON_KEY}`);
    expect(h["Content-Type"]).toBe("application/json");
  });

  it("defaults to the Orbit Supabase project and its public anon key", () => {
    expect(SUPABASE_URL).toBe("https://wmdopfocqufsquzvemka.supabase.co");
    expect(JSON.parse(Buffer.from(SUPABASE_ANON_KEY.split(".")[1], "base64url").toString())).toMatchObject({ ref: "wmdopfocqufsquzvemka", role: "anon" });
  });

  it("an external abort rejects with AbortError (not a SyncError), also when already aborted", async () => {
    const never = createRpcClient({
      url: "https://x.test",
      fetch: (_u, init) => new Promise((_r, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")))),
    });
    const c = new AbortController();
    const p = never.rpc("orbit2_check", {}, { signal: c.signal });
    c.abort();
    expect(await kindOf(p)).toBe("AbortError");
    expect(await kindOf(never.rpc("orbit2_check", {}, { signal: c.signal }))).toBe("AbortError");
  });

  it("times out with SyncError('timeout') and an empty 2xx body is null", async () => {
    let aborted = false;
    const slow = createRpcClient({
      url: "https://x.test",
      timeoutMs: 10,
      fetch: (_u, init) =>
        new Promise((_r, rej) =>
          init.signal?.addEventListener("abort", () => {
            aborted = true;
            rej(new DOMException("Aborted", "AbortError"));
          }),
        ),
    });
    expect(await kindOf(slow.rpc("orbit2_check", {}))).toBe("timeout");
    expect(aborted).toBe(true);
    const empty = createRpcClient({ url: "https://x.test", fetch: async () => new Response("", { status: 200 }) });
    expect(await empty.rpc("orbit2_delete_space", {})).toBeNull();
  });

  it("typed wrappers reject malformed responses as server errors", async () => {
    const reply = (body: unknown) => createTransport(createRpcClient({ url: "https://x.test", fetch: async () => new Response(JSON.stringify(body), { status: 200 }) }));
    expect(await kindOf(reply({ space: "A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11" }).createSpace(auth()))).toBe("server");
    expect(await kindOf(reply({ docs: 1, bytes: 2 }).check("s", "a"))).toBe("server");
    expect(await kindOf(reply({ results: ["ok"], rev: 1 }).push("s", "a", [doc(1), doc(2)]))).toBe("server");
    expect(await kindOf(reply({ results: ["ok", "maybe"], rev: 1 }).push("s", "a", [doc(1), doc(2)]))).toBe("server");
    expect(await kindOf(reply({ docs: [{ k: "x" }], rev: 1, more: false }).pull("s", "a", 0, 500))).toBe("server");
    expect(await kindOf(reply([]).check("s", "a"))).toBe("server");
  });
});

describe("fake server (§4 semantics)", () => {
  async function setup() {
    const server = new FakeServer();
    const t = server.transport();
    const a = auth();
    const { space } = await t.createSpace(a);
    return { server, t, a, space };
  }

  it("create_space returns a canonical uuid; check validates the auth", async () => {
    const { server, t, a, space } = await setup();
    expect(space).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await t.check(space, a)).toEqual({ docs: 0, bytes: 0, rev: 0 });
    expect(await kindOf(t.check(space, auth()))).toBe("auth");
    expect(await kindOf(t.check(space, "short"))).toBe("auth");
    expect(await kindOf(t.check("00000000-0000-4000-8000-000000000000", a))).toBe("auth");
    expect(await kindOf(t.createSpace("bad auth"))).toBe("server"); // 22023
    expect(await kindOf(t.createSpace(a))).toBe("server"); // same hash: unique violation
    expect(server.log.map((c) => c.fn)).toContain("orbit2_check");
  });

  it("create_space is rate-limited to 30 per hour (OR429)", async () => {
    const server = new FakeServer();
    let now = Date.UTC(2026, 11, 4, 8, 0, 0);
    server.now = () => now;
    const t = server.transport();
    for (let i = 0; i < 30; i++) await t.createSpace(auth());
    expect(await kindOf(t.createSpace(auth()))).toBe("rate");
    now += 3_600_000;
    expect(await kindOf(t.createSpace(auth()))).toBe("resolved");
  });

  it("push gives one result per item in order and bumps the space rev by n (item i ⇒ base + i)", async () => {
    const { server, t, a, space } = await setup();
    const first = await t.push(space, a, [doc(1, 10), doc(2, 10)]);
    expect(first).toEqual({ results: ["ok", "ok"], rev: 2 });
    const res = await t.push(space, a, [
      doc(1, 10), // same updated_at ⇒ ok (no-op)
      doc(2, 5), // stored is newer ⇒ stale
      doc(1, 11, `1.${"B".repeat(40)}`), // newer ⇒ ok (update)
      { k: "short", updated_at: ts(1), blob: "1.AAAA" }, // bad k
      { k: k(3), updated_at: "2026-12-04T08:00:00Z", blob: "1.AAAA" }, // non-canonical timestamp
      { k: k(4), updated_at: ts(1), blob: "2.AAAA" }, // blob must be format 1
      { k: k(5), updated_at: ts(1), blob: `1.${"A".repeat(65_535)}` }, // > 65 536 chars
      "not an object" as unknown as WireDoc,
    ]);
    expect(res.results).toEqual(["ok", "stale", "ok", "invalid", "invalid", "invalid", "invalid", "invalid"]);
    expect(res.rev).toBe(10);
    const rows = server.rows(space);
    expect(rows.map((r) => [r.k, r.rev])).toEqual([
      [k(2), 2],
      [k(1), 5], // base 2 + item index 2 + 1
    ]);
    expect(await t.check(space, a)).toMatchObject({ docs: 2, rev: 10 });
  });

  it("compares timestamps like COLLATE \"C\" and never lets an older or equal copy win", async () => {
    const { server, t, a, space } = await setup();
    await t.push(space, a, [{ k: k(1), updated_at: "2026-12-04T08:00:00.010Z", blob: "1.AAAA" }]);
    expect((await t.push(space, a, [{ k: k(1), updated_at: "2026-12-04T08:00:00.009Z", blob: "1.BBBB" }])).results).toEqual(["stale"]);
    expect((await t.push(space, a, [{ k: k(1), updated_at: "2026-12-04T08:00:00.010Z", blob: "1.CCCC" }])).results).toEqual(["ok"]);
    expect(server.rows(space)[0].blob).toBe("1.AAAA"); // equal timestamp is a no-op
    expect((await t.push(space, a, [{ k: k(1), updated_at: "2026-12-04T08:00:00.011Z", blob: "1.DDDD" }])).results).toEqual(["ok"]);
    expect(server.rows(space)[0].blob).toBe("1.DDDD");
  });

  it("rejects timestamps more than 5 minutes in the server's future with `clock`", async () => {
    const { server, t, a, space } = await setup();
    const now = Date.UTC(2026, 11, 4, 8, 0, 0);
    server.now = () => now;
    const at = (ms: number) => new Date(now + ms).toISOString();
    const r = await t.push(space, a, [
      { k: k(1), updated_at: at(5 * 60_000), blob: "1.AAAA" },
      { k: k(2), updated_at: at(5 * 60_000 + 1), blob: "1.AAAA" },
    ]);
    expect(r.results).toEqual(["ok", "clock"]);
  });

  it("enforces per-space quotas only on inserts and growth", async () => {
    const { server, t, a, space } = await setup();
    server.limits.docOverhead = 0; // blob characters only here; the row charge has its own test
    server.limits.spaceDocs = 2;
    server.limits.spaceBytes = 200;
    expect((await t.push(space, a, [doc(1, 1), doc(2, 1), doc(3, 1)])).results).toEqual(["ok", "ok", "quota"]);
    // Updates that do not grow are always allowed, also at the cap.
    expect((await t.push(space, a, [doc(1, 2, "1.AAAA")])).results).toEqual(["ok"]);
    // Growth past the byte cap is refused, growth below it is allowed.
    expect((await t.push(space, a, [doc(1, 3, `1.${"A".repeat(300)}`)])).results).toEqual(["quota"]);
    expect((await t.push(space, a, [doc(1, 3, `1.${"A".repeat(100)}`)])).results).toEqual(["ok"]);
    expect(await t.check(space, a)).toMatchObject({ docs: 2, bytes: 102 + 42 });
    // The global cap counts every space.
    server.limits.spaceBytes = 1e9;
    server.limits.totalBytes = server.totals.bytes + 10;
    server.limits.spaceDocs = 100;
    expect((await t.push(space, a, [doc(9, 1, `1.${"A".repeat(20)}`)])).results).toEqual(["quota"]);
  });

  it("charges every stored doc its blob plus a row overhead (storage, as in the SQL)", async () => {
    const { server, t, a, space } = await setup();
    const ovh = server.limits.docOverhead;
    expect(ovh).toBeGreaterThanOrEqual(300);
    server.limits.spaceBytes = 3 * (3 + ovh);
    const tiny = (i: number, sec = 0, blob = "1.A") => doc(i, sec, blob);
    expect((await t.push(space, a, [tiny(1), tiny(2), tiny(3), tiny(4)])).results).toEqual(["ok", "ok", "ok", "quota"]);
    expect((await t.push(space, a, [tiny(1, 1, "1.AB")])).results).toEqual(["quota"]);
    expect((await t.push(space, a, [tiny(1, 1, "1.B")])).results).toEqual(["ok"]);
    expect(await t.check(space, a)).toMatchObject({ docs: 3, bytes: 9 });
    expect(server.totals).toEqual({ bytes: 9, docs: 3 });
    server.limits.spaceBytes = 1e9;
    server.limits.totalBytes = 9 + 4 * (3 + ovh);
    expect((await t.push(space, a, [tiny(5), tiny(6)])).results).toEqual(["ok", "quota"]);
  });

  it("refuses calls with more than 500 items or more than 1 MB of p_docs (OR413)", async () => {
    const { t, a, space } = await setup();
    expect(await kindOf(t.push(space, a, Array.from({ length: 501 }, (_, i) => doc(i))))).toBe("server");
    expect(await kindOf(t.push(space, a, Array.from({ length: 17 }, (_, i) => doc(i, 0, `1.${"A".repeat(65_000)}`))))).toBe("server");
    expect((await t.push(space, a, Array.from({ length: 500 }, (_, i) => doc(i)))).results).toHaveLength(500);
  });

  it("pulls by rev with a clamped limit, a ~1 MB cap (at least one row) and `more`", async () => {
    const { t, a, space } = await setup();
    await t.push(space, a, Array.from({ length: 30 }, (_, i) => doc(i)));
    const p1 = await t.pull(space, a, 0, 10);
    expect(p1.docs.map((d) => d.rev)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(p1).toMatchObject({ rev: 10, more: true });
    const p2 = await t.pull(space, a, 25, 500);
    expect(p2.docs.map((d) => d.rev)).toEqual([26, 27, 28, 29, 30]);
    expect(p2).toMatchObject({ rev: 30, more: false });
    expect(await t.pull(space, a, 30, 500)).toEqual({ docs: [], rev: 30, more: false });
    expect((await t.pull(space, a, 0, 0)).docs).toHaveLength(1); // clamped to 1
    expect((await t.pull(space, a, 0, 10_000)).docs).toHaveLength(30); // clamped to 500
    // ~1 MB of blob text per page, but always at least one row.
    await t.push(space, a, Array.from({ length: 20 }, (_, i) => doc(100 + i, 1, `1.${"Z".repeat(65_000)}`)).slice(0, 15));
    await t.push(space, a, Array.from({ length: 5 }, (_, i) => doc(200 + i, 1, `1.${"Z".repeat(65_000)}`)));
    const big = await t.pull(space, a, 30, 500);
    expect(big.docs.length).toBe(16);
    expect(big.more).toBe(true);
    const all = await t.pull(space, a, big.rev, 500);
    expect(all.docs.length).toBe(4);
    expect(all.more).toBe(false);
  });

  it("delete_space cascades and updates the totals", async () => {
    const { server, t, a, space } = await setup();
    const cascaded: string[] = [];
    server.onDeleteSpace((id) => cascaded.push(id));
    await t.push(space, a, [doc(1), doc(2)]);
    expect(server.totals.bytes).toBeGreaterThan(0);
    await t.deleteSpace(space, a);
    expect(server.totals.bytes).toBe(0);
    expect(cascaded).toEqual([space]);
    expect(await kindOf(t.check(space, a))).toBe("auth");
  });

  it("cleans up empty spaces after a day and idle spaces after 400 days (inside create_space)", async () => {
    const server = new FakeServer();
    let now = Date.UTC(2026, 0, 1);
    server.now = () => now;
    const t = server.transport();
    const empty = await t.createSpace(auth());
    const a = auth();
    const used = await t.createSpace(a);
    expect((await t.push(used.space, a, [{ k: k(1), updated_at: new Date(now).toISOString(), blob: "1.AAAA" }])).results).toEqual(["ok"]);
    now += 2 * 86_400_000;
    await t.createSpace(auth());
    expect(server.spaces.has(empty.space)).toBe(false);
    expect(server.spaces.has(used.space)).toBe(true);
    now += 401 * 86_400_000;
    await t.createSpace(auth());
    expect(server.spaces.has(used.space)).toBe(false);
  });

  it("unknown functions or argument names give PGRST202 like PostgREST", async () => {
    const { server, a, space } = await setup();
    const c = server.client();
    expect(await kindOf(c.rpc("orbit2_make_code", { p_space: space, p_secret: a }))).toBe("server-outdated");
    expect(await kindOf(c.rpc("orbit2_check", { p_space: space, p_secret: a }))).toBe("server-outdated");
    expect(await kindOf(c.rpc("orbit2_pull", { p_space: space, p_auth: a, p_since: 0 }))).toBe("resolved"); // p_limit has a default
  });

  it("can be extended with new functions, middleware and gates (for the relay, §6.3)", async () => {
    const { server, a, space } = await setup();
    server.define("orbit2_echo", ["p_space", "p_auth", "p_x"], async (args) => {
      await server.authenticate(args.p_space, args.p_auth);
      server.rateLimit("echo", 1, 60_000);
      return { x: args.p_x };
    });
    const c = server.client();
    expect(await c.rpc("orbit2_echo", { p_space: space, p_auth: a, p_x: 1 })).toEqual({ x: 1 });
    expect(await kindOf(c.rpc("orbit2_echo", { p_space: space, p_auth: a, p_x: 2 }))).toBe("rate");
    const g = gate((call) => call.fn === "orbit2_check");
    const off = server.use(g.mw);
    const p = c.rpc("orbit2_check", { p_space: space, p_auth: a });
    await g.reached();
    expect(g.held[0].call.args).toMatchObject({ p_space: space });
    g.release();
    expect(await p).toMatchObject({ docs: 0 });
    off();
    expect(FAKE_URL).toMatch(/^https:/);
  });

  it("speaks to the engine's real keys: auth is stored only as sha256", async () => {
    const server = new FakeServer();
    const keys = await keysFor(newMaster());
    const { space } = await server.transport().createSpace(keys.auth);
    const stored = server.spaces.get(space)!.secretHash;
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toContain(keys.auth);
  });
});
