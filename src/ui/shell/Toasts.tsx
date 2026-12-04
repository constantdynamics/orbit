"use client";
import { useEffect } from "react";
import { store } from "@/store/instance";
import { useApp } from "@/store/hooks";
import { Icon } from "@/ui/kit";

/** Undo snackbar + transient messages (one at a time, newest wins). */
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
  const bottom = raised ? "calc(var(--nav-h) + var(--safe-bottom) + 6.5rem)" : "calc(var(--nav-h) + var(--safe-bottom) + 0.75rem)";
  return (
    <div aria-live="polite" className="fixed z-50 left-3 right-3 flex justify-center pointer-events-none md:left-auto md:right-5" style={{ bottom }}>
      {showUndo ? (
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-surface2 border border-line pl-4 pr-1.5 py-1.5 shadow-lg max-w-md w-full">
          <span className="flex-1 text-sm">{undo.label}</span>
          <button type="button" className="btn btn-ghost btn-sm text-accent" onClick={() => store.undo()}>
            Ongedaan maken
          </button>
        </div>
      ) : toast ? (
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-2xl bg-surface2 border border-line px-4 py-3 shadow-lg max-w-md w-full text-sm" role={toast.tone === "error" ? "alert" : undefined}>
          <Icon name={toast.tone === "error" ? "warning-circle" : toast.tone === "success" ? "check-circle" : "info"} size={18} className={toast.tone === "error" ? "text-danger" : "text-accent"} />
          <span className="flex-1">{toast.text}</span>
        </div>
      ) : null}
    </div>
  );
}
