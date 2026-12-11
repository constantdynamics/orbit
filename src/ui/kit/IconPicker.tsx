"use client";
import { ICON_GROUPS } from "@/ui/icons/names";
import { cx } from "./cx";
import { Icon } from "./Icon";

export function IconPicker({ value, onChange, color }: { value: string | null; onChange: (icon: string) => void; color?: string | null }) {
  return (
    <div className="flex flex-col gap-3 max-h-72 overflow-y-auto pr-1">
      {Object.entries(ICON_GROUPS).map(([group, icons]) => (
        <fieldset key={group} className="border-0 p-0 m-0">
          <legend className="label mb-1.5">{group}</legend>
          <div className="grid grid-cols-7 gap-1">
            {icons.map((name) => (
              <button
                key={name}
                type="button"
                aria-label={name}
                aria-pressed={value === name}
                onClick={() => onChange(name)}
                className={cx(
                  "grid place-items-center h-11 rounded-full border",
                  value === name ? "border-accent bg-accent-soft text-text" : "border-transparent text-text2 hover:bg-surface2 hover:text-text",
                )}
                style={value === name && color ? { color } : undefined}
              >
                <Icon name={name} size={22} />
              </button>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/** Dutch names for the colour swatches (accessible names instead of hex codes). */
const COLOR_NAMES: Record<string, string> = {
  "#7AA2FF": "Blauw",
  "#4BE3B0": "Mintgroen",
  "#FFB648": "Oranje",
  "#FF8FB8": "Roze",
  "#B9A6FF": "Lila",
  "#5DE4F0": "Turkoois",
  "#FF7A45": "Koraal",
  "#F5C451": "Goudgeel",
  "#A3E36B": "Limoengroen",
  "#DDE7F5": "IJsblauw",
};

export function colorName(hex: string): string {
  return COLOR_NAMES[hex.toUpperCase()] ?? hex;
}

export function ColorPicker({ value, onChange, colors, label }: { value: string | null; onChange: (c: string | null) => void; colors: string[]; label: string }) {
  const ring = (on: boolean) => cx("w-11 h-11 rounded-full border-2 grid place-items-center", on ? "border-accent" : "border-line");
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      <button type="button" role="radio" aria-checked={value === null} aria-label="Paletkleur" onClick={() => onChange(null)} className={ring(value === null)}>
        <span className="w-6 h-6 rounded-full bg-accent" />
      </button>
      {colors.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={colorName(c)} onClick={() => onChange(c)} className={ring(value === c)}>
          <span className="w-6 h-6 rounded-full" style={{ background: c }} />
        </button>
      ))}
    </div>
  );
}
