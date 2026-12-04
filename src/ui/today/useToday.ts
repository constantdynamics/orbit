"use client";
// Shared "today" data for the Vandaag screen: occurrences, plan, next steps.
import { useMemo } from "react";
import { addDays, dateKey } from "@/domain/dates";
import { nextSteps, type NextResult } from "@/domain/next";
import type { DayPlan, Energy, Occurrence } from "@/domain/types";
import { useDb, useSettings } from "@/store/hooks";
import { occurrencesRange } from "@/store/selectors";

export function useDayData(nowMs: number) {
  const db = useDb();
  const today = dateKey(new Date(nowMs));
  const occ2 = useMemo(() => occurrencesRange(db, today, addDays(today, 1)), [db, today]);
  const occToday: Occurrence[] = useMemo(() => occ2.filter((o) => o.date === today), [occ2, today]);
  const raw = db.dayPlans[today];
  const plan: DayPlan | null = raw && !raw.deletedAt ? raw : null;
  return { db, today, occ2, occToday, plan };
}

export function useNextSteps(nowMs: number, opts: { energy: Energy | null; availableMin: number | null; skip: string[] }): NextResult {
  const { db, occ2, plan } = useDayData(nowMs);
  const settings = useSettings();
  // Re-evaluate per minute, not per second.
  const minute = Math.floor(nowMs / 60_000);
  return useMemo(
    () =>
      nextSteps({
        nowMs: minute * 60_000,
        occurrences: occ2,
        tasks: Object.values(db.tasks),
        lists: db.lists,
        dayPlan: plan && plan.status !== "dismissed" ? plan : null,
        settings,
        energy: opts.energy,
        availableMin: opts.availableMin,
        skip: opts.skip,
      }),
    [minute, occ2, db.tasks, db.lists, plan, settings, opts.energy, opts.availableMin, opts.skip],
  );
}
