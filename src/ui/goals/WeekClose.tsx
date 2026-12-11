"use client";
// Closes finished weeks (Sunday night, or at the first open after it) and shows the
// overview of last week once per device.
import { useEffect, useState } from "react";
import { addWeeks, weekKey } from "@/domain/dates";
import { bankBalance, isLive, TIER_LABEL } from "@/domain/goals";
import { actions } from "@/store/actions";
import { useApp, useDb, useHydrated, useSettings, useToday } from "@/store/hooks";
import { KEYS } from "@/store/persist";
import { Button, Icon, Sheet } from "@/ui/kit";
import { navigate } from "@/ui/shell/router";
import { TierBadge } from "./parts";

function readSeen(): string {
  try {
    return localStorage.getItem(KEYS.weekSeen) ?? "";
  } catch {
    return "";
  }
}

/**
 * Week closing. Paired devices wait for their first sync of this session (so a week
 * another device already closed arrives first, and today's goal edits from elsewhere
 * count); offline or after a sync error they close on what they have. The result is
 * written once and never recomputed.
 */
function useWeekClosing() {
  const hydrated = useHydrated();
  const today = useToday();
  const goals = useApp((s) => s.db.goals);
  const weeks = useApp((s) => s.db.weeks);
  const sync = useApp((s) => s.sync);
  const waiting = sync.paired && sync.lastSyncAt === null && sync.phase !== "offline" && sync.phase !== "error";
  useEffect(() => {
    if (!hydrated || waiting) return;
    actions.closeWeeks(today);
  }, [hydrated, waiting, today, goals, weeks]);
}

export function WeekClose() {
  useWeekClosing();
  const db = useDb();
  const settings = useSettings();
  const today = useToday();
  const last = addWeeks(weekKey(today), -1);
  const result = db.weeks[last];
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => setSeen(readSeen()), []);

  const open = settings.onboarded && seen !== null && isLive(result) && typeof result.week === "string" && seen < last;
  if (!open) return null;

  const close = () => {
    try {
      localStorage.setItem(KEYS.weekSeen, last);
    } catch {
      /* private mode: shown again next time */
    }
    setSeen(last);
  };
  const balance = bankBalance(db.weeks, db.purchases);
  const items = Array.isArray(result.goals) ? result.goals : [];
  return (
    <Sheet
      open
      starry
      onClose={close}
      title={`Week ${Number(last.slice(6))} is afgesloten`}
      footer={
        <div className="flex flex-wrap gap-2 w-full">
          <Button
            variant="primary"
            icon="target"
            className="flex-1"
            onClick={() => {
              close();
              navigate("/doelen");
            }}
          >
            Naar weekdoelen
          </Button>
          <Button variant="secondary" onClick={close}>
            Sluiten
          </Button>
        </div>
      }
    >
      <div className="week-closed">
        <div className="week-closed-score">
          <span className="goal-pct tnum">{result.percent}%</span>
          <TierBadge tier={result.tier} size="lg" />
        </div>
        <p className="m-0 font-body leading-normal text-text2">
          {result.tier === "geen" ? "Geen medaille deze keer." : `Je haalde ${TIER_LABEL[result.tier].toLowerCase()}.`}{" "}
          {result.banked
            ? `${result.banked} van ${result.total} punten gaan in je spaarpot.`
            : `Het minimum van ${result.minimum}% is niet gehaald, dus er gaan geen punten in je spaarpot.`}
        </p>
        <p className="week-closed-bank">
          <Icon name="piggy-bank" size={20} />
          In je spaarpot: <strong className="tnum">{balance} punten</strong>
        </p>
        {items.length ? (
          <ul className="week-closed-goals">
            {items.map((g, i) => (
              <li key={i}>
                <Icon name={g.done >= g.target ? "check-circle" : "circle"} size={18} className={g.done >= g.target ? "text-accent" : "text-text3"} />
                <span className="flex-1 min-w-0 truncate">{g.title}</span>
                <span className="text-sm text-text2 tnum">{g.kind === "count" ? `${Math.min(g.done, g.target)}/${g.target}` : g.done >= 1 ? "gedaan" : "niet gedaan"}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Sheet>
  );
}
