"use client";

import { useState, useRef, useEffect } from "react";
import {
  activityOptions,
  dayNames,
  dayNamesShort,
  slotTimes,
  slotLabels,
  generatePrepSteps,
  formatPrepTime,
  getActivityLabel,
  getActivityIcon,
  genPlanId,
  type ActivityType,
  type DaySlot,
  type PlannedActivity,
  type PrepStep,
  type WeekPlan,
} from "@/data/planning";
import styles from "./PlanningPanel.module.css";

type Props = { active: boolean };

type WizardStep =
  | "idle"
  | "ask_what"
  | "ask_count"
  | "ask_when"
  | "ask_sport_per_moment"
  | "ask_time"
  | "confirm"
  | "done";

type WizardMsg = {
  id: number;
  from: "orbit" | "user";
  text: string;
  options?: string[];
  multiSelect?: boolean;
};

/* ── #37 Conflict Detection Helper ── */

/**
 * Parse a "HH:MM" time string into total minutes since midnight.
 */
function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Detect time-overlapping activities on the same day.
 * Returns a map from activity id to an array of conflicting activity names.
 */
function detectConflicts(
  activities: PlannedActivity[]
): Map<string, string[]> {
  const conflicts = new Map<string, string[]>();

  for (let i = 0; i < activities.length; i++) {
    for (let j = i + 1; j < activities.length; j++) {
      const a = activities[i];
      const b = activities[j];

      // Only check activities on the same day
      if (a.dayIndex !== b.dayIndex) continue;

      const aStart = timeToMinutes(a.startTime);
      const aEnd = aStart + a.durationMinutes;
      const bStart = timeToMinutes(b.startTime);
      const bEnd = bStart + b.durationMinutes;

      // Check if intervals [aStart, aEnd) and [bStart, bEnd) overlap
      if (aStart < bEnd && bStart < aEnd) {
        const aLabel = a.customName || getActivityLabel(a.activity);
        const bLabel = b.customName || getActivityLabel(b.activity);

        // Add conflict for activity a
        if (!conflicts.has(a.id)) conflicts.set(a.id, []);
        conflicts.get(a.id)!.push(bLabel);

        // Add conflict for activity b
        if (!conflicts.has(b.id)) conflicts.set(b.id, []);
        conflicts.get(b.id)!.push(aLabel);
      }
    }
  }

  return conflicts;
}

