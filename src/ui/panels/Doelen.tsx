"use client";
import { useMemo, useState } from "react";
import { addDays, dateKey, formatDayMonth, isoWeek, weekdayOf, weekKey, weekStart } from "@/domain/dates";
import { bankBalance, canBuy, copyGoals, goalLabel, goalProgress, goalsOfWeek, isLive, scoreGoals } from "@/domain/goals";
import type { Goal, Reward } from "@/domain/types";
import { native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useDb, useSettings, useToday } from "@/store/hooks";
import { GoalSheet, RewardSheet, ScoreBar, TierBadge } from "@/ui/goals/parts";
import { Button, Check, Empty, Icon, IconButton, ProgressBar } from "@/ui/kit";
import { Panel } from "@/ui/shell/Panel";

const pts = (n: number) => `${n} ${n === 1 ? "punt" : "punten"}`;

/** Weekdoelen: this week's goals, the score with medals, the spaarpot and beloningen. */
export function Doelen({ companion }: { companion?: boolean }) {
  const db = useDb();
  const settings = useSettings();
  const today = useToday();
  const week = weekKey(today);
  const goals = useMemo(() => goalsOfWeek(db.goals, week), [db.goals, week]);
  const score = useMemo(() => scoreGoals(goals, settings.goals), [goals, settings.goals]);
  const copyable = useMemo(() => copyGoals(db.goals, week).length, [db.goals, week]);
  const balance = bankBalance(db.weeks, db.purchases);
  const [goalSheet, setGoalSheet] = useState<{ goal: Goal | null } | null>(null);
  const [rewardSheet, setRewardSheet] = useState<{ reward: Reward | null } | null>(null);

  const start = weekStart(week);
  const daysLeft = 7 - weekdayOf(today);
  const sub = daysLeft === 1 ? "Vandaag is de laatste dag van de week" : `Nog ${daysLeft} dagen, vandaag meegerekend`;
  const need = Math.max(0, Math.ceil(settings.goals.minimum - score.exact));

  return (
    <Panel title="Weekdoelen" companion={companion} eyebrow={`Week ${isoWeek(today)} · ${formatDayMonth(start, today)} – ${formatDayMonth(addDays(start, 6), today)}`} sub={sub}>
      {goals.length ? (
        <section className="card goal-score" aria-label="Weekscore">
          <div className="goal-score-head">
            <span className="goal-pct tnum">{score.percent}%</span>
            <TierBadge tier={score.tier} size="lg" />
          </div>
          <ScoreBar score={score} prefs={settings.goals} />
          <p className="goal-score-line">
            {score.total > 0 ? `${Math.round(score.earned)} van ${pts(score.total)}` : "Geen punten ingesteld"}
            {" · "}
            {score.earns ? "telt mee voor je spaarpot" : `nog ${need}% tot het minimum`}
          </p>
        </section>
      ) : null}

      <section className="card goal-card" aria-labelledby="doelen-deze-week">
        <h2 id="doelen-deze-week" className="card-title">
          <Icon name="target" size={22} />
          Deze week
          {goals.length ? <span className="ml-auto text-sm font-medium text-text2 tnum">{score.reached}/{score.count} gehaald</span> : null}
        </h2>
        {goals.length ? (
          <ul className="goal-list">
            {goals.map((g) => (
              <GoalRow key={g.id} goal={g} onEdit={() => setGoalSheet({ goal: g })} />
            ))}
          </ul>
        ) : (
          <Empty icon="target" title="Nog geen doelen voor deze week" text="Bijv. 3× sporten of ‘belastingaangifte doen’. Haal je genoeg punten, dan gaan ze in je spaarpot." />
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon="plus" onClick={() => setGoalSheet({ goal: null })}>
            Doel toevoegen
          </Button>
          {copyable ? (
            <Button
              variant="tonal"
              icon="copy"
              onClick={() => {
                if (actions.copyLastWeek(week)) native.haptic("tick");
              }}
            >
              Neem vorige week over ({copyable})
            </Button>
          ) : null}
        </div>
      </section>

      <Bank balance={balance} onEdit={(reward) => setRewardSheet({ reward })} />
      <History />

      <GoalSheet open={!!goalSheet} goal={goalSheet?.goal ?? null} week={week} onClose={() => setGoalSheet(null)} />
      <RewardSheet open={!!rewardSheet} reward={rewardSheet?.reward ?? null} onClose={() => setRewardSheet(null)} />
    </Panel>
  );
}

function GoalRow({ goal: g, onEdit }: { goal: Goal; onEdit: () => void }) {
  const p = goalProgress(g);
  const done = p >= 1;
  const step = (d: 1 | -1) => {
    native.haptic(d > 0 && goalProgress({ ...g, done: g.done + 1 }) >= 1 && !done ? "success" : "tick");
    actions.stepGoal(g.id, d);
  };
  return (
    <li className="goal-row" data-done={done || undefined}>
      {g.kind === "check" ? <Check checked={done} onToggle={() => step(1)} label={done ? `${g.title}: niet gedaan` : `${g.title}: gedaan`} /> : <span className="goal-count tnum" aria-hidden="true">{Math.min(g.done, 99)}</span>}
      <button type="button" className="goal-open" onClick={onEdit}>
        <span className="goal-title">{g.title}</span>
        <span className="goal-meta">
          {goalLabel(g)} · {pts(g.points)}
        </span>
        {g.kind === "count" ? <ProgressBar value={p} className="goal-progress" label={`${g.title}: ${goalLabel(g)}`} /> : null}
      </button>
      {g.kind === "count" ? (
        <span className="goal-steps">
          <IconButton icon="minus" label={`${g.title}: één minder`} disabled={g.done <= 0} onClick={() => step(-1)} />
          <IconButton icon="plus" label={`${g.title}: één erbij`} tonal onClick={() => step(1)} />
        </span>
      ) : null}
    </li>
  );
}

function Bank({ balance, onEdit }: { balance: number; onEdit: (r: Reward | null) => void }) {
  const db = useDb();
  const today = useToday();
  const rewards = Object.values(db.rewards)
    .filter(isLive)
    .sort((a, b) => a.order - b.order || a.cost - b.cost);
  const purchases = Object.values(db.purchases)
    .filter(isLive)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 5);
  return (
    <section className="card goal-card" aria-labelledby="spaarpot">
      <h2 id="spaarpot" className="card-title">
        <Icon name="piggy-bank" size={22} />
        Spaarpot
        <span className="ml-auto goal-balance tnum" data-negative={balance < 0 || undefined}>
          {pts(balance)}
        </span>
      </h2>
      {rewards.length ? (
        <ul className="goal-list">
          {rewards.map((r) => {
            const ok = canBuy(balance, r.cost);
            return (
              <li key={r.id} className="goal-row">
                <span className="bubble text-accent" aria-hidden="true">
                  <Icon name={r.icon ?? "gift"} size={18} />
                </span>
                <button type="button" className="goal-open" onClick={() => onEdit(r)}>
                  <span className="goal-title">{r.title}</span>
                  <span className="goal-meta">{ok ? pts(r.cost) : `${pts(r.cost)} · nog ${r.cost - Math.max(0, balance)} nodig`}</span>
                </button>
                <Button
                  size="sm"
                  variant={ok ? "primary" : "secondary"}
                  icon="money"
                  disabled={!ok}
                  aria-label={`${r.title} kopen voor ${pts(r.cost)}`}
                  onClick={() => {
                    if (actions.buyReward(r.id)) native.haptic("success");
                  }}
                >
                  Koop
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 font-body text-sm leading-normal text-text2">Zet hier beloningen die je met je punten kunt kopen, zoals een avondje bioscoop.</p>
      )}
      <div>
        <Button variant="tonal" icon="gift" onClick={() => onEdit(null)}>
          Beloning toevoegen
        </Button>
      </div>
      {purchases.length ? (
        <div className="flex flex-col gap-1">
          <p className="label m-0">
            <Icon name="receipt" size={16} />
            Gekocht
          </p>
          <ul className="goal-bought">
            {purchases.map((p) => (
              <li key={p.id}>
                <span className="flex-1 min-w-0 truncate">{p.title}</span>
                <span className="text-sm text-text2 tnum">
                  −{p.cost} · {formatDayMonth(dateKey(new Date(p.createdAt)), today)}
                </span>
                <IconButton icon="arrow-counter-clockwise" label={`${p.title}: aankoop terugdraaien`} onClick={() => actions.refundPurchase(p.id)} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function History() {
  const db = useDb();
  const weeks = Object.values(db.weeks)
    .filter((w) => isLive(w) && typeof w.week === "string")
    .sort((a, b) => (a.week < b.week ? 1 : -1))
    .slice(0, 8);
  if (!weeks.length) return null;
  return (
    <section className="card goal-card" aria-labelledby="vorige-weken">
      <h2 id="vorige-weken" className="card-title">
        <Icon name="calendar-check" size={22} />
        Vorige weken
      </h2>
      <ul className="goal-history">
        {weeks.map((w) => (
          <li key={w.id}>
            <span className="goal-history-week">Week {Number(w.week.slice(6))}</span>
            <TierBadge tier={w.tier} />
            <span className="tnum text-sm text-text2">{w.percent}%</span>
            <span className="ml-auto tnum text-sm font-semibold" data-zero={!w.banked || undefined}>
              {w.banked ? `+${w.banked}` : "geen punten"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
