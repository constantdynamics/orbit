"use client";
import { useEffect } from "react";
import { startWebReminders } from "@/lib/webReminders";
import { isNative } from "@/native/bridge";
import { boot } from "@/store/boot";
import { useHydrated, useSettings, useTimer } from "@/store/hooks";
import { PanelView } from "@/ui/panels/PanelView";
import { WeekClose } from "@/ui/goals/WeekClose";
import { WeekImportSheet } from "@/ui/settings/WeekImportSheet";
import { popBack } from "./back";
import { BottomNav } from "./BottomNav";
import { MigrationNotice } from "./MigrationNotice";
import { navigate, setHomeTab, syncRouteFromLocation, getRoute, useRoute } from "./router";
import { Sidebar } from "./Sidebar";
import { companions, visibleTabs } from "./tabs";
import { applyTheme } from "./theme";
import { TimerDock } from "./TimerDock";
import { Toasts } from "./Toasts";
import { useColumns } from "./useColumns";
import { useWeekLink } from "./weekLink";
import { Welcome } from "./Welcome";

function BootScreen() {
  return (
    <div className="panel" aria-busy="true" aria-label="Orbit laadt">
      <div className="skeleton" style={{ height: 40, width: "55%", marginBottom: 24 }} />
      <div className="skeleton" style={{ height: 180, marginBottom: 16 }} />
      <div className="skeleton" style={{ height: 96, marginBottom: 12 }} />
      <div className="skeleton" style={{ height: 96 }} />
    </div>
  );
}

export function App() {
  const hydrated = useHydrated();
  const settings = useSettings();
  const timer = useTimer();
  const route = useRoute();
  const columns = useColumns();
  const weekLink = useWeekLink();
  const tabs = visibleTabs(settings.tabs);
  const home = tabs[0].id;

  useEffect(() => {
    void boot();
  }, []);

  useEffect(() => {
    setHomeTab(home);
  }, [home]);

  // Theme from settings (the inline boot script already painted the last one).
  useEffect(() => {
    if (hydrated) applyTheme(settings.theme);
  }, [hydrated, settings.theme]);

  // Resolve the initial route once settings (and so the home tab) are known.
  useEffect(() => {
    if (!hydrated) return;
    syncRouteFromLocation();
    startWebReminders();
  }, [hydrated]);

  // Phones scroll the document; start each screen at the top.
  useEffect(() => {
    if (columns === 1) window.scrollTo(0, 0);
  }, [route.tab, columns]);

  // Routes requested from outside the WebView (widgets, notifications).
  useEffect(() => {
    const onNav = (e: Event) => {
      const to = (e as CustomEvent<string>).detail;
      if (typeof to === "string" && to) navigate(to);
    };
    // A tapped web notification asks an already open window to navigate.
    const onSwMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; route?: string } | null;
      if (d?.type === "orbit:navigate" && d.route) navigate(d.route);
    };
    window.addEventListener("orbit:navigate", onNav);
    navigator.serviceWorker?.addEventListener("message", onSwMessage);
    return () => {
      window.removeEventListener("orbit:navigate", onNav);
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
    };
  }, []);

  // Android back button: close an open sheet, else go to the home tab, else leave.
  useEffect(() => {
    if (!isNative()) return;
    let remove: (() => void) | null = null;
    let cancelled = false;
    void import("@capacitor/app").then(({ App: CapApp }) => {
      if (cancelled) return;
      void CapApp.addListener("backButton", () => {
        if (popBack()) return;
        const r = getRoute();
        if (r.sub.length) navigate(`/${r.tab}`, { replace: true });
        else if (r.tab !== home) navigate(`/${home}`, { replace: true });
        else void CapApp.minimizeApp();
      }).then((h) => {
        if (cancelled) void h.remove();
        else remove = () => void h.remove();
      });
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [home]);

  // Escape closes sheets on desktop too (Sheet handles its own; this catches overlays without focus).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) popBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!hydrated) return <BootScreen />;

  const side = companions(route.tab, settings.sidePanel, columns);
  // Vandaag (main or companion) and Focus show the running timer themselves: no second timer.
  const showDock = !!timer && route.tab !== "focus" && route.tab !== "vandaag" && !side.includes("vandaag");
  return (
    <div className="app" data-columns={columns} data-dock={showDock ? "true" : undefined}>
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>
        Naar de inhoud
      </a>
      {columns > 1 ? <Sidebar tabs={tabs} active={route.tab} /> : null}
      <main className="app-main" id="main" tabIndex={-1}>
        <PanelView key={route.tab} tab={route.tab} route={route} />
        {side.map((t) => (
          <PanelView key={`side-${t}`} tab={t} route={null} companion />
        ))}
      </main>
      {columns === 1 ? <BottomNav tabs={tabs} active={route.tab} /> : null}
      {showDock ? <TimerDock /> : null}
      <Toasts raised={showDock} />
      <MigrationNotice />
      <WeekClose />
      {/* A week link (#/week?d=…) goes first; Welcome follows once that sheet is closed. */}
      {weekLink === null ? <Welcome /> : <WeekImportSheet />}
    </div>
  );
}
