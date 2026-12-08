"use client";
// Hash router. One HTML document serves every screen, which keeps the app
// robust offline (service worker), on GitHub Pages and inside the Android
// WebView (Capacitor serves index.html for every extension-less path).
//   #/vandaag  #/week  #/planning  #/taken/list-werk  #/meer/sync  #/koppel?c=…
// A pairing link's code is taken out of the URL before the first render (captureKoppelLink).
import { useSyncExternalStore } from "react";
import type { TabId } from "@/domain/types";
import { captureKoppelLink } from "@/sync/pairing/link";
import { captureWeekLink } from "./weekLink";

export type Route = { path: string; tab: TabId; sub: string[]; query: URLSearchParams };

const TAB_IDS: TabId[] = ["vandaag", "week", "planning", "taken", "lijsten", "focus", "notities", "doelen", "instellingen", "meer"];

let firstTab: TabId = "vandaag";
/** The first tab in the user's nav; "#/" and unknown routes land there. */
export function setHomeTab(t: TabId) {
  firstTab = t;
}

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, "").replace(/^\//, "");
  const q = raw.indexOf("?");
  const pathPart = q >= 0 ? raw.slice(0, q) : raw;
  const query = new URLSearchParams(q >= 0 ? raw.slice(q + 1) : "");
  const parts = pathPart.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
  const head = parts[0] as TabId | "koppel" | undefined;
  if (head === "koppel") return { path: `/koppel`, tab: "meer", sub: ["koppel"], query };
  const tab = head && TAB_IDS.includes(head as TabId) ? (head as TabId) : firstTab;
  const sub = head && TAB_IDS.includes(head as TabId) ? parts.slice(1) : [];
  return { path: `/${[tab, ...sub].join("/")}`, tab, sub, query };
}

if (typeof window !== "undefined") captureKoppelLink(); // #/koppel?c=… → memory + "#/koppel", before the first render
captureWeekLink(); // #/week?d=… → memory + home tab, before the first render (listens to hashchange itself)
let current: Route = parseRoute(typeof window === "undefined" ? "" : window.location.hash);
const listeners = new Set<() => void>();

function refresh() {
  captureKoppelLink(); // a koppel link opened while Orbit is already running
  const next = parseRoute(window.location.hash);
  const changed = next.path !== current.path || next.query.toString() !== current.query.toString();
  if (changed) {
    current = next;
    listeners.forEach((l) => l());
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("hashchange", refresh);
  window.addEventListener("popstate", refresh);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

export function getRoute(): Route {
  return current;
}

/** Navigate to "/taken/list-werk" or "taken?lijst=x". `replace` doesn't add a history entry. */
export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const clean = to.replace(/^#/, "").replace(/^\/?/, "/");
  const url = `${window.location.pathname}${window.location.search}#${clean}`;
  if (`#${clean}` === window.location.hash) return;
  if (opts.replace) history.replaceState(history.state, "", url);
  else history.pushState(history.state, "", url);
  refresh();
}

export const routeHref = (to: string) => `#${to.replace(/^#/, "").replace(/^\/?/, "/")}`;

/** Re-read the location after the first paint (hydration starts with the server's view). */
export function syncRouteFromLocation() {
  refresh();
  // Make sure the initial route is reflected even if the hash was empty.
  if (!window.location.hash) navigate(`/${firstTab}`, { replace: true });
}
