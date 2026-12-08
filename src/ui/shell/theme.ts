// Theme → CSS custom properties. Also persisted as a tiny blob so the inline
// boot script can paint the right colours before React hydrates.
import { themeTokens, withAlpha } from "@/domain/palette";
import type { ThemePrefs } from "@/domain/types";

export const THEME_KEY = "orbit:v2:theme";
/** Bump when the token set changes: older payloads are ignored by the boot script (the :root defaults paint instead). */
export const THEME_PAYLOAD_VERSION = 2;

export function themeVars(t: ThemePrefs): Record<string, string> {
  const k = themeTokens(t);
  return {
    "--bg": k.bg,
    "--bg2": k.bg2,
    "--surface": k.surface,
    "--surface2": k.surface2,
    "--line": k.line,
    "--line-strong": k.lineStrong,
    "--nav-bg": k.nav,
    "--shadow": k.shadow,
    "--scrim": k.scrim,
    "--star-hi": String(k.starHi),
    "--star-lo": String(k.starLo),
    "--text": k.text,
    "--text2": k.text2,
    "--text3": k.text3,
    "--accent": k.accent,
    "--accent2": k.accent2,
    "--accent-ink": k.accentInk,
    "--on-accent": k.onAccent,
    "--on-accent2": k.onAccent2,
    "--accent-soft": withAlpha(k.accent, 0.16),
    "--accent-faint": withAlpha(k.accent, 0.09),
    "--accent-line": withAlpha(k.accent, 0.4),
    "--accent2-soft": withAlpha(k.accent2, 0.16),
    "--accent2-line": withAlpha(k.accent2, 0.5),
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
    localStorage.setItem(THEME_KEY, JSON.stringify({ v: THEME_PAYLOAD_VERSION, vars, base: t.base }));
  } catch {
    /* ignore */
  }
}

/** Inline <head> script: apply the last theme before first paint (only a payload of the current version). */
export const THEME_BOOT_SCRIPT = `try{var t=JSON.parse(localStorage.getItem("${THEME_KEY}")||"null");if(t&&t.v===${THEME_PAYLOAD_VERSION}&&t.vars){var r=document.documentElement;for(var k in t.vars)r.style.setProperty(k,t.vars[k]);r.dataset.base=t.base}}catch(e){}`;
