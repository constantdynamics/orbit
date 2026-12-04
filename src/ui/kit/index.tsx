"use client";
// Orbit UI primitives. Styling lives in kit.css so a design direction can be
// applied in one place; these components only add semantics and a11y.
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pushBack } from "@/ui/shell/back";
import { cx } from "./cx";
import { Icon } from "./Icon";

export { Icon } from "./Icon";
export { cx } from "./cx";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function Button({
  variant = "secondary",
  size,
  icon,
  block,
  className,
  children,
  ...rest
}: BtnProps & { variant?: "primary" | "secondary" | "tonal" | "ghost" | "danger"; size?: "sm"; icon?: string; block?: boolean }) {
  return (
    <button type="button" className={cx("btn", `btn-${variant}`, size === "sm" && "btn-sm", block && "btn-block", className)} {...rest}>
      {icon ? <Icon name={icon} size={size === "sm" ? 16 : 18} /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon, label, tonal, size = 20, className, ...rest }: BtnProps & { icon: string; label: string; tonal?: boolean; size?: number }) {
  return (
    <button type="button" aria-label={label} title={label} className={cx("icon-btn", tonal && "icon-btn-tonal", className)} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
}

/** Filter/toggle chip (button). `active` sets aria-pressed. */
export function Chip({ icon, active, count, className, children, ...rest }: BtnProps & { icon?: string | null; active?: boolean; count?: number }) {
  return (
    <button type="button" aria-pressed={active === undefined ? undefined : active} className={cx("chip", className)} {...rest}>
      {icon ? <Icon name={icon} size={16} /> : null}
      {children}
      {count !== undefined ? <span className="count">{count}</span> : null}
    </button>
  );
}

/** Static, non-interactive chip. */
export function Tag({ icon, className, children, ...rest }: HTMLAttributes<HTMLSpanElement> & { icon?: string | null }) {
  return (
    <span className={cx("chip", className)} {...rest}>
      {icon ? <Icon name={icon} size={16} /> : null}
      {children}
    </span>
  );
}

export function Card({ className, children, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <section className={cx("card", className)} {...rest}>
      {children}
    </section>
  );
}

export function SectionHeader({ icon, title, action, id, className }: { icon?: string; title: string; action?: ReactNode; id?: string; className?: string }) {
  return (
    <div className={cx("flex items-center gap-2 min-h-9 mb-2", className)}>
      <h2 id={id} className="label">
        {icon ? <Icon name={icon} size={16} /> : null}
        {title}
      </h2>
      {action ? <div className="ml-auto flex items-center gap-1">{action}</div> : null}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="switch" data-on={checked} onClick={() => onChange(!checked)} />;
}

/** A full-width settings row that is itself the switch (its text is the accessible name). */
export function SwitchRow({
  icon,
  title,
  desc,
  checked,
  onChange,
  disabled,
}: {
  icon?: string;
  title: string;
  desc?: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} className="row" onClick={() => onChange(!checked)}>
      {icon ? <Icon name={icon} size={20} className="text-text2" /> : null}
      <span className="flex-1 min-w-0">
        <span className="block font-medium">{title}</span>
        {desc ? <span className="block text-sm text-text2">{desc}</span> : null}
      </span>
      <span className="switch" data-on={checked} aria-hidden="true" />
    </button>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("seg", className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Round completion check with a 44px touch target. */
export function Check({ checked, onToggle, label }: { checked: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} className="check-hit" onClick={onToggle}>
      <span className="check" data-on={checked}>
        {checked ? <Icon name="check" size={14} color="currentColor" fill={0} /> : null}
      </span>
    </button>
  );
}

export function ProgressBar({ value, label, className }: { value: number; label?: string; className?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className={cx("progress", className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("field", className)}>
      <span>{label}</span>
      {children}
      {hint ? <small className="text-text3 text-xs">{hint}</small> : null}
    </label>
  );
}

export function Empty({ icon, title, text, action }: { icon: string; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center gap-2 py-10 px-4">
      <span className="grid place-items-center w-14 h-14 rounded-full bg-surface2 text-accent">
        <Icon name={icon} size={28} />
      </span>
      <p className="m-0 font-semibold">{title}</p>
      {text ? <p className="m-0 text-sm text-text2 max-w-72">{text}</p> : null}
      {action}
    </div>
  );
}

// ---- Sheet / dialog -----------------------------------------------------------

let openSheets = 0;

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const close = () => closeRef.current();
    const pop = pushBack(close);
    openSheets++;
    document.documentElement.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Tab" && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>("button, [href], input, textarea, select, [tabindex]:not([tabindex='-1'])")].filter((el) => !el.hasAttribute("disabled"));
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const raf = requestAnimationFrame(() => {
      const el = ref.current?.querySelector<HTMLElement>("[data-autofocus], input:not([type=hidden]), textarea, select") ?? ref.current;
      el?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(raf);
      pop();
      document.removeEventListener("keydown", onKey);
      openSheets = Math.max(0, openSheets - 1);
      if (!openSheets) document.documentElement.style.overflow = "";
      prev?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <>
      <div className="sheet-backdrop" onClick={() => closeRef.current()} />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="sheet" style={wide ? { width: "min(720px, 94vw)" } : undefined}>
        <div className="sheet-grip" />
        <div className="flex items-center gap-2 mb-3">
          <h2 id={titleId} className="display text-lg font-semibold m-0 flex-1">
            {title}
          </h2>
          <IconButton icon="x" label="Sluiten" onClick={() => closeRef.current()} />
        </div>
        {children}
        {footer ? <div className="flex flex-wrap gap-2 mt-5">{footer}</div> : null}
      </div>
    </>,
    document.body,
  );
}