export default function PlanningPanel({ active }: Props) {
  const [weekPlan, setWeekPlan] = useState<WeekPlan | null>(null);
  const [view, setView] = useState<"plan" | "schedule">("plan");

  // Wizard state
  const [step, setStep] = useState<WizardStep>("idle");
  const [messages, setMessages] = useState<WizardMsg[]>([]);
  const [wizardData, setWizardData] = useState<{
    what: string;
    count: number;
    moments: { day: string; dayIndex: number; slot: DaySlot }[];
    sportPerMoment: { moment: number; activity: ActivityType; customName?: string }[];
    timePerMoment: { moment: number; time: string }[];
  }>({ what: "", count: 0, moments: [], sportPerMoment: [], timePerMoment: [] });

  const msgEndRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);

  useEffect(() => {
    msgEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function addMsg(from: "orbit" | "user", text: string, options?: string[], multiSelect?: boolean) {
    setMessages((prev) => [...prev, { id: ++idRef.current, from, text, options, multiSelect }]);
  }

  function startWizard() {
    setMessages([]);
    setWizardData({ what: "", count: 0, moments: [], sportPerMoment: [], timePerMoment: [] });
    setStep("ask_what");
    setTimeout(() => {
      addMsg("orbit", "Wat wil je deze week plannen?", ["Sporten", "Studeren", "Hobby", "Sociaal", "Anders..."]);
    }, 300);
  }

  function handleOption(text: string) {
    addMsg("user", text);

    switch (step) {
      case "ask_what": {
        setWizardData((d) => ({ ...d, what: text }));
        setStep("ask_count");
        setTimeout(() => {
          addMsg("orbit", `Hoe vaak wil je "${text.toLowerCase()}" deze week?`, ["1x", "2x", "3x", "4x", "5x"]);
        }, 400);
        break;
      }

      case "ask_count": {
        const count = parseInt(text) || 2;
        setWizardData((d) => ({ ...d, count }));
        setStep("ask_when");
        setTimeout(() => {
          const keerText = count === 1 ? "1 moment" : `${count} momenten`;
          addMsg(
            "orbit",
            `${count}x, top! Kies ${keerText}. Tik op dag + dagdeel:`,
          );
        }, 400);
        break;
      }

      case "ask_sport_per_moment": {
        handleSportChoice(text);
        break;
      }

      case "ask_time": {
        handleTimeChoice(text);
        break;
      }
    }
  }

  function handleMomentSelect(dayIndex: number, slot: DaySlot) {
    if (step !== "ask_when") return;

    const existing = wizardData.moments.find(
      (m) => m.dayIndex === dayIndex && m.slot === slot
    );

    let newMoments;
    if (existing) {
      newMoments = wizardData.moments.filter(
        (m) => !(m.dayIndex === dayIndex && m.slot === slot)
      );
    } else {
      if (wizardData.moments.length >= wizardData.count) return;
      newMoments = [
        ...wizardData.moments,
        { day: dayNames[dayIndex], dayIndex, slot },
      ];
    }

    setWizardData((d) => ({ ...d, moments: newMoments }));

    if (newMoments.length === wizardData.count) {
      const summary = newMoments
        .sort((a, b) => a.dayIndex - b.dayIndex)
        .map((m) => `${m.day} ${slotLabels[m.slot].toLowerCase()}`)
        .join(", ");

      setTimeout(() => {
        addMsg("user", summary);
        askSportForMoment(0, newMoments);
      }, 200);
    }
  }

  function askSportForMoment(
    momentIndex: number,
    moments: typeof wizardData.moments
  ) {
    if (momentIndex >= moments.length) {
      askTimeForMoment(0, moments);
      return;
    }
    const m = moments[momentIndex];
    setStep("ask_sport_per_moment");
    setWizardData((d) => ({
      ...d,
      sportPerMoment: [...d.sportPerMoment],
    }));

    setTimeout(() => {
      addMsg(
        "orbit",
        `Welke sport op ${m.day} ${slotLabels[m.slot].toLowerCase()}?`,
        activityOptions.map((a) => `${a.icon} ${a.label}`)
      );
    }, 400);
  }

  function handleSportChoice(text: string) {
    const match = activityOptions.find(
      (a) => text.includes(a.label) || text.includes(a.icon)
    );
    const activity: ActivityType = match?.type || "anders";
    const currentIdx = wizardData.sportPerMoment.length;

    const newSpm = [
      ...wizardData.sportPerMoment,
      { moment: currentIdx, activity, customName: match ? undefined : text },
    ];
    setWizardData((d) => ({ ...d, sportPerMoment: newSpm }));

    if (newSpm.length < wizardData.moments.length) {
      askSportForMoment(newSpm.length, wizardData.moments);
    } else {
      askTimeForMoment(0, wizardData.moments);
    }
  }

  function askTimeForMoment(
    momentIndex: number,
    moments: typeof wizardData.moments
  ) {
    if (momentIndex >= moments.length) {
      setStep("confirm");
      showConfirmation();
      return;
    }
    const m = moments[momentIndex];
    setStep("ask_time");

    const baseTime = slotTimes[m.slot];
    const [bh] = baseTime.split(":").map(Number);
    const options = [
      `${String(bh - 1).padStart(2, "0")}:00`,
      `${String(bh).padStart(2, "0")}:00`,
      `${String(bh).padStart(2, "0")}:30`,
      `${String(bh + 1).padStart(2, "0")}:00`,
    ];

    setTimeout(() => {
      addMsg(
        "orbit",
        `Hoe laat begin je op ${m.day} ${slotLabels[m.slot].toLowerCase()}?`,
        options
      );
    }, 400);
  }

  function handleTimeChoice(text: string) {
    const currentIdx = wizardData.timePerMoment.length;
    const newTpm = [
      ...wizardData.timePerMoment,
      { moment: currentIdx, time: text },
    ];
    setWizardData((d) => ({ ...d, timePerMoment: newTpm }));

    if (newTpm.length < wizardData.moments.length) {
      askTimeForMoment(newTpm.length, wizardData.moments);
    } else {
      setStep("confirm");
      setTimeout(() => showConfirmation(), 300);
    }
  }

  function showConfirmation() {
    const lines = wizardData.moments.map((m, i) => {
      const sport = wizardData.sportPerMoment[i];
      const time = wizardData.timePerMoment[i];
      const label = sport
        ? getActivityLabel(sport.activity)
        : wizardData.what;
      const icon = sport ? getActivityIcon(sport.activity) : "\u{1F3AF}";
      return `${icon} ${m.day} ${slotLabels[m.slot].toLowerCase()} om ${time?.time || slotTimes[m.slot]} - ${label}`;
    });

    addMsg(
      "orbit",
      `Hier is je planning:\n\n${lines.join("\n")}\n\nIk maak nu je volledige voorbereiding aan met tijden voor eten, kleding klaarleggen, vertrekken etc. Klopt dit?`,
      ["Ja, maak de planning!", "Nee, opnieuw"]
    );
  }

  function handleConfirm(text: string) {
    addMsg("user", text);

    if (text.includes("opnieuw")) {
      startWizard();
      return;
    }

    // Build the full plan
    const activities: PlannedActivity[] = wizardData.moments.map((m, i) => {
      const sport = wizardData.sportPerMoment[i];
      const time = wizardData.timePerMoment[i];
      const actType = sport?.activity || "anders";
      const startTime = time?.time || slotTimes[m.slot];
      const actOpt = activityOptions.find((a) => a.type === actType);

      return {
        id: genPlanId(),
        activity: actType,
        customName: sport?.customName,
        day: m.day,
        dayIndex: m.dayIndex,
        slot: m.slot,
        startTime,
        durationMinutes: actOpt?.defaultDuration || 60,
        prepSteps: generatePrepSteps(actType, startTime, sport?.customName),
        notes: "",
      };
    });

    const plan: WeekPlan = {
      id: genPlanId(),
      weekLabel: `Week ${getWeekNumber()}`,
      activities: activities.sort((a, b) => a.dayIndex - b.dayIndex),
      createdAt: new Date().toISOString(),
    };

    setWeekPlan(plan);
    setStep("done");
    setView("schedule");

    setTimeout(() => {
      addMsg(
        "orbit",
        `Je planning is klaar! Ik heb voor elke activiteit automatisch de voorbereidingsstappen ingepland. Bekijk je weekoverzicht hiernaast.`
      );
    }, 400);
  }

  function togglePrepDone(activityId: string, prepId: string) {
    if (!weekPlan) return;
    setWeekPlan({
      ...weekPlan,
      activities: weekPlan.activities.map((a) =>
        a.id === activityId
          ? {
              ...a,
              prepSteps: a.prepSteps.map((p) =>
                p.id === prepId ? { ...p, done: !p.done } : p
              ),
            }
          : a
      ),
    });
  }

  function rescheduleActivity(activityId: string, newDayIndex: number, newSlot: DaySlot, newTime: string) {
    if (!weekPlan) return;
    setWeekPlan({
      ...weekPlan,
      activities: weekPlan.activities
        .map((a) =>
          a.id === activityId
            ? {
                ...a,
                dayIndex: newDayIndex,
                day: dayNames[newDayIndex],
                slot: newSlot,
                startTime: newTime,
                prepSteps: generatePrepSteps(a.activity, newTime, a.customName),
              }
            : a
        )
        .sort((a, b) => a.dayIndex - b.dayIndex),
    });
  }

  function deleteActivity(activityId: string) {
    if (!weekPlan) return;
    setWeekPlan({
      ...weekPlan,
      activities: weekPlan.activities.filter((a) => a.id !== activityId),
    });
  }

  /* ── #38 Copy Previous Week ── */
  function copyPreviousWeek() {
    if (!weekPlan) return;
    const copiedActivities: PlannedActivity[] = weekPlan.activities.map((a) => ({
      ...a,
      id: genPlanId(),
      prepSteps: a.prepSteps.map((p) => ({
        ...p,
        id: genPlanId(),
        done: false,
      })),
    }));

    setWeekPlan({
      ...weekPlan,
      id: genPlanId(),
      weekLabel: `Week ${getWeekNumber()}`,
      activities: copiedActivities,
      createdAt: new Date().toISOString(),
    });
  }

  /* ── #39 Add/Remove Custom Prep Step ── */
  function addCustomPrepStep(activityId: string, label: string, offsetMinutes: number) {
    if (!weekPlan) return;
    const newStep: PrepStep = {
      id: genPlanId(),
      label,
      offsetMinutes,
      duration: 5,
      done: false,
    };
    setWeekPlan({
      ...weekPlan,
      activities: weekPlan.activities.map((a) =>
        a.id === activityId
          ? {
              ...a,
              prepSteps: [...a.prepSteps, newStep].sort(
                (x, y) => y.offsetMinutes - x.offsetMinutes
              ),
            }
          : a
      ),
    });
  }

  function removePrepStep(activityId: string, prepId: string) {
    if (!weekPlan) return;
    setWeekPlan({
      ...weekPlan,
      activities: weekPlan.activities.map((a) =>
        a.id === activityId
          ? {
              ...a,
              prepSteps: a.prepSteps.filter((p) => p.id !== prepId),
            }
          : a
      ),
    });
  }

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      {weekPlan && weekPlan.activities.length > 0 ? (
        <>
          <div className={styles.viewToggle}>
            <button
              className={`${styles.viewBtn} ${view === "plan" ? styles.viewActive : ""}`}
              onClick={() => setView("plan")}
            >
              Plannen
            </button>
            <button
              className={`${styles.viewBtn} ${view === "schedule" ? styles.viewActive : ""}`}
              onClick={() => setView("schedule")}
            >
              Weekoverzicht
            </button>
          </div>

          {view === "plan" ? (
            <WizardView
              messages={messages}
              step={step}
              wizardData={wizardData}
              msgEndRef={msgEndRef}
              onOption={handleOption}
              onMomentSelect={handleMomentSelect}
              onConfirm={handleConfirm}
              onStart={startWizard}
            />
          ) : (
            <WeekScheduleView
              plan={weekPlan}
              onTogglePrep={togglePrepDone}
              onReschedule={rescheduleActivity}
              onDelete={deleteActivity}
              onNewPlan={startWizard}
              onCopyPreviousWeek={copyPreviousWeek}
              onAddPrepStep={addCustomPrepStep}
              onRemovePrepStep={removePrepStep}
            />
          )}
        </>
      ) : (
        <WizardView
          messages={messages}
          step={step}
          wizardData={wizardData}
          msgEndRef={msgEndRef}
          onOption={handleOption}
          onMomentSelect={handleMomentSelect}
          onConfirm={handleConfirm}
          onStart={startWizard}
        />
      )}
    </div>
  );
}

