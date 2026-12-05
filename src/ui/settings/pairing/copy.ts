// Dutch copy of the pairing sheets that is computed (PROTOCOL §5.7, §8). Fixed sentences live in
// src/sync/errors.ts (dutch, STATUS_TEXT) and in the sheets themselves.
import type { JoinPreview } from "@/sync/engine";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * "In je andere apparaat: 412 taken, 37 afspraken, 5 lijsten (Werk, Privé, …). Samenvoegen met de gegevens op
 * dit apparaat?" — the list names are the (up to 5) names the preview carries; "…" when there are more lists.
 */
export function previewSentence(p: Pick<JoinPreview, "counts" | "listNames">): string {
  const more = p.counts.lists > p.listNames.length;
  const names = p.listNames.length ? ` (${p.listNames.join(", ")}${more ? ", …" : ""})` : "";
  const what = `${count(p.counts.tasks, "taak", "taken")}, ${count(p.counts.moments, "afspraak", "afspraken")}, ${count(p.counts.lists, "lijst", "lijsten")}`;
  return `In je andere apparaat: ${what}${names}. Samenvoegen met de gegevens op dit apparaat?`;
}

/** Time left on a code, "9:41" (never negative). */
export function timeLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Screen readers read "K 7 P Q M 3 T Z" instead of a word. */
export const spelled = (code: string): string => code.replace(/-/g, "").split("").join(" ");

/** A scanned QR code that is not an Orbit pairing link or code. */
export const NOT_A_CODE = "Dit is geen Orbit-koppelcode.";
