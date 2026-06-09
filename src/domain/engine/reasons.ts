import { formatRelativeDeadline } from "../time";
import type { ScoreFactor, UserContext } from "../types";
import type { Candidate } from "./candidates";

export function humanMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return Number.isInteger(h) ? `${h} uur` : `${h.toFixed(1).replace(".", ",")} uur`;
}

export function buildReason(c: Candidate, ctx: UserContext, dominant: ScoreFactor): string {
  const now = new Date(ctx.now);
  switch (dominant) {
    case "urgency": {
      const rel = c.deadline ? formatRelativeDeadline(c.deadline, now) : null;
      if (rel === "over tijd") return "Deze is over de deadline";
      if (rel === "vandaag") return "Deadline is vandaag";
      if (rel === "morgen") return "Deadline is morgen";
      if (rel) return `Deadline ${rel}`;
      return c.priority === "high" ? "Hoge prioriteit" : "Staat nog open";
    }
    case "habitNeed": {
      const d = c.daysSinceDone;
      if (d != null && Number.isFinite(d) && d >= 1) return `Al ${d} ${d === 1 ? "dag" : "dagen"} niet gedaan`;
      if (c.weeklyGap && c.weeklyGap > 0) return `Nog ${c.weeklyGap}× deze week voor je doel`;
      return "Goed voor je streak";
    }
    case "energyMatch":
      return ctx.energy === "low"
        ? "Past bij je lage energie"
        : ctx.energy === "high"
          ? "Mooi moment nu je energie hebt"
          : "Past bij je energie";
    case "timeFit":
      return `Past mooi in je ${humanMinutes(ctx.availableMinutes)}`;
    case "timeOfDayFit":
      if (c.plannedStart) return `Staat gepland om ${c.plannedStart}`;
      return ctx.timeOfDay === "avond"
        ? "Rustig avondmoment"
        : ctx.timeOfDay === "ochtend"
          ? "Goed ochtendmoment"
          : "Past bij dit moment";
    case "weatherFit":
      return "Het weer is er nu goed voor";
    case "mood":
      return ctx.mood === "no_zin" ? "Licht en zonder druk" : "Lekker productief moment";
    case "variety":
      return "Even iets anders";
    default:
      return "Goed moment hiervoor";
  }
}
