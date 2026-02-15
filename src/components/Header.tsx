"use client";

import styles from "./Header.module.css";

export default function Header() {
  return (
    <div className={styles.header}>
      <div className={styles.headerLeft}>
        <div className={styles.orbitLogo}>O</div>
        <div className={styles.headerTitle}>
          <h1>Orbit</h1>
          <span>Online</span>
        </div>
      </div>
      <div className={styles.headerActions}>
        <button
          className={styles.headerBtn}
          title="Profiel"
          onClick={() => alert("Profiel instellingen komen in een volgende versie!")}
        >
          &#9881;
        </button>
      </div>
    </div>
  );
}
