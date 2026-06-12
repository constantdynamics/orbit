"use client";

import { useRef, useState } from "react";
import { todayKey } from "@/domain/time";
import type { ThemeMode } from "@/domain/types";
import { ALL_TABS } from "@/components/NavTabs";
import { accentPresets, useTheme } from "@/lib/ThemeContext";
import { getNotificationPermission, requestNotificationPermission } from "@/lib/notifications";
import { isCloudConfigured } from "@/lib/sync/manager";
import { createPairingCode, linkEmail, redeemPairingCode, signInWithEmail, signOutCloud } from "@/lib/sync";
import { actions } from "@/store/actions";
import { useStore, useSyncStatus } from "@/store/hooks";
import { store } from "@/store/instance";
import { VERSION_LABEL } from "@/lib/version";

const MODES: { v: ThemeMode; label: string }[] = [
  { v: "dark", label: "Donker" },
  { v: "light", label: "Licht" },
  { v: "auto", label: "Auto" },
];

export default function SettingsPanel() {
  const theme = useTheme();
  const settings = useStore((s) => s.settings);
  const syncStatus = useSyncStatus();
  const fileRef = useRef<HTMLInputElement>(null);
  const [notifPerm, setNotifPerm] = useState<string>(typeof window === "undefined" ? "unsupported" : getNotificationPermission());

  const exportData = () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { hydrated, syncStatus: _s, ...data } = store.getState();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `orbit-backup-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importData = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        actions.importState(JSON.parse(String(reader.result)));
      } catch {
        /* invalid file */
      }
    };
    reader.readAsText(file);
  };

  const toggleWeather = (on: boolean) => {
    if (on && !settings.coords && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => actions.updateSettings({ weatherEnabled: true, coords: { lat: pos.coords.latitude, lon: pos.coords.longitude } }),
        () => actions.updateSettings({ weatherEnabled: true }),
      );
    } else {
      actions.updateSettings({ weatherEnabled: on });
    }
  };

  const enableNotifications = async () => {
    const ok = await requestNotificationPermission();
    actions.updateSettings({ notificationsEnabled: ok });
    setNotifPerm(getNotificationPermission());
  };

  const hiddenTabs = settings.hiddenTabs ?? [];
  const toggleTab = (id: string, show: boolean) => {
    const next = show ? hiddenTabs.filter((t) => t !== id) : Array.from(new Set([...hiddenTabs, id]));
    actions.updateSettings({ hiddenTabs: next });
  };

  return (
    <div className="panel">
      {/* Theme */}
      <div className="card stack">
        <span className="sectionTitle">Weergave</span>
        <div className="chipRow">
          {MODES.map((m) => (
            <button key={m.v} className={`chip${theme.mode === m.v ? " active" : ""}`} onClick={() => theme.setMode(m.v)}>{m.label}</button>
          ))}
        </div>
        <div className="field"><label>Accentkleur</label>
          <div className="rowGap" style={{ flexWrap: "wrap" }}>
            {accentPresets.map((p) => (
              <button key={p.value} onClick={() => theme.setAccent(p.value, p.accent2)} title={p.name}
                style={{ width: 30, height: 30, borderRadius: "50%", cursor: "pointer", background: `linear-gradient(135deg, ${p.value}, ${p.accent2})`, border: theme.accent === p.value ? "3px solid var(--text)" : "1px solid var(--border)" }} />
            ))}
            <input type="color" value={theme.accent} onChange={(e) => theme.setCustomAccent(e.target.value, theme.accent2)} style={{ width: 30, height: 30, borderRadius: "50%", border: "none", background: "none", cursor: "pointer" }} />
          </div>
        </div>
        <label className="rowBetween" style={{ cursor: "pointer" }}>
          <span>Compacte weergave</span>
          <input type="checkbox" checked={theme.compactView} onChange={theme.toggleCompactView} />
        </label>
      </div>

      {/* Tabs */}
      <div className="card stack">
        <span className="sectionTitle">Tabbladen</span>
        <p className="muted3">Kies welke tabbladen onderin verschijnen.</p>
        {ALL_TABS.map((t) => {
          const shown = Boolean(t.lockedVisible) || !hiddenTabs.includes(t.id);
          return (
            <label key={t.id} className="rowBetween" style={{ cursor: t.lockedVisible ? "default" : "pointer", opacity: t.lockedVisible ? 0.55 : 1 }}>
              <span>{t.icon} {t.label}</span>
              <input type="checkbox" checked={shown} disabled={t.lockedVisible} onChange={(e) => toggleTab(t.id, e.target.checked)} />
            </label>
          );
        })}
      </div>

      {/* Sync */}
      <SyncSection status={syncStatus} />

      {/* Context */}
      <div className="card stack">
        <span className="sectionTitle">Context</span>
        <label className="rowBetween" style={{ cursor: "pointer" }}>
          <span>Weer gebruiken voor suggesties</span>
          <input type="checkbox" checked={settings.weatherEnabled} onChange={(e) => toggleWeather(e.target.checked)} />
        </label>
        <div className="rowBetween">
          <span>Notificaties</span>
          {notifPerm === "granted" ? (
            <span className="badge" style={{ color: "#22c55e" }}>✓ aan</span>
          ) : (
            <button className="btn btnGhost" style={{ padding: "6px 10px", fontSize: 13 }} onClick={enableNotifications}>Inschakelen</button>
          )}
        </div>
      </div>

      {/* Data */}
      <div className="card stack">
        <span className="sectionTitle">Gegevens</span>
        <div className="grid2">
          <button className="btn" onClick={exportData}>⬇️ Exporteer</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>⬆️ Importeer</button>
        </div>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importData(e.target.files[0])} />
        <button className="btn btnGhost" onClick={() => actions.resetWeights()}>↺ Reset suggestie-voorkeuren</button>
        <button className="btn btnGhost" onClick={() => { if (confirm("Alle DEMO-items uit alle tabbladen verwijderen?")) actions.clearDemoData(); }}>🧹 Wis demo-data</button>
        <button className="btn btnDanger" onClick={() => { if (confirm("Alles resetten naar standaard?")) actions.resetAll(); }}>Reset alles</button>
      </div>

      <p className="muted3" style={{ textAlign: "center" }}>
        Orbit · jouw data, jouw apparaten.<br />
        <span style={{ fontSize: 11, opacity: 0.7 }}>{VERSION_LABEL}</span>
      </p>
    </div>
  );
}

function statusLabel(s: string) {
  return s === "synced" ? "Gesynct" : s === "offline" ? "Offline" : s === "syncing" ? "Synct…" : "Lokaal";
}

function SyncSection({ status }: { status: string }) {
  const configured = isCloudConfigured();
  const [code, setCode] = useState<string | null>(null);
  const [enterCode, setEnterCode] = useState("");
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg(ok);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Er ging iets mis");
    }
  };

  return (
    <div className="card stack">
      <span className="sectionTitle">Apparaten & sync</span>
      <p className="muted">Status: <strong>{statusLabel(status)}</strong></p>
      {!configured ? (
        <p className="muted3">Lokale opslag is actief en werkt offline. Na deploy met Supabase verschijnen hier koppelcode + e-mail-login om laptop en mobiel te synchroniseren.</p>
      ) : (
        <>
          <button className="btn" onClick={() => run(async () => { const r = await createPairingCode(); setCode(r.code); }, "")}>📱 Koppel een apparaat</button>
          {code && (
            <div className="card tight" style={{ textAlign: "center" }}>
              <div className="muted3">Voer deze code in op je andere apparaat (15 min geldig)</div>
              <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: 4 }}>{code}</div>
            </div>
          )}
          <div className="field"><label>Koppelcode invoeren</label>
            <div className="rowGap">
              <input className="input" value={enterCode} onChange={(e) => setEnterCode(e.target.value)} placeholder="ABC123" />
              <button className="btn btnPrimary" onClick={() => run(() => redeemPairingCode(enterCode), "Gekoppeld!")}>Koppel</button>
            </div>
          </div>
          <div className="field"><label>E-mail (inloggen op elk apparaat)</label>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jij@voorbeeld.nl" />
            <div className="rowGap" style={{ marginTop: 6 }}>
              <button className="btn" onClick={() => run(() => linkEmail(email), "Check je inbox om te bevestigen")}>Koppel e-mail</button>
              <button className="btn" onClick={() => run(() => signInWithEmail(email), "Magic link verstuurd")}>Login-link</button>
            </div>
          </div>
          <button className="btn btnDanger" onClick={() => run(() => signOutCloud(), "Uitgelogd")}>Uitloggen</button>
        </>
      )}
      {msg && <p className="muted3">{msg}</p>}
    </div>
  );
}
