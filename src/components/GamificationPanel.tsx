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

type DailyChallenge = {
  title: string;
  description: string;
  icon: string;
  target: number;
};

type BossBattleTemplate = {
  title: string;
  icon: string;
  description: string;
  steps: string[];
};

/* ------------------------------------------------------------------ */
/*  Daily challenge pool (#72)                                        */
/* ------------------------------------------------------------------ */

const dailyChallengePool: DailyChallenge[] = [
  { title: "Voltooi 3 taken vandaag", description: "Rond minstens 3 taken af", icon: "\u2705", target: 3 },
  { title: "Drink 8 glazen water", description: "Blijf gehydrateerd met 8 glazen water", icon: "\u{1F4A7}", target: 8 },
  { title: "15 minuten mediteren", description: "Neem een moment van rust", icon: "\u{1F9D8}", target: 1 },
  { title: "30 minuten wandelen", description: "Beweeg buiten met een wandeling", icon: "\u{1F6B6}", target: 1 },
  { title: "Geen social media voor 2 uur", description: "Neem een pauze van social media", icon: "\u{1F4F5}", target: 1 },
  { title: "Lees 20 pagina's", description: "Lees minstens 20 pagina's van een boek", icon: "\u{1F4D6}", target: 20 },
  { title: "Schrijf in je dagboek", description: "Reflecteer op je dag in een dagboek", icon: "\u{1F4DD}", target: 1 },
  { title: "10 minuten stretchen", description: "Rek je lichaam uit", icon: "\u{1F938}", target: 1 },
  { title: "Bel een vriend of familielid", description: "Versterk je sociale band", icon: "\u{1F4DE}", target: 1 },
  { title: "Ruim je bureau op", description: "Maak je werkplek netjes", icon: "\u{1F9F9}", target: 1 },
  { title: "Kook een gezonde maaltijd", description: "Bereid iets gezonds voor jezelf", icon: "\u{1F957}", target: 1 },
  { title: "Doe 50 squats", description: "Kleine workout tussendoor", icon: "\u{1F4AA}", target: 50 },
  { title: "Leer 5 nieuwe woorden", description: "Breid je vocabulaire uit", icon: "\u{1F4AC}", target: 5 },
  { title: "Ga 10 minuten eerder slapen", description: "Werk aan een beter slaapritme", icon: "\u{1F634}", target: 1 },
  { title: "Maak 3 foto's van mooie dingen", description: "Oefen mindfulness met fotografie", icon: "\u{1F4F8}", target: 3 },
  { title: "Schrijf 3 dingen op waar je dankbaar voor bent", description: "Oefen dankbaarheid", icon: "\u{1F64F}", target: 3 },
];

function generateDailyChallenge(): DailyChallenge {
  const today = new Date();
  const dayIndex =
    today.getFullYear() * 10000 +
    (today.getMonth() + 1) * 100 +
    today.getDate();
  return dailyChallengePool[dayIndex % dailyChallengePool.length];
}

/* ------------------------------------------------------------------ */
/*  Boss battle templates (#75)                                       */
/* ------------------------------------------------------------------ */

const bossBattleTemplates: BossBattleTemplate[] = [
  {
    title: "Huis Opruimen",
    icon: "\u{1F3E0}",
    description: "Maak je hele huis schoon in 5 stappen",
    steps: [
      "Keuken opruimen en schoonmaken",
      "Woonkamer stofzuigen en opruimen",
      "Badkamer schoonmaken",
      "Slaapkamer organiseren",
      "Was doen en opvouwen",
    ],
  },
  {
    title: "Side Project",
    icon: "\u{1F680}",
    description: "Van idee tot lancering in 5 stappen",
    steps: [
      "Concept en doelgroep bepalen",
      "Design en wireframes maken",
      "MVP bouwen",
      "Testen met gebruikers",
      "Lanceren en feedback verzamelen",
    ],
  },
  {
    title: "Examen Voorbereiding",
    icon: "\u{1F393}",
    description: "Bereid je examen voor in 6 stappen",
    steps: [
      "Leerstof verzamelen en overzicht maken",
      "Samenvattingen schrijven per hoofdstuk",
      "Oefenvragen maken",
      "Zwakke punten identificeren en herhalen",
      "Proefexamen afleggen",
      "Laatste herhaling en rust nemen",
    ],
  },
  {
    title: "Gezonde Week",
    icon: "\u{1F34F}",
    description: "7 dagen focus op gezondheid",
    steps: [
      "Mealprep voor de week",
      "30 min bewegen (maandag-woensdag)",
      "Geen suiker voor 2 dagen",
      "8 uur slaap per nacht aanhouden",
      "Dagelijks 2L water drinken",
      "Meditatie of ademhalingsoefening",
      "Reflecteren op de week",
    ],
  },
  {
    title: "Digital Detox",
    icon: "\u{1F4F4}",
    description: "Neem controle over je schermtijd",
    steps: [
      "Meldingen uitzetten voor niet-essentiële apps",
      "Social media apps verwijderen voor 48 uur",
      "Schermvrij avondritueel instellen",
      "Hele dag zonder schermen (weekend)",
    ],
  },
  {
    title: "Financiën Op Orde",
    icon: "\u{1F4B0}",
    description: "Krijg grip op je geld in 5 stappen",
    steps: [
      "Overzicht maken van inkomsten en uitgaven",
      "Abonnementen doorlichten en opzeggen",
      "Maandbudget opstellen",
      "Automatische spaarregeling instellen",
      "Financiële doelen voor komend jaar vastleggen",
    ],
  },
];

