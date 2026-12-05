"use client";
// "Code invoeren" (PROTOCOL §6.5, §5.7): this device (B) types or scans the other device's code, waits for it,
// shows the join preview and only merges after an explicit tap. Renders the module-level responder.
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { dutch, STATUS_TEXT } from "@/sync/errors";
import { getResponder, responderStore } from "@/sync/pairing/active";
import { formatCode } from "@/sync/pairing/code";
import { responderText } from "@/sync/pairing/responder";
import { Button, Field, Sheet } from "@/ui/kit";
import { previewSentence } from "./copy";
import { Line } from "./Line";

export function EnterCodeSheet({ onDone }: { onDone?: () => void }) {
  const view = useSyncExternalStore(responderStore.subscribe, responderStore.get, responderStore.server);
  const [value, setValue] = useState("");
  const errorId = useId();
  const r = getResponder;

  // Every new entry view (opened, error, cleared after a rejected code) resets the field to what the machine kept.
  useEffect(() => {
    if (view.phase === "entry") setValue(view.prefill);
  }, [view]);

  const close = () => {
    r().cancel();
    onDone?.();
  };

  const entering = view.phase === "entry" || view.phase === "checking" || view.phase === "waiting";
  const joining = view.phase === "loading" || view.phase === "preview" || view.phase === "merging" || view.phase === "done";
  const title = joining ? "Dit apparaat koppelen" : "Code invoeren";
  const error = view.phase === "entry" ? view.error : null;
  const busy = view.phase === "checking" || view.phase === "waiting";

  return (
    <Sheet open={view.phase !== "idle"} onClose={close} title={title} starry>
      {entering ? (
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && value.trim()) void r().submit(value);
          }}
        >
          <Field label="Code van je andere apparaat" hint="8 tekens, bijvoorbeeld K7PQ-M3TZ">
            <input
              className="input tnum uppercase"
              style={{ fontSize: 22, fontWeight: 600, letterSpacing: "0.08em", ...(error ? { borderColor: "var(--danger)" } : null) }}
              value={busy ? formatCode(view.code) : value}
              onChange={(e) => setValue(e.target.value)}
              disabled={busy}
              autoComplete="one-time-code"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              inputMode="text"
              enterKeyHint="go"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
            />
          </Field>
          {error ? (
            <p id={errorId} className="m-0 text-sm text-danger" role="alert">
              {responderText(error)}
            </p>
          ) : null}
          {view.phase === "checking" ? <Line icon="key">Code controleren…</Line> : null}
          {view.phase === "waiting" ? (
            <>
              <Line icon="devices">{view.hint ? "Wacht op je andere apparaat… Houd daar het scherm met de code aan." : "Wacht op je andere apparaat…"}</Line>
              {view.retrying ? <Line icon="wifi-slash">{dutch("offline")}</Line> : null}
            </>
          ) : null}
          <Button type="submit" variant="primary" block disabled={busy || !value.trim()}>
            {busy ? "Koppelen…" : "Koppelen"}
          </Button>
        </form>
      ) : view.phase === "loading" ? (
        <Line icon="cloud-check">Gegevens van je andere apparaat ophalen…</Line>
      ) : view.phase === "preview" ? (
        <div className="flex flex-col gap-4">
          <p className="m-0 font-body text-sm leading-normal text-text">{view.preview.empty ? STATUS_TEXT.emptySpace : previewSentence(view.preview)}</p>
          {view.preview.newerFormat ? <Line icon="info">{STATUS_TEXT.newerFormat}</Line> : null}
          {view.preview.skipped ? <Line icon="info">{STATUS_TEXT.skipped(view.preview.skipped)}</Line> : null}
          <div className="flex flex-col gap-2.5">
            <Button variant="primary" block icon="devices" onClick={() => void r().confirm()} data-autofocus>
              {view.preview.empty ? "Koppelen" : "Samenvoegen"}
            </Button>
            <Button variant="secondary" block onClick={close}>
              Annuleren
            </Button>
          </div>
        </div>
      ) : view.phase === "merging" ? (
        <Line icon="arrows-clockwise">Samenvoegen…</Line>
      ) : view.phase === "done" ? (
        <div className="flex flex-col gap-4">
          <Line icon="check-circle" tone="accent">
            Gekoppeld met je andere apparaat. Je gegevens worden samengevoegd.
          </Line>
          <Button variant="primary" block onClick={close} data-autofocus>
            Klaar
          </Button>
        </div>
      ) : view.phase === "failed" ? (
        <div className="flex flex-col gap-4">
          <Line icon="warning-circle" tone="danger" alert>
            {responderText(view.error)}
          </Line>
          <div className="flex flex-col gap-2.5">
            {view.canRetry ? (
              <Button variant="primary" block icon="arrows-clockwise" onClick={() => void r().retry()}>
                Opnieuw proberen
              </Button>
            ) : null}
            <Button variant="secondary" block onClick={close}>
              {view.canRetry ? "Annuleren" : "Sluiten"}
            </Button>
          </div>
        </div>
      ) : null}
    </Sheet>
  );
}

