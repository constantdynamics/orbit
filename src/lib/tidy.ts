// "Opruimen" client: sends one note to the orbit-tidy Edge Function
// (supabase/functions/orbit-tidy), which checks the sync space, rate-limits and
// asks Claude. Only paired devices can use it (the space id + auth prove it).
// The API key lives only on the server. Without the function, the key or a
// pairing, the note is simply saved as typed/spoken.
import { dateKey, hhmmOf } from "@/domain/dates";
import { parseTidy, type TidySuggestion } from "@/domain/notes";
import { getSync } from "@/store/boot";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/sync/transport";

export const TIDY_MAX = 2000;
const TIMEOUT_MS = 40_000;

/**
 * "unavailable": not set up (function not deployed, no key, migration missing) or not paired:
 * save the note as it is. The others are temporary: keep the text and let the user decide.
 */
export type TidyError = "unavailable" | "unpaired" | "too-long" | "auth" | "rate" | "refusal" | "offline" | "failed";
export type TidyResult = { ok: true; suggestion: TidySuggestion } | { ok: false; error: TidyError };

/** Whether "Opruimen" can be offered right now (paired, keys ready). */
export const tidyReady = () => !!getSync()?.session();

export const TIDY_HINT: Record<TidyError, string> = {
  unavailable: "Opruimen staat uit, dus je notitie is bewaard zoals hij was.",
  unpaired: "Opruimen werkt als Orbit gekoppeld is. Je notitie is bewaard zoals hij was.",
  "too-long": "Deze notitie is te lang om op te ruimen (max. 2000 tekens).",
  auth: "Opruimen lukte niet: deze koppeling wordt niet herkend.",
  rate: "Je hebt even vaak opgeruimd. Probeer het over een uur opnieuw.",
  refusal: "Claude wilde deze notitie niet opruimen.",
  offline: "Geen verbinding. Bewaar de notitie zo, of probeer het straks opnieuw.",
  failed: "Opruimen lukte nu niet. Probeer het straks opnieuw.",
};

/** Errors after which the note is saved as it is (tidying is simply not available). */
export const savesAsIs = (e: TidyError) => e === "unavailable" || e === "unpaired";

export async function tidyNote(text: string, opts: { signal?: AbortSignal; now?: Date } = {}): Promise<TidyResult> {
  const clean = text.trim();
  if (clean.length > TIDY_MAX) return { ok: false, error: "too-long" };
  const s = getSync()?.session();
  if (!s) return { ok: false, error: "unpaired" };
  const now = opts.now ?? new Date();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const onAbort = () => ctl.abort();
  opts.signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/orbit-tidy`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ space: s.space, auth: s.auth, text: clean, today: dateKey(now), now: hhmmOf(now.getTime()) }),
      signal: ctl.signal,
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* not JSON (e.g. the gateway's 404 for a function that is not deployed) */
    }
    if (res.ok) {
      const suggestion = parseTidy(body);
      return suggestion ? { ok: true, suggestion } : { ok: false, error: "failed" };
    }
    return { ok: false, error: errorOf(res.status, body) };
  } catch {
    return { ok: false, error: opts.signal?.aborted ? "failed" : "offline" };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

/** Map the function's answer (or the gateway's) to a TidyError. */
export function errorOf(status: number, body: unknown): TidyError {
  const e = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  switch (e) {
    case "auth":
    case "rate":
    case "refusal":
    case "unavailable":
    case "failed":
      return e;
    case "bad-request":
      return "failed";
  }
  if (status === 404 || status === 503) return "unavailable"; // function not deployed / not configured
  if (status === 401 || status === 403) return "unavailable"; // gateway rejected the call: treat as not set up
  if (status === 429) return "rate";
  return "failed";
}
