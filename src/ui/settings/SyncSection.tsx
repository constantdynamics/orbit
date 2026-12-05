"use client";
// Meer → "Apparaten koppelen" (PROTOCOL §5.6–§5.8, §6, §8; SPEC-PLANETARIUM §6f, starry card).
//   Unpaired: Toon mijn QR-code (this device shows a code; creates the encrypted cloud copy first) ·
//             Scan QR-code (native scanner in the app, camera + BarcodeDetector on the web) · Code invoeren.
//   Paired:   status + notices, Toon mijn QR-code (add a device), Nu synchroniseren,
//             "Apparaat kwijt? Maak een nieuwe sleutel" (rotate) and Ontkoppelen (this device / also the cloud copy).
//   The privacy line is always visible. #/koppel (a pairing link, captured by the router before the first render)
//   shows "Dit apparaat koppelen?" with the code and an explicit Koppelen button.
// The pairing machines are module-level (src/sync/pairing/active.ts); the sheets only subscribe to them.
import { useState, useSyncExternalStore } from "react";
import { isNative, native } from "@/native/bridge";
import { getSync } from "@/store/boot";
import { useApp } from "@/store/hooks";
import type { SyncInfo } from "@/store/store";
import { dutch, ERROR_ACTION, STATUS_TEXT, type SyncErrorKind, toSyncError } from "@/sync/errors";
import { cryptoAvailable } from "@/sync/keys";
import { getInitiator, getResponder } from "@/sync/pairing/active";
import { formatCode } from "@/sync/pairing/code";
import { type KoppelRequest, parseScanned, pendingKoppel, setPendingKoppel, subscribeKoppel } from "@/sync/pairing/link";
import { Button, Icon, Sheet } from "@/ui/kit";
import { getRoute, navigate } from "@/ui/shell/router";
import { syncLabel } from "@/ui/shell/Sidebar";
import { openWeekLink } from "@/ui/shell/weekLink";
import { NOT_A_CODE, spelled } from "./pairing/copy";
import { EnterCodeSheet } from "./pairing/EnterCodeSheet";
import { Line } from "./pairing/Line";
import { ScanSheet } from "./pairing/ScanSheet";
import { ShowCodeSheet } from "./pairing/ShowCodeSheet";

/** Errors Orbit retries by itself: shown quietly, not as an alert. */
const QUIET = new Set<SyncErrorKind>(["offline", "timeout", "server", "rate"]);
/** Errors that leave nothing to do but their repair action. */
const BROKEN = new Set<SyncErrorKind>(["auth", "corrupt-creds", "changed-elsewhere"]);

const noSubscribe = () => () => {};
const serverTrue = () => true;
const serverNull = () => null;

