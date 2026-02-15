"use client";

import { useState } from "react";
import type { EnergyLevel } from "@/app/page";
import styles from "./WelcomeOverlay.module.css";

type Props = {
  onStart: (energy: EnergyLevel) => void;
};

const energyOptions: { value: EnergyLevel; label: string }[] = [
  { value: "low", label: "Moe" },
  { value: "medium", label: "Oké" },
  { value: "high", label: "Vol energie" },
];

export default function WelcomeOverlay({ onStart }: Props) {
  const [energy, setEnergy] = useState<EnergyLevel>("medium");
  const [hiding, setHiding] = useState(false);

  function handleStart() {
    setHiding(true);
    setTimeout(() => onStart(energy), 500);
  }

  return (
    <div className={`${styles.welcomeOverlay} ${hiding ? styles.hidden : ""}`}>
      <div className={styles.welcomeLogo}>O</div>
      <h2>Welkom bij Orbit</h2>
      <p>
        Je persoonlijke assistent die je helpt taken te organiseren en betere
        gewoontes op te bouwen.
      </p>
      <p className={styles.subtitle}>Hoe voel je je vandaag?</p>
      <div className={styles.energySelect}>
        {energyOptions.map((opt) => (
          <div
            key={opt.value}
            className={`${styles.energyOption} ${energy === opt.value ? styles.selected : ""}`}
            onClick={() => setEnergy(opt.value)}
          >
            {opt.label}
          </div>
        ))}
      </div>
      <button className={styles.welcomeBtn} onClick={handleStart}>
        Start Orbit
      </button>
    </div>
  );
}
