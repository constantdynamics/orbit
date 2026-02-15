"use client";

import styles from "./InsightsPanel.module.css";

type Props = { active: boolean };

const energySegments = [
  { label: "6u", bg: "rgba(67,233,123,0.15)", color: "var(--accent3)" },
  { label: "8u", bg: "rgba(67,233,123,0.25)", color: "var(--accent3)" },
  { label: "10u", bg: "rgba(67,233,123,0.4)", color: "var(--accent3)" },
  { label: "12u", bg: "rgba(67,233,123,0.5)", color: "white" },
  { label: "14u", bg: "rgba(255,101,132,0.3)", color: "var(--accent2)" },
  { label: "16u", bg: "rgba(108,99,255,0.3)", color: "var(--accent)" },
  { label: "18u", bg: "rgba(108,99,255,0.2)", color: "var(--accent)" },
  { label: "20u", bg: "rgba(255,255,255,0.05)", color: "var(--text3)" },
];

const insights = [
  {
    icon: "\u{1F331}",
    title: "Gewoonte groei",
    text: "Je hebt deze week 3 van 4 sportdagen volgehouden. Dat is je beste score in 3 weken!",
  },
  {
    icon: "\u23F0",
    title: "Timing patroon",
    text: "Je voltooit taken 40% vaker als je ze 's ochtends plant. Overweeg een ochtend-routine.",
  },
  {
    icon: "\u{1F4A4}",
    title: "Slaap impact",
    text: "Na 7+ uur slaap voltooi je gemiddeld 2 extra taken. Probeer voor 23:00 naar bed te gaan.",
  },
];

export default function InsightsPanel({ active }: Props) {
  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.insightsContainer}>
        <div className={styles.sectionTitle}>Vandaag</div>
        <div className={styles.statGrid}>
          <div className={styles.statCard}>
            <div className={styles.statValue} style={{ color: "var(--accent3)" }}>
              5
            </div>
            <div className={styles.statLabel}>Taken voltooid</div>
          </div>
          <div className={styles.statCard}>
            <div className={styles.statValue} style={{ color: "var(--accent)" }}>
              3
            </div>
            <div className={styles.statLabel}>Gewoontes gedaan</div>
          </div>
          <div className={styles.statCard}>
            <div className={styles.statValue} style={{ color: "var(--accent2)" }}>
              2.5u
            </div>
            <div className={styles.statLabel}>Productieve tijd</div>
          </div>
          <div className={styles.statCard}>
            <div className={styles.statValue} style={{ color: "#ffd93d" }}>
              7.5u
            </div>
            <div className={styles.statLabel}>Slaap vannacht</div>
          </div>
        </div>

        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>
          Energieniveau vandaag
        </div>
        <div className={styles.insightCard}>
          <div className={styles.energyBar}>
            {energySegments.map((seg, i) => (
              <div
                key={i}
                className={styles.energySegment}
                style={{ background: seg.bg, color: seg.color }}
              >
                {seg.label}
              </div>
            ))}
          </div>
          <p className={styles.energyNote}>
            Je piekenergie is rond 10:00-12:00. Plan je moeilijkste taken dan.
          </p>
        </div>

        <div className={styles.sectionTitle} style={{ marginTop: 20 }}>
          Orbit Inzichten
        </div>
        {insights.map((ins, i) => (
          <div key={i} className={styles.insightCard}>
            <div className={styles.insightIcon}>{ins.icon}</div>
            <h3>{ins.title}</h3>
            <p>{ins.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
