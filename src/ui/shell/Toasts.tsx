"use client";
import { useEffect } from "react";
import { store } from "@/store/instance";
import { useApp } from "@/store/hooks";
import { cx, Icon } from "@/ui/kit";

/**
 * Undo snackbar + transient messages (one at a time, newest wins), as a floating pill
 * above the bottom nav (raised above the timer dock when it shows).
 * This is the page's only aria-live="polite" region: keep it that way.
 */
export function Toasts({ raised }: { raised: boolean }) {
  const undo = useApp((s) => s.undo);
  const toast = useApp((s) => s.toast);

  useEffect(() => {
    if (!undo) return;
    const id = setTimeout(() => store.dismissUndo(undo.id), 6000);
    return () => clearTimeout(id);
  }, [undo]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => store.dismissToast(toast.id), toast.tone === "error" ? 6000 : 3200);
    return () => clearTimeout(id);
  }, [toast]);

  const showUndo = undo && (!toast || undo.at >= toast.at);
  return (
    <div aria-live="polite" className="toasts" data-raised={raised ? "true" : undefined}>
      {showUndo ? (
        <div className="pill-float toast toast-undo">
          <span className="flex-1 min-w-0 truncate">{undo.label}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => store.undo()}>
            Ongedaan maken
          </button>
        </div>
      ) : toast ? (
        <div className="pill-float toast" role={toast.tone === "error" ? "alert" : undefined}>
          <span className="bubble" aria-hidden="true">
            <Icon
              name={toast.tone === "error" ? "warning-circle" : toast.tone === "success" ? "check-circle" : "info"}
              size={18}
              className={cx(toast.tone === "error" ? "text-danger" : "text-accent")}
            />
          </span>
          <span className="flex-1 min-w-0">{toast.text}</span>
        </div>
      ) : null}
    </div>
  );
}
