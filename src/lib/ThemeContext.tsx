"use client";

import { createContext, useContext, useState, useEffect, type ReactNode } from "react";

export type ThemeMode = "dark" | "light";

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
  toggleMode: () => void;
  accent: string;
  accent2: string;
  setAccent: (color: string, color2: string) => void;
};

const ThemeContext = createContext<ThemeContextType>({
  mode: "dark",
  toggleMode: () => {},
  accent: "#6c63ff",
  accent2: "#ff6584",
  setAccent: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>("dark");
  const [accent, setAccentColor] = useState("#6c63ff");
  const [accent2, setAccent2Color] = useState("#ff6584");

  useEffect(() => {
    const saved = localStorage.getItem("orbit-theme");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.mode) setMode(parsed.mode);
        if (parsed.accent) setAccentColor(parsed.accent);
        if (parsed.accent2) setAccent2Color(parsed.accent2);
      } catch {}
    }
  }, []);

  useEffect(() => {
    localStorage.setItem("orbit-theme", JSON.stringify({ mode, accent, accent2 }));
    const root = document.documentElement;

    if (mode === "light") {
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
  }, [mode, accent, accent2]);

  function toggleMode() {
    setMode((prev) => (prev === "dark" ? "light" : "dark"));
  }

  function setAccent(color: string, color2: string) {
    setAccentColor(color);
    setAccent2Color(color2);
  }

  return (
    <ThemeContext.Provider value={{ mode, toggleMode, accent, accent2, setAccent }}>
      {children}
    </ThemeContext.Provider>
  );
}
