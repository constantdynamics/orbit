// The app's pairing controllers (one initiator, one responder per window), bound to the booted sync engine.
// Module-level on purpose: React only subscribes (useSyncExternalStore), so StrictMode double effects and
// remounts never open or close a code.
//
// Wake-ups (PROTOCOL §6.4/§6.5): visibilitychange → visible, window focus and the Android appStateChange
// (isActive) make both machines poll at once. pagehide closes A's open code with a keepalive request.
// The screen stays on while A shows a code (keepAwake, §6.6). B refuses the code this device shows itself.
import { isNative } from "@/native/bridge";
import { keepAwake } from "@/native/keepAwake";
import { getSync } from "@/store/boot";
import { SYNC_OFF } from "@/store/store";
import type { SyncEngine } from "../engine";
import { SyncError } from "../errors";
import { cryptoAvailable } from "../keys";
import { createInitiator, IDLE_A, type Initiator, type InitiatorView } from "./initiator";
import { createRelay, type PairEngine } from "./relay";
import { createResponder, IDLE_B, type Responder, type ResponderView } from "./responder";

function need(): SyncEngine {
  const e = getSync();
  if (!e) throw new SyncError("pair-failed"); // boot has not run (never the case once the UI is up)
  return e;
}

/** The booted engine, resolved on every call (tests and boot order never capture a stale one). */
const engine: PairEngine = {
  ready: async () => (getSync() ? getSync()!.ready() : null),
  session: () => getSync()?.session() ?? null,
  createSpace: async () => need().createSpace(),
  pairedSpace: () => getSync()?.pairedSpace() ?? null,
  firstPushPending: () => getSync()?.firstPushPending() ?? false,
  flush: async () => need().flush(),
  status: () => getSync()?.status() ?? SYNC_OFF,
  prepareJoin: async (space, master, signal) => need().prepareJoin(space, master, signal),
  commitJoin: async () => need().commitJoin(),
  cancelJoin: () => getSync()?.cancelJoin(),
};

const relay = createRelay({ rpc: async (fn, args, opts) => need().transport.client.rpc(fn, args, opts) });

let initiator: Initiator | null = null;
let responder: Responder | null = null;
let wired = false;

function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  const wake = () => {
    initiator?.wake();
    responder?.wake();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") wake();
  });
  window.addEventListener("focus", wake);
  window.addEventListener("online", wake);
  window.addEventListener("pagehide", () => initiator?.cancel({ keepalive: true }));
  if (isNative()) {
    void import("@capacitor/app")
      .then(({ App }) =>
        App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) wake();
        }),
      )
      .catch(() => {});
  }
}

export function getInitiator(): Initiator {
  if (!initiator) {
    initiator = createInitiator({ engine, relay, keepAwake: (on) => void keepAwake(on) });
    wire();
  }
  return initiator;
}

export function getResponder(): Responder {
  if (!responder) {
    responder = createResponder({ engine, relay, cryptoOk: cryptoAvailable, ownCode: () => initiator?.currentCode() ?? null });
    wire();
  }
  return responder;
}

/** useSyncExternalStore adapters. */
export const initiatorStore = {
  subscribe: (fn: () => void) => getInitiator().subscribe(fn),
  get: (): InitiatorView => getInitiator().getView(),
  server: (): InitiatorView => IDLE_A,
};

export const responderStore = {
  subscribe: (fn: () => void) => getResponder().subscribe(fn),
  get: (): ResponderView => getResponder().getView(),
  server: (): ResponderView => IDLE_B,
};
