// Initiator A (PROTOCOL §6.4): the device that shows the code. A module-level controller, NOT React
// effects: the show-code sheet only subscribes (useSyncExternalStore), so StrictMode double effects or
// remounts open and close nothing. start() is called from a button's click handler only.
//
//   start():  session (unpaired ⇒ createSpace first, its push awaited) → PRS (5 symbols) + nonceA (= sid)
//             → (ya, Ya) → pair_open → show L+PRS as code and QR, count down from the server's expires_in
//   poll:     sequential (await poll; await sleep 1.5 s; never setInterval); wake() polls at once
//             (visibility, focus, app resume); network errors back off 2/4/8 s (max 10 s) and keep going
//   joined:   strict-decode Yb + tag_b → scalar_mult_vfy + constant-time tag check; ya is wiped right after
//             the first check, whatever its outcome.
//             bad ⇒ pair_reject, then AUTOMATICALLY a new code with "De code was niet goed ingevoerd…"
//                   (after 3 rejects in a row: "Te veel mislukte pogingen…")
//             good ⇒ box {v:1, space, master} → pair_deliver (retried, idempotent) → "Code klopt…" → keep
//                   polling → fetched ⇒ "Gekoppeld met je andere apparaat" and stop
//   superseded ⇒ message; gone/expired ⇒ "De code is verlopen." + [Nieuwe code]
//   cancel():  close button, back, pagehide ⇒ pair_close (pagehide: keepalive)
// The screen is kept on while a code is shown (keepAwake, §6.6).
import { fromB64u, randomBytes, toB64u } from "../bytes";
import { SyncError, type SyncErrorKind, toSyncError } from "../errors";
import type { Session } from "../keys";
import { abortError } from "../transport";
import { isLookup, randomPrs } from "./code";
import { AD_A, AD_B, type Bytes, CI, CPaceError, createShare, initiatorIsk, prsBytes, sealBox, SID_BYTES, verifyTagB } from "./cpace";
import { pairLink } from "./link";
import { backoffMs, PAIR_POLL_MS, type PairClock, type PairEngine, realClock, type Relay, TRANSIENT, Waker } from "./relay";

/** "rejected": the previous code was typed wrongly on the other device; this is a fresh one. */
export type InitiatorNotice = "rejected";

export type InitiatorView =
  | { phase: "idle" }
  /** No pairing yet: createSpace + first push ("Je gegevens worden versleuteld opgeslagen…"). */
  | { phase: "creating" }
  | { phase: "opening"; notice: InitiatorNotice | null }
  /** `expiresAt`: local ms, counted from the SERVER's expires_in. `retrying`: polls fail, Orbit keeps trying. */
  | { phase: "showing"; code: string; link: string; expiresAt: number; notice: InitiatorNotice | null; retrying: boolean }
  /** The code was right: the box is (being) delivered, waiting for the other device to fetch it. */
  | { phase: "confirming"; code: string; expiresAt: number; retrying: boolean }
  | { phase: "done" }
  | { phase: "failed"; error: SyncErrorKind };

export type InitiatorDeps = {
  engine: PairEngine;
  relay: Relay;
  clock?: PairClock;
  /** Screen on while a code is shown (failures are ignored by the wrapper). */
  keepAwake?: (on: boolean) => void;
  pollMs?: number;
};

export type Initiator = {
  getView(): InitiatorView;
  subscribe(fn: () => void): () => void;
  /** Open ONE session (a no-op while one is running). Resolves when the run ends; never rejects. */
  start(): Promise<void>;
  /** Close the sheet: pair_close for an open row (keepalive on pagehide), forget every secret. */
  cancel(opts?: { keepalive?: boolean }): void;
  /** Poll now (visibilitychange → visible, focus, appStateChange isActive). */
  wake(): void;
  /** The code this device shows right now (loopback guard for the responder). */
  currentCode(): string | null;
};

export const IDLE_A: InitiatorView = Object.freeze({ phase: "idle" });
/** Rejected attempts in a row before A stops opening new codes on its own. */
export const MAX_REJECTS = 3;
/** Attempts for pair_open / pair_reject before giving up on network errors. */
const OPEN_TRIES = 3;

type Secret = {
  space: string;
  auth: string;
  master: string;
  lookup: string | null;
  /** nonceA = sid (16 bytes). */
  nonce: Bytes;
  nonceB64: string;
  ya: bigint | null;
  Ya: Bytes;
  msgA: string;
  msgB: string | null;
  box: string | null;
};

type Run = {
  ctl: AbortController;
  waker: Waker;
  secret: Secret | null;
  finished: boolean;
  /** The current row may still be active on the server (close it when cancelled). */
  closable: boolean;
  rejects: number;
};

type End = "done" | "rejected" | "failed";

const ENDED_ROW = new Set<SyncErrorKind>(["superseded", "expired", "too-many"]);

