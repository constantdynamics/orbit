import type { CSSProperties } from "react";
import type { IconId } from "@/ui/icons/names";
import { ICON_NAMES } from "@/ui/icons/names";

// Versioned per build so a deploy never pairs new code with a stale sprite from the SW cache.
const SPRITE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/icons.svg?v=${process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev"}`;
const KNOWN = new Set<string>(ICON_NAMES);

export type IconProps = {
  name: IconId | string | null | undefined;
  size?: number;
  /** Line colour; defaults to the context's currentColor (button text, text-accent, text-text2, …). */
  color?: string;
  /** @deprecated Icons are line-only (one tone); ignored. */
  color2?: string;
  /** @deprecated Icons are line-only (no fill layer); ignored. */
  fill?: number;
  className?: string;
  style?: CSSProperties;
  label?: string;
};

/**
 * Phosphor line icon ("regular" weight) from the sprite, painted in currentColor.
 * Colour by context: accent/active icons in the accent (`text-accent` or `color`), quiet
 * icons in text2 (`text-text2`), icons inside buttons follow the button text colour.
 */
export function Icon({ name, size = 20, color, className, style, label }: IconProps) {
  const id = name && KNOWN.has(name) ? name : "circle";
  const s = { width: size, height: size, ...(color ? { color } : {}), ...style } as CSSProperties;
  return (
    <svg className={`ic ${className ?? ""}`} style={s} viewBox="0 0 256 256" role={label ? "img" : undefined} aria-hidden={label ? undefined : true} aria-label={label}>
      <use href={`${SPRITE}#${id}`} />
    </svg>
  );
}