/* ------------------------------------------------------------------ */
/*  Default data                                                      */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/*  Main component                                                    */
/* ------------------------------------------------------------------ */

type Props = { active: boolean };

export default function GamificationPanel({ active }: Props) {
  const [challenges, setChallenges] = useState<Challenge[]>(defaultChallenges);
  const [bossBattles, setBossBattles] = useState<BossBattle[]>(defaultBossBattles);
  const [view, setView] = useState<"challenges" | "bossbattles">("challenges");
  const [showAddChallenge, setShowAddChallenge] = useState(false);
  const [showAddBoss, setShowAddBoss] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);

  /* Daily challenge state */
  const daily = generateDailyChallenge();
  const [dailyProgress, setDailyProgress] = useState(0);
  const dailyCompleted = dailyProgress >= daily.target;

  function incrementDaily() {
    if (dailyCompleted) return;
    setDailyProgress((p) => Math.min(p + 1, daily.target));
  }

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

  function addBossFromTemplate(template: BossBattleTemplate) {
    setBossBattles((prev) => [
      ...prev,
      {
        id: `bb-${Date.now()}`,
        title: template.title,
        description: template.description,
        icon: template.icon,
        steps: template.steps.map((s) => ({ title: s, completed: false })),
        completed: false,
      },
    ]);
    setShowTemplates(false);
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
            {/* ---------- Daily challenge (#72) ---------- */}
            <div className={styles.dailyChallenge}>
              <div className={styles.sectionHeader}>
                <div className={styles.sectionTitle}>
                  <span className={styles.dailyBadge}>Dagelijkse Challenge</span>
                </div>
              </div>
              <div className={`${styles.card} ${dailyCompleted ? styles.cardCompleted : ""}`}>
                <div className={styles.cardHeader}>
                  <div className={styles.cardIcon}>{daily.icon}</div>
                  <div className={styles.cardInfo}>
                    <div className={styles.cardTitle}>{daily.title}</div>
                    <div className={styles.cardMeta}>
                      {dailyCompleted ? (
                        <span className={styles.completedBadge}>Voltooid!</span>
                      ) : (
                        <>
                          <span>Vandaag</span>
                          <span className={styles.dot}>&#183;</span>
                          <span>{dailyProgress}/{daily.target}</span>
                        </>
                      )}
                    </div>
                  </div>
                  {!dailyCompleted && (
                    <button className={styles.incrementBtn} onClick={incrementDaily}>+1</button>
                  )}
                </div>
                <div className={styles.progressBar}>
                  <div
                    className={styles.progressFill}
                    style={{
                      width: `${Math.round((dailyProgress / daily.target) * 100)}%`,
                      background: dailyCompleted
                        ? "var(--accent3)"
                        : "linear-gradient(90deg, #f59e0b, #f97316)",
                    }}
                  />
                </div>
                <div className={styles.progressLabel}>
                  {Math.round((dailyProgress / daily.target) * 100)}%
                </div>
              </div>
            </div>

            {/* ---------- Regular challenges ---------- */}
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
              <div style={{ display: "flex", gap: 6 }}>
                <button className={styles.templateBtn} onClick={() => setShowTemplates(true)}>Kies template</button>
                <button className={styles.addBtn} onClick={() => setShowAddBoss(true)}>+ Nieuw</button>
              </div>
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
      {showTemplates && (
        <TemplateOverlay onSelect={addBossFromTemplate} onClose={() => setShowTemplates(false)} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Add Challenge form                                                */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/*  Add Boss Battle form                                              */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/*  Boss Battle Template Overlay (#75)                                */
/* ------------------------------------------------------------------ */

function TemplateOverlay({ onSelect, onClose }: { onSelect: (t: BossBattleTemplate) => void; onClose: () => void }) {
  return (
    <div className={styles.templateOverlay} onClick={onClose}>
      <div className={styles.form} onClick={(e) => e.stopPropagation()}>
        <h3>Kies een Boss Battle Template</h3>
        <div className={styles.templateList}>
          {bossBattleTemplates.map((tpl, i) => (
            <div key={i} className={styles.templateItem} onClick={() => onSelect(tpl)}>
              <div className={styles.cardHeader}>
                <div className={styles.bossIcon}>{tpl.icon}</div>
                <div className={styles.cardInfo}>
                  <div className={styles.cardTitle}>{tpl.title}</div>
                  <div className={styles.cardMeta}>{tpl.description}</div>
                </div>
              </div>
              <div className={styles.templateSteps}>
                {tpl.steps.map((step, si) => (
                  <div key={si} className={styles.bossStep}>
                    <div className={styles.stepCheck} />
                    <span>{step}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
