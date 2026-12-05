// Integration test of the E2E sync against REAL Postgres (package S4).
//
// The real RPC transport talks to scripts/dev/rpc-shim.mjs (PostgREST-compatible) in front of a LOCAL database
// with supabase/migrations/20261204000000_orbit2_e2e_sync.sql applied. Real WebCrypto, real CPace, the real
// engine and the real pairing machines run for several devices, each with its own MemoryStorage and store.
//
// Off by default (skipped in `npx vitest run`). To run it:
//   1. a local database with the migration (see supabase/README-orbit2.md, "Integration test"), e.g. orbit_it
//   2. node scripts/dev/rpc-shim.mjs --db orbit_it --port 8790 &
//   3. ORBIT_IT_URL=http://127.0.0.1:8790 ORBIT_IT_DB=orbit_it npx vitest run src/sync/__tests__/backend.it.test.ts
// psql (PGHOST/PGPORT/PGUSER; defaults /home/postgres/pgtest, 54329, postgres) inspects and tampers with rows:
// a corrupted blob, a shifted expiry, the "no plaintext on the server" scan. It also clears the global rate-limit
// counters before the run so the suite can be repeated within an hour. LOCAL ONLY: the URL must be a loopback
// address, so this file can never write to the real Supabase project.
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyCollections, SEED_TIME } from "@/domain/seed";
import type { Collections } from "@/domain/types";
import { KEYS } from "@/store/persist";
import { type AnyDoc, createStore, type OutboxKey, type SyncInfo } from "@/store/store";
import { randomBytes, toB64u } from "../bytes";
import { opaqueKey } from "../codec";
import { createSync } from "../engine";
import { SyncError } from "../errors";
import { type Session } from "../keys";
import { formatCode, randomPrs } from "../pairing/code";
import { CI, createShare, prsBytes } from "../pairing/cpace";
import { createInitiator, type Initiator, type InitiatorView } from "../pairing/initiator";
import { createRelay } from "../pairing/relay";
import { createResponder, type Responder, type ResponderView } from "../pairing/responder";
import { MemoryStorage } from "../testing/memoryStorage";
import { createRpcClient, createTransport, type FetchLike } from "../transport";

const URL = process.env.ORBIT_IT_URL ?? "";
const DB = process.env.ORBIT_IT_DB ?? "orbit_it";
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?$/;
if (URL && !LOCAL.test(URL)) throw new Error("ORBIT_IT_URL must be a loopback URL (local shim only)");
if (!/^[a-z_][a-z0-9_]*$/.test(DB)) throw new Error("ORBIT_IT_DB must be a plain database name");

const PG_ENV = {
  ...process.env,
  PGHOST: process.env.PGHOST ?? "/home/postgres/pgtest",
  PGPORT: process.env.PGPORT ?? "54329",
  PGUSER: process.env.PGUSER ?? "postgres",
};

/** Run SQL on the local test database; values only via psql variables (:'name'). Returns unaligned output. */
function sql(query: string, vars: Record<string, string> = {}): string {
  const args = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", DB];
  for (const [k, v] of Object.entries(vars)) args.push("-v", `${k}=${v}`);
  return execFileSync("psql", args, { input: query, env: PG_ENV, encoding: "utf8" }).trim();
}

const T0 = "2026-12-01T10:00:00.000Z";
/** Pairing poll interval for the test (the app uses 1.5 s). */
const POLL = 150;
const LONG = 90_000;

// Content used anywhere in the test. Long alphanumeric tokens: a raw hit in a blob or key would be a real leak,
// not chance. The "no plaintext" scan (e) looks for all of them, raw and base64url-encoded at every alignment.
const S = {
  task1: { id: "it-task-alfa-0001", title: "ITgeheimTaakAlfaQ7Zx" },
  task2: { id: "it-task-alfa-0002", title: "ITgeheimTaakBetaW3pK", notes: "Tandarts bellen over crème brûlée ITnotitieAlfa9" },
  task3: { id: "it-task-alfa-0003", title: "ITgeheimTaakGammaL8vN" },
  list: { id: "it-list-alfa-0001", name: "ITgeheimeLijstHkR4" },
  moment: { id: "it-moment-alfa-0001", title: "ITafspraakTandartsM2qY" },
  bTask: { id: "it-task-bravo-0001", title: "ITeigenTaakVanBravoP5s" },
  edits: {
    a2: "ITbewerktDoorAlfaV6wE",
    b3notes: "ITnotitieVanBravoJ4tR",
    conflictA: "ITconflictVanAlfaU2nD",
    conflictB: "ITconflictVanBravoC9hF",
  },
  big: { id: "it-task-groot-0001", title: "ITgrootDocumentTitelX3k" },
  big2: { id: "it-task-groot-0002", title: "ITgrootTweedeTitelZ8m" },
  clock: { id: "it-task-klok-0001", title: "ITklokVoorloopTaakR7j" },
  clockOk: { id: "it-task-klok-0002", title: "ITklokBijnaGoedQ2w" },
  xTask: { id: "it-task-xray-0001", title: "ITtaakVanXrayN4b" },
  dTask: { id: "it-task-delta-0001", title: "ITtaakVanDeltaK6c" },
  fTask: { id: "it-task-foxtrot-0001", title: "ITtaakVanFoxtrotM9e" },
  late: { id: "it-task-alfa-0009", title: "ITnaRotatieTaakY5v" },
  year0: { id: "it-task-alfa-0010", title: "ITjaarNulTaakB6x" },
  vol: { prefix: "it-task-vol-", title: "ITvolumeTaakQ4z", edit: "ITvolumeBewerktH8d", quota: "ITquotaTaakT3g" },
  settings: { wake: "05:47", sleep: "22:13", focusMinutes: 37, breakMinutes: 13, custom: "#1A2B3C", dWake: "04:59" },
};

/** Id of the i-th volume task (sections f and g). */
const vid = (i: number) => `${S.vol.prefix}${String(i).padStart(4, "0")}`;

// ---- devices --------------------------------------------------------------------------------------------

type Rpc = { fn: string; args: Record<string, unknown>; status: number; body: unknown; lost?: boolean };
/** Function name → predicate on the response body: the first match is handled by the server, then "lost". */
type Lose = Map<string, (body: unknown) => boolean>;

