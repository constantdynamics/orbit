// Palettes (8 presets + two own colours) and the two dark bases. Pure data +
// colour math; the UI turns `themeTokens()` into CSS custom properties and the
// native side receives the same values for widgets and notifications.
import type { ThemePrefs } from "./types";

export type PalettePreset = { id: string; name: string; a: string; b: string };

export const PALETTES: PalettePreset[] = [
  { id: "nebula", name: "Nebula", a: "#9B8CFF", b: "#5DE4F0" },
  { id: "supernova", name: "Supernova", a: "#FFB648", b: "#FF6F61" },
  { id: "aurora", name: "Aurora", a: "#4BE3B0", b: "#A78BFA" },
  { id: "komeet", name: "Komeet", a: "#7CC4FF", b: "#DDE7F5" },
  { id: "mars", name: "Mars", a: "#FF7A45", b: "#FFD29A" },
  { id: "saturnus", name: "Saturnus", a: "#F5C451", b: "#B9A6FF" },
  { id: "neptunus", name: "Neptunus", a: "#4D9DFF", b: "#34D3C1" },
  { id: "rozemaan", name: "Roze maan", a: "#FF7EB6", b: "#FFB38A" },
];

/** Palette for new installs (Planetarium default). Saved choices are kept. */
export const DEFAULT_PALETTE = "aurora";

/** Category colours for agenda blocks (readable on both dark bases). */
export const CATEGORY_COLORS = {
  werk: "#7AA2FF",
  sport: "#4BE3B0",
  afspraak: "#FFB648",
  prive: "#FF8FB8",
  slaap: "#B9A6FF",
} as const;

/** Extra swatches offered when picking a list/category colour. */
export const SWATCHES = [
  "#7AA2FF", "#4BE3B0", "#FFB648", "#FF8FB8", "#B9A6FF", "#5DE4F0", "#FF7A45", "#F5C451", "#A3E36B", "#DDE7F5",
];

export type Base = {
  /** Page ground (under the star field). */
  bg: string;
  /** Translucent sidebar ground (laptop); the stars shine through. rgba. */
  bg2: string;
  surface: string;
  surface2: string;
  /** Every 1px hairline. rgba. */
  line: string;
  /** Border of an off switch track. rgba. */
  lineStrong: string;
  /** Floating bottom nav (surface at .92). rgba. */
  nav: string;
  /** Neutral dark elevation shadow colour (never a glow). rgba. */
  shadow: string;
  /** Sheet / dialog backdrop. rgba. */
  scrim: string;
  /** Star field opacities: stars 0, 3, 6, 9 use `starHi`, the others `starLo`. */
  starHi: number;
  starLo: number;
  text: string;
  text2: string;
  text3: string;
};

// "Planetarium": a deep indigo night (Ruimte) or true black (AMOLED zwart). Only the
// grounds, hairlines, shadows and star intensity differ; text colours are shared.
export const BASES: Record<ThemePrefs["base"], Base> = {
  ruimte: {
    bg: "#0E0B24",
    bg2: "rgba(24, 20, 58, 0.55)",
    surface: "#18143A",
    surface2: "#221D4D",
    line: "rgba(200, 190, 255, 0.14)",
    lineStrong: "rgba(200, 190, 255, 0.26)",
    nav: "rgba(24, 20, 58, 0.92)",
    shadow: "rgba(5, 3, 18, 0.55)",
    scrim: "rgba(4, 3, 14, 0.62)",
    starHi: 0.45,
    starLo: 0.29,
    text: "#F1EFFF",
    text2: "#B9B3DE",
    text3: "#918AC0",
  },
  amoled: {
    bg: "#000000",
    bg2: "rgba(13, 11, 30, 0.6)",
    surface: "#0D0B1E",
    surface2: "#17142F",
    line: "rgba(200, 190, 255, 0.12)",
    lineStrong: "rgba(200, 190, 255, 0.24)",
    nav: "rgba(13, 11, 30, 0.92)",
    shadow: "rgba(0, 0, 0, 0.7)",
    scrim: "rgba(0, 0, 0, 0.6)",
    starHi: 0.26,
    starLo: 0.17,
    text: "#F1EFFF",
    text2: "#B9B3DE",
    text3: "#918AC0",
  },
};

export const ON_ACCENT = "#0A0C14";

export function paletteColors(t: Pick<ThemePrefs, "palette" | "custom">): { a: string; b: string } {
  const fallback = PALETTES.find((x) => x.id === DEFAULT_PALETTE) ?? PALETTES[0];
  if (t.palette === "custom") return { a: safeHex(t.custom?.[0], fallback.a), b: safeHex(t.custom?.[1], fallback.b) };
  const p = PALETTES.find((x) => x.id === t.palette) ?? fallback;
  return { a: p.a, b: p.b };
}

export function safeHex(v: string | undefined, fallback: string): string {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : fallback;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Text colour for content on an accent fill: near-black unless the accent is dark. */
export function onColor(hex: string): string {
  return contrast(hex, ON_ACCENT) >= contrast(hex, "#FFFFFF") ? ON_ACCENT : "#FFFFFF";
}

/** Mix two hex colours (t = 0 → a, 1 → b). */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const h = (x: number) => Math.round(x).toString(16).padStart(2, "0");
  return `#${h(r1 + (r2 - r1) * t)}${h(g1 + (g2 - g1) * t)}${h(b1 + (b2 - b1) * t)}`.toUpperCase();
}

/**
 * Own colours can be anything; keep them legible on the dark base by lifting
 * very dark picks toward white until they reach `min` (3:1, enough for fills and
 * icons) against the surface.
 */
export function legibleAccent(hex: string, surface: string, min = 3): string {
  let c = hex;
  for (let i = 0; i < 20 && contrast(c, surface) < min; i++) c = mix(c, "#FFFFFF", 0.15);
  return c;
}

export type ThemeTokens = Base & {
  accent: string;
  accent2: string;
  /** Accent 1 when used as small text (links, text buttons): >= 4.5:1 on surface2. */
  accentInk: string;
  onAccent: string;
  onAccent2: string;
};

export function themeTokens(t: Pick<ThemePrefs, "base" | "palette" | "custom">): ThemeTokens {
  const base = BASES[t.base] ?? BASES.ruimte;
  const { a, b } = paletteColors(t);
  const accent = legibleAccent(a, base.surface);
  const accent2 = legibleAccent(b, base.surface);
  const accentInk = legibleAccent(accent, base.surface2, 4.5);
  return { ...base, accent, accent2, accentInk, onAccent: onColor(accent), onAccent2: onColor(accent2) };
}
