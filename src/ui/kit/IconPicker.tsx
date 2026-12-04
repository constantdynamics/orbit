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
          <div className="grid grid-cols-8 gap-1">
            {icons.map((name) => (
              <button
                key={name}
                type="button"
                aria-label={name}
                aria-pressed={value === name}
                onClick={() => onChange(name)}
                className={cx("grid place-items-center h-11 rounded-xl border", value === name ? "border-accent bg-surface2" : "border-transparent hover:bg-surface2")}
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

export function ColorPicker({ value, onChange, colors, label }: { value: string | null; onChange: (c: string | null) => void; colors: string[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      <button type="button" role="radio" aria-checked={value === null} aria-label="Paletkleur" onClick={() => onChange(null)} className={cx("w-10 h-10 rounded-full border-2 grid place-items-center", value === null ? "border-text" : "border-line")}>
        <span className="w-6 h-6 rounded-full" style={{ background: "linear-gradient(135deg, var(--accent), var(--accent2))" }} />
      </button>
      {colors.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={c} onClick={() => onChange(c)} className={cx("w-10 h-10 rounded-full border-2 grid place-items-center", value === c ? "border-text" : "border-line")}>
          <span className="w-6 h-6 rounded-full" style={{ background: c }} />
        </button>
      ))}
    </div>
  );
}
