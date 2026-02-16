"use client";

import { useTheme, accentPresets } from "@/lib/ThemeContext";
import styles from "./SettingsPanel.module.css";

type Props = { active: boolean };

export default function SettingsPanel({ active }: Props) {
  const { mode, toggleMode, accent, setAccent } = useTheme();

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.container}>
        <div className={styles.sectionTitle}>Weergave</div>

        <div className={styles.settingCard}>
          <div className={styles.settingRow}>
            <div>
              <div className={styles.settingName}>Donker / Licht thema</div>
              <div className={styles.settingDesc}>
                {mode === "dark" ? "Donker thema actief" : "Licht thema actief"}
              </div>
            </div>
            <button className={styles.themeToggle} onClick={toggleMode}>
              <div className={`${styles.toggleTrack} ${mode === "light" ? styles.lightTrack : ""}`}>
                <div className={`${styles.toggleThumb} ${mode === "light" ? styles.lightThumb : ""}`}>
                  {mode === "dark" ? "\u{1F319}" : "\u2600"}
                </div>
              </div>
            </button>
          </div>
        </div>

        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>Accentkleur</div>

        <div className={styles.settingCard}>
          <div className={styles.colorGrid}>
            {accentPresets.map((preset) => (
              <div
                key={preset.value}
                className={`${styles.colorOption} ${accent === preset.value ? styles.colorSelected : ""}`}
                onClick={() => setAccent(preset.value, preset.accent2)}
              >
                <div className={styles.colorCircle} style={{ background: preset.value }} />
                <div className={styles.colorCircleSm} style={{ background: preset.accent2 }} />
                <span>{preset.name}</span>
              </div>
            ))}
          </div>
        </div>

        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>Preview</div>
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
            <div className={styles.previewBar} style={{ width: "80%", background: "var(--accent)" }} />
            <div className={styles.previewBar} style={{ width: "60%", background: "var(--accent2)" }} />
            <div className={styles.previewBar} style={{ width: "90%", background: "var(--accent3)" }} />
          </div>
        </div>

        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>Over</div>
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
