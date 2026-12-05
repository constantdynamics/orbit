"use client";
// The round day clock on Vandaag (SPEC-PLANETARIUM §6a): 06:00 → 24:00 on a 300° open ring.
// Arcs = today's agenda blocks plus the sleep window, dots = tasks and prep steps, the
// satellite marks now. Crisp fills and rings only: no glow, no blur, no animation.
// Not interactive: the "Je dag" timeline below is the tappable, accessible equivalent.
import { useMemo } from "react";
import { fromMin } from "@/domain/dates";
import { Planet } from "@/ui/kit";
import { dialGeometry, dialLabel, dialModel, type DayItem, type DialSize } from "./dayItems";

export function DayClock({
  items,
  nowMin,
  nextKey,
  sleep,
  wake,
  free,
  size,
}: {
  items: DayItem[];
  /** Minutes since local midnight (the dial updates per minute). */
  nowMin: number;
  nextKey: string | null;
  sleep: string;
  wake: string;
  /** "45 min vrij" (the Wat nu? context), shown in the centre. */
  free: string | null;
  size: DialSize;
}) {
  const model = useMemo(() => dialModel(items, { sleep, wake, nextKey }), [items, sleep, wake, nextKey]);
  const g = useMemo(() => dialGeometry(model, nowMin, size), [model, nowMin, size]);
  const label = dialLabel(model, nowMin, free);
  const phone = size === "phone";
  return (
    <div className="dayclock" data-size={size}>
      <svg viewBox={`0 0 ${g.box} ${g.box}`} role="img" aria-label={label} focusable="false">
        {g.orbitR ? <circle className="dc-orbit" cx={g.c} cy={g.c} r={g.orbitR} /> : null}
        <path className="dc-track" d={g.track} strokeWidth={g.stroke} />
        {g.elapsed ? <path className="dc-elapsed" d={g.elapsed} strokeWidth={g.stroke} /> : null}
        {g.arcs.map((a) =>
          a.d ? (
            <path key={a.key} d={a.d} fill="none" stroke={a.color} strokeWidth={g.stroke} strokeLinecap="round" />
          ) : (
            <circle key={a.key} cx={a.x} cy={a.y} r={g.stroke / 2} fill={a.color} />
          ),
        )}
        {g.labels.map((l) => (
          <text key={l.l} className="dc-hour" x={l.x} y={l.y} textAnchor="middle" dominantBaseline="central">
            {l.l}
          </text>
        ))}
        {g.dots.map((d) => (
          <g key={d.key} className={d.tone === "accent2" ? "dc-dot dc-dot-a2" : "dc-dot"} data-done={d.done || undefined}>
            {d.ring ? <circle className="dc-dot-ring" cx={d.x} cy={d.y} r={d.ring} /> : null}
            <circle className="dc-dot-fill" cx={d.x} cy={d.y} r={d.r} />
          </g>
        ))}
        <g className="dc-sat">
          <circle className="dc-sat-ring" cx={g.sat.x} cy={g.sat.y} r={g.sat.ring} />
          <circle className="dc-sat-disc" cx={g.sat.x} cy={g.sat.y} r={g.sat.r} />
          <circle className="dc-sat-core" cx={g.sat.x} cy={g.sat.y} r={g.sat.core} />
        </g>
      </svg>
      {/* Centre (decorative copy of the label's last sentence; the svg carries the name). */}
      <div className="dayclock-centre" aria-hidden="true">
        {phone ? <span className="dc-now">Nu</span> : null}
        <span className="dc-time tnum">{fromMin(nowMin)}</span>
        {free ? (
          <span className="dc-free">
            <Planet color="var(--accent2)" size={phone ? 8 : 6} />
            {free}
          </span>
        ) : null}
      </div>
    </div>
  );
}
