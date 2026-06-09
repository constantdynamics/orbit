"use client";

import { useRef, useState } from "react";
import { todayKey } from "@/domain/time";
import type { ThemeMode } from "@/domain/types";
import { accentPresets, useTheme } from "@/lib/ThemeContext";
import { getNotificationPermission, requestNotificationPermission } from "@/lib/notifications";
import { isCloudConfigured } from "@/lib/sync/manager";
import { actions } from "@/store/actions";
import { useStore, useSyncStatus } from "@/store/hooks";
import { store } from "@/store/instance";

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

      {/* Sync */}
      <div className="card stack">
        <span className="sectionTitle">Apparaten & sync</span>
        <p className="muted">Status: <strong>{syncStatus === "synced" ? "Gesynct" : syncStatus === "offline" ? "Offline" : syncStatus === "syncing" ? "Synct…" : "Lokaal"}</strong></p>
        {isCloudConfigured() ? (
          <p className="muted3">Cloud-opslag actief. Koppel een ander apparaat met een koppelcode of e-mail (hieronder).</p>
        ) : (
          <p className="muted3">Lokale opslag is actief en werkt offline. Na deploy met Supabase verschijnen hier koppelcode + e-mail-login om laptop en mobiel te synchroniseren.</p>
        )}
      </div>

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
        <button className="btn btnDanger" onClick={() => { if (confirm("Alles resetten naar standaard?")) actions.resetAll(); }}>Reset alles</button>
      </div>

      <p className="muted3" style={{ textAlign: "center" }}>Orbit · lokaal-first, jouw data blijft van jou.</p>
    </div>
  );
}
