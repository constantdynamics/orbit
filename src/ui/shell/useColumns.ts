"use client";
import { useSyncExternalStore } from "react";

export type Columns = 1 | 2 | 3;
const Q2 = "(min-width: 900px)";
const Q3 = "(min-width: 1280px)";

function get(): Columns {
  if (typeof window === "undefined") return 1;
  if (window.matchMedia(Q3).matches) return 3;
  if (window.matchMedia(Q2).matches) return 2;
  return 1;
}

function subscribe(fn: () => void) {
  const a = window.matchMedia(Q2);
  const b = window.matchMedia(Q3);
  a.addEventListener("change", fn);
  b.addEventListener("change", fn);
  return () => {
    a.removeEventListener("change", fn);
    b.removeEventListener("change", fn);
  };
}

/** 1 = phone (bottom nav), 2 = tablet (sidebar + 2 panels), 3 = laptop (sidebar + 3 panels). */
export function useColumns(): Columns {
  return useSyncExternalStore(subscribe, get, () => 1);
}