/* ── Wizard View ── */
function WizardView({
  messages,
  step,
  wizardData,
  msgEndRef,
  onOption,
  onMomentSelect,
  onConfirm,
  onStart,
}: {
  messages: WizardMsg[];
  step: WizardStep;
  wizardData: { count: number; moments: { dayIndex: number; slot: DaySlot }[] };
  msgEndRef: React.RefObject<HTMLDivElement | null>;
  onOption: (text: string) => void;
  onMomentSelect: (dayIndex: number, slot: DaySlot) => void;
  onConfirm: (text: string) => void;
  onStart: () => void;
}) {
  return (
    <div className={styles.wizardContainer}>
      {step === "idle" && messages.length === 0 && (
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon}>{"\u{1F4CB}"}</div>
          <h3>Plan je week</h3>
          <p>
            Vertel Orbit wat je wilt doen en wanneer. Orbit plant automatisch
            alle voorbereiding: wanneer eten, kleding klaarleggen, vertrekken...
          </p>
          <button className={styles.startBtn} onClick={onStart}>
            Start plannen
          </button>
        </div>
      )}

      <div className={styles.msgList}>
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`${styles.msg} ${msg.from === "orbit" ? styles.msgOrbit : styles.msgUser}`}
          >
            {msg.from === "orbit" && (
              <div className={styles.msgLabel}>Orbit</div>
            )}
            <div className={styles.msgText}>
              {msg.text.split("\n").map((line, i) => (
                <span key={i}>
                  {line}
                  {i < msg.text.split("\n").length - 1 && <br />}
                </span>
              ))}
            </div>
            {msg.options && step !== "done" && msg.id === messages[messages.length - 1]?.id && (
              <div className={styles.optionList}>
                {msg.options.map((opt) => (
                  <button
                    key={opt}
                    className={styles.optionBtn}
                    onClick={() =>
                      step === "confirm" ? onConfirm(opt) : onOption(opt)
                    }
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {step === "ask_when" && (
          <div className={styles.dayGrid}>
            <div className={styles.dayGridHeader}>
              <div className={styles.dayGridCorner} />
              {dayNamesShort.map((d, i) => (
                <div key={i} className={styles.dayGridDay}>
                  {d}
                </div>
              ))}
            </div>
            {(["ochtend", "middag", "avond"] as DaySlot[]).map((slot) => (
              <div key={slot} className={styles.dayGridRow}>
                <div className={styles.dayGridSlot}>{slotLabels[slot]}</div>
                {dayNamesShort.map((_, dayIdx) => {
                  const selected = wizardData.moments.some(
                    (m) => m.dayIndex === dayIdx && m.slot === slot
                  );
                  return (
                    <div
                      key={dayIdx}
                      className={`${styles.dayGridCell} ${selected ? styles.dayGridSelected : ""}`}
                      onClick={() => onMomentSelect(dayIdx, slot)}
                    >
                      {selected && "\u2713"}
                    </div>
                  );
                })}
              </div>
            ))}
            <div className={styles.dayGridHint}>
              Gekozen: {wizardData.moments.length}/{wizardData.count}
            </div>
          </div>
        )}

        <div ref={msgEndRef} />
      </div>

      {step === "done" && (
        <button className={styles.newPlanBtn} onClick={onStart}>
          + Nieuw plannen
        </button>
      )}
    </div>
  );
}

/* ── Week Schedule View ── */
function WeekScheduleView({
  plan,
  onTogglePrep,
  onReschedule,
  onDelete,
  onNewPlan,
  onCopyPreviousWeek,
  onAddPrepStep,
  onRemovePrepStep,
}: {
  plan: WeekPlan;
  onTogglePrep: (actId: string, prepId: string) => void;
  onReschedule: (actId: string, dayIdx: number, slot: DaySlot, time: string) => void;
  onDelete: (actId: string) => void;
  onNewPlan: () => void;
  onCopyPreviousWeek: () => void;
  onAddPrepStep: (actId: string, label: string, offsetMinutes: number) => void;
  onRemovePrepStep: (actId: string, prepId: string) => void;
}) {
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rDay, setRDay] = useState(0);
  const [rSlot, setRSlot] = useState<DaySlot>("avond");
  const [rTime, setRTime] = useState("19:00");

  // #39 Customizable prep steps: inline add form state
  const [addPrepForId, setAddPrepForId] = useState<string | null>(null);
  const [newPrepLabel, setNewPrepLabel] = useState("");
  const [newPrepOffset, setNewPrepOffset] = useState(30);

  // #37 Conflict detection
  const conflicts = detectConflicts(plan.activities);

  function doReschedule() {
    if (rescheduleId) {
      onReschedule(rescheduleId, rDay, rSlot, rTime);
      setRescheduleId(null);
    }
  }

  function handleAddPrepSubmit(activityId: string) {
    if (newPrepLabel.trim() === "") return;
    onAddPrepStep(activityId, newPrepLabel.trim(), newPrepOffset);
    setNewPrepLabel("");
    setNewPrepOffset(30);
    setAddPrepForId(null);
  }

  return (
    <div className={styles.scheduleContainer}>
      <div className={styles.scheduleHeader}>
        <h3>{plan.weekLabel}</h3>
        {/* #38 Copy previous week button */}
        <button className={styles.copyBtn} onClick={onCopyPreviousWeek}>
          Kopieer vorige week
        </button>
        <button className={styles.newPlanSmBtn} onClick={onNewPlan}>
          + Nieuw
        </button>
      </div>

      {plan.activities.map((act) => {
        const donePrepCount = act.prepSteps.filter((p) => p.done).length;
        const icon = getActivityIcon(act.activity);
        const label = act.customName || getActivityLabel(act.activity);
        const actConflicts = conflicts.get(act.id);

        return (
          <div key={act.id} className={styles.activityCard}>
            <div className={styles.actHeader}>
              <div className={styles.actIcon}>{icon}</div>
              <div className={styles.actInfo}>
                <div className={styles.actTitle}>{label}</div>
                <div className={styles.actMeta}>
                  {act.day} &middot; {act.startTime} &middot;{" "}
                  {act.durationMinutes} min
                </div>
                {/* #37 Conflict badge */}
                {actConflicts && actConflicts.length > 0 && (
                  <div className={styles.conflictBadge}>
                    {actConflicts.map((conflictName, idx) => (
                      <span key={idx}>
                        {"\u26A0\uFE0F"} Overlapt met {conflictName}
                        {idx < actConflicts.length - 1 && <br />}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className={styles.actActions}>
                <button
                  className={styles.actActionBtn}
                  title="Verplaatsen"
                  onClick={() => {
                    setRescheduleId(act.id);
                    setRDay(act.dayIndex);
                    setRSlot(act.slot);
                    setRTime(act.startTime);
                  }}
                >
                  &#8644;
                </button>
                <button
                  className={styles.actActionBtn}
                  title="Verwijderen"
                  onClick={() => onDelete(act.id)}
                >
                  &#10005;
                </button>
              </div>
            </div>

            <div className={styles.prepProgress}>
              <div className={styles.prepProgressLabel}>
                Voorbereiding: {donePrepCount}/{act.prepSteps.length}
              </div>
              <div className={styles.prepBar}>
                <div
                  className={styles.prepBarFill}
                  style={{
                    width: `${act.prepSteps.length > 0 ? (donePrepCount / act.prepSteps.length) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className={styles.timeline}>
              {act.prepSteps.map((prep) => {
                const prepTime = formatPrepTime(
                  act.startTime,
                  prep.offsetMinutes
                );
                return (
                  <div
                    key={prep.id}
                    className={`${styles.timelineItem} ${prep.done ? styles.timelineDone : ""}`}
                  >
                    <div
                      className={styles.timelineTime}
                      onClick={() => onTogglePrep(act.id, prep.id)}
                    >
                      {prepTime}
                    </div>
                    <div
                      className={styles.timelineDot}
                      onClick={() => onTogglePrep(act.id, prep.id)}
                    >
                      {prep.done && "\u2713"}
                    </div>
                    <div
                      className={styles.timelineLabel}
                      onClick={() => onTogglePrep(act.id, prep.id)}
                    >
                      {prep.label}
                    </div>
                    {/* #39 Remove prep step button */}
                    <button
                      className={styles.removePrepBtn}
                      title="Stap verwijderen"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemovePrepStep(act.id, prep.id);
                      }}
                    >
                      &#10005;
                    </button>
                  </div>
                );
              })}
              <div className={styles.timelineItem}>
                <div className={styles.timelineTime}>{act.startTime}</div>
                <div className={`${styles.timelineDot} ${styles.timelineStart}`}>
                  {icon}
                </div>
                <div className={styles.timelineLabel}>
                  <strong>{label} start!</strong>
                </div>
              </div>
            </div>

            {/* #39 Add custom prep step */}
            {addPrepForId === act.id ? (
              <div className={styles.addPrepInline}>
                <input
                  className={styles.addPrepInput}
                  type="text"
                  placeholder="Stap naam..."
                  value={newPrepLabel}
                  onChange={(e) => setNewPrepLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleAddPrepSubmit(act.id);
                    if (e.key === "Escape") setAddPrepForId(null);
                  }}
                  autoFocus
                />
                <input
                  className={styles.addPrepInput}
                  type="number"
                  placeholder="Min. voor start"
                  value={newPrepOffset}
                  min={1}
                  onChange={(e) => setNewPrepOffset(Number(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleAddPrepSubmit(act.id);
                    if (e.key === "Escape") setAddPrepForId(null);
                  }}
                />
                <button
                  className={styles.addPrepBtn}
                  onClick={() => handleAddPrepSubmit(act.id)}
                >
                  Toevoegen
                </button>
                <button
                  className={styles.removePrepBtn}
                  onClick={() => {
                    setAddPrepForId(null);
                    setNewPrepLabel("");
                    setNewPrepOffset(30);
                  }}
                >
                  &#10005;
                </button>
              </div>
            ) : (
              <button
                className={styles.addPrepBtn}
                onClick={() => {
                  setAddPrepForId(act.id);
                  setNewPrepLabel("");
                  setNewPrepOffset(30);
                }}
              >
                + Voorbereidingsstap
              </button>
            )}
          </div>
        );
      })}

      {rescheduleId && (
        <div
          className={styles.rescheduleOverlay}
          onClick={() => setRescheduleId(null)}
        >
          <div className={styles.rescheduleForm} onClick={(e) => e.stopPropagation()}>
            <h4>Verplaatsen</h4>
            <div className={styles.formRow}>
              <label>Dag</label>
              <select
                className={styles.formSelect}
                value={rDay}
                onChange={(e) => setRDay(Number(e.target.value))}
              >
                {dayNames.map((d, i) => (
                  <option key={i} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.formRow}>
              <label>Dagdeel</label>
              <div className={styles.slotSelect}>
                {(["ochtend", "middag", "avond"] as DaySlot[]).map((s) => (
                  <button
                    key={s}
                    className={`${styles.slotBtn} ${rSlot === s ? styles.slotActive : ""}`}
                    onClick={() => {
                      setRSlot(s);
                      setRTime(slotTimes[s]);
                    }}
                  >
                    {slotLabels[s]}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.formRow}>
              <label>Starttijd</label>
              <input
                type="time"
                className={styles.formInput}
                value={rTime}
                onChange={(e) => setRTime(e.target.value)}
              />
            </div>
            <div className={styles.formActions}>
              <button
                className={styles.cancelBtn}
                onClick={() => setRescheduleId(null)}
              >
                Annuleren
              </button>
              <button className={styles.saveBtn} onClick={doReschedule}>
                Verplaatsen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function getWeekNumber(): number {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const diff = now.getTime() - start.getTime();
  return Math.ceil((diff / 86400000 + start.getDay() + 1) / 7);
}
