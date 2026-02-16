"use client";

import { useState } from "react";
import styles from "./GamificationPanel.module.css";

type Challenge = {
  id: string;
  title: string;
  description: string;
  icon: string;
  deadline: string;
  progress: number;
  target: number;
  completed: boolean;
};

type BossBattle = {
  id: string;
  title: string;
  description: string;
  icon: string;
  steps: { title: string; completed: boolean }[];
  completed: boolean;
};

const defaultChallenges: Challenge[] = [
  {
    id: "ch-1",
    title: "7 Dagen Sporten",
    description: "Sport 7 dagen achter elkaar",
    icon: "\u{1F3CB}",
    deadline: new Date(Date.now() + 7 * 86400000).toISOString(),
    progress: 3,
    target: 7,
    completed: false,
  },
  {
    id: "ch-2",
    title: "Lees Marathon",
    description: "Lees 30 minuten per dag voor 5 dagen",
    icon: "\u{1F4DA}",
    deadline: new Date(Date.now() + 5 * 86400000).toISOString(),
    progress: 2,
    target: 5,
    completed: false,
  },
  {
    id: "ch-3",
    title: "Inbox Zero",
    description: "Beantwoord alle e-mails binnen 3 dagen",
    icon: "\u{1F4E7}",
    deadline: new Date(Date.now() + 3 * 86400000).toISOString(),
    progress: 0,
    target: 1,
    completed: false,
  },
];

const defaultBossBattles: BossBattle[] = [
  {
    id: "bb-1",
    title: "Huis Opruimen",
    description: "Verdeel het grote doel in beheersbare stappen",
    icon: "\u{1F3E0}",
    steps: [
      { title: "Keuken opruimen en schoonmaken", completed: true },
      { title: "Woonkamer stofzuigen en opruimen", completed: true },
      { title: "Badkamer schoonmaken", completed: false },
      { title: "Slaapkamer organiseren", completed: false },
      { title: "Was doen en opvouwen", completed: false },
    ],
    completed: false,
  },
  {
    id: "bb-2",
    title: "Side Project Lanceren",
    description: "Van idee tot lancering in stappen",
    icon: "\u{1F680}",
    steps: [
      { title: "Concept uitwerken", completed: true },
      { title: "Design maken", completed: false },
      { title: "MVP bouwen", completed: false },
      { title: "Testen met vrienden", completed: false },
      { title: "Lanceren!", completed: false },
    ],
    completed: false,
  },
];

type Props = { active: boolean };

