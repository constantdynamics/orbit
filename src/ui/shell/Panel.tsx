"use client";
import { useId, type ReactNode } from "react";
import { cx } from "@/ui/kit";

/** A screen. On wide layouts several panels sit side by side; companions use h2. */
export function Panel({
  title,
  sub,
  actions,
  companion,
  children,
  className,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  companion?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const H = companion ? "h2" : "h1";
  return (
    <section className={cx("panel", companion && "is-companion", className)} aria-labelledby={id}>
      <header className="panel-head">
        <div className="flex-1 min-w-0">
          <H id={id} className="panel-title">
            {title}
          </H>
          {sub ? <p className="panel-sub">{sub}</p> : null}
        </div>
        {actions ? <div className="flex items-center gap-1">{actions}</div> : null}
      </header>
      <div className="stack">{children}</div>
    </section>
  );
}
