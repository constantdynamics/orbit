"use client";

import { useEffect, useState } from "react";
import { actions } from "@/store/actions";
import { useStore } from "@/store/hooks";
import type { ThemeMode } from "@/domain/types";

export const accentPresets = [
  { name: "Paars", value: "#6c63ff", accent2: "#ff6584" },
  { name: "Blauw", value: "#3b82f6", accent2: "#06b6d4" },
  { name: "Groen", value: "#10b981", accent2: "#84cc16" },
  { name: "Rood", value: "#ef4444", accent2: "#f97316" },
  { name: "Roze", value: "#ec4899", accent2: "#a855f7" },
  { name: "Oranje", value: "#f97316", accent2: "#eab308" },
];

const DARK = {
  "--bg": "#0f0f1a",
  "--surface": "#1a1a2e",
  "--surface2": "#242442",
  "--text": "#e8e8f0",
  "--text2": "#9a9ab0",
  "--text3": "#6a6a80",
};
const LIGHT = {
  "--bg": "#f5f5f8",
  "--surface": "#ffffff",
  "--surface2": "#e8e8f0",
  "--text": "#1a1a2e",
  "--text2": "#6a6a80",
  "--text3": "#9a9ab0",
};

function getSystemTheme(): "dark" | "light" {
  if (typeof window === "undefined") return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

// Applies theme CSS variables from the (synced) store settings. Mount once.
export function ThemeApplier() {
  const theme = useStore((s) => s.settings.theme);
  const [system, setSystem] = useState<"dark" | "light">("dark");

  useEffect(() => {
    setSystem(getSystemTheme());
    const mql = window.matchMedia("(prefers-color-scheme: light)");
    const handler = (e: MediaQueryListEvent) => setSystem(e.matches ? "light" : "dark");
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);

  useEffect(() => {
    const resolved = theme.mode === "auto" ? system : theme.mode;
    const root = document.documentElement;
    const vars = resolved === "light" ? LIGHT : DARK;
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    root.style.setProperty("--accent", theme.accent);
    root.style.setProperty("--accent2", theme.accent2);
    root.style.setProperty("--accent3", "#43e97b"); // runtime fix (was CSS-only)
    root.classList.toggle("compact", theme.compactView);
  }, [theme, system]);

  return null;
}

export function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  return {
    mode: theme.mode,
    accent: theme.accent,
    accent2: theme.accent2,
    customAccent: theme.customAccent,
    customAccent2: theme.customAccent2,
    compactView: theme.compactView,
    isCustom: theme.customAccent !== "" && theme.accent === theme.customAccent,
    setMode: (mode: ThemeMode) => actions.updateTheme({ mode }),
    setAccent: (accent: string, accent2: string) => actions.updateTheme({ accent, accent2 }),
    setCustomAccent: (customAccent: string, customAccent2: string) =>
      actions.updateTheme({ customAccent, customAccent2, accent: customAccent, accent2: customAccent2 }),
    toggleCompactView: () => actions.updateTheme({ compactView: !theme.compactView }),
  };
}