function timeAgo(ms: number | null): string {
  if (!ms) return "";
  const min = Math.round((Date.now() - ms) / 60_000);
  if (min < 1) return "zojuist";
  if (min < 60) return `${min} min geleden`;
  const d = new Date(ms);
  return `om ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function leaveKoppelRoute() {
  if (getRoute().path === "/koppel") navigate("/meer", { replace: true });
}

/** `koppel`: the #/koppel route is open (a pairing link; the router already moved its code into memory). */
export function SyncSection({ koppel }: { koppel: boolean }) {
  const sync = useApp((s) => s.sync);
  const cryptoOk = useSyncExternalStore(noSubscribe, cryptoAvailable, serverTrue);
  const pending = useSyncExternalStore(subscribeKoppel, pendingKoppel, serverNull);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const paired = sync.paired;
  const broken = !!sync.errorKind && BROKEN.has(sync.errorKind);
  const action = sync.errorKind ? ERROR_ACTION[sync.errorKind] : undefined;

  const showCode = () => {
    setNotice(null);
    void getInitiator().start();
  };
  const enterCode = () => {
    setNotice(null);
    getResponder().open();
  };
  const onScanned = (text: string) => {
    setScanOpen(false);
    if (openWeekLink(text)) return; // a scanned week link opens "Vaste week toevoegen?"
    const req = parseScanned(text);
    if (req.kind === "code") void getResponder().submit(req.code.code);
    else setNotice(req.kind === "outdated" ? dutch("outdated-link") : NOT_A_CODE);
  };
  const scan = async () => {
    setNotice(null);
    if (!isNative()) return setScanOpen(true);
    const text = await native.scanQr();
    if (text) onScanned(text);
  };

  const onAction = async () => {
    if (!action) return;
    if (action.action === "reload") return window.location.reload();
    setBusy(true);
    try {
      await getSync()?.forget();
    } catch (e) {
      setNotice(dutch(toSyncError(e)));
    } finally {
      setBusy(false);
    }
  };

  const lines: string[] = [];
  if (sync.newerFormat) lines.push(STATUS_TEXT.newerFormat);
  if (sync.skipped) lines.push(STATUS_TEXT.skipped(sync.skipped));
  for (const t of sync.tooLarge) lines.push(STATUS_TEXT.tooLarge(t.title));
  if (sync.unsynced) lines.push(STATUS_TEXT.unsynced(sync.unsynced));

  return (
    <section aria-labelledby="koppelen" id="sectie-sync" className="card starry meer-card">
      <h2 id="koppelen" className="card-title">
        <Icon name="devices" size={22} />
        Apparaten koppelen
      </h2>

      {koppel && pending ? <KoppelCard req={pending} paired={paired} cryptoOk={cryptoOk} /> : null}

      {!paired ? (
        <p className="m-0 font-body text-sm leading-normal text-text2">
          Gebruik Orbit op meer apparaten, bijvoorbeeld je telefoon en je laptop. Toon op het ene apparaat een code en scan of typ die op het andere: al je gegevens komen mee.
        </p>
      ) : null}

      <StatusLine sync={sync} />

      {sync.errorKind && sync.phase !== "syncing" && !(sync.errorKind === "offline" && sync.phase === "offline") ? (
        <div className="flex flex-col gap-2">
          {QUIET.has(sync.errorKind) ? (
            <p className="m-0 text-sm text-text2" role="status">
              {dutch(sync.errorKind)}
            </p>
          ) : (
            <p className="m-0 text-sm text-danger" role="alert">
              {dutch(sync.errorKind)}
            </p>
          )}
          {action ? (
            <div>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void onAction()}>
                {action.label}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {lines.map((l) => (
        <p key={l} className="m-0 flex items-start gap-2 text-sm text-text2">
          <Icon name="info" size={18} className="text-text2 shrink-0 mt-px" />
          <span>{l}</span>
        </p>
      ))}

      <p className="m-0 flex items-start gap-2 font-body text-sm leading-normal text-text2">
        <Icon name="key" size={18} className="text-accent shrink-0 mt-0.5" />
        <span>{STATUS_TEXT.privacy}</span>
      </p>

      {!cryptoOk ? (
        <p className="m-0 text-sm text-danger" role="alert">
          {dutch("unsupported")}
        </p>
      ) : null}

      {!paired ? (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
          <Button variant="primary" icon="qr-code" className="w-full sm:w-auto" disabled={!cryptoOk} onClick={showCode}>
            Toon mijn QR-code
          </Button>
          <Button variant="secondary" icon="scan" className="w-full sm:w-auto" disabled={!cryptoOk} onClick={() => void scan()}>
            Scan QR-code
          </Button>
          <Button variant="secondary" icon="keyboard" className="w-full sm:w-auto" disabled={!cryptoOk} onClick={enterCode}>
            Code invoeren
          </Button>
        </div>
      ) : !broken ? (
        <>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            <Button variant="primary" icon="qr-code" className="w-full sm:w-auto" disabled={!cryptoOk || sync.starting} onClick={showCode}>
              Toon mijn QR-code
            </Button>
            <Button variant="secondary" icon="arrows-clockwise" className="w-full sm:w-auto" disabled={sync.starting || sync.phase === "syncing"} onClick={() => void getSync()?.syncNow()}>
              Nu synchroniseren
            </Button>
          </div>
          <div className="flex flex-col items-start -ml-3">
            <Button variant="ghost" icon="key" disabled={sync.starting} onClick={() => setRotating(true)}>
              Apparaat kwijt? Maak een nieuwe sleutel
            </Button>
            <Button variant="ghost" icon="sign-out" onClick={() => setLeaving(true)}>
              Ontkoppelen
            </Button>
          </div>
        </>
      ) : null}

      {notice ? (
        <p className="m-0 text-sm text-danger" role="alert">
          {notice}
        </p>
      ) : null}

      <ShowCodeSheet />
      <EnterCodeSheet onDone={leaveKoppelRoute} />
      <ScanSheet open={scanOpen} onClose={() => setScanOpen(false)} onResult={onScanned} />
      <RotateSheet open={rotating} onClose={() => setRotating(false)} />
      <LeaveSheet open={leaving} onClose={() => setLeaving(false)} />
    </section>
  );
}

function StatusLine({ sync }: { sync: SyncInfo }) {
  const icon = !sync.paired ? "cloud-slash" : sync.phase === "error" ? "warning-circle" : sync.phase === "offline" ? "wifi-slash" : "arrows-clockwise";
  return (
    <p className="m-0 flex items-center gap-2 text-sm text-text2">
      <Icon name={icon} size={18} className={sync.phase === "error" ? "text-danger" : "text-accent"} />
      <span>
        {sync.starting ? "Gekoppeld" : syncLabel(sync.paired ? sync.phase : "off", sync.lastSyncAt)}
        {sync.paired && sync.lastSyncAt && sync.phase === "idle" ? ` · ${timeAgo(sync.lastSyncAt)}` : null}
      </span>
    </p>
  );
}

/** #/koppel: a pairing link was opened. Pairing needs an explicit tap. */
function KoppelCard({ req, paired, cryptoOk }: { req: KoppelRequest; paired: boolean; cryptoOk: boolean }) {
  const dismiss = () => {
    setPendingKoppel(null);
    leaveKoppelRoute();
  };
  const problem = req.kind === "outdated" ? dutch("outdated-link") : req.kind === "invalid" ? dutch("code-gone") : paired ? dutch("already-paired") : !cryptoOk ? dutch("unsupported") : null;

  if (problem || req.kind !== "code") {
    return (
      <div className="inset flex flex-col gap-3">
        <p className="m-0 text-sm text-danger" role="alert">
          {problem}
        </p>
        <div>
          <Button size="sm" variant="secondary" onClick={dismiss}>
            Sluiten
          </Button>
        </div>
      </div>
    );
  }
  const code = req.code.code;
  return (
    <div className="inset flex flex-col gap-3" role="group" aria-labelledby="koppel-vraag">
      <p id="koppel-vraag" className="m-0 font-semibold" style={{ fontSize: 17 }}>
        Dit apparaat koppelen?
      </p>
      <p className="m-0 font-body text-sm leading-normal text-text2">Je opende een koppellink met deze code. Koppel alleen met je eigen apparaten.</p>
      <p className="m-0 tnum" style={{ fontSize: 26, fontWeight: 600, letterSpacing: "0.08em", lineHeight: 1.2 }} aria-label={`Code: ${spelled(code)}`}>
        {formatCode(code)}
      </p>
      <div className="flex flex-wrap gap-2.5">
        <Button
          variant="primary"
          icon="devices"
          onClick={() => {
            setPendingKoppel(null);
            void getResponder().submit(code);
          }}
        >
          Koppelen
        </Button>
        <Button variant="secondary" onClick={dismiss}>
          Niet nu
        </Button>
      </div>
    </div>
  );
}

/** "Apparaat kwijt? Maak een nieuwe sleutel" (§5.8): new cloud copy under a new key, then show a code. */
function RotateSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };
  const rotate = async () => {
    const engine = getSync();
    if (!engine) return;
    setBusy(true);
    setError(null);
    try {
      await engine.rotate();
      setBusy(false);
      onClose();
      void getInitiator().start(); // the remaining devices pair again with the new key
    } catch (e) {
      setBusy(false);
      setError(dutch(toSyncError(e)));
    }
  };
  return (
    <Sheet open={open} onClose={close} title="Nieuwe sleutel maken?">
      <div className="flex flex-col gap-4">
        <p className="m-0 font-body text-sm leading-normal text-text2">{STATUS_TEXT.rotate}</p>
        {busy ? <Line icon="cloud-check">{STATUS_TEXT.creating}</Line> : null}
        {error ? (
          <p className="m-0 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-2.5">
          <Button variant="primary" block icon="key" disabled={busy} onClick={() => void rotate()}>
            {busy ? "Bezig…" : "Nieuwe sleutel maken"}
          </Button>
          <Button variant="secondary" block disabled={busy} onClick={close}>
            Annuleren
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

/** "Ontkoppelen": only this device, or also delete the (encrypted) cloud copy. Local data always stays. */
function LeaveSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState<"leave" | "wipe" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };
  const leave = async (wipe: boolean) => {
    const engine = getSync();
    if (!engine) return;
    setBusy(wipe ? "wipe" : "leave");
    setError(null);
    try {
      await engine.leave(wipe);
      setBusy(null);
      onClose();
    } catch (e) {
      setBusy(null);
      setError(dutch(toSyncError(e)));
    }
  };
  return (
    <Sheet open={open} onClose={close} title="Ontkoppelen?">
      <div className="flex flex-col gap-4">
        <p className="m-0 font-body text-sm leading-normal text-text2">Dit apparaat stopt met synchroniseren. Je gegevens blijven op dit apparaat staan.</p>
        <div className="flex flex-col gap-2">
          <Button variant="secondary" block icon="sign-out" disabled={!!busy} onClick={() => void leave(false)}>
            {busy === "leave" ? "Bezig…" : "Alleen dit apparaat ontkoppelen"}
          </Button>
          <p className="m-0 px-1.5 text-xs leading-normal text-text2">De cloudkopie blijft bestaan en je andere apparaten blijven gekoppeld.</p>
        </div>
        <div className="flex flex-col gap-2">
          <Button variant="danger" block icon="trash" disabled={!!busy} onClick={() => void leave(true)}>
            {busy === "wipe" ? "Bezig…" : "Ontkoppelen en cloudkopie wissen"}
          </Button>
          <p className="m-0 px-1.5 text-xs leading-normal text-text2">{STATUS_TEXT.wipe} Je andere apparaten synchroniseren daarna niet meer met elkaar.</p>
        </div>
        {error ? (
          <p className="m-0 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}