function logged(log: Rpc[], lose: Lose): FetchLike {
  return async (input, init) => {
    const res = await fetch(input, init);
    const text = await res.clone().text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    const fn = input.slice(input.lastIndexOf("/") + 1);
    const rule = lose.get(fn);
    const lost = !!rule && rule(body);
    log.push({ fn, args: JSON.parse(String(init.body)), status: res.status, body, lost });
    if (lost) {
      lose.delete(fn);
      throw new TypeError("fetch failed"); // the server did the work, the response never arrived
    }
    return res;
  };
}

const stops: (() => void)[] = [];

function task(id: string, title: string, extra: Record<string, unknown> = {}) {
  return { id, createdAt: T0, updatedAt: T0, deletedAt: null, title, notes: "", listId: null, priority: null, due: null, dueTime: null, estimateMin: null, energy: null, recurrence: null, checklist: [], doneAt: null, order: 1, ...extra };
}

function device(name: string, fill?: (db: Collections) => void) {
  const db = emptyCollections();
  fill?.(db);
  const store = createStore();
  store.hydrate(db);
  const outbox = new Set<OutboxKey>();
  store.onCommit((keys) => keys.forEach((k) => outbox.add(k)));
  const storage = new MemoryStorage();
  const log: Rpc[] = [];
  const lose: Lose = new Map();
  const client = createRpcClient({ url: URL, anonKey: "it-anon-key", fetch: logged(log, lose) });
  const transport = createTransport(client);
  const engine = createSync({ store, outbox, persistOutbox: () => storage.setItem(KEYS.outbox, JSON.stringify([...outbox])), storage, transport });
  engine.start();
  stops.push(() => engine.stop());
  const relay = createRelay(client);
  const seen: SyncInfo[] = [];
  store.subscribe(() => {
    const s = store.getState().sync;
    if (seen[seen.length - 1] !== s) seen.push(s);
  });
  return {
    name,
    store,
    outbox,
    storage,
    engine,
    relay,
    transport,
    log,
    lose,
    seen,
    sync: () => store.getState().sync,
    db: () => store.getState().db,
    task: (id: string) => store.getState().db.tasks[id] as AnyDoc | undefined,
    edit(id: string, patch: Record<string, unknown>, opts?: { after?: string }) {
      store.transact((tx) => {
        const prev = tx.get("tasks", id);
        tx.put("tasks", { ...(prev ?? task(id, id)), ...patch, id }, opts);
      });
    },
    remove(id: string) {
      store.transact((tx) => tx.remove("tasks", id));
    },
    initiator(): Initiator {
      const a = createInitiator({ engine, relay, pollMs: POLL });
      stops.push(() => a.cancel());
      return a;
    },
    responder(): Responder {
      const b = createResponder({ engine, relay, pollMs: POLL });
      stops.push(() => b.cancel());
      return b;
    },
    pushes: () => log.filter((c) => c.fn === "orbit2_push"),
    pulls: () => log.filter((c) => c.fn === "orbit2_pull"),
  };
}
type Device = ReturnType<typeof device>;

/** Number of docs a device syncs (8 keyed collections + settings + timer). */
function docCount(db: Collections): number {
  const { meta: _meta, ...colls } = db;
  return Object.values(colls).reduce((n, c) => n + Object.keys(c as object).length, 0) + 2;
}

async function until(cond: () => boolean, what: string, ms = 30_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function viewA<P extends InitiatorView["phase"]>(a: Initiator, phase: P, ms?: number): Promise<Extract<InitiatorView, { phase: P }>> {
  await until(() => {
    const v = a.getView();
    if (v.phase === "failed" && phase !== "failed") throw new Error(`initiator failed: ${v.error}`);
    return v.phase === phase;
  }, `initiator ${phase}`, ms);
  return a.getView() as Extract<InitiatorView, { phase: P }>;
}

async function viewB<P extends ResponderView["phase"]>(b: Responder, phase: P, ms?: number): Promise<Extract<ResponderView, { phase: P }>> {
  await until(() => {
    const v = b.getView();
    if (v.phase === "failed" && phase !== "failed") throw new Error(`responder failed: ${v.error}`);
    if (v.phase === "entry" && v.error && phase !== "entry") throw new Error(`responder back at entry: ${v.error}`);
    return v.phase === phase;
  }, `responder ${phase}`, ms);
  return b.getView() as Extract<ResponderView, { phase: P }>;
}

/** Device a shows a code, device b types it, previews and merges; both machines end in done. */
async function pairVia(a: Device, b: Device) {
  const A = a.initiator();
  const B = b.responder();
  void A.start();
  const shown = await viewA(A, "showing");
  void B.submit(formatCode(shown.code).toLowerCase());
  const { preview } = await viewB(B, "preview");
  expect(b.engine.pairedSpace()).toBeNull(); // nothing is stored before the explicit confirm
  await B.confirm();
  await viewB(B, "done");
  await viewA(A, "done");
  await b.engine.idle();
  return { preview, code: shown.code };
}

const kindOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof SyncError) return e.kind;
    throw e;
  }
  return "resolved";
};

/** A wrong symbol in the password half of a code (the lookup stays right). */
const typo = (code: string) => code.slice(0, 7) + (code[7] === "A" ? "B" : "A");

const row = (space: string, k: string) =>
  sql(`select coalesce((select updated_at || '|' || rev || '|' || blob from orbit2.docs where space_id = :'space' and k = :'k'), '')`, { space, k });
const pairingState = (lookup: string) => sql(`select coalesce((select state from orbit2.pairings where lookup = :'l'), 'none')`, { l: lookup });
const spaceRow = (space: string) => sql(`select coalesce((select doc_count || '|' || rev from orbit2.spaces where id = :'space'), 'none')`, { space });

