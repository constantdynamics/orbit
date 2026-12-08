// Responder B (PROTOCOL §6.5): the device that types or scans the code. Module-level controller; the
// enter-code sheet only subscribes.
//
//   submit(code):  normalise (format error before any network call) → guards: loopback (the code this
//                  device shows), already-paired, platform → pair_peek(L): gone ⇒ "klopt niet of is
//                  verlopen" (no guess used) → strict-decode nonce (= sid) and Ya → (yb, Yb) → ISK
//                  (invalid Ya ⇒ same message, NO join) → tag_b → pair_join (retried, idempotent)
//   waiting:       pair_fetch(L, Yb) every 1.5 s until the SERVER's expiry (not a fixed 90 s), at once on
//                  wake(); after ~20 s a hint to keep A's screen on. rejected ⇒ "De code klopte niet…"
//                  (field cleared); gone ⇒ "klopt niet of is verlopen"
//   box:           decrypt (= A's implicit confirmation) and validate {v:1, space, master}; failure ⇒
//                  "Er ging iets mis bij het koppelen…" → wipe yb/ISK → engine.prepareJoin → preview →
//                  confirm() ⇒ engine.commitJoin (§5.7). cancel() ⇒ engine.cancelJoin.
// The session secrets stay in this controller while it runs, so retry() resumes polling (or the preview)
// instead of joining again. Persisting pairing state across process death is OUT.
import { fromB64u, toB64u } from "../bytes";
import type { JoinPreview } from "../engine";
import { dutch, type SyncErrorKind, toSyncError } from "../errors";
import { abortError, isAbortError } from "../transport";
import { type Code, parseCode } from "./code";
import { AD_A, AD_B, type BoxPayload, type Bytes, CI, CPaceError, createShare, openBox, prsBytes, responderIsk, tagB } from "./cpace";
import { backoffMs, PAIR_POLL_MS, type PairClock, type PairEngine, realClock, type Relay, TRANSIENT, Waker } from "./relay";

/** A pairing error kind, or "loopback": the code this device shows itself. */
export type ResponderError = SyncErrorKind | "loopback";

export type ResponderView =
  | { phase: "idle" }
  /** The code form. `clear`: empty the field (the other device rejected what was typed). */
  | { phase: "entry"; prefill: string; error: ResponderError | null; clear: boolean }
  | { phase: "checking"; code: string }
  | { phase: "waiting"; code: string; hint: boolean; retrying: boolean }
  /** Box opened: full pull into staging (prepareJoin). */
  | { phase: "loading" }
  | { phase: "preview"; preview: JoinPreview }
  | { phase: "merging" }
  | { phase: "done" }
  /** After the code was accepted. `canRetry`: retry() resumes (polling or the preview). */
  | { phase: "failed"; error: ResponderError; canRetry: boolean };

export type ResponderDeps = {
  engine: PairEngine;
  relay: Relay;
  clock?: PairClock;
  /** Loopback guard: the code this device is showing right now (initiator.currentCode). */
  ownCode?: () => string | null;
  cryptoOk?: () => boolean;
  pollMs?: number;
};

export type Responder = {
  getView(): ResponderView;
  subscribe(fn: () => void): () => void;
  /** Show the code form (optionally pre-filled). */
  open(prefill?: string): void;
  /** Pair with a typed or scanned code. Resolves when the run stops; never rejects. */
  submit(input: string): Promise<void>;
  /** "Opnieuw proberen" after a failure that can resume. */
  retry(): Promise<void>;
  /** "Samenvoegen"/"Koppelen" in the preview. */
  confirm(): Promise<void>;
  /** Close: abort, drop the staging area and every secret. */
  cancel(): void;
  wake(): void;
};

export const IDLE_B: ResponderView = Object.freeze({ phase: "idle" });
/** After this long in `joined`, hint that the other device must keep its code screen on. */
export const HINT_MS = 20_000;
const JOIN_TRIES = 5;

/** Dutch text for a responder error (B's wording of code-rejected). */
export function responderText(e: ResponderError): string {
  return e === "loopback" ? "Dit is de code van dit apparaat zelf. Typ hem in op je andere apparaat." : dutch(e, { role: "B" });
}

type Secret = {
  code: Code;
  nonceB64: string;
  sid: Bytes;
  Yb: Bytes;
  msgB: string;
  tagB: string;
  isk: Bytes | null;
  expiresAt: number;
  joinedAt: number;
  payload: BoxPayload | null;
};

type Run = { ctl: AbortController; waker: Waker; secret: Secret | null };

/** Ends a run with a view (thrown inside the machine, caught by the runner). */
class Stop extends Error {
  constructor(readonly view: ResponderView) {
    super("stop");
  }
}

