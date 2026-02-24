"use client";

import { useTheme, accentPresets } from "@/lib/ThemeContext";
import type { ThemeMode } from "@/lib/ThemeContext";
import styles from "./SettingsPanel.module.css";

type Props = { active: boolean };

const modeOptions: { value: ThemeMode; label: string }[] = [
  { value: "dark", label: "Donker" },
  { value: "light", label: "Licht" },
  { value: "auto", label: "Auto" },
];

function modeDescription(mode: ThemeMode, resolvedMode: "dark" | "light"): string {
  if (mode === "auto") {
    return resolvedMode === "dark"
      ? "Volgt systeeminstelling (donker)"
      : "Volgt systeeminstelling (licht)";
  }
  return mode === "dark" ? "Donker thema actief" : "Licht thema actief";
}

function exportOrbitData(): void {
  if (typeof window === "undefined") return;
  const data: Record<string, unknown> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith("orbit-")) {
      try {
        data[key] = JSON.parse(localStorage.getItem(key)!);
      } catch {
        data[key] = localStorage.getItem(key);
      }
    }
  }

  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `orbit-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function createBackup(): void {
  if (typeof window === "undefined") return;
  const data: Record<string, unknown> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith("orbit-")) {
      try {
        data[key] = JSON.parse(localStorage.getItem(key)!);
      } catch {
        data[key] = localStorage.getItem(key);
      }
    }
  }

  const backup = {
    version: "2.0.0",
    createdAt: new Date().toISOString(),
    data,
  };

  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `orbit-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getLastAutoBackupDate(): string | null {
  if (typeof window === "undefined") return null;
  const saved = localStorage.getItem("orbit-last-backup");
  return saved ?? null;
}

export default function SettingsPanel({ active }: Props) {
  const {
    mode,
    resolvedMode,
    setMode,
    accent,
    setAccent,
    customAccent,
    customAccent2,
    setCustomAccent,
    isCustom,
    compactView,
    toggleCompactView,
  } = useTheme();

  const lastBackup = getLastAutoBackupDate();

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.container}>
        {/* ── Weergave ── */}
        <div className={styles.sectionTitle}>Weergave</div>

        {/* #7 — Auto dark/light theme */}
        <div className={styles.settingCard}>
          <div className={styles.settingRow}>
            <div>
              <div className={styles.settingName}>Thema modus</div>
              <div className={styles.settingDesc}>
                {modeDescription(mode, resolvedMode)}
              </div>
            </div>
          </div>
          <div className={styles.modeSelect}>
            {modeOptions.map((opt) => (
              <button
                key={opt.value}
                className={`${styles.modeBtn} ${mode === opt.value ? styles.modeActive : ""}`}
                onClick={() => setMode(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* #9 — Compact view toggle */}
        <div className={styles.settingCard}>
          <div className={styles.settingRow}>
            <div>
              <div className={styles.settingName}>Compacte weergave</div>
              <div className={styles.settingDesc}>
                {compactView
                  ? "Compacte modus is ingeschakeld"
                  : "Standaard weergave actief"}
              </div>
            </div>
            <div className={styles.compactToggle}>
              <button className={styles.themeToggle} onClick={toggleCompactView}>
                <div
                  className={`${styles.toggleTrack} ${compactView ? styles.lightTrack : ""}`}
                >
                  <div
                    className={`${styles.toggleThumb} ${compactView ? styles.lightThumb : ""}`}
                  />
                </div>
              </button>
            </div>
          </div>
        </div>

        {/* ── Accentkleur ── */}
        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>
          Accentkleur
        </div>

        {/* Presets */}
        <div className={styles.settingCard}>
          <div className={styles.colorGrid}>
            {accentPresets.map((preset) => (
              <div
                key={preset.value}
                className={`${styles.colorOption} ${
                  accent === preset.value && !isCustom ? styles.colorSelected : ""
                }`}
                onClick={() => setAccent(preset.value, preset.accent2)}
              >
                <div
                  className={styles.colorCircle}
                  style={{ background: preset.value }}
                />
                <div
                  className={styles.colorCircleSm}
                  style={{ background: preset.accent2 }}
                />
                <span>{preset.name}</span>
              </div>
            ))}
          </div>
        </div>

        {/* #8 — Custom color picker */}
        <div className={styles.settingCard}>
          <div className={styles.settingName} style={{ marginBottom: 10 }}>
            Eigen accentkleur
          </div>
          <div className={styles.customColorSection}>
            <div className={styles.colorPickerRow}>
              <label>Primaire kleur</label>
              <input
                type="color"
                className={styles.colorPicker}
                value={customAccent || accent}
                onChange={(e) =>
                  setCustomAccent(e.target.value, customAccent2 || accent)
                }
              />
            </div>
            <div className={styles.colorPickerRow}>
              <label>Secundaire kleur</label>
              <input
                type="color"
                className={styles.colorPicker}
                value={customAccent2 || accent}
                onChange={(e) =>
                  setCustomAccent(customAccent || accent, e.target.value)
                }
              />
            </div>
          </div>
        </div>

        {/* ── Preview ── */}
        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>
          Preview
        </div>
        <div className={styles.previewCard}>
          <div className={styles.previewGradient}>
            <div className={styles.previewLogo}>O</div>
            <span>Orbit</span>
          </div>
          <div className={styles.previewButtons}>
            <button className={styles.previewBtnPrimary}>Primair</button>
            <button className={styles.previewBtnSecondary}>Secundair</button>
          </div>
          <div className={styles.previewBars}>
            <div
              className={styles.previewBar}
              style={{ width: "80%", background: "var(--accent)" }}
            />
            <div
              className={styles.previewBar}
              style={{ width: "60%", background: "var(--accent2)" }}
            />
            <div
              className={styles.previewBar}
              style={{ width: "90%", background: "var(--accent3)" }}
            />
          </div>
        </div>

        {/* ── Gegevens ── */}
        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>
          Gegevens
        </div>

        {/* #84 — Data export */}
        <div className={styles.settingCard}>
          <div className={styles.exportSection}>
            <div>
              <div className={styles.settingName}>Gegevens exporteren</div>
              <div className={styles.settingDesc}>
                Exporteer al je gegevens als JSON-bestand
              </div>
            </div>
            <button className={styles.exportBtn} onClick={exportOrbitData}>
              Exporteren
            </button>
          </div>
        </div>

        {/* #86 — Backup */}
        <div className={styles.settingCard}>
          <div className={styles.exportSection}>
            <div>
              <div className={styles.settingName}>Back-up</div>
              <div className={styles.settingDesc}>
                {lastBackup
                  ? `Laatste back-up: ${new Date(lastBackup).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
                  : "Nog geen back-up gemaakt"}
              </div>
            </div>
            <button
              className={styles.exportBtn}
              onClick={() => {
                createBackup();
                localStorage.setItem("orbit-last-backup", new Date().toISOString());
              }}
            >
              Back-up maken
            </button>
          </div>
        </div>

        {/* ── Over ── */}
        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>
          Over
        </div>
        <div className={styles.settingCard}>
          <div className={styles.aboutRow}>
            <span>Versie</span>
            <span className={styles.aboutValue}>2.0.0</span>
          </div>
          <div className={styles.aboutRow}>
            <span>Ontwikkeld met</span>
            <span className={styles.aboutValue}>Next.js + React</span>
          </div>
        </div>
      </div>
    </div>
  );
}