/** Server bookkeeping: per-space doc_count and bytes, and the global total, match the stored rows. */
const byteInvariants = () =>
  sql(`select coalesce((select bool_and(s.doc_count = coalesce(d.n, 0)) from orbit2.spaces s
                 left join (select space_id, count(*) n from orbit2.docs group by space_id) d on d.space_id = s.id), true)::text
     || '|' || coalesce((select bool_and(s.bytes = coalesce(d.b, 0)) from orbit2.spaces s
                 left join (select space_id, sum(length(blob)) b from orbit2.docs group by space_id) d on d.space_id = s.id), true)::text
     || '|' || (select t.bytes = (select coalesce(sum(bytes), 0) from orbit2.spaces)
                   and t.docs = (select coalesce(sum(doc_count), 0) from orbit2.spaces) from orbit2.totals t)::text`);

/** Every base64url rendering of `s` that would show up in an encoded plaintext, at all three byte alignments. */
function b64Variants(s: string): string[] {
  const bytes = Buffer.from(s, "utf8");
  const out: string[] = [];
  for (let o = 0; o < 3; o++) {
    const enc = Buffer.concat([Buffer.alloc(o, 0x7a), bytes]).toString("base64url");
    const from = Math.ceil((4 * o) / 3);
    const to = Math.floor((8 * (o + bytes.length)) / 6);
    if (to - from >= 12) out.push(enc.slice(from, to));
  }
  return out;
}

/** Needles found in any blob, key or timestamp of orbit2.docs or in any pairing column (all spaces). */
function plaintextHits(needles: string[]): string[] {
  const all = [...new Set(needles.flatMap((n) => [n, ...b64Variants(n)]))];
  const out = sql(
    `select coalesce(string_agg(distinct x.s, ','), '') from jsonb_array_elements_text(:'needles'::jsonb) x(s)
      where exists (select 1 from orbit2.docs d where strpos(d.blob, x.s) > 0 or strpos(d.k, x.s) > 0 or strpos(d.updated_at, x.s) > 0)
         or exists (select 1 from orbit2.pairings p
                     where strpos(concat_ws('|', p.nonce, p.msg_a, p.msg_b, p.tag_b, p.box), x.s) > 0)`,
    { needles: JSON.stringify(all) },
  );
  return out ? out.split(",") : [];
}

function secretNeedles(sessions: Session[]): string[] {
  const words: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") words.push(v);
    else if (typeof v === "number") return;
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(S);
  // Settings as they appear in the plaintext JSON.
  words.push(`"wake":"${S.settings.wake}"`, `"focusMinutes":${S.settings.focusMinutes}`, `"breakMinutes":${S.settings.breakMinutes}`);
  for (const s of sessions) words.push(s.master, s.auth);
  return words.filter((w) => w.length >= 8);
}

// ---- the suite -------------------------------------------------------------------------------------------