export function createResponder(deps: ResponderDeps): Responder {
  const clock = deps.clock ?? realClock;
  const pollMs = deps.pollMs ?? PAIR_POLL_MS;
  const { relay, engine } = deps;
  const listeners = new Set<() => void>();
  let view: ResponderView = IDLE_B;
  let run: Run | null = null;
  let lastInput = "";

  function emitView(v: ResponderView) {
    view = v;
    listeners.forEach((l) => l());
  }

  function set(r: Run, v: ResponderView) {
    if (run === r) emitView(v);
  }

  function alive(r: Run) {
    if (run !== r || r.ctl.signal.aborted) throw abortError();
  }

  function entry(error: ResponderError | null, clear = false): ResponderView {
    if (clear) lastInput = "";
    return { phase: "entry", prefill: lastInput, error, clear };
  }

  function wipe(s: Secret | null, keepPayload = false) {
    if (!s) return;
    s.isk?.fill(0);
    s.isk = null;
    s.sid.fill(0);
    if (!keepPayload) s.payload = null;
  }

  function newRun(): Run {
    stopRun();
    const r: Run = { ctl: new AbortController(), waker: new Waker(clock), secret: null };
    run = r;
    return r;
  }

  function stopRun() {
    const r = run;
    if (!r) return;
    run = null;
    r.ctl.abort();
    r.waker.wake();
    wipe(r.secret);
  }

  /** Map a failure to the view it ends in. */
  function endView(e: unknown, stage: "code" | "after"): ResponderView {
    if (e instanceof Stop) return e.view;
    const err = toSyncError(e, { role: "B" });
    if (stage === "code") return entry(err.kind);
    return { phase: "failed", error: err.kind, canRetry: TRANSIENT.has(err.kind) };
  }

  async function exec(r: Run, stage: "code" | "after", fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (e) {
      if (run !== r || r.ctl.signal.aborted) return; // cancelled by us
      // An abort we did not ask for (the engine dropped the staging area): the preview can be loaded again.
      const v = isAbortError(e) ? ({ phase: "failed", error: "pair-failed", canRetry: !!r.secret?.payload } as const) : endView(e, stage);
      if (v.phase === "entry") {
        wipe(r.secret);
        r.secret = null;
      }
      set(r, v);
    }
  }

  async function retrying<T>(r: Run, fn: () => Promise<T>, o: { tries: number; deadline: () => number }): Promise<T> {
    for (let n = 1; ; n++) {
      try {
        const v = await fn();
        alive(r);
        return v;
      } catch (e) {
        alive(r);
        const err = toSyncError(e, { role: "B" });
        if (!TRANSIENT.has(err.kind) || n >= o.tries || clock.now() >= o.deadline()) throw err;
        await r.waker.wait(backoffMs(n), r.ctl.signal);
        alive(r);
      }
    }
  }

  /** peek → CPace → join. Ends in waiting (or a Stop). */
  async function join(r: Run, code: Code): Promise<Secret> {
    const peek = await relay.peek(code.lookup, r.ctl.signal);
    alive(r);
    if (peek.state !== "open") throw new Stop(entry("code-gone"));
    const sid = fromB64u(peek.nonce, 16);
    const Ya = fromB64u(peek.msgA, 32);
    if (!sid || !Ya) throw new Stop(entry("code-gone"));
    const { y, Y } = createShare(prsBytes(code.prs), CI, sid);
    let isk: Bytes;
    try {
      isk = responderIsk(y, sid, Ya, AD_A, Y, AD_B);
    } catch (e) {
      if (e instanceof CPaceError) throw new Stop(entry("code-gone")); // invalid Ya: do NOT join
      throw e;
    }
    // yb is not needed after ISK: it is dropped here (the closure ends).
    const tag = await tagB(sid, isk, Y);
    alive(r);
    const sec: Secret = {
      code,
      nonceB64: peek.nonce,
      sid,
      Yb: Y,
      msgB: toB64u(Y),
      tagB: toB64u(tag),
      isk,
      expiresAt: clock.now() + peek.expiresIn * 1000,
      joinedAt: clock.now(),
      payload: null,
    };
    r.secret = sec;
    const j = await retrying(r, () => relay.join(code.lookup, sec.nonceB64, sec.msgB, sec.tagB, r.ctl.signal), {
      tries: JOIN_TRIES,
      deadline: () => sec.expiresAt,
    });
    if (j.expiresIn !== null) sec.expiresAt = clock.now() + j.expiresIn * 1000;
    if (j.state === "rejected") throw new Stop(entry("code-rejected", true));
    if (j.state !== "joined" && j.state !== "delivered" && j.state !== "fetched") throw new Stop(entry("code-gone"));
    sec.joinedAt = clock.now();
    return sec;
  }

  /** Poll pair_fetch until the box arrives (or the server says no). */
  async function waitForBox(r: Run, sec: Secret): Promise<void> {
    let failures = 0;
    const waiting = (retrying: boolean): ResponderView => ({ phase: "waiting", code: sec.code.code, hint: clock.now() - sec.joinedAt >= HINT_MS, retrying });
    set(r, waiting(false));
    for (;;) {
      let res: Awaited<ReturnType<Relay["fetch"]>>;
      try {
        res = await relay.fetch(sec.code.lookup, sec.msgB, r.ctl.signal);
        alive(r);
        failures = 0;
      } catch (e) {
        alive(r);
        const err = toSyncError(e, { role: "B" });
        if (!TRANSIENT.has(err.kind)) throw err;
        if (clock.now() >= sec.expiresAt) throw new Stop({ phase: "failed", error: err.kind, canRetry: true });
        failures++;
        set(r, waiting(true));
        await r.waker.wait(backoffMs(failures), r.ctl.signal);
        alive(r);
        continue;
      }
      if (res.expiresIn !== null) sec.expiresAt = clock.now() + res.expiresIn * 1000;
      if ((res.state === "fetched" || res.state === "delivered") && res.box) {
        const payload = sec.isk ? await openBox(sec.isk, sec.code.lookup, res.box) : null;
        alive(r);
        if (!payload) throw new Stop(entry("pair-failed"));
        sec.payload = payload;
        wipe(sec, true); // yb/ISK are no longer needed
        return;
      }
      if (res.state === "rejected") throw new Stop(entry("code-rejected", true));
      if (res.state !== "joined") throw new Stop(entry("code-gone"));
      set(r, waiting(false));
      await r.waker.wait(pollMs, r.ctl.signal);
      alive(r);
    }
  }

  /** Box contents → staging pull → preview. */
  async function loadPreview(r: Run, sec: Secret): Promise<void> {
    const p = sec.payload;
    if (!p) throw new Stop(entry("pair-failed"));
    set(r, { phase: "loading" });
    const preview = await engine.prepareJoin(p.space, p.master, r.ctl.signal);
    alive(r);
    set(r, { phase: "preview", preview });
  }

  function guard(code: string): ResponderError | null {
    if (deps.ownCode?.() === code) return "loopback";
    if (deps.cryptoOk && !deps.cryptoOk()) return "unsupported";
    const st = engine.status();
    if (st.errorKind === "changed-elsewhere" || st.errorKind === "corrupt-creds") return st.errorKind;
    if (engine.pairedSpace() !== null || st.paired) return "already-paired";
    return null;
  }

  async function submit(input: string): Promise<void> {
    if (view.phase !== "idle" && view.phase !== "entry" && view.phase !== "failed" && view.phase !== "done") return;
    lastInput = input;
    const code = parseCode(input);
    if (!code) {
      stopRun();
      return emitView(entry("code-format"));
    }
    const refused = guard(code.code);
    if (refused) {
      stopRun();
      return emitView(entry(refused));
    }
    const r = newRun();
    set(r, { phase: "checking", code: code.code });
    let sec: Secret | null = null;
    await exec(r, "code", async () => {
      sec = await join(r, code);
    });
    if (!sec || run !== r) return;
    const s: Secret = sec;
    await exec(r, "after", async () => {
      await waitForBox(r, s);
      await loadPreview(r, s);
    });
  }

  async function retry(): Promise<void> {
    const r = run;
    if (!r || view.phase !== "failed" || !view.canRetry || !r.secret) return;
    const sec = r.secret;
    await exec(r, "after", async () => {
      if (!sec.payload) await waitForBox(r, sec);
      await loadPreview(r, sec);
    });
  }

  async function confirm(): Promise<void> {
    const r = run;
    if (!r || view.phase !== "preview") return;
    set(r, { phase: "merging" });
    try {
      await engine.commitJoin();
      wipe(r.secret);
      set(r, { phase: "done" });
    } catch (e) {
      if (run !== r) return;
      wipe(r.secret);
      set(r, { phase: "failed", error: toSyncError(e, { role: "B" }).kind, canRetry: false });
    }
  }

  function cancel(): void {
    const wasJoining = view.phase === "loading" || view.phase === "preview" || (view.phase === "failed" && !!run?.secret?.payload);
    stopRun();
    if (wasJoining) engine.cancelJoin();
    lastInput = "";
    emitView(IDLE_B);
  }

  return {
    getView: () => view,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    open(prefill = "") {
      if (view.phase !== "idle") return;
      lastInput = prefill;
      emitView({ phase: "entry", prefill, error: null, clear: false });
    },
    submit,
    retry,
    confirm,
    cancel,
    wake: () => run?.waker.wake(),
  };
}
