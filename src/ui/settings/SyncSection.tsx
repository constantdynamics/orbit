"use client";
// TEMPORARY sync section (package S1, sync core). The E2E engine is in place;
// the pairing UI (show code, enter code, scan, join preview, new key) belongs
// to package S3, which replaces the placeholder paragraph marked below.
// Until then this section shows the status, the error/repair actions, the
// registry lines, "Nu synchroniseren" and "Ontkoppelen".
import { useState } from "react";
import { getSync } from "@/store/boot";
import { useApp } from "@/store/hooks";
import { dutch, ERROR_ACTION, STATUS_TEXT, toSyncError } from "@/sync/errors";
import { Button, Icon, SectionHeader, Sheet } from "@/ui/kit";
import { navigate } from "@/ui/shell/router";
import { syncLabel } from "@/ui/shell/Sidebar";

function timeAgo(ms: number | null): string {
  if (!ms) return "";
  const min = Math.round((Date.now() - ms) / 60_000);
  if (min < 1) return "zojuist";
  if (min < 60) return `${min} min geleden`;
  const d = new Date(ms);
  return `om ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** `pair`: the ?s=&k= of an old (v1) pairing link; such links no longer work. */
export function SyncSection({ pair }: { pair: { s: string; k: string } | null }) {
  const sync = useApp((s) => s.sync);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const paired = sync.paired;
  const action = sync.errorKind ? ERROR_ACTION[sync.errorKind] : undefined;

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(dutch(toSyncError(e)));
    } finally {
      setBusy(null);
    }
  };

  const onAction = () => {
    if (!action) return;
    if (action.action === "reload") window.location.reload();
    else void run("forget", async () => void (await getSync()?.forget()));
  };

  const lines: string[] = [];
  if (sync.newerFormat) lines.push(STATUS_TEXT.newerFormat);
  if (sync.skipped) lines.push(STATUS_TEXT.skipped(sync.skipped));
  for (const t of sync.tooLarge) lines.push(STATUS_TEXT.tooLarge(t.title));
  if (sync.unsynced) lines.push(STATUS_TEXT.unsynced(sync.unsynced));

  return (
    <section aria-labelledby="koppelen" id="sectie-sync" className="card flex flex-col gap-3">
      <SectionHeader id="koppelen" icon="devices" title="Apparaten koppelen" className="mb-0" />

      {pair ? (
        <div className="p-3 rounded-2xl bg-surface2 flex flex-col gap-3" role="status">
          <p className="m-0">{dutch("outdated-link")}</p>
          <div>
            <Button size="sm" variant="secondary" onClick={() => navigate("/meer", { replace: true })}>
              Sluiten
            </Button>
          </div>
        </div>
      ) : null}

      <p className="m-0 flex items-center gap-2 text-sm">
        <Icon
          name={!paired && sync.phase === "off" ? "cloud-slash" : sync.phase === "error" ? "warning-circle" : "arrows-clockwise"}
          size={18}
          className={sync.phase === "error" ? "text-danger" : "text-accent"}
        />
        <span>
          {syncLabel(sync.phase, sync.lastSyncAt)}
          {paired && sync.lastSyncAt && sync.phase === "idle" ? <span className="text-text2"> · {timeAgo(sync.lastSyncAt)}</span> : null}
        </span>
      </p>

      {sync.errorKind && sync.phase !== "syncing" ? (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm text-danger" role="alert">
            {dutch(sync.errorKind)}
          </p>
          {action ? (
            <div>
              <Button size="sm" variant="secondary" disabled={!!busy} onClick={onAction}>
                {action.label}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {lines.map((l) => (
        <p key={l} className="m-0 text-sm text-text2">
          {l}
        </p>
      ))}

      {paired ? (
        <>
          <p className="m-0 text-sm text-text2">{STATUS_TEXT.privacy}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon="arrows-clockwise" disabled={!!busy || sync.starting} onClick={() => void getSync()?.syncNow()}>
              Nu synchroniseren
            </Button>
            <Button size="sm" variant="ghost" icon="sign-out" disabled={!!busy} onClick={() => setLeaving(true)}>
              Ontkoppelen
            </Button>
          </div>
        </>
      ) : (
        // PLACEHOLDER (package S3): the pairing flow (show code / enter code / scan / join preview) goes here.
        <p className="m-0 text-sm text-text2">Koppelen met een code van je andere apparaat is in deze testversie nog niet beschikbaar.</p>
      )}

      {error ? (
        <p className="m-0 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Sheet open={leaving} onClose={() => setLeaving(false)} title="Ontkoppelen?">
        <p className="m-0 text-text2">Dit apparaat stopt met synchroniseren. Je gegevens blijven hier staan.</p>
        <p className="m-0 mt-2 text-sm text-text2">{STATUS_TEXT.wipe}</p>
        <div className="flex flex-col gap-2 mt-4">
          <Button
            variant="primary"
            disabled={!!busy}
            onClick={() =>
              void run("leave", async () => {
                await getSync()?.leave(false);
                setLeaving(false);
              })
            }
          >
            Alleen dit apparaat ontkoppelen
          </Button>
          <Button
            variant="danger"
            disabled={!!busy}
            onClick={() =>
              void run("wipe", async () => {
                await getSync()?.leave(true);
                setLeaving(false);
              })
            }
          >
            {busy === "wipe" ? "Bezig…" : "Ontkoppelen en cloudkopie wissen"}
          </Button>
        </div>
        {error && leaving ? (
          <p className="m-0 mt-3 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </Sheet>
    </section>
  );
}
