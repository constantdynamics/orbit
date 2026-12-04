import type { CSSProperties } from "react";
import type { IconId } from "@/ui/icons/names";
import { ICON_NAMES } from "@/ui/icons/names";

// Versioned per build so a deploy never pairs new code with a stale sprite from the SW cache.
const SPRITE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/icons.svg?v=${process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev"}`;
const KNOWN = new Set<string>(ICON_NAMES);
/** Small UI glyphs read better without the duotone backdrop. */
const GLYPHS = new Set<string>(["plus", "minus", "x", "check", "caret-left", "caret-right", "caret-up", "caret-down", "arrow-left", "arrow-right", "dots-three", "dots-three-vertical", "dots-six-vertical"]);

export type IconProps = {
  name: IconId | string | null | undefined;
  size?: number;
  /** Primary (outline) colour; defaults to currentColor. */
  color?: string;
  /** Duotone fill colour; defaults to the palette's second colour. */
  color2?: string;
  /** Opacity of the duotone layer (default .28). */
  fill?: number;
  className?: string;
  style?: CSSProperties;
  label?: string;
};

/** Phosphor duotone icon from the sprite, recoloured by the palette. */
export function Icon({ name, size = 20, color, color2, fill, className, style, label }: IconProps) {
  const id = name && KNOWN.has(name) ? name : "circle";
  const s = {
    width: size,
    height: size,
    ...(color ? { ["--ic1" as string]: color } : {}),
    ...(color2 ? { ["--ic2" as string]: color2 } : {}),
    ...(fill !== undefined ? { ["--ic2o" as string]: String(fill) } : GLYPHS.has(id) ? { ["--ic2o" as string]: "0" } : {}),
    ...style,
  } as CSSProperties;
  return (
    <svg className={`ic ${className ?? ""}`} style={s} viewBox="0 0 256 256" role={label ? "img" : undefined} aria-hidden={label ? undefined : true} aria-label={label}>
      <use href={`${SPRITE}#${id}`} />
    </svg>
  );
}
