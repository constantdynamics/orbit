"use client";
import { PALETTES } from "@/domain/palette";
import type { ThemePrefs } from "@/domain/types";
import { actions } from "@/store/actions";
import { useSettings } from "@/store/hooks";
import { cx, Icon, SectionHeader, Segmented } from "@/ui/kit";

export function ThemeSection() {
  const theme = useSettings().theme;
  const [c1, c2] = theme.custom;
  return (
    <section aria-labelledby="weergave" id="sectie-weergave" className="card flex flex-col gap-4">
      <SectionHeader id="weergave" icon="circle-half" title="Weergave" className="mb-0" />
      <Segmented
        label="Achtergrond"
        value={theme.base}
        onChange={(base) => actions.setTheme({ base })}
        options={[
          { value: "ruimte", label: "Ruimte" },
          { value: "amoled", label: "AMOLED zwart" },
        ]}
      />
      <div className="flex flex-col gap-2">
        <span className="label">
          <Icon name="palette" size={16} />
          Palet
        </span>
        <div role="radiogroup" aria-label="Palet" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {PALETTES.map((p) => {
            const on = theme.palette === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => actions.setTheme({ palette: p.id })}
                className={cx("flex items-center gap-2.5 min-h-12 px-3 rounded-2xl border text-left", on ? "border-accent bg-surface2" : "border-line")}
              >
                <span className="inline-flex flex-none" aria-hidden="true">
                  <span className="w-5 h-5 rounded-full" style={{ background: p.a }} />
                  <span className="w-5 h-5 rounded-full -ml-2 ring-2 ring-surface" style={{ background: p.b }} />
                </span>
                <span className="flex-1 text-sm font-medium">{p.name}</span>
                {on ? <Icon name="check" size={16} className="text-accent" /> : null}
              </button>
            );
          })}
        </div>
        <div className={cx("flex flex-wrap items-center gap-3 p-3 rounded-2xl border", theme.palette === "custom" ? "border-accent bg-surface2" : "border-line")}>
          <span className="text-sm font-medium flex-1 min-w-32">Eigen kleuren {theme.palette === "custom" ? <Icon name="check" size={16} className="text-accent inline" /> : null}</span>
          <label className="flex items-center gap-2 text-sm text-text2">
            Kleur 1
            <input type="color" value={c1} onChange={(e) => actions.setTheme({ palette: "custom", custom: [e.target.value, c2] })} className="w-11 h-11 rounded-xl border border-line bg-transparent p-1 cursor-pointer" />
          </label>
          <label className="flex items-center gap-2 text-sm text-text2">
            Kleur 2
            <input type="color" value={c2} onChange={(e) => actions.setTheme({ palette: "custom", custom: [c1, e.target.value] })} className="w-11 h-11 rounded-xl border border-line bg-transparent p-1 cursor-pointer" />
          </label>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <span className="label">
          <Icon name="text-aa" size={16} />
          Tekstgrootte
        </span>
        <Segmented
          label="Tekstgrootte"
          value={String(theme.textScale) as "1" | "1.1" | "1.2"}
          onChange={(v) => actions.setTheme({ textScale: Number(v) as ThemePrefs["textScale"] })}
          options={[
            { value: "1", label: "Normaal" },
            { value: "1.1", label: "Groter" },
            { value: "1.2", label: "Grootst" },
          ]}
        />
      </div>
    </section>
  );
}
