"use client";
// One-time "vaste week" link: `<base>/#/week?d=<encodeWeekPayload(...)>`.
// captureWeekLink() runs before the first render (router.ts, at module load): it takes
// the payload out of the URL with history.replaceState (so a reload or a shared
// screenshot never repeats it) and keeps it in memory for WeekImportSheet. The data
// only ever lives in the URL fragment, which browsers never send to a server.
// Inside the Android app the link is pasted (Meer > Gegevens) or scanned: openWeekLink().
import { useSyncExternalStore } from "react";

let pending: string | null = null;
const listeners = new Set<() => void>();
let listening = false;

/**
 * The payload of a week link hash, or null when the hash is not one.
 * Accepts "#/week?d=…", "#/week/?d=…" and "#week?d=…"; an empty d is still a
 * (broken) week link, so the sheet can say so.
 */
export function parseWeekHash(hash: string): string | null {
  const raw = hash.replace(/^#/, "").replace(/^\//, "");
  const q = raw.indexOf("?");
  if (q < 0) return null;
  const path = raw.slice(0, q).replace(/\/$/, "");
  if (path !== "week") return null;
  const d = new URLSearchParams(raw.slice(q + 1)).get("d");
  return d === null ? null : d.trim();
}

/** The current URL without its fragment: the router then opens the home tab. */
export function urlWithoutHash(loc: { pathname: string; search: string }): string {
  return `${loc.pathname}${loc.search}`;
}

/**
 * Remove a week link from the address bar (keeps path and query). Next.js read the
 * address before captureWeekLink ran and writes it back once while hydrating, so
 * WeekImportSheet calls this again after mount (before the router resolves the route).
 */
export function cleanWeekHash(): void {
  if (typeof window === "undefined" || parseWeekHash(window.location.hash) === null) return;
  history.replaceState(history.state, "", urlWithoutHash(window.location));
}

function take(): void {
  const d = parseWeekHash(window.location.hash);
  if (d === null) return;
  cleanWeekHash();
  pending = d;
  listeners.forEach((l) => l());
}

/**
 * Take a week link out of the URL. Call once, before the router reads the location.
 * Also listens for a week link opened while Orbit is already open (hash change only);
 * that listener is registered before the router's own, so the router sees the clean URL.
 */
export function captureWeekLink(): void {
  if (typeof window === "undefined") return;
  take();
  if (!listening) {
    listening = true;
    window.addEventListener("hashchange", take);
  }
}

/**
 * The payload of a week link the user pasted or scanned inside the app: a full URL
 * (".../orbit/#/week?d=…") or just its fragment. The Android app never receives the
 * link itself (a tap in a chat opens the browser), so Meer > Gegevens offers this.
 * Whitespace is dropped (base64url has none; chat apps wrap long links). Null when
 * the text is not a week link with a payload.
 */
export function weekLinkPayload(text: string): string | null {
  const t = text.replace(/\s+/g, "");
  const i = t.indexOf("#");
  const d = parseWeekHash(i >= 0 ? t.slice(i) : t);
  return d ? d : null;
}

/** Open the "Vaste week toevoegen?" sheet for a pasted or scanned week link. False: not a week link. */
export function openWeekLink(text: string): boolean {
  const d = weekLinkPayload(text);
  if (d === null) return false;
  pending = d;
  listeners.forEach((l) => l());
  return true;
}

/** The sheet is done (added, cancelled or closed). */
export function clearWeekLink(): void {
  if (pending === null) return;
  pending = null;
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The captured payload string, or null. */
export function useWeekLink(): string | null {
  return useSyncExternalStore(subscribe, () => pending, () => null);
}
