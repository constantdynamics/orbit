// Dutch natural-language quick add.
//   "morgen 15:00 tandarts #privé !"  → title "Tandarts", morgen 15:00, Privé, hoog
//   "elke maandag vuilnis buiten"     → wekelijks op ma, eerstvolgende maandag
//   "rapport afmaken vrijdag 2u"      → vrijdag, schatting 120 min
//   "overleg 14:00-15:30"             → afspraak (moment) met begin- en eindtijd
// Pure: the caller passes "today", the current minute and the known lists.
import { addDays, addMonths, DAY_NAMES, DAY_SHORT, diffDays, fromMin, MONTH_SHORT, weekdayOf } from "./dates";
import type { DateKey, HHMM, ID, Priority, Recurrence, Weekday } from "./types";

export type TokenType = "date" | "time" | "priority" | "list" | "estimate" | "recurrence" | "someday";
export type ParseToken = { type: TokenType; text: string; start: number; end: number; label: string };

export type ParseResult = {
  title: string;
  due: DateKey | null;
  dueTime: HHMM | null;
  endTime: HHMM | null;
  priority: Priority | null;
  listId: ID | null;
  /** A #tag that matched no list (UI may offer to create it). */
  unknownList: string | null;
  estimateMin: number | null;
  recurrence: Recurrence | null;
  someday: boolean;
  /** "moment" when a time range or the word "afspraak" was given. */
  kind: "task" | "moment";
  tokens: ParseToken[];
};

export type ParseContext = {
  today: DateKey;
  /** Minutes since local midnight, now. */
  nowMin: number;
  lists: { id: ID; name: string }[];
};

// Letters/digits boundary that also understands accented letters.
const L = "(?<![\\p{L}\\p{N}])";
const R = "(?![\\p{L}\\p{N}])";

const WEEKDAY_FULL = "maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag";
const WEEKDAY_SHORT = "ma|di|wo|do|vr|za|zo";
const MONTHS =
  "januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december|jan|feb|mrt|apr|jun|jul|aug|sep|sept|okt|nov|dec";
const NUMBER_WORDS: Record<string, number> = {
  een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10,
};

export const normalizeName = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function weekdayIndex(word: string): Weekday {
  const w = word.toLowerCase();
  const full = DAY_NAMES.findIndex((d) => d === w);
  if (full >= 0) return full as Weekday;
  return DAY_SHORT.findIndex((d) => d === w) as Weekday;
}

function monthIndex(word: string): number {
  const w = word.toLowerCase().replace(/^sept$/, "sep");
  const full = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
  const i = full.indexOf(w);
  if (i >= 0) return i;
  return (MONTH_SHORT as readonly string[]).indexOf(w);
}

function num(word: string): number {
  const w = word.toLowerCase();
  if (w in NUMBER_WORDS) return NUMBER_WORDS[w];
  return Number(w.replace(",", "."));
}

/** Next date with weekday `wd` strictly after today (same weekday ⇒ next week). */
function nextWeekday(today: DateKey, wd: Weekday, allowToday = false): DateKey {
  const cur = weekdayOf(today);
  let delta = (wd - cur + 7) % 7;
  if (delta === 0 && !allowToday) delta = 7;
  return addDays(today, delta);
}

