"use client";
import { useEffect, useRef, useState } from "react";
import { isNative, native } from "@/native/bridge";
import { getSync } from "@/store/boot";
import { store } from "@/store/instance";
import { useApp } from "@/store/hooks";
import { formatCode, pairLink, parsePairPayload, qrSvg } from "@/sync/pairing";
import { Button, Field, Icon, SectionHeader, Sheet } from "@/ui/kit";
import { navigate } from "@/ui/shell/router";
import { syncLabel } from "@/ui/shell/Sidebar";

function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/network|fetch|Failed/i.test(msg)) return "Geen verbinding. Probeer het opnieuw zodra je online bent.";
  return msg || "Er ging iets mis.";
}

function timeAgo(ms: number | null): string {
  if (!ms) return "";
  const min = Math.round((Date.now() - ms) / 60_000);
  if (min < 1) return "zojuist";
  if (min < 60) return `${min} min geleden`;
  const d = new Date(ms);
  return `om ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** "Apparaten koppelen": QR on one device, scan (or type the code) on the other. */
export function SyncSection({ pair }: { pair: { s: string; k: string } | null }) {
  const sync = useApp((s) => s.sync);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<{ link: string; code: string | null; expires: string | null } | null>(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const paired = sync.phase !== "off";

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const showQr = () =>
    run("qr", async () => {
      const eng = getSync();
      if (!eng) throw new Error("Nog even geduld, Orbit start op.");
      const creds = eng.creds ?? (await eng.createSpace());
      let code: string | null = null;
      let expires: string | null = null;
      try {
        const c = await eng.makeCode();
        code = formatCode(c.code);
        expires = c.expires_at;
      } catch {
        /* the QR still works without a code */
      }
      setShow({ link: pairLink(creds.space, creds.secret), code, expires });
    });

  const join = (space: string, secret: string) =>
    run("join", async () => {
      const eng = getSync();
      if (!eng) throw new Error("Nog even geduld, Orbit start op.");
      await eng.join(space, secret);
      store.toast("Gekoppeld — je gegevens worden samengevoegd", "success");
      navigate("/vandaag", { replace: true });
    });

  const scan = async () => {
    if (isNative()) {
      const text = await native.scanQr();
      if (!text) return;
      const p = parsePairPayload(text);
      if (!p) return setError("Dit is geen Orbit-koppelcode.");
      return join(p.space, p.secret);
    }
    setScanOpen(true);
  };

  return (
    <section aria-labelledby="koppelen" id="sectie-sync" className="card flex flex-col gap-3">
      <SectionHeader id="koppelen" icon="devices" title="Apparaten koppelen" className="mb-0" />

      {pair ? (
        <div className="p-3 rounded-2xl bg-surface2 flex flex-col gap-3">
          <p className="m-0 font-semibold">Dit apparaat koppelen?</p>
          <p className="m-0 text-sm text-text2">
            {paired ? "Dit apparaat is al gekoppeld. Als je doorgaat, stap je over naar de andere koppeling; je gegevens worden samengevoegd." : "Je taken, agenda en instellingen worden samengevoegd en blijven daarna gelijk op beide apparaten."}
          </p>
          <div className="flex gap-2">
            <Button variant="primary" icon="link" disabled={!!busy} onClick={() => void join(pair.s, pair.k)}>
              {busy === "join" ? "Koppelen…" : "Koppelen"}
            </Button>
            <Button variant="ghost" onClick={() => navigate("/meer", { replace: true })}>
              Niet nu
            </Button>
          </div>
        </div>
      ) : null}

      {pair ? null : (
        <>
        <p className="m-0 flex items-center gap-2 text-sm">
          <Icon name={!paired ? "cloud-slash" : sync.phase === "error" ? "warning-circle" : "arrows-clockwise"} size={18} className={sync.phase === "error" ? "text-danger" : "text-accent"} />
          <span>
            {syncLabel(sync.phase, sync.lastSyncAt)}
            {paired && sync.lastSyncAt && sync.phase === "idle" ? <span className="text-text2"> · {timeAgo(sync.lastSyncAt)}</span> : null}
          </span>
        </p>
        {sync.error ? <p className="m-0 text-sm text-danger">{sync.error}</p> : null}
        <p className="m-0 text-sm text-text2">
          {paired ? "Laat de QR-code zien om nog een apparaat toe te voegen." : "Toon de QR-code op het ene apparaat en scan hem met het andere. Daarna synchroniseert alles vanzelf."}
        </p>

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon="qr-code" disabled={!!busy} onClick={() => void showQr()}>
            {busy === "qr" ? "Even geduld…" : "Toon mijn QR-code"}
          </Button>
          <Button variant="secondary" icon="scan" disabled={!!busy} onClick={() => void scan()}>
            Scan een QR-code
          </Button>
          <Button variant="ghost" icon="keyboard" disabled={!!busy} onClick={() => setCodeOpen(true)}>
            Code invoeren
          </Button>
        </div>
        {paired ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" icon="arrows-clockwise" onClick={() => void getSync()?.syncNow()}>
              Nu synchroniseren
            </Button>
            <Button size="sm" variant="ghost" icon="sign-out" onClick={() => setLeaving(true)}>
              Ontkoppelen
            </Button>
          </div>
        ) : null}
        </>
      )}
      {error ? (
        <p className="m-0 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Sheet open={!!show} onClose={() => setShow(null)} title="Scan met je andere apparaat">
        {show ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="p-3 rounded-2xl bg-white" style={{ width: 232, height: 232 }} aria-label="QR-code om te koppelen" role="img" dangerouslySetInnerHTML={{ __html: qrSvg(show.link) }} />
            {show.code ? (
              <>
                <p className="m-0 text-sm text-text2">Of typ deze code op het andere apparaat:</p>
                <p className="m-0 display tnum text-3xl font-semibold tracking-widest">{show.code}</p>
                <p className="m-0 text-xs text-text3">10 minuten geldig, één keer te gebruiken</p>
              </>
            ) : null}
            <p className="m-0 text-xs text-text3 max-w-80">Deel deze code alleen met je eigen apparaten: wie hem heeft, kan je gegevens zien.</p>
          </div>
        ) : null}
      </Sheet>

      <CodeSheet open={codeOpen} busy={busy === "join"} onClose={() => setCodeOpen(false)} onRedeem={(code) =>
        run("join", async () => {
          const eng = getSync();
          if (!eng) throw new Error("Nog even geduld, Orbit start op.");
          await eng.redeemCode(code);
          setCodeOpen(false);
          store.toast("Gekoppeld — je gegevens worden samengevoegd", "success");
        })
      } />
      <ScanSheet open={scanOpen} onClose={() => setScanOpen(false)} onResult={(text) => {
        setScanOpen(false);
        const p = parsePairPayload(text);
        if (!p) return setError("Dit is geen Orbit-koppelcode.");
        void join(p.space, p.secret);
      }} />

      <Sheet open={leaving} onClose={() => setLeaving(false)} title="Ontkoppelen?">
        <p className="m-0 text-text2">Dit apparaat stopt met synchroniseren. Je gegevens blijven hier staan.</p>
        <div className="flex flex-col gap-2 mt-4">
          <Button variant="primary" onClick={() => void getSync()?.leave(false).then(() => setLeaving(false))}>
            Alleen dit apparaat ontkoppelen
          </Button>
          <Button variant="danger" onClick={() => void run("leave", async () => { await getSync()?.leave(true); setLeaving(false); })}>
            Ontkoppelen en cloudkopie wissen (alle apparaten)
          </Button>
        </div>
      </Sheet>
    </section>
  );
}

function CodeSheet({ open, busy, onClose, onRedeem }: { open: boolean; busy: boolean; onClose: () => void; onRedeem: (code: string) => void }) {
  const [code, setCode] = useState("");
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (
    <Sheet open={open} onClose={onClose} title="Code invoeren">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (clean.length === 8) onRedeem(clean);
        }}
      >
        <Field label="Code van je andere apparaat" hint="8 tekens, bijv. K7PX-4219">
          <input className="input display tnum text-2xl tracking-widest uppercase" value={formatCode(clean)} onChange={(e) => setCode(e.target.value)} maxLength={9} autoCapitalize="characters" autoComplete="one-time-code" inputMode="text" />
        </Field>
        <Button type="submit" variant="primary" disabled={clean.length !== 8 || busy}>
          {busy ? "Koppelen…" : "Koppelen"}
        </Button>
      </form>
    </Sheet>
  );
}

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

/** Web: camera + BarcodeDetector where available; otherwise explain the camera-app route. */
function ScanSheet({ open, onClose, onResult }: { open: boolean; onClose: () => void; onResult: (text: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"idle" | "running" | "unsupported" | "denied">("idle");
  useEffect(() => {
    if (!open) return;
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!BD || !navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const detector = new BD({ formats: ["qr_code"] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stopped) return;
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        setState("running");
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(v);
            if (codes[0]?.rawValue) return onResult(codes[0].rawValue);
          } catch {
            /* keep trying */
          }
          raf = requestAnimationFrame(() => void tick());
        };
        void tick();
      } catch {
        setState("denied");
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      setState("idle");
    };
  }, [open, onResult]);
  return (
    <Sheet open={open} onClose={onClose} title="Scan de QR-code">
      {state === "unsupported" ? (
        <p className="m-0 text-text2">Deze browser kan niet zelf scannen. Open de camera-app van je telefoon en richt hem op de QR-code: de link opent Orbit en koppelt dit apparaat. Of kies ‘Code invoeren’.</p>
      ) : state === "denied" ? (
        <p className="m-0 text-text2">Orbit mag de camera niet gebruiken. Sta cameratoegang toe, of kies ‘Code invoeren’.</p>
      ) : (
        <div className="relative rounded-2xl overflow-hidden bg-black aspect-square">
          <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
          <div className="absolute inset-10 border-2 rounded-2xl pointer-events-none" style={{ borderColor: "var(--accent)" }} aria-hidden="true" />
        </div>
      )}
    </Sheet>
  );
}
