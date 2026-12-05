"use client";
import { PALETTES } from "@/domain/palette";
import type { ThemePrefs } from "@/domain/types";
import { actions } from "@/store/actions";
import { useSettings } from "@/store/hooks";
import { Icon, Segmented } from "@/ui/kit";

/** Two overlapping planets: colour 1 (18px) with colour 2 (12px) cut out on top (SPEC §5.16). */
function Swatch({ a, b }: { a: string; b: string }) {
  return (
    <span className="pal-swatch" aria-hidden="true">
      <span style={{ background: a }} />
      <span style={{ background: b }} />
    </span>
  );
}

/** "Weergave" (base + text size) and "Palet" (8 presets + two own colours), SPEC §6f 1–2. */
export function ThemeSection() {
  const theme = useSettings().theme;
  const [c1, c2] = theme.custom;
  const custom = theme.palette === "custom";
  return (
    <section aria-labelledby="weergave" id="sectie-weergave" className="meer-group">
      <div className="card meer-card">
        <h2 id="weergave" className="card-title">
          <Icon name="circle-half" size={22} />
          Weergave
        </h2>
        <Segmented
          label="Achtergrond"
          className="seg-fill"
          value={theme.base}
          onChange={(base) => actions.setTheme({ base })}
          options={[
            { value: "ruimte", label: "Ruimte" },
            { value: "amoled", label: "AMOLED zwart" },
          ]}
        />
        <div className="flex flex-col gap-2">
          <span className="label pl-1.5">Tekstgrootte</span>
          <Segmented
            label="Tekstgrootte"
            className="seg-fill"
            value={String(theme.textScale) as "1" | "1.1" | "1.2"}
            onChange={(v) => actions.setTheme({ textScale: Number(v) as ThemePrefs["textScale"] })}
            options={[
              { value: "1", label: "Normaal" },
              { value: "1.1", label: "Groter" },
              { value: "1.2", label: "Grootst" },
            ]}
          />
        </div>
      </div>

      <div className="card meer-card">
        <h2 className="card-title">
          <Icon name="palette" size={22} />
          Palet
        </h2>
        <div role="radiogroup" aria-label="Palet" className="pal-grid">
          {PALETTES.map((p) => {
            const on = theme.palette === p.id;
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} onClick={() => actions.setTheme({ palette: p.id })} className="pal-btn">
                <Swatch a={p.a} b={p.b} />
                <span className="flex-1 min-w-0 truncate">{p.name}</span>
                {on ? <Icon name="check" size={18} className="text-accent" /> : null}
              </button>
            );
          })}
        </div>
        <div className="pal-custom" data-on={custom || undefined}>
          <p className="m-0 flex items-center gap-2 text-sm font-semibold">
            <Swatch a={c1} b={c2} />
            <span className="flex-1">Eigen kleuren</span>
            {custom ? <Icon name="check" size={18} className="text-accent" label="Gekozen" /> : null}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <label className="pal-color">
              <input type="color" value={c1} onChange={(e) => actions.setTheme({ palette: "custom", custom: [e.target.value, c2] })} />
              Kleur 1
            </label>
            <label className="pal-color">
              <input type="color" value={c2} onChange={(e) => actions.setTheme({ palette: "custom", custom: [c1, e.target.value] })} />
              Kleur 2
            </label>
          </div>
        </div>
      </div>
    </section>
  );
}