function validDate(y: number, m: number, d: number): DateKey | null {
  if (m < 1 || m > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > last) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** A day+month without year: this year, or next year if it already passed. */
function upcomingDate(today: DateKey, m: number, d: number, y?: number): DateKey | null {
  const ty = Number(today.slice(0, 4));
  if (y !== undefined) return validDate(y < 100 ? 2000 + y : y, m, d);
  const thisYear = validDate(ty, m, d);
  if (thisYear && thisYear >= today) return thisYear;
  return validDate(ty + 1, m, d);
}

type DayPart = "ochtend" | "middag" | "avond" | "nacht";
const DAYPART_DEFAULT: Record<DayPart, number> = { ochtend: 9 * 60, middag: 14 * 60, avond: 19 * 60, nacht: 23 * 60 };

/** Resolve an hour without am/pm. Daypart wins; otherwise 1–6 are read as afternoon. */
function resolveHour(h: number, part: DayPart | null): number {
  if (h >= 13) return h;
  if (part === "middag" || part === "avond") return h < 12 ? h + 12 : h;
  if (part === "nacht") return h >= 7 && h < 12 ? h + 12 : h;
  if (part === "ochtend") return h === 12 ? 0 : h;
  return h >= 1 && h <= 6 ? h + 12 : h;
}

export function parseQuickAdd(input: string, ctx: ParseContext): ParseResult {
  // `work` keeps the same length as `input`; consumed spans are blanked out.
  let work = input.toLowerCase();
  const tokens: ParseToken[] = [];

  const consume = (start: number, end: number, type: TokenType, label: string) => {
    tokens.push({ type, text: input.slice(start, end), start, end, label });
    work = work.slice(0, start) + " ".repeat(end - start) + work.slice(end);
  };

  /** Find the first match of `re` in the unconsumed text. */
  const find = (re: RegExp): RegExpExecArray | null => {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    return g.exec(work);
  };

  let due: DateKey | null = null;
  let dueTime: HHMM | null = null;
  let endTime: HHMM | null = null;
  let priority: Priority | null = null;
  let listId: ID | null = null;
  let unknownList: string | null = null;
  let estimateMin: number | null = null;
  let recurrence: Recurrence | null = null;
  let someday = false;
  let daypart: DayPart | null = null;
  let forceMoment = false;

  // ---- Recurrence ----
  {
    const days = `(?:${WEEKDAY_FULL})`;
    const list = `${days}(?:\\s*(?:,|en)\\s*${days})*`;
    let m = find(new RegExp(`${L}(?:elke|iedere)\\s+(${list})${R}`, "u"));
    if (m) {
      const wds = [...m[1].matchAll(new RegExp(WEEKDAY_FULL, "g"))].map((x) => weekdayIndex(x[0]));
      recurrence = { freq: "weekly", interval: 1, byWeekday: [...new Set(wds)].sort((a, b) => a - b) as Weekday[] };
      consume(m.index, m.index + m[0].length, "recurrence", `elke ${wds.map((w) => DAY_SHORT[w]).join(", ")}`);
    } else if ((m = find(new RegExp(`${L}(?:elke|iedere)\\s+(\\d+|${Object.keys(NUMBER_WORDS).join("|")})\\s+(dagen|weken|maanden)${R}`, "u")))) {
      const n = Math.max(1, num(m[1]));
      const freq = m[2] === "dagen" ? "daily" : m[2] === "weken" ? "weekly" : "monthly";
      recurrence = { freq, interval: n };
      consume(m.index, m.index + m[0].length, "recurrence", `elke ${n} ${m[2]}`);
    } else if ((m = find(new RegExp(`${L}(?:(?:elke|iedere)\\s+werkdag|werkdagen|doordeweeks)${R}`, "u")))) {
      recurrence = { freq: "weekdays", interval: 1 };
      consume(m.index, m.index + m[0].length, "recurrence", "elke werkdag");
    } else if ((m = find(new RegExp(`${L}(?:(?:elke|iedere)\\s+dag|dagelijks)${R}`, "u")))) {
      recurrence = { freq: "daily", interval: 1 };
      consume(m.index, m.index + m[0].length, "recurrence", "elke dag");
    } else if ((m = find(new RegExp(`${L}(?:om\\s+de\\s+week|tweewekelijks|om\\s+de\\s+2\\s+weken)${R}`, "u")))) {
      recurrence = { freq: "weekly", interval: 2 };
      consume(m.index, m.index + m[0].length, "recurrence", "om de week");
    } else if ((m = find(new RegExp(`${L}(?:(?:elke|iedere)\\s+week|wekelijks)${R}`, "u")))) {
      recurrence = { freq: "weekly", interval: 1 };
      consume(m.index, m.index + m[0].length, "recurrence", "elke week");
    } else if ((m = find(new RegExp(`${L}(?:(?:elke|iedere)\\s+maand|maandelijks)${R}`, "u")))) {
      recurrence = { freq: "monthly", interval: 1 };
      consume(m.index, m.index + m[0].length, "recurrence", "elke maand");
    }
  }

  // ---- Someday ----
  {
    const m = find(new RegExp(`(?:#ooit|${L}ooit${R}|${L}ergens\\s+(?:een\\s+keer|eens)${R})`, "u"));
    if (m) {
      someday = true;
      consume(m.index, m.index + m[0].length, "someday", "Ooit");
    }
  }

  // ---- Dayparts (also disambiguate hours) ----
  {
    // Compound day words ("vanavond", "morgenochtend") are consumed with the date
    // below, but their daypart must be known before clock times are read.
    const pre = /(?<![\p{L}])(?:van|morgen)(ochtend|morgen|middag|avond|nacht)(?![\p{L}])/u.exec(work);
    if (pre) daypart = (pre[1] === "morgen" ? "ochtend" : pre[1]) as DayPart;
  }
  {
    const m = find(new RegExp(`${L}(?:'|’)?s\\s*(ochtends|middags|avonds|nachts)${R}`, "u"));
    if (m) {
      daypart = m[1].replace(/s$/, "") as DayPart;
      consume(m.index, m.index + m[0].length, "time", `'s ${m[1]}`);
    }
  }

  // ---- Time ranges ----
  {
    const t = `(\\d{1,2})(?:[:.](\\d{2}))?`;
    let m = find(new RegExp(`${L}(?:van\\s+)?${t}\\s*(?:uur\\s*|u\\s*)?(?:-|–|tot)\\s*${t}\\s*(?:uur|u)?${R}`, "u"));
    if (m) {
      const h1 = Number(m[1]);
      const m1 = Number(m[2] ?? 0);
      const h2 = Number(m[3]);
      const m2 = Number(m[4] ?? 0);
      const hasClock = m[2] !== undefined || m[4] !== undefined || /uur|u\b|van|tot/.test(m[0]);
      if (hasClock && h1 < 24 && h2 < 24 && m1 < 60 && m2 < 60) {
        const s = resolveHour(h1, daypart) * 60 + m1;
        let e = resolveHour(h2, daypart) * 60 + m2;
        if (e <= s && h2 < 12) e = (h2 + 12) * 60 + m2;
        dueTime = fromMin(s);
        endTime = fromMin(e);
        consume(m.index, m.index + m[0].length, "time", `${dueTime}–${endTime}`);
      } else {
        m = null;
      }
    }
  }

  // ---- Single times ----
  if (!dueTime) {
    let m: RegExpExecArray | null;
    if ((m = find(new RegExp(`${L}(?:om\\s+)?(\\d{1,2})[:.](\\d{2})(?:\\s*(?:uur|u))?${R}`, "u")))) {
      const h = Number(m[1]);
      const mm = Number(m[2]);
      if (h < 24 && mm < 60) {
        dueTime = fromMin(resolveHour(h, daypart) * 60 + mm);
        consume(m.index, m.index + m[0].length, "time", dueTime);
      }
    }
    if (!dueTime && (m = find(new RegExp(`${L}(\\d{1,2})u(\\d{2})${R}`, "u")))) {
      const h = Number(m[1]);
      const mm = Number(m[2]);
      if (h < 24 && mm < 60) {
        dueTime = fromMin(h * 60 + mm);
        consume(m.index, m.index + m[0].length, "time", dueTime);
      }
    }
    if (!dueTime && (m = find(new RegExp(`${L}om\\s+half\\s+(\\d{1,2})${R}`, "u")))) {
      const h = Number(m[1]);
      if (h >= 1 && h <= 24) {
        dueTime = fromMin(resolveHour(h - 1 === 0 ? 12 : h - 1, daypart) * 60 + 30);
        consume(m.index, m.index + m[0].length, "time", dueTime);
      }
    }
    if (!dueTime && (m = find(new RegExp(`${L}om\\s+kwart\\s+(over|voor)\\s+(\\d{1,2})${R}`, "u")))) {
      const h = Number(m[2]);
      if (h >= 1 && h <= 24) {
        const base = resolveHour(h, daypart) * 60;
        dueTime = fromMin(m[1] === "over" ? base + 15 : base - 15);
        consume(m.index, m.index + m[0].length, "time", dueTime);
      }
    }
    if (!dueTime && (m = find(new RegExp(`${L}om\\s+(\\d{1,2})(?:\\s*(?:uur|u))?${R}`, "u")))) {
      const h = Number(m[1]);
      if (h < 24) {
        dueTime = fromMin(resolveHour(h, daypart) * 60);
        consume(m.index, m.index + m[0].length, "time", dueTime);
      }
    }
    // "9 uur" / "9u" without "om": a clock time when ≥ 7, a duration below that.
    if (!dueTime && (m = find(new RegExp(`${L}(\\d{1,2})\\s*(?:uur|u)${R}`, "u")))) {
      const h = Number(m[1]);
      if (h >= 7 && h < 24) {
        dueTime = fromMin(resolveHour(h, daypart) * 60);
        consume(m.index, m.index + m[0].length, "time", dueTime);
      }
    }
  }

  // ---- Dates ----
  {
    let m: RegExpExecArray | null;
    const setDue = (d: DateKey | null, mm: RegExpExecArray) => {
      if (!d) return false;
      due = d;
      consume(mm.index, mm.index + mm[0].length, "date", d);
      return true;
    };
    if ((m = find(new RegExp(`${L}(vandaag|vanochtend|vanmorgen|vanmiddag|vanavond|vannacht)${R}`, "u")))) {
      const w = m[1];
      if (w === "vanavond") daypart = daypart ?? "avond";
      if (w === "vanmiddag") daypart = daypart ?? "middag";
      if (w === "vanochtend" || w === "vanmorgen") daypart = daypart ?? "ochtend";
      if (w === "vannacht") daypart = daypart ?? "nacht";
      setDue(ctx.today, m);
      if (w !== "vandaag" && !dueTime) dueTime = fromMin(DAYPART_DEFAULT[daypart!]);
    } else if ((m = find(new RegExp(`${L}overmorgen${R}`, "u")))) {
      setDue(addDays(ctx.today, 2), m);
    } else if ((m = find(new RegExp(`${L}morgen(ochtend|middag|avond|nacht)?${R}`, "u")))) {
      if (m[1]) {
        daypart = daypart ?? (m[1] as DayPart);
        if (!dueTime) dueTime = fromMin(DAYPART_DEFAULT[m[1] as DayPart]);
      }
      setDue(addDays(ctx.today, 1), m);
    } else if ((m = find(new RegExp(`${L}over\\s+(\\d+|${Object.keys(NUMBER_WORDS).join("|")})\\s+(dag|dagen|week|weken|maand|maanden)${R}`, "u")))) {
      const n = num(m[1]);
      const d = m[2].startsWith("dag") ? addDays(ctx.today, n) : m[2].startsWith("week") ? addDays(ctx.today, 7 * n) : addMonths(ctx.today, n);
      setDue(d, m);
    } else if ((m = find(new RegExp(`${L}volgende\\s+week(?:\\s+(${WEEKDAY_FULL}))?${R}`, "u")))) {
      const monday = addDays(ctx.today, 7 - weekdayOf(ctx.today));
      setDue(m[1] ? addDays(monday, weekdayIndex(m[1])) : monday, m);
    } else if ((m = find(new RegExp(`${L}(?:in\\s+het\\s+|dit\\s+|het\\s+)?weekend${R}`, "u")))) {
      setDue(nextWeekday(ctx.today, 5, true), m);
    } else if ((m = find(new RegExp(`${L}(?:op\\s+|a\\.s\\.\\s+|aanstaande\\s+|volgende\\s+)?(${WEEKDAY_FULL})${R}`, "u")))) {
      setDue(nextWeekday(ctx.today, weekdayIndex(m[1])), m);
    } else if ((m = find(new RegExp(`${L}op\\s+(${WEEKDAY_SHORT})${R}`, "u")))) {
      setDue(nextWeekday(ctx.today, weekdayIndex(m[1])), m);
    } else if ((m = find(new RegExp(`${L}(?:op\\s+)?(\\d{4})-(\\d{2})-(\\d{2})${R}`, "u")))) {
      setDue(validDate(Number(m[1]), Number(m[2]), Number(m[3])), m);
    } else if ((m = find(new RegExp(`${L}(?:op\\s+)?(\\d{1,2})\\s*(${MONTHS})\\.?(?:\\s+(\\d{4}))?${R}`, "u")))) {
      setDue(upcomingDate(ctx.today, monthIndex(m[2]) + 1, Number(m[1]), m[3] ? Number(m[3]) : undefined), m);
    } else if ((m = find(new RegExp(`${L}(?:op\\s+)?(\\d{1,2})[-/](\\d{1,2})(?:[-/](\\d{2,4}))?${R}`, "u")))) {
      setDue(upcomingDate(ctx.today, Number(m[2]), Number(m[1]), m[3] ? Number(m[3]) : undefined), m);
    }
  }

  // ---- Priority ----
  {
    let m: RegExpExecArray | null;
    if ((m = find(/(?:^|\s)(!{1,3}|!hoog|!1|p1)(?=\s|$)/u))) {
      priority = 1;
      const s = m.index + (m[0].length - m[1].length);
      consume(s, s + m[1].length, "priority", "Hoog");
    } else if ((m = find(/(?:^|\s)(!normaal|!middel|!2|p2)(?=\s|$)/u))) {
      priority = 2;
      const s = m.index + (m[0].length - m[1].length);
      consume(s, s + m[1].length, "priority", "Normaal");
    } else if ((m = find(/(?:^|\s)(!laag|!3|p3)(?=\s|$)/u))) {
      priority = 3;
      const s = m.index + (m[0].length - m[1].length);
      consume(s, s + m[1].length, "priority", "Laag");
    }
  }

  // ---- List (#tag or "Lijst: …" prefix) ----
  {
    const byName = new Map(ctx.lists.map((l) => [normalizeName(l.name), l]));
    let m = find(/#([\p{L}\p{N}_-]+)/u);
    if (m) {
      const hit = byName.get(normalizeName(m[1]));
      if (hit) {
        listId = hit.id;
        consume(m.index, m.index + m[0].length, "list", hit.name);
      } else {
        unknownList = m[1];
        consume(m.index, m.index + m[0].length, "list", `#${m[1]}`);
      }
    } else if ((m = find(/^\s*([\p{L}][\p{L} ]{0,24}):\s+/u))) {
      const hit = byName.get(normalizeName(m[1]));
      if (hit) {
        listId = hit.id;
        consume(m.index, m.index + m[0].length, "list", hit.name);
      }
    }
  }

  // ---- Estimate ----
  {
    let m: RegExpExecArray | null;
    if ((m = find(new RegExp(`${L}(\\d+(?:[.,]\\d+)?)\\s*(min|minuten|minuut|m)${R}`, "u")))) {
      estimateMin = Math.round(num(m[1]));
    } else if ((m = find(new RegExp(`${L}anderhalf\\s+uur${R}`, "u")))) {
      estimateMin = 90;
    } else if ((m = find(new RegExp(`${L}(?:een\\s+)?half\\s*uur(?:tje)?${R}`, "u")))) {
      estimateMin = 30;
    } else if ((m = find(new RegExp(`${L}(?:een\\s+)?kwartier(?:tje)?${R}`, "u")))) {
      estimateMin = 15;
    } else if ((m = find(new RegExp(`${L}(\\d+(?:[.,]\\d+)?)\\s*(?:uur|u)${R}`, "u")))) {
      estimateMin = Math.round(num(m[1]) * 60);
    } else if ((m = find(new RegExp(`${L}(?:een\\s+)?uurtje${R}`, "u")))) {
      estimateMin = 60;
    }
    if (m && estimateMin !== null) {
      if (estimateMin > 0 && estimateMin <= 24 * 60) {
        consume(m.index, m.index + m[0].length, "estimate", estimateMin < 60 ? `${estimateMin} min` : `${+(estimateMin / 60).toFixed(1)} u`.replace(".", ","));
      } else {
        estimateMin = null;
      }
    }
  }

  if (/(?<![\p{L}])afspraak(?![\p{L}])/u.test(work)) forceMoment = true;

  // ---- Resolve dates ----
  if (someday) {
    due = null;
  } else if (recurrence && !due) {
    due = firstDueFor(recurrence, ctx.today);
  } else if (!due && dueTime) {
    // A bare time means today — unless it passed more than half an hour ago.
    const [h, mm] = dueTime.split(":").map(Number);
    due = h * 60 + mm >= ctx.nowMin - 30 ? ctx.today : addDays(ctx.today, 1);
  }
  if (!dueTime && daypart && due) dueTime = fromMin(DAYPART_DEFAULT[daypart]);

  // ---- Title ----
  let title = "";
  {
    const keep: string[] = [];
    const sorted = [...tokens].sort((a, b) => a.start - b.start);
    let i = 0;
    for (const t of sorted) {
      if (t.start > i) keep.push(input.slice(i, t.start));
      i = Math.max(i, t.end);
    }
    keep.push(input.slice(i));
    title = keep.join(" ").replace(/\s+/g, " ").trim();
    const connector = /^(?:om|op|in|van|tot|vanaf|per|voor|en|[-–,:;])\s+|\s+(?:om|op|in|van|tot|vanaf|per|voor|en|[-–,:;])$/iu;
    for (let k = 0; k < 4; k++) title = title.replace(connector, "").trim();
    title = title.replace(/^[-–,:;]+|[-–,:;]+$/g, "").trim();
    if (title) title = title[0].toLocaleUpperCase("nl") + title.slice(1);
  }

  const kind: "task" | "moment" = (endTime || forceMoment) && due ? "moment" : "task";
  return {
    title,
    due,
    dueTime,
    endTime,
    priority,
    listId,
    unknownList,
    estimateMin,
    recurrence,
    someday,
    kind,
    tokens: tokens.sort((a, b) => a.start - b.start),
  };
}

function firstDueFor(r: Recurrence, today: DateKey): DateKey {
  if (r.freq === "weekly" && r.byWeekday?.length) {
    for (let i = 0; i < 7; i++) {
      const d = addDays(today, i);
      if (r.byWeekday.includes(weekdayOf(d))) return d;
    }
  }
  if (r.freq === "weekdays") {
    let d = today;
    while (weekdayOf(d) > 4) d = addDays(d, 1);
    return d;
  }
  return today;
}

/** Human label for a parsed due date relative to today ("morgen", "vr 5 dec"). */
export function dueChipLabel(due: DateKey, today: DateKey): string {
  const n = diffDays(due, today);
  if (n === 0) return "Vandaag";
  if (n === 1) return "Morgen";
  if (n === 2) return "Overmorgen";
  const [, mo, d] = due.split("-").map(Number);
  return `${DAY_SHORT[weekdayOf(due)]} ${d} ${MONTH_SHORT[mo - 1]}`;
}

/** "melk, eieren en brood" → ["Melk", "Eieren", "Brood"] (for shopping lists). */
export function splitItems(text: string): string[] {
  return text
    .split(/\s*(?:,|;|\s+en\s+|\n)\s*/u)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s[0].toLocaleUpperCase("nl") + s.slice(1));
}
