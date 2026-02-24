"use client";

import { createContext, useContext, useState, useEffect, type ReactNode } from "react";

export type ThemeMode = "dark" | "light" | "auto";

export const accentPresets = [
  { name: "Paars", value: "#6c63ff", accent2: "#ff6584" },
  { name: "Blauw", value: "#3b82f6", accent2: "#06b6d4" },
  { name: "Groen", value: "#10b981", accent2: "#84cc16" },
  { name: "Rood", value: "#ef4444", accent2: "#f97316" },
  { name: "Roze", value: "#ec4899", accent2: "#a855f7" },
  { name: "Oranje", value: "#f97316", accent2: "#eab308" },
];

type ThemeContextType = {
  mode: ThemeMode;
  resolvedMode: "dark" | "light";
  setMode: (mode: ThemeMode) => void;
  accent: string;
  accent2: string;
  setAccent: (color: string, color2: string) => void;
  customAccent: string;
  customAccent2: string;
  setCustomAccent: (color: string, color2: string) => void;
  isCustom: boolean;
  compactView: boolean;
  toggleCompactView: () => void;
};

const ThemeContext = createContext<ThemeContextType>({
  mode: "dark",
  resolvedMode: "dark",
  setMode: () => {},
  accent: "#6c63ff",
  accent2: "#ff6584",
  setAccent: () => {},
  customAccent: "",
  customAccent2: "",
  setCustomAccent: () => {},
  isCustom: false,
  compactView: false,
  toggleCompactView: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

function getSystemTheme(): "dark" | "light" {
  if (typeof window === "undefined") return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("dark");
  const [systemTheme, setSystemTheme] = useState<"dark" | "light">("dark");
  const [accent, setAccentColor] = useState("#6c63ff");
  const [accent2, setAccent2Color] = useState("#ff6584");
  const [customAccent, setCustomAccentColor] = useState("");
  const [customAccent2, setCustomAccent2Color] = useState("");
  const [compactView, setCompactView] = useState(false);

  const resolvedMode = mode === "auto" ? systemTheme : mode;
  const isCustom = customAccent !== "" && accent === customAccent;

  // Listen for system theme changes (#7)
  useEffect(() => {
    setSystemTheme(getSystemTheme());
    const mql = window.matchMedia("(prefers-color-scheme: light)");
    const handler = (e: MediaQueryListEvent) => setSystemTheme(e.matches ? "light" : "dark");
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);

  // Load saved settings
  useEffect(() => {
    const saved = localStorage.getItem("orbit-theme");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.mode) setModeState(parsed.mode);
        if (parsed.accent) setAccentColor(parsed.accent);
        if (parsed.accent2) setAccent2Color(parsed.accent2);
        if (parsed.customAccent) setCustomAccentColor(parsed.customAccent);
        if (parsed.customAccent2) setCustomAccent2Color(parsed.customAccent2);
        if (parsed.compactView) setCompactView(parsed.compactView);
      } catch {}
    }
  }, []);

  // Persist and apply theme
  useEffect(() => {
    localStorage.setItem("orbit-theme", JSON.stringify({
      mode, accent, accent2, customAccent, customAccent2, compactView,
    }));
    const root = document.documentElement;

    if (resolvedMode === "light") {
      root.style.setProperty("--bg", "#f5f5f8");
      root.style.setProperty("--surface", "#ffffff");
      root.style.setProperty("--surface2", "#e8e8f0");
      root.style.setProperty("--text", "#1a1a2e");
      root.style.setProperty("--text2", "#6a6a80");
      root.style.setProperty("--text3", "#9a9ab0");
    } else {
      root.style.setProperty("--bg", "#0f0f1a");
      root.style.setProperty("--surface", "#1a1a2e");
      root.style.setProperty("--surface2", "#242442");
      root.style.setProperty("--text", "#e8e8f0");
      root.style.setProperty("--text2", "#9a9ab0");
      root.style.setProperty("--text3", "#6a6a80");
    }

    root.style.setProperty("--accent", accent);
    root.style.setProperty("--accent2", accent2);

    // Compact view (#9)
    if (compactView) {
      root.classList.add("compact");
    } else {
      root.classList.remove("compact");
    }
  }, [resolvedMode, accent, accent2, compactView, mode, customAccent, customAccent2]);

  function setMode(newMode: ThemeMode) {
    setModeState(newMode);
  }

  function setAccent(color: string, color2: string) {
    setAccentColor(color);
    setAccent2Color(color2);
  }

  function setCustomAccent(color: string, color2: string) {
    setCustomAccentColor(color);
    setCustomAccent2Color(color2);
    setAccentColor(color);
    setAccent2Color(color2);
  }

  function toggleCompactView() {
    setCompactView((prev) => !prev);
  }

  return (
    <ThemeContext.Provider value={{
      mode, resolvedMode, setMode,
      accent, accent2, setAccent,
      customAccent, customAccent2, setCustomAccent,
      isCustom, compactView, toggleCompactView,
    }}>
      {children}
    </ThemeContext.Provider>
  );
}
