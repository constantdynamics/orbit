"use client";
import { useId, type CSSProperties, type ReactNode } from "react";
import { cx } from "@/ui/kit";

/**
 * A screen. On wide layouts several panels sit side by side; companions use h2 and
 * (from 900px) become surface cards unless `className` adds "panel-ground".
 * Exactly one `.panel` per phone screen: never reuse the class for inner wrappers.
 */
export function Panel({
  title,
  sub,
  eyebrow,
  actions,
  companion,
  children,
  className,
  label,
  stackGap,
}: {
  title: ReactNode;
  /** Accessible name for the landmark when the visible title is not unique (e.g. "Taken: Vandaag"). */
  label?: string;
  /** Line below the title (p.panel-sub). */
  sub?: ReactNode;
  /** Line above the title (p.panel-sub.panel-eyebrow), e.g. the date on Vandaag. */
  eyebrow?: ReactNode;
  actions?: ReactNode;
  companion?: boolean;
  children: ReactNode;
  className?: string;
  /** Gap between the header and the top-level blocks (CSS length; default 1.25rem = 20px). */
  stackGap?: string;
}) {
  const id = useId();
  const H = companion ? "h2" : "h1";
  return (
    <section
      className={cx("panel", companion && "is-companion", className)}
      aria-labelledby={label ? undefined : id}
      aria-label={label}
      style={stackGap ? ({ ["--stack-gap" as string]: stackGap } as CSSProperties) : undefined}
    >
      <header className="panel-head">
        <div className="flex-1 min-w-0">
          {eyebrow ? <p className="panel-sub panel-eyebrow">{eyebrow}</p> : null}
          <H id={id} className="panel-title">
            {title}
          </H>
          {sub ? <p className="panel-sub">{sub}</p> : null}
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </header>
      <div className="stack">{children}</div>
    </section>
  );
}
