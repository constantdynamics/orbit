"use client";
// "Koppel een ander apparaat" (PROTOCOL §6.4, §8): this device (A) shows a one-time code + QR and waits for the
// other device. The sheet only renders the module-level initiator (useSyncExternalStore); opening and closing a
// code happen in click handlers (start/cancel), never in effects.
import { useEffect, useState, useSyncExternalStore } from "react";
import { dutch, type SyncErrorKind, STATUS_TEXT } from "@/sync/errors";
import { getInitiator, initiatorStore } from "@/sync/pairing/active";
import { formatCode } from "@/sync/pairing/code";
import { Button, Sheet } from "@/ui/kit";
import { timeLeft } from "./copy";
import { Line } from "./Line";
import { QrBlock } from "./QrBlock";

/** Errors after which a new code right away makes no sense. */
const NO_NEW_CODE = new Set<SyncErrorKind>(["too-many", "server-outdated", "unsupported", "changed-elsewhere", "corrupt-creds", "auth"]);

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function ShowCodeSheet() {
  const view = useSyncExternalStore(initiatorStore.subscribe, initiatorStore.get, initiatorStore.server);
  const now = useNow(view.phase === "showing");
  const close = () => getInitiator().cancel();
  const again = () => void getInitiator().start();

  return (
    <Sheet open={view.phase !== "idle"} onClose={close} title="Koppel een ander apparaat" starry>
      <div className="flex flex-col gap-4">
        {view.phase === "creating" ? (
          <Line icon="cloud-check">{STATUS_TEXT.creating}</Line>
        ) : view.phase === "opening" ? (
          <>
            {view.notice === "rejected" ? (
              <Line icon="warning-circle" tone="danger" alert>
                {dutch("code-rejected", { role: "A" })}
              </Line>
            ) : null}
            <Line icon="qr-code">Code maken…</Line>
          </>
        ) : view.phase === "showing" ? (
          <>
            {view.notice === "rejected" ? (
              <Line icon="warning-circle" tone="danger" alert>
                {dutch("code-rejected", { role: "A" })}
              </Line>
            ) : null}
            <p className="m-0 font-body text-sm leading-normal text-text2">Scan deze QR-code met je andere apparaat, of typ daar deze code:</p>
            <QrBlock link={view.link} code={formatCode(view.code)} expiry={`Nog ${timeLeft(view.expiresAt - now)} geldig`} />
            {view.retrying ? <Line icon="wifi-slash">{dutch("offline")}</Line> : null}
            <p className="m-0 font-body text-sm leading-normal text-text2">10 minuten geldig, één keer te gebruiken. Laat dit scherm open tot het gekoppeld is.</p>
            <p className="m-0 font-body text-xs leading-normal text-text2">Heb je de Orbit-app? Scan dan in de app (Meer → Apparaten koppelen → Scan QR-code).</p>
          </>
        ) : view.phase === "confirming" ? (
          <>
            <Line icon="check-circle" tone="accent">
              Code klopt — je andere apparaat wordt gekoppeld…
            </Line>
            {view.retrying ? <Line icon="wifi-slash">{dutch("offline")}</Line> : null}
          </>
        ) : view.phase === "done" ? (
          <>
            <Line icon="check-circle" tone="accent">
              Gekoppeld met je andere apparaat
            </Line>
            <Button variant="primary" block onClick={close} data-autofocus>
              Klaar
            </Button>
          </>
        ) : view.phase === "failed" ? (
          <>
            <Line icon="warning-circle" tone="danger" alert>
              {dutch(view.error, { role: "A" })}
            </Line>
            {NO_NEW_CODE.has(view.error) ? (
              <Button variant="secondary" block onClick={close}>
                Sluiten
              </Button>
            ) : (
              <Button variant="primary" block icon="qr-code" onClick={again}>
                Nieuwe code
              </Button>
            )}
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
