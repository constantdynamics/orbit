// Theme → CSS custom properties. Also persisted as a tiny blob so the inline
// boot script can paint the right colours before React hydrates.
import { themeTokens } from "@/domain/palette";
import type { ThemePrefs } from "@/domain/types";

export const THEME_KEY = "orbit:v2:theme";

export function themeVars(t: ThemePrefs): Record<string, string> {
  const k = themeTokens(t);
  return {
    "--bg": k.bg,
    "--bg2": k.bg2,
    "--surface": k.surface,
    "--surface2": k.surface2,
    "--line": k.line,
    "--text": k.text,
    "--text2": k.text2,
    "--text3": k.text3,
    "--accent": k.accent,
    "--accent2": k.accent2,
    "--on-accent": k.onAccent,
    "--on-accent2": k.onAccent2,
    "--text-scale": String(t.textScale ?? 1),
  };
}

export function applyTheme(t: ThemePrefs) {
  const vars = themeVars(t);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.base = t.base;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", vars["--bg"]);
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify({ vars, base: t.base }));
  } catch {
    /* ignore */
  }
}

/** Inline <head> script: apply the last theme before first paint. */
export const THEME_BOOT_SCRIPT = `try{var t=JSON.parse(localStorage.getItem("${THEME_KEY}")||"null");if(t&&t.vars){var r=document.documentElement;for(var k in t.vars)r.style.setProperty(k,t.vars[k]);r.dataset.base=t.base}}catch(e){}`;