describe.runIf(!!URL)("E2E sync against real Postgres (rpc shim + orbit2 migration)", () => {
  let A: Device;
  let B: Device;
  let X: Device;
  let V: Device;
  let first: Session;
  const sessions: Session[] = [];

  beforeAll(async () => {
    // The local shim must answer, and the migration must be there.
    const res = await fetch(`${URL.replace(/\/$/, "")}/rest/v1/rpc/orbit2_pair_peek`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"p_lookup":"ZZZ"}' });
    expect(res.status).toBe(200);
    // Repeatable runs: the global fixed-window rate limits (30 spaces / 60 codes per hour) count every run.
    sql("delete from orbit2.counters");
  });

  afterAll(() => {
    stops.splice(0).reverse().forEach((f) => f());
  });

  describe("a. first device, code pairing, join preview, merge", () => {
    it("A creates the space and the first push is awaited", async () => {
      A = device("A", (db) => {
        db.tasks[S.task1.id] = task(S.task1.id, S.task1.title) as never;
        db.tasks[S.task2.id] = task(S.task2.id, S.task2.title, { notes: S.task2.notes, listId: S.list.id }) as never;
        db.tasks[S.task3.id] = task(S.task3.id, S.task3.title) as never;
        db.lists[S.list.id] = { id: S.list.id, createdAt: T0, updatedAt: T0, deletedAt: null, name: S.list.name, icon: "star", color: null, kind: "tasks", order: 4 } as never;
        db.moments[S.moment.id] = {
          id: S.moment.id, createdAt: T0, updatedAt: T0, deletedAt: null, title: S.moment.title, kind: "once", date: "2026-12-07",
          start: "09:00", end: "10:00", allDay: false, categoryId: "cat-afspraak", icon: null, color: null, notes: "", prep: [], remindAtStart: false,
        } as never;
      });
      // Real settings on A (stamped now); onboarding is device-local and stamps nothing.
      A.store.updateSettings({ onboarded: true });
      expect(A.db().meta.settings.updatedAt).toBe(SEED_TIME);
      const theme = A.db().meta.settings.theme;
      A.store.updateSettings({ wake: S.settings.wake, sleep: S.settings.sleep, focusMinutes: S.settings.focusMinutes, breakMinutes: S.settings.breakMinutes, theme: { ...theme, custom: [S.settings.custom, theme.custom[1]] } });
      expect(A.db().meta.settings.updatedAt > SEED_TIME).toBe(true);

      first = await A.engine.createSpace();
      sessions.push(first);
      expect(A.engine.pairedSpace()).toBe(first.space);
      expect(A.outbox.size).toBe(0);
      const n = docCount(A.db());
      expect(n).toBe(3 + 4 + 5 + 1 + 2);
      expect(spaceRow(first.space)).toBe(`${n}|${n}`);
      expect(A.pushes().map((c) => c.body)).toEqual([{ results: Array(n).fill("ok"), rev: n }]);
      expect(A.sync()).toMatchObject({ phase: "idle", paired: true, errorKind: null, skipped: 0, unsynced: 0 });
    }, LONG);

    it("B types A's code: preview counts match A's data, then the merge converges both ways", async () => {
      B = device("B", (db) => {
        db.tasks[S.bTask.id] = task(S.bTask.id, S.bTask.title) as never;
      });
      B.store.updateSettings({ onboarded: true }); // Welcome dismissed: must not stamp the synced settings doc
      expect(B.db().meta.settings.updatedAt).toBe(SEED_TIME);
      expect(B.db().meta.timer.updatedAt).toBe(SEED_TIME);

      const { preview } = await pairVia(A, B);
      expect(preview.space).toBe(first.space);
      expect(preview.counts).toEqual({ tasks: 3, moments: 1, lists: 4 });
      expect(preview.listNames).toEqual(["Werk", "Privé", "Boodschappen", S.list.name]);
      expect(preview).toMatchObject({ empty: false, skipped: 0, newerFormat: false, rev: docCount(A.db()) });
      expect(B.engine.pairedSpace()).toBe(first.space);

      // B received A's tasks, list and moment; B's own task went up in its first cycle.
      for (const t of [S.task1, S.task2, S.task3]) expect(B.task(t.id)?.title).toBe(t.title);
      expect(B.db().lists[S.list.id]?.name).toBe(S.list.name);
      expect(B.db().moments[S.moment.id]?.title).toBe(S.moment.title);
      expect(B.outbox.size).toBe(0);
      await A.engine.flush();
      expect(A.task(S.bTask.id)?.title).toBe(S.bTask.title);

      // A's real settings are kept on both devices; the device-local fields never travelled.
      const sa = A.db().meta.settings;
      const sb = B.db().meta.settings;
      for (const s of [sa, sb]) {
        expect(s).toMatchObject({ wake: S.settings.wake, sleep: S.settings.sleep, focusMinutes: S.settings.focusMinutes, breakMinutes: S.settings.breakMinutes });
        expect(s.theme.custom[0]).toBe(S.settings.custom);
      }
      expect(sb.updatedAt).toBe(sa.updatedAt);
      expect(sb.onboarded).toBe(true);
      expect(A.db().meta.settings.onboarded).toBe(true);
      const n = docCount(A.db());
      expect(docCount(B.db())).toBe(n);
      expect(spaceRow(first.space).split("|")[0]).toBe(String(n));
    }, LONG);
  });

  describe("b. sync semantics on the real server", () => {
    it("edits both ways, delete with tombstone", async () => {
      A.edit(S.task2.id, { title: S.edits.a2 });
      B.edit(S.task3.id, { notes: S.edits.b3notes });
      await A.engine.flush();
      await B.engine.flush();
      await A.engine.flush();
      for (const d of [A, B]) {
        expect(d.task(S.task2.id)?.title).toBe(S.edits.a2);
        expect(d.task(S.task3.id)?.notes).toBe(S.edits.b3notes);
      }
      B.remove(S.task3.id);
      const deletedAt = B.task(S.task3.id)?.deletedAt;
      expect(deletedAt).toBeTruthy();
      await B.engine.flush();
      await A.engine.flush();
      expect(A.task(S.task3.id)).toMatchObject({ deletedAt, title: S.task3.title, updatedAt: B.task(S.task3.id)?.updatedAt });
      expect(A.outbox.size + B.outbox.size).toBe(0);
    }, LONG);

    it("last writer wins: the older edit gets `stale`, a full pull adopts the newer one", async () => {
      A.edit(S.task1.id, { title: S.edits.conflictA });
      await new Promise((r) => setTimeout(r, 5));
      B.edit(S.task1.id, { title: S.edits.conflictB });
      expect(B.task(S.task1.id)!.updatedAt > A.task(S.task1.id)!.updatedAt).toBe(true);
      await B.engine.flush();
      const mark = A.log.length;
      await A.engine.flush();
      const calls = A.log.slice(mark);
      const push = calls.find((c) => c.fn === "orbit2_push")!;
      expect((push.body as { results: string[] }).results).toEqual(["stale"]);
      expect(calls.filter((c) => c.fn === "orbit2_pull").map((c) => c.args.p_since)).toContain(0); // full pull
      expect(A.task(S.task1.id)?.title).toBe(S.edits.conflictB);
      expect(A.task(S.task1.id)?.updatedAt).toBe(B.task(S.task1.id)?.updatedAt);
      expect(A.outbox.has(`tasks/${S.task1.id}`)).toBe(false);
      await B.engine.flush();
      expect(B.task(S.task1.id)?.title).toBe(S.edits.conflictB);
    }, LONG);

    it("a document over the size limit stays queued (tooLarge) until it shrinks; a too-large deletion goes content-free", async () => {
      const k1 = await opaqueKey(first, "tasks", S.big.id);
      const k2 = await opaqueKey(first, "tasks", S.big2.id);
      A.edit(S.big.id, { ...task(S.big.id, S.big.title), notes: "x".repeat(60_000) });
      A.edit(S.big2.id, { ...task(S.big2.id, S.big2.title), notes: "y".repeat(60_000) });
      await A.engine.flush();
      expect(A.sync().tooLarge).toEqual([
        { coll: "tasks", id: S.big.id, title: S.big.title },
        { coll: "tasks", id: S.big2.id, title: S.big2.title },
      ]);
      expect(A.sync().phase).toBe("idle");
      expect(A.outbox.has(`tasks/${S.big.id}`) && A.outbox.has(`tasks/${S.big2.id}`)).toBe(true);
      expect(row(first.space, k1)).toBe("");
      expect(row(first.space, k2)).toBe("");

      A.edit(S.big.id, { notes: "klein" });
      A.remove(S.big2.id);
      await A.engine.flush();
      expect(A.sync().tooLarge).toEqual([]);
      expect(A.outbox.size).toBe(0);
      expect(row(first.space, k1).split("|")[0]).toBe(A.task(S.big.id)!.updatedAt);
      const r2 = row(first.space, k2).split("|");
      expect(r2[0]).toBe(A.task(S.big2.id)!.updatedAt);
      expect(r2[2].length).toBeLessThan(400); // content-free tombstone
      // A pulled its own content-free echo back: the local tombstone (trash) keeps its content.
      expect(A.task(S.big2.id)).toMatchObject({ title: S.big2.title, deletedAt: expect.any(String) });
      expect(A.task(S.big2.id)!.purged).toBeUndefined();

      await B.engine.flush();
      expect(B.task(S.big.id)?.notes).toBe("klein");
      expect(B.task(S.big2.id)).toBeUndefined(); // a purged tombstone of a doc B never had
      expect(B.sync().skipped).toBe(0);
    }, LONG);

    it("clock skew: the server refuses a doc stamped > 5 min ahead (`clock`), accepts one within 5 min", async () => {
      const C = device("C");
      await C.engine.prepareJoin(first.space, first.master);
      await C.engine.commitJoin();
      await C.engine.idle();
      expect(C.task(S.task2.id)?.title).toBe(S.edits.a2);
      const ahead = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
      C.edit(S.clockOk.id, task(S.clockOk.id, S.clockOk.title), { after: ahead(3) });
      C.edit(S.clock.id, task(S.clock.id, S.clock.title), { after: ahead(10) });
      const mark = C.log.length;
      expect(await kindOf(C.engine.flush())).toBe("clock");
      const push = C.log.slice(mark).find((c) => c.fn === "orbit2_push")!;
      expect((push.body as { results: string[] }).results).toEqual(["ok", "clock"]);
      expect(C.sync()).toMatchObject({ phase: "error", errorKind: "clock" });
      expect(C.outbox.has(`tasks/${S.clock.id}`)).toBe(true);
      expect(C.outbox.has(`tasks/${S.clockOk.id}`)).toBe(false);
      expect(row(first.space, await opaqueKey(first, "tasks", S.clock.id))).toBe("");
      C.engine.stop();
      await A.engine.flush();
      expect(A.task(S.clockOk.id)?.title).toBe(S.clockOk.title);
      expect(A.task(S.clock.id)).toBeUndefined();
    }, LONG);

    it("a local stamp the server cannot store (year 0000, e.g. an old import) is re-stamped and syncs", async () => {
      A.store.replaceDb({ ...A.db(), tasks: { ...A.db().tasks, [S.year0.id]: task(S.year0.id, S.year0.title, { updatedAt: "0000-01-01T00:00:00.000Z" }) as never } });
      A.outbox.add(`tasks/${S.year0.id}`);
      const mark = A.log.length;
      await A.engine.flush();
      const push = A.log.slice(mark).find((c) => c.fn === "orbit2_push")!;
      expect((push.body as { results: string[] }).results).toEqual(["ok"]);
      expect(A.sync().unsynced).toBe(0);
      expect(A.task(S.year0.id)!.updatedAt > "2026").toBe(true);
      await B.engine.flush();
      expect(B.task(S.year0.id)?.title).toBe(S.year0.title);
    }, LONG);

    it("a corrupted server row is skipped (cursor moves on), then repaired from the local copy (P2)", async () => {
      await B.engine.flush();
      const k = await opaqueKey(first, "tasks", S.task2.id);
      const before = row(first.space, k).split("|");
      // Flip one ciphertext character and give the row a new rev, as a tampering server would.
      const newRev = sql(
        `with s as (update orbit2.spaces set rev = rev + 1 where id = :'space' returning rev)
         update orbit2.docs d set blob = overlay(d.blob placing (case when substr(d.blob, 40, 1) = 'A' then 'B' else 'A' end) from 40 for 1),
                rev = (select rev from s)
          where d.space_id = :'space' and d.k = :'k' returning d.rev`,
        { space: first.space, k },
      );
      expect(Number(newRev)).toBeGreaterThan(Number(before[1]));

      const seenFrom = B.seen.length;
      await B.engine.flush();
      await B.engine.idle();
      expect(B.seen.slice(seenFrom).some((s) => s.skipped === 1)).toBe(true); // the unreadable row was registered
      expect(B.sync()).toMatchObject({ skipped: 0, phase: "idle" }); // and gone once the repaired row came back
      const after = row(first.space, k).split("|");
      expect(after[2]).not.toBe(before[2]);
      expect(Number(after[1])).toBeGreaterThan(Number(newRev));
      expect(after[0]).toBe(B.task(S.task2.id)!.updatedAt);
      expect(after[0] > before[0]).toBe(true); // re-stamped past the unreadable row
      expect(B.task(S.task2.id)?.title).toBe(S.edits.a2);
      expect(JSON.parse(B.storage.getItem(KEYS.sync)!).cursor).toBe(Number(after[1]));

      await A.engine.flush();
      expect(A.sync().skipped).toBe(0);
      expect(A.task(S.task2.id)).toMatchObject({ title: S.edits.a2, updatedAt: after[0] });
    }, LONG);
  });

  describe("c. pairing failures on the real relay", () => {
    it("unpaired A creates the space from the code button; wrong PRS: A rejects and shows a new code, B is told to type it; the new code pairs", async () => {
      X = device("X", (db) => {
        db.tasks[S.xTask.id] = task(S.xTask.id, S.xTask.title) as never;
      });
      // D has real settings, X (fresh) only defaults: D's settings must win in both directions.
      const D = device("D", (db) => {
        db.tasks[S.dTask.id] = task(S.dTask.id, S.dTask.title) as never;
      });
      D.store.updateSettings({ wake: S.settings.dWake });
      const AX = X.initiator();
      const BD = D.responder();
      const phases: string[] = [];
      AX.subscribe(() => phases.push(AX.getView().phase));
      void AX.start(); // unpaired: createSpace + first push before the code shows (§5.6)
      const shown1 = await viewA(AX, "showing");
      expect(phases).toContain("creating");
      expect(X.engine.pairedSpace()).not.toBeNull();
      expect(spaceRow(X.engine.pairedSpace()!).split("|")[0]).toBe(String(docCount(X.db())));
      sessions.push(X.engine.session()!);
      void BD.submit(typo(shown1.code));
      await until(() => {
        const v = BD.getView();
        return v.phase === "entry" && v.error === "code-rejected";
      }, "B told the code was wrong");
      expect(BD.getView()).toMatchObject({ phase: "entry", error: "code-rejected", clear: true });
      await until(() => {
        const v = AX.getView();
        return v.phase === "showing" && v.code !== shown1.code;
      }, "A shows a new code");
      const again = AX.getView() as Extract<InitiatorView, { phase: "showing" }>;
      expect(again.notice).toBe("rejected");
      expect(again.code.slice(0, 3)).not.toBe(shown1.code.slice(0, 3));
      expect(pairingState(shown1.code.slice(0, 3))).toBe("rejected");
      expect(pairingState(again.code.slice(0, 3))).toBe("open");
      expect(D.log.filter((c) => c.fn === "orbit2_pair_join")).toHaveLength(1);

      void BD.submit(again.code);
      const { preview } = await viewB(BD, "preview");
      expect(preview.counts.tasks).toBe(1);
      await BD.confirm();
      await viewB(BD, "done");
      await viewA(AX, "done");
      await D.engine.idle();
      await X.engine.flush();
      expect(D.task(S.xTask.id)?.title).toBe(S.xTask.title);
      expect(X.task(S.dTask.id)?.title).toBe(S.dTask.title);
      expect(pairingState(again.code.slice(0, 3))).toBe("fetched");
      expect(D.db().meta.settings.wake).toBe(S.settings.dWake);
      expect(X.db().meta.settings.wake).toBe(S.settings.dWake);
      expect(X.db().meta.settings.updatedAt).toBe(D.db().meta.settings.updatedAt);
    }, LONG);

    it("lost responses of join, deliver and fetch: retried, and the real relay answers them idempotently", async () => {
      const F = device("F", (db) => {
        db.tasks[S.fTask.id] = task(S.fTask.id, S.fTask.title) as never;
      });
      F.lose.set("orbit2_pair_join", () => true);
      F.lose.set("orbit2_pair_fetch", (b) => (b as { state?: string }).state === "fetched");
      X.lose.set("orbit2_pair_deliver", () => true);
      const { code } = await pairVia(X, F);
      const joins = F.log.filter((c) => c.fn === "orbit2_pair_join");
      expect(joins.map((c) => !!c.lost)).toEqual([true, false]);
      expect((joins[0].body as { state: string }).state).toBe("joined");
      // Same msg_b + tag_b: the retry gets the row's current state (A may have delivered meanwhile), never "gone".
      expect(["joined", "delivered", "fetched"]).toContain((joins[1].body as { state: string }).state);
      const delivers = X.log.filter((c) => c.fn === "orbit2_pair_deliver" && c.args.p_lookup === code.slice(0, 3));
      expect(delivers).toHaveLength(2);
      expect(delivers[0]).toMatchObject({ lost: true, body: { state: "delivered" } });
      expect(["delivered", "fetched"]).toContain((delivers[1].body as { state: string }).state);
      const boxes = F.log.filter((c) => c.fn === "orbit2_pair_fetch" && (c.body as { state: string }).state === "fetched");
      expect(boxes.map((c) => !!c.lost)).toEqual([true, false]); // the box can be fetched again
      expect((boxes[0].body as { box: string }).box).toBe((boxes[1].body as { box: string }).box);
      expect(pairingState(code.slice(0, 3))).toBe("fetched");
      await X.engine.flush();
      expect(F.task(S.xTask.id)?.title).toBe(S.xTask.title);
      expect(X.task(S.fTask.id)?.title).toBe(S.fTask.title);
    }, LONG);

    it("lookup typo: gone without a join (no guess used); closing the code marks the row closed", async () => {
      const AX = X.initiator();
      void AX.start();
      const shown = await viewA(AX, "showing");
      const L = shown.code.slice(0, 3);
      const taken = new Set(sql("select string_agg(lookup, ',') from orbit2.pairings").split(","));
      const alpha = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const other = [...alpha].map((c) => c + L.slice(1)).find((l) => !taken.has(l))!;
      const E = device("E");
      const BE = E.responder();
      await BE.submit(other + shown.code.slice(3));
      expect(BE.getView()).toMatchObject({ phase: "entry", error: "code-gone" });
      expect(E.log.map((c) => c.fn)).toEqual(["orbit2_pair_peek"]);
      expect(pairingState(L)).toBe("open");
      AX.cancel();
      await until(() => pairingState(L) === "closed", "row closed");
      await BE.submit(shown.code);
      expect(BE.getView()).toMatchObject({ phase: "entry", error: "code-gone" });
    }, LONG);

    it("supersede: a second code for the same space ends the first", async () => {
      const A1 = X.initiator();
      const A2 = X.initiator(); // another window of the same device
      void A1.start();
      const c1 = await viewA(A1, "showing");
      void A2.start();
      const c2 = await viewA(A2, "showing");
      expect(c2.code).not.toBe(c1.code);
      const v1 = await viewA(A1, "failed");
      expect(v1.error).toBe("superseded");
      expect(pairingState(c1.code.slice(0, 3))).toBe("superseded");
      const E = device("E2");
      const BE = E.responder();
      await BE.submit(c1.code);
      expect(BE.getView()).toMatchObject({ phase: "entry", error: "code-gone" });
      A2.cancel();
      await until(() => pairingState(c2.code.slice(0, 3)) === "closed", "row closed");
    }, LONG);

    it("expiry: A says the code expired, B says gone; expired rows are purged 5 min later", async () => {
      const AX = X.initiator();
      void AX.start();
      const shown = await viewA(AX, "showing");
      const L = shown.code.slice(0, 3);
      sql(`update orbit2.pairings set created_at = created_at - interval '11 minutes', expires_at = now() - interval '1 second' where lookup = :'l'`, { l: L });
      const v = await viewA(AX, "failed");
      expect(v.error).toBe("expired");
      const E = device("E3");
      const BE = E.responder();
      await BE.submit(shown.code);
      expect(BE.getView()).toMatchObject({ phase: "entry", error: "code-gone" });
      expect(pairingState(L)).toBe("open"); // still stored (reported as gone) until the purge window
      sql(`update orbit2.pairings set expires_at = now() - interval '6 minutes' where lookup = :'l'`, { l: L });
      await BE.submit(shown.code); // peek purges
      expect(pairingState(L)).toBe("none");
    }, LONG);

    it("B waits for the box until the SERVER expiry, then says the code is gone", async () => {
      const sx = X.engine.session()!;
      // An A that opens a code and then never polls (screen off, app killed).
      const prs = randomPrs();
      const nonce = randomBytes(16);
      const { Y } = createShare(prsBytes(prs), CI, nonce);
      const { lookup } = await X.relay.open(sx.space, sx.auth, toB64u(nonce), toB64u(Y));
      const E = device("E4");
      const BE = E.responder();
      void BE.submit(lookup + prs);
      await viewB(BE, "waiting");
      expect(pairingState(lookup)).toBe("joined");
      await new Promise((r) => setTimeout(r, 4 * POLL));
      expect(BE.getView().phase).toBe("waiting");
      sql(`update orbit2.pairings set expires_at = now() where lookup = :'l'`, { l: lookup });
      await until(() => BE.getView().phase === "entry", "B gives up");
      expect(BE.getView()).toMatchObject({ phase: "entry", error: "code-gone" });
    }, LONG);
  });

  describe("f. volume and concurrency", () => {
    const VOL = 1200;
    type PushArgs = { p_docs: { blob: string }[] };
    type PullBody = { docs: { blob: string; rev: number }[]; rev: number; more: boolean };

    it(`${VOL} docs (~3.6 MB ciphertext) go up in <= 512 KB / <= 500-item batches and come down in <= 1 MiB pages`, async () => {
      V = device("V", (db) => {
        for (let i = 0; i < VOL; i++) db.tasks[vid(i)] = task(vid(i), `${S.vol.title}${i}`, { notes: "n".repeat(2000) }) as never;
      });
      sessions.push(await V.engine.createSpace());
      const pushes = V.pushes();
      expect(pushes.length).toBeGreaterThanOrEqual(7);
      for (const p of pushes) {
        const docs = (p.args as PushArgs).p_docs;
        expect(docs.length).toBeLessThanOrEqual(500);
        expect(JSON.stringify(docs).length).toBeLessThanOrEqual(512 * 1024);
        expect((p.body as { results: string[] }).results.every((r) => r === "ok")).toBe(true);
      }
      const n = docCount(V.db());
      expect(spaceRow(V.engine.pairedSpace()!)).toBe(`${n}|${n}`);

      // A device joins: the staging pull pages by bytes, in rev order, without gaps.
      const W = device("W");
      const sv = V.engine.session()!;
      const preview = await W.engine.prepareJoin(sv.space, sv.master);
      expect(preview.counts.tasks).toBe(VOL);
      expect(preview.rev).toBe(n);
      const pages = W.pulls();
      expect(pages.length).toBeGreaterThanOrEqual(4);
      let since = 0;
      let rows = 0;
      pages.forEach((pg, i) => {
        const body = pg.body as PullBody;
        expect(pg.args.p_since).toBe(since);
        expect(body.docs.length === 1 || body.docs.reduce((t, d) => t + d.blob.length, 0) <= 1024 * 1024).toBe(true);
        expect(body.docs.map((d) => d.rev)).toEqual(body.docs.map((_, j) => since + 1 + j));
        expect(body.more).toBe(i < pages.length - 1);
        since = body.rev;
        rows += body.docs.length;
      });
      expect(rows).toBe(n);
      await W.engine.commitJoin();
      await W.engine.idle();
      expect(Object.keys(W.db().tasks)).toHaveLength(VOL);
      expect(W.outbox.size).toBe(0);
      W.engine.stop();
    }, LONG);

    it("concurrent pushes from two devices while a third keeps pulling: every rev arrives, none is skipped", async () => {
      const sv = V.engine.session()!;
      const W = device("W2");
      await W.engine.prepareJoin(sv.space, sv.master);
      await W.engine.commitJoin();
      await W.engine.idle();
      const Y = device("Y");
      await Y.engine.prepareJoin(sv.space, sv.master);
      await Y.engine.commitJoin();
      await Y.engine.idle();
      for (let i = 0; i < 300; i++) {
        V.edit(vid(i), { title: `${S.vol.edit}${i}` });
        W.edit(vid(600 + i), { title: `${S.vol.edit}${600 + i}` });
      }
      let running = true;
      let polls = 0;
      const poller = (async () => {
        while (running) {
          await Y.engine.syncNow();
          polls++;
        }
      })();
      await Promise.all([V.engine.flush(), W.engine.flush()]);
      running = false;
      await poller;
      await Y.engine.flush();
      expect(polls).toBeGreaterThan(0);
      for (const d of [V, W]) expect(d.pushes().flatMap((p) => (p.body as { results: string[] }).results).every((r) => r === "ok")).toBe(true);
      for (let i = 0; i < 300; i++) {
        expect(Y.task(vid(i))?.title).toBe(`${S.vol.edit}${i}`);
        expect(Y.task(vid(600 + i))?.title).toBe(`${S.vol.edit}${600 + i}`);
      }
      const [, rev] = spaceRow(sv.space).split("|");
      expect(JSON.parse(Y.storage.getItem(KEYS.sync)!).cursor).toBe(Number(rev));
      // Revs stay unique and the newest row holds the space's rev.
      expect(sql(`select (count(*) = count(distinct rev) and max(rev) = :'rev'::bigint)::text from orbit2.docs where space_id = :'space'`, { space: sv.space, rev })).toBe("true");
      W.engine.stop();
      Y.engine.stop();
    }, LONG);
  });

  describe("g. server limits and error codes reach the client as typed errors", () => {
    it("quota: a full space answers `quota` for a new doc (kept queued); an update that does not grow still goes up", async () => {
      const space = V.engine.pairedSpace()!;
      const count = spaceRow(space).split("|")[0];
      sql(`update orbit2.limits set value = :'n'::bigint where name = 'space_max_docs'`, { n: count });
      try {
        V.edit(S.vol.prefix + "quota", task(S.vol.prefix + "quota", S.vol.quota));
        V.edit(vid(1), { title: "kort" });
        const mark = V.log.length;
        expect(await kindOf(V.engine.flush())).toBe("quota");
        const push = V.log.slice(mark).find((c) => c.fn === "orbit2_push")!;
        expect([...(push.body as { results: string[] }).results].sort()).toEqual(["ok", "quota"]);
        expect(V.sync()).toMatchObject({ phase: "error", errorKind: "quota" });
        expect(V.outbox.has(`tasks/${S.vol.prefix}quota`)).toBe(true);
        expect(V.outbox.has(`tasks/${vid(1)}`)).toBe(false);
      } finally {
        sql(`update orbit2.limits set value = 200000 where name = 'space_max_docs'`);
      }
      await V.engine.flush();
      expect(V.sync()).toMatchObject({ phase: "idle", errorKind: null });
      expect(V.outbox.size).toBe(0);
      expect(row(space, await opaqueKey(V.engine.session()!, "tasks", S.vol.prefix + "quota"))).not.toBe("");
    }, LONG);

    it("rate limits: create_space and pair_open answer OR429, which the client shows as `rate`", async () => {
      sql(`update orbit2.limits set value = 0 where name = 'create_space_per_hour'`);
      try {
        const R = device("R");
        expect(await kindOf(R.engine.createSpace())).toBe("rate");
        expect(R.engine.pairedSpace()).toBeNull();
        expect(R.storage.getItem(KEYS.sync)).toBeNull();
      } finally {
        sql(`update orbit2.limits set value = 30 where name = 'create_space_per_hour'`);
      }
      sql(`update orbit2.limits set value = 0 where name = 'pair_open_per_hour'`);
      try {
        const AV = V.initiator();
        void AV.start();
        const v = await viewA(AV, "failed", 30_000); // after its retries with backoff (2 s, 4 s)
        expect(v.error).toBe("rate");
        const opens = V.log.filter((c) => c.fn === "orbit2_pair_open");
        expect(opens).toHaveLength(3);
        expect(opens.every((c) => (c.body as { code: string }).code === "OR429")).toBe(true);
      } finally {
        sql(`update orbit2.limits set value = 60 where name = 'pair_open_per_hour'`);
      }
    }, LONG);

    it("OR413, 22P02, 22023, PGRST202 and 28000 are classified by body.code (never by message)", async () => {
      const s = V.engine.session()!;
      const junk = Array.from({ length: 501 }, () => ({ k: "A".repeat(32), updated_at: "2026-12-01T10:00:00.000Z", blob: "1.AA" }));
      const errOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as SyncError);
      expect(await errOf(V.transport.push(s.space, s.auth, junk))).toMatchObject({ kind: "server", code: "OR413" });
      expect(await errOf(V.transport.client.rpc("orbit2_check", { p_space: "not-a-uuid", p_auth: s.auth }))).toMatchObject({ kind: "server", code: "22P02" });
      expect(await errOf(V.relay.peek("AB1"))).toMatchObject({ kind: "server", code: "22023" });
      expect(await errOf(V.transport.client.rpc("orbit2_check", { p_space: s.space, p_secret: s.auth }))).toMatchObject({ kind: "server-outdated", code: "PGRST202" });
      expect(await errOf(V.transport.check(s.space, "A".repeat(43)))).toMatchObject({ kind: "auth", code: "28000" });
    }, LONG);
  });

  describe("e. the server holds no plaintext", () => {
    it("no title, note, list name, setting, master or auth in any blob, key, timestamp or pairing column", async () => {
      const needles = secretNeedles(sessions);
      expect(needles.length).toBeGreaterThan(30);
      // Sanity: the scan does find a needle that IS stored (an opaque key), so 0 hits means something.
      const k = await opaqueKey(first, "tasks", S.task1.id);
      expect(plaintextHits([k])).toEqual([k]);
      expect(plaintextHits(needles)).toEqual([]);
      expect(Number(sql("select count(*) from orbit2.docs where blob !~ '^1\\.[A-Za-z0-9_-]+$'"))).toBe(0);
      expect(byteInvariants()).toBe("true|true|true");
    }, LONG);
  });

  describe("d. rotate and leave", () => {
    it("rotate: a new space under a new key; the old creds get auth errors; B re-pairs with a code", async () => {
      await A.engine.flush();
      await B.engine.flush();
      const old = A.engine.session()!;
      const next = await A.engine.rotate();
      sessions.push(next);
      expect(next.space).not.toBe(old.space);
      expect(next.master).not.toBe(old.master);
      expect(spaceRow(old.space)).toBe("none");
      expect(Number(sql(`select count(*) from orbit2.docs where space_id = :'space'`, { space: old.space }))).toBe(0);
      expect(spaceRow(next.space).split("|")[0]).toBe(String(docCount(A.db())));
      expect(A.engine.pairedSpace()).toBe(next.space);

      // B still holds the old pairing.
      expect(await kindOf(B.engine.flush())).toBe("auth");
      expect(B.sync()).toMatchObject({ phase: "error", errorKind: "auth", paired: true });
      expect(await kindOf(B.transport.check(old.space, old.auth))).toBe("auth");
      expect(await kindOf(B.transport.pull(old.space, old.auth, 0, 10))).toBe("auth");

      // "Opnieuw koppelen": forget (local data stays), then pair again with a code.
      const tasksBefore = Object.keys(B.db().tasks).length;
      await B.engine.forget();
      expect(B.engine.pairedSpace()).toBeNull();
      expect(B.sync().phase).toBe("off");
      expect(Object.keys(B.db().tasks).length).toBe(tasksBefore);
      const { preview } = await pairVia(A, B);
      expect(preview.space).toBe(next.space);
      expect(B.engine.pairedSpace()).toBe(next.space);

      A.edit(S.late.id, task(S.late.id, S.late.title));
      await A.engine.flush();
      await B.engine.flush();
      expect(B.task(S.late.id)?.title).toBe(S.late.title);
      expect(plaintextHits(secretNeedles(sessions))).toEqual([]);
    }, LONG);

    it("leave(wipe) deletes the server copy (docs and pairings); local data stays; A then gets auth", async () => {
      const space = B.engine.pairedSpace()!;
      const n = Object.keys(B.db().tasks).length;
      await B.engine.leave(true);
      expect(spaceRow(space)).toBe("none");
      expect(sql(`select (select count(*) from orbit2.docs where space_id = :'space') || '|' || (select count(*) from orbit2.pairings where space_id = :'space')`, { space })).toBe("0|0");
      expect(B.engine.pairedSpace()).toBeNull();
      expect(B.sync().phase).toBe("off");
      expect(B.storage.getItem(KEYS.sync)).toBeNull();
      expect(Object.keys(B.db().tasks).length).toBe(n);
      expect(await kindOf(A.engine.flush())).toBe("auth");

      // Clean up X's and V's spaces the same way; the server's byte bookkeeping still adds up.
      for (const d of [X, V]) {
        const sp = d.engine.pairedSpace()!;
        await d.engine.leave(true);
        expect(spaceRow(sp)).toBe("none");
      }
      expect(byteInvariants()).toBe("true|true|true");
    }, LONG);
  });
});
