import { useId } from "react";

/**
 * The Orbit brand mark (SPEC-PLANETARIUM §7.4, laptop sidebar variant): a planet in the
 * palette accent with a tilted orbit ring in accent 2 on a dark navy tile. Static, no glow.
 */
export function OrbitMark({ size = 36, className }: { size?: number; className?: string }) {
  const clip = useId();
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={className} aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clip}>
          <rect width="40" height="40" rx="12" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="40" height="40" rx="12" fill="#0B1230" />
        <circle cx="31.5" cy="9" r="1.2" fill="#F1EFFF" />
        <circle cx="20" cy="21" r="8" style={{ fill: "var(--accent)" }} />
        <ellipse cx="20" cy="21" rx="14" ry="4.4" fill="none" strokeWidth="1.8" strokeDasharray="27 6 200" transform="rotate(-18 20 21)" style={{ stroke: "var(--accent2)" }} />
      </g>
      <rect x="0.5" y="0.5" width="39" height="39" rx="11.5" fill="none" style={{ stroke: "var(--line)" }} />
    </svg>
  );
}