export function createInitiator(deps: InitiatorDeps): Initiator {
  const clock = deps.clock ?? realClock;
  const pollMs = deps.pollMs ?? PAIR_POLL_MS;
  const { relay, engine } = deps;
  const listeners = new Set<() => void>();
  let view: InitiatorView = IDLE_A;
  let run: Run | null = null;
  let awake = false;

  function emit() {
    const on = view.phase === "opening" || view.phase === "showing" || view.phase === "confirming";
    if (on !== awake) {
      awake = on;
      deps.keepAwake?.(on);
    }
    listeners.forEach((l) => l());
  }

  function set(r: Run, v: InitiatorView) {
    if (run !== r) return;
    view = v;
    emit();
  }

  function alive(r: Run) {
    if (run !== r || r.ctl.signal.aborted) throw abortError();
  }

  function wipe(r: Run) {
    const s = r.secret;
    if (!s) return;
    s.ya = null;
    s.nonce.fill(0);
    s.box = null;
  }

  function finish(r: Run, v: InitiatorView, end: End): End {
    r.finished = true;
    // These ends leave no active row behind (fetched, superseded, gone, rejected); after any other failure
    // the row may still be open, so cancel()/a new start() closes it.
    if (v.phase === "done" || (v.phase === "failed" && ENDED_ROW.has(v.error))) r.closable = false;
    if (r.secret) r.secret.ya = null;
    set(r, v);
    return end;
  }

  const failed = (error: SyncErrorKind): InitiatorView => ({ phase: "failed", error });

  function closeRow(r: Run, keepalive: boolean) {
    const s = r.secret;
    if (!r.closable || !s?.lookup) return;
    r.closable = false;
    void relay.close(s.space, s.auth, s.lookup, { keepalive }).catch(() => {});
  }

  /** Call `fn` until it succeeds; network failures back off (2/4/8/10 s) until `tries` or the deadline. */
  async function retry<T>(r: Run, fn: () => Promise<T>, o: { tries?: number; deadline?: () => number; onRetry?: () => void }): Promise<T> {
    for (let n = 1; ; n++) {
      try {
        const v = await fn();
        alive(r);
        return v;
      } catch (e) {
        alive(r);
        const err = toSyncError(e, { role: "A" });
        if (!TRANSIENT.has(err.kind) || (o.tries !== undefined && n >= o.tries)) throw err;
        if (o.deadline && clock.now() >= o.deadline()) throw new SyncError("expired");
        o.onRetry?.();
        await r.waker.wait(backoffMs(n), r.ctl.signal);
        alive(r);
      }
    }
  }

  /** The session to show a code for: the current one, or a brand-new space (push awaited). */
  async function sessionFor(r: Run): Promise<Session> {
    let s = engine.session() ?? (await engine.ready());
    alive(r);
    if (s) {
      // §5.6: the code appears only once the space holds this device's data. After a failed first push
      // ("Nieuwe code" after a server error, timeout or clock), push now; its error replaces the code.
      if (engine.firstPushPending()) {
        set(r, { phase: "creating" });
        await engine.flush();
        alive(r);
        s = engine.session() ?? s;
      }
      return s;
    }
    const st = engine.status();
    if (engine.pairedSpace() !== null || st.paired) throw new SyncError(st.errorKind ?? "pair-failed");
    if (st.errorKind === "corrupt-creds" || st.errorKind === "changed-elsewhere") throw new SyncError(st.errorKind);
    set(r, { phase: "creating" });
    s = await engine.createSpace();
    alive(r);
    return s;
  }

  /** Verify B's share and tag. True ⇒ the box is built; false ⇒ the row was rejected. */
  async function confirm(r: Run, sec: Secret, msgB: string, tagB: string, deadline: () => number): Promise<boolean> {
    const Yb = fromB64u(msgB, 32);
    const tag = fromB64u(tagB, 64);
    let isk: Bytes | null = null;
    let ok = false;
    try {
      if (Yb && tag && sec.ya !== null && sec.lookup) {
        const ya = sec.ya;
        sec.ya = null; // ya is used for exactly one check
        isk = initiatorIsk(ya, sec.nonce, sec.Ya, AD_A, Yb, AD_B);
        ok = await verifyTagB(sec.nonce, isk, Yb, tag);
      }
    } catch (e) {
      isk?.fill(0);
      if (!(e instanceof CPaceError)) throw e;
    } finally {
      sec.ya = null;
    }
    alive(r);
    if (!ok || !isk) {
      isk?.fill(0);
      r.closable = false;
      // Tell the server (and so B) that this attempt failed. Best effort: the row expires anyway.
      try {
        await retry(r, () => relay.reject(sec.space, sec.auth, sec.lookup!, msgB, r.ctl.signal), { tries: OPEN_TRIES, deadline });
      } catch (e) {
        alive(r);
        void e;
      }
      return false;
    }
    try {
      sec.box = await sealBox(isk, sec.lookup!, { space: sec.space, master: sec.master });
    } finally {
      isk.fill(0);
    }
    sec.msgB = msgB;
    alive(r);
    return true;
  }

  /** One code from pair_open to its end. */
  async function session(r: Run, s: Session, notice: InitiatorNotice | null): Promise<End> {
    set(r, { phase: "opening", notice });
    const prs = randomPrs();
    const nonce = randomBytes(SID_BYTES);
    const { y, Y } = createShare(prsBytes(prs), CI, nonce);
    const sec: Secret = { space: s.space, auth: s.auth, master: s.master, lookup: null, nonce, nonceB64: toB64u(nonce), ya: y, Ya: Y, msgA: toB64u(Y), msgB: null, box: null };
    r.secret = sec;
    const opened = await retry(r, () => relay.open(sec.space, sec.auth, sec.nonceB64, sec.msgA, r.ctl.signal), { tries: OPEN_TRIES });
    if (!isLookup(opened.lookup)) throw new SyncError("server", { code: "BAD_LOOKUP" });
    sec.lookup = opened.lookup;
    r.closable = true;
    const code = opened.lookup + prs;
    const link = pairLink(code);
    let expiresAt = clock.now() + opened.expiresIn * 1000;
    const deadline = () => expiresAt;
    const shown = (retrying: boolean): InitiatorView =>
      sec.box ? { phase: "confirming", code, expiresAt, retrying } : { phase: "showing", code, link, expiresAt, notice, retrying };
    set(r, shown(false));
    let failures = 0;

    for (;;) {
      let res: Awaited<ReturnType<Relay["poll"]>>;
      try {
        res = await relay.poll(sec.space, sec.auth, sec.lookup, r.ctl.signal);
        alive(r);
        failures = 0;
      } catch (e) {
        alive(r);
        const err = toSyncError(e, { role: "A" });
        if (!TRANSIENT.has(err.kind)) throw err;
        if (clock.now() >= expiresAt) return finish(r, failed("expired"), "failed");
        failures++;
        set(r, shown(true));
        await r.waker.wait(backoffMs(failures), r.ctl.signal);
        alive(r);
        continue;
      }
      if (res.expiresIn !== null) expiresAt = clock.now() + res.expiresIn * 1000;

      switch (res.state) {
        case "open":
        case "delivered":
          break;
        case "joined": {
          if (!sec.box) {
            const ok = await confirm(r, sec, res.msgB!, res.tagB!, deadline);
            if (!ok) return "rejected";
            set(r, shown(false));
          }
          // First delivery, or again after a lost response (pair_deliver is idempotent).
          const d = await retry(r, () => relay.deliver(sec.space, sec.auth, sec.lookup!, sec.msgB!, sec.box!, r.ctl.signal), {
            deadline,
            onRetry: () => set(r, shown(true)),
          });
          if (d.expiresIn !== null) expiresAt = clock.now() + d.expiresIn * 1000;
          if (d.state === "fetched") return finish(r, { phase: "done" }, "done");
          if (d.state !== "delivered") return finish(r, failed("expired"), "failed");
          break;
        }
        case "fetched":
          return finish(r, { phase: "done" }, "done");
        case "superseded":
          return finish(r, failed("superseded"), "failed");
        case "rejected":
          r.closable = false;
          return "rejected";
        default: // gone (expired), closed
          return finish(r, failed("expired"), "failed");
      }
      set(r, shown(false));
      await r.waker.wait(pollMs, r.ctl.signal);
      alive(r);
    }
  }

  async function main(r: Run) {
    set(r, { phase: "opening", notice: null });
    const s = await sessionFor(r);
    let notice: InitiatorNotice | null = null;
    for (;;) {
      const end = await session(r, s, notice);
      if (end !== "rejected") return;
      wipe(r);
      r.rejects++;
      if (r.rejects >= MAX_REJECTS) {
        finish(r, failed("too-many"), "failed");
        return;
      }
      notice = "rejected";
    }
  }

  async function start(): Promise<void> {
    if (run && !run.finished) return; // exactly one session at a time (double taps, StrictMode, two buttons)
    const prev = run;
    const r: Run = { ctl: new AbortController(), waker: new Waker(clock), secret: null, finished: false, closable: false, rejects: 0 };
    run = r;
    if (prev) {
      closeRow(prev, false);
      wipe(prev);
    }
    try {
      await main(r);
    } catch (e) {
      if (run !== r || r.ctl.signal.aborted) return; // cancelled
      finish(r, failed(toSyncError(e, { role: "A" }).kind), "failed");
    } finally {
      if (run === r) r.finished = true;
    }
  }

  function cancel(opts: { keepalive?: boolean } = {}): void {
    const r = run;
    if (!r) return;
    run = null;
    r.ctl.abort();
    r.waker.wake();
    closeRow(r, !!opts.keepalive);
    wipe(r);
    view = IDLE_A;
    emit();
  }

  return {
    getView: () => view,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    start,
    cancel,
    wake: () => run?.waker.wake(),
    currentCode: () => (view.phase === "showing" || view.phase === "confirming" ? view.code : null),
  };
}