export default function GamificationPanel({ active }: Props) {
  const [challenges, setChallenges] = useState<Challenge[]>(defaultChallenges);
  const [bossBattles, setBossBattles] = useState<BossBattle[]>(defaultBossBattles);
  const [view, setView] = useState<"challenges" | "bossbattles">("challenges");
  const [showAddChallenge, setShowAddChallenge] = useState(false);
  const [showAddBoss, setShowAddBoss] = useState(false);

  function incrementChallenge(id: string) {
    setChallenges((prev) =>
      prev.map((c) => {
        if (c.id !== id || c.completed) return c;
        const newProgress = Math.min(c.progress + 1, c.target);
        return { ...c, progress: newProgress, completed: newProgress >= c.target };
      })
    );
  }

  function toggleBossStep(battleId: string, stepIdx: number) {
    setBossBattles((prev) =>
      prev.map((b) => {
        if (b.id !== battleId) return b;
        const steps = b.steps.map((s, i) =>
          i === stepIdx ? { ...s, completed: !s.completed } : s
        );
        const allDone = steps.every((s) => s.completed);
        return { ...b, steps, completed: allDone };
      })
    );
  }

  function addChallenge(title: string, target: number, days: number) {
    setChallenges((prev) => [
      ...prev,
      {
        id: `ch-${Date.now()}`,
        title,
        description: "",
        icon: "\u{1F3AF}",
        deadline: new Date(Date.now() + days * 86400000).toISOString(),
        progress: 0,
        target,
        completed: false,
      },
    ]);
    setShowAddChallenge(false);
  }

  function addBossBattle(title: string, steps: string[]) {
    setBossBattles((prev) => [
      ...prev,
      {
        id: `bb-${Date.now()}`,
        title,
        description: "",
        icon: "\u{1F409}",
        steps: steps.map((s) => ({ title: s, completed: false })),
        completed: false,
      },
    ]);
    setShowAddBoss(false);
  }

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.container}>
        <div className={styles.viewToggle}>
          <button
            className={`${styles.toggleBtn} ${view === "challenges" ? styles.toggleActive : ""}`}
            onClick={() => setView("challenges")}
          >
            Challenges
          </button>
          <button
            className={`${styles.toggleBtn} ${view === "bossbattles" ? styles.toggleActive : ""}`}
            onClick={() => setView("bossbattles")}
          >
            Boss Battles
          </button>
        </div>

        {view === "challenges" && (
          <>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionTitle}>Actieve Challenges</div>
              <button className={styles.addBtn} onClick={() => setShowAddChallenge(true)}>+ Nieuw</button>
            </div>

            {challenges.map((ch) => {
              const pct = Math.round((ch.progress / ch.target) * 100);
              const deadline = new Date(ch.deadline);
              const daysLeft = Math.max(0, Math.ceil((deadline.getTime() - Date.now()) / 86400000));

              return (
                <div key={ch.id} className={`${styles.card} ${ch.completed ? styles.cardCompleted : ""}`}>
                  <div className={styles.cardHeader}>
                    <div className={styles.cardIcon}>{ch.icon}</div>
                    <div className={styles.cardInfo}>
                      <div className={styles.cardTitle}>{ch.title}</div>
                      <div className={styles.cardMeta}>
                        {ch.completed ? (
                          <span className={styles.completedBadge}>Voltooid!</span>
                        ) : (
                          <>
                            <span>{daysLeft} dagen over</span>
                            <span className={styles.dot}>&#183;</span>
                            <span>{ch.progress}/{ch.target}</span>
                          </>
                        )}
                      </div>
                    </div>
                    {!ch.completed && (
                      <button className={styles.incrementBtn} onClick={() => incrementChallenge(ch.id)}>+1</button>
                    )}
                  </div>
                  <div className={styles.progressBar}>
                    <div
                      className={styles.progressFill}
                      style={{
                        width: `${pct}%`,
                        background: ch.completed
                          ? "var(--accent3)"
                          : "linear-gradient(90deg, var(--accent), var(--accent2))",
                      }}
                    />
                  </div>
                  <div className={styles.progressLabel}>{pct}%</div>
                </div>
              );
            })}
          </>
        )}

        {view === "bossbattles" && (
          <>
            <div className={styles.sectionHeader}>
              <div className={styles.sectionTitle}>Boss Battles</div>
              <button className={styles.addBtn} onClick={() => setShowAddBoss(true)}>+ Nieuw</button>
            </div>

            {bossBattles.map((bb) => {
              const completedSteps = bb.steps.filter((s) => s.completed).length;
              const pct = Math.round((completedSteps / bb.steps.length) * 100);

              return (
                <div key={bb.id} className={`${styles.card} ${bb.completed ? styles.cardCompleted : ""}`}>
                  <div className={styles.cardHeader}>
                    <div className={styles.bossIcon}>{bb.icon}</div>
                    <div className={styles.cardInfo}>
                      <div className={styles.cardTitle}>{bb.title}</div>
                      <div className={styles.cardMeta}>
                        {bb.completed ? (
                          <span className={styles.completedBadge}>Boss verslagen!</span>
                        ) : (
                          <span>Stap {completedSteps + 1} van {bb.steps.length}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className={styles.bossHealthBar}>
                    <div
                      className={styles.bossHealthFill}
                      style={{ width: `${100 - pct}%` }}
                    />
                    <span className={styles.bossHp}>{100 - pct}% HP</span>
                  </div>

                  <div className={styles.bossSteps}>
                    {bb.steps.map((step, si) => (
                      <div
                        key={si}
                        className={`${styles.bossStep} ${step.completed ? styles.stepDone : ""}`}
                        onClick={() => toggleBossStep(bb.id, si)}
                      >
                        <div className={styles.stepCheck}>
                          {step.completed && <span>&#10003;</span>}
                        </div>
                        <span>{step.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      {showAddChallenge && (
        <AddChallengeForm onAdd={addChallenge} onClose={() => setShowAddChallenge(false)} />
      )}
      {showAddBoss && (
        <AddBossForm onAdd={addBossBattle} onClose={() => setShowAddBoss(false)} />
      )}
    </div>
  );
}

function AddChallengeForm({ onAdd, onClose }: { onAdd: (title: string, target: number, days: number) => void; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState(7);
  const [days, setDays] = useState(7);

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.form} onClick={(e) => e.stopPropagation()}>
        <h3>Nieuwe Challenge</h3>
        <input className={styles.formInput} placeholder="Challenge naam..." value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <div className={styles.formRow}>
          <label>Doel (aantal keer)</label>
          <input type="number" className={styles.formInput} value={target} onChange={(e) => setTarget(Number(e.target.value))} min={1} />
        </div>
        <div className={styles.formRow}>
          <label>Tijdslimiet (dagen)</label>
          <input type="number" className={styles.formInput} value={days} onChange={(e) => setDays(Number(e.target.value))} min={1} />
        </div>
        <div className={styles.formActions}>
          <button className={styles.cancelBtn} onClick={onClose}>Annuleren</button>
          <button className={styles.saveBtn} onClick={() => title.trim() && onAdd(title.trim(), target, days)}>Toevoegen</button>
        </div>
      </div>
    </div>
  );
}

function AddBossForm({ onAdd, onClose }: { onAdd: (title: string, steps: string[]) => void; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [stepInput, setStepInput] = useState("");
  const [steps, setSteps] = useState<string[]>([]);

  function addStep() {
    if (!stepInput.trim()) return;
    setSteps((prev) => [...prev, stepInput.trim()]);
    setStepInput("");
  }

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.form} onClick={(e) => e.stopPropagation()}>
        <h3>Nieuwe Boss Battle</h3>
        <input className={styles.formInput} placeholder="Boss Battle naam..." value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <div className={styles.formRow}>
          <label>Stappen</label>
          <div className={styles.stepInputRow}>
            <input className={styles.formInput} placeholder="Stap toevoegen..." value={stepInput} onChange={(e) => setStepInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addStep()} />
            <button className={styles.stepAddBtn} onClick={addStep}>+</button>
          </div>
          {steps.map((s, i) => (
            <div key={i} className={styles.stepItem}>
              <span>{i + 1}. {s}</span>
              <button className={styles.stepRemoveBtn} onClick={() => setSteps((prev) => prev.filter((_, j) => j !== i))}>&#10005;</button>
            </div>
          ))}
        </div>
        <div className={styles.formActions}>
          <button className={styles.cancelBtn} onClick={onClose}>Annuleren</button>
          <button className={styles.saveBtn} onClick={() => title.trim() && steps.length > 0 && onAdd(title.trim(), steps)}>Toevoegen</button>
        </div>
      </div>
    </div>
  );
}
