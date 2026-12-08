"use client";
// Weekdoelen building blocks: tier badge, score bar, goal and reward sheets.
import { useEffect, useState, type CSSProperties } from "react";
import { goalTarget, TIER_LABEL, type WeekScore } from "@/domain/goals";
import type { Goal, GoalKind, GoalPrefs, Reward, Tier } from "@/domain/types";
import { actions } from "@/store/actions";
import { Button, Field, Icon, IconButton, Segmented, Sheet } from "@/ui/kit";

/** Medal colours (palette-independent, like the priority flag). */
export const TIER_COLOR: Record<Tier, string> = { geen: "var(--text3)", brons: "#D9925A", zilver: "#C3CCDD", goud: "#FFC94A" };

export function TierBadge({ tier, size = "md" }: { tier: Tier; size?: "md" | "lg" }) {
  return (
    <span className="tier-badge" data-tier={tier} data-size={size} style={{ ["--tier" as string]: TIER_COLOR[tier] } as CSSProperties}>
      <Icon name={tier === "geen" ? "target" : "trophy"} size={size === "lg" ? 22 : 16} />
      {TIER_LABEL[tier]}
    </span>
  );
}

/** The week score: a bar with the brons/zilver/goud marks and the minimum for the spaarpot. */
export function ScoreBar({ score, prefs }: { score: WeekScore; prefs: GoalPrefs }) {
  const pct = Math.max(0, Math.min(100, score.exact));
  const marks: { at: number; tier: Tier }[] = [
    { at: prefs.brons, tier: "brons" },
    { at: prefs.zilver, tier: "zilver" },
    { at: prefs.goud, tier: "goud" },
  ];
  return (
    <div className="goal-bar-wrap">
      <div className="goal-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score.percent} aria-label={`Weekscore ${score.percent} procent`}>
        <i style={{ width: `${pct}%`, ["--tier" as string]: TIER_COLOR[score.tier === "geen" ? "geen" : score.tier] } as CSSProperties} data-tier={score.tier} />
        <span className="goal-bar-min" style={{ left: `${prefs.minimum}%` }} aria-hidden="true" />
        {marks.map((m) => (
          <span key={m.tier} className="goal-bar-mark" data-reached={pct >= m.at || undefined} style={{ left: `${m.at}%`, ["--tier" as string]: TIER_COLOR[m.tier] } as CSSProperties} aria-hidden="true" />
        ))}
      </div>
      <div className="goal-legend">
        <span>
          <i className="goal-legend-min" aria-hidden="true" />
          Minimum {prefs.minimum}%
        </span>
        {marks.map((m) => (
          <span key={m.tier}>
            <i style={{ backgroundColor: TIER_COLOR[m.tier] }} aria-hidden="true" />
            {TIER_LABEL[m.tier]} {m.at}%
          </span>
        ))}
      </div>
    </div>
  );
}

function NumberStepper({ label, value, min, max, onChange, suffix }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; suffix?: string }) {
  return (
    <div className="goal-stepper-field">
      <span className="goal-stepper-label">{label}</span>
      <div className="goal-stepper">
        <IconButton icon="minus" label={`${label}: minder`} tonal disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} />
        <input
          className="input goal-stepper-input tnum"
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={Number.isFinite(value) ? value : ""}
          aria-label={label}
          onChange={(e) => onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))))}
        />
        <IconButton icon="plus" label={`${label}: meer`} tonal disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} />
        {suffix ? <span className="text-sm text-text2">{suffix}</span> : null}
      </div>
    </div>
  );
}

/** Add or edit a goal of `week`. */
export function GoalSheet({ open, goal, week, onClose }: { open: boolean; goal: Goal | null; week: string; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<GoalKind>("check");
  const [target, setTarget] = useState(3);
  const [points, setPoints] = useState(10);

  useEffect(() => {
    if (!open) return;
    setTitle(goal?.title ?? "");
    setKind(goal?.kind === "count" ? "count" : "check");
    setTarget(goal ? Math.max(2, goalTarget(goal)) : 3);
    setPoints(goal?.points ?? 10);
  }, [open, goal]);

  const save = () => {
    const input = { title, kind, target: kind === "check" ? 1 : target, points };
    if (goal) actions.updateGoal(goal.id, input);
    else actions.addGoal(week, input);
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={goal ? "Doel bewerken" : "Nieuw weekdoel"}
      footer={
        <div className="flex flex-wrap gap-2 w-full">
          <Button variant="primary" icon="check" disabled={!title.trim()} onClick={save} className="flex-1">
            {goal ? "Bewaar" : "Toevoegen"}
          </Button>
          {goal ? (
            <Button
              variant="danger"
              icon="trash"
              onClick={() => {
                actions.deleteGoal(goal.id);
                onClose();
              }}
            >
              Verwijder
            </Button>
          ) : null}
        </div>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) save();
        }}
      >
        <Field label="Doel">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "count" ? "Bijv. sporten" : "Bijv. belastingaangifte doen"} maxLength={120} />
        </Field>
        <Segmented
          label="Soort doel"
          className="w-full"
          value={kind}
          onChange={setKind}
          options={[
            { value: "check", label: "Afvinken" },
            { value: "count", label: "Aantal keer" },
          ]}
        />
        {kind === "count" ? <NumberStepper label="Hoe vaak deze week" value={target} min={1} max={99} onChange={setTarget} suffix="keer" /> : null}
        <NumberStepper label="Punten" value={points} min={0} max={1000} onChange={setPoints} suffix={kind === "count" ? "als het helemaal lukt" : undefined} />
        <p className="m-0 font-body text-sm leading-normal text-text2">
          {kind === "count" ? "Een deel telt naar verhouding: 2 van de 3 keer is 2/3 van de punten." : "Afgevinkt = alle punten."}
        </p>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

/** Add or edit a beloning. */
export function RewardSheet({ open, reward, onClose }: { open: boolean; reward: Reward | null; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [cost, setCost] = useState(50);
  useEffect(() => {
    if (!open) return;
    setTitle(reward?.title ?? "");
    setCost(reward?.cost ?? 50);
  }, [open, reward]);

  const save = () => {
    if (reward) actions.updateReward(reward.id, { title, cost });
    else actions.addReward(title, cost);
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={reward ? "Beloning bewerken" : "Nieuwe beloning"}
      footer={
        <div className="flex flex-wrap gap-2 w-full">
          <Button variant="primary" icon="check" disabled={!title.trim() || cost < 1} onClick={save} className="flex-1">
            {reward ? "Bewaar" : "Toevoegen"}
          </Button>
          {reward ? (
            <Button
              variant="danger"
              icon="trash"
              onClick={() => {
                actions.deleteReward(reward.id);
                onClose();
              }}
            >
              Verwijder
            </Button>
          ) : null}
        </div>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() && cost >= 1) save();
        }}
      >
        <Field label="Beloning">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bijv. bioscoop, nieuw boek" maxLength={120} />
        </Field>
        <NumberStepper label="Prijs" value={cost} min={1} max={100_000} onChange={setCost} suffix="punten" />
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
