"use client";
import { useCallback, useEffect, useState } from "react";
import { refreshWebReminders, showWebNotification, webNotifySupported } from "@/lib/webReminders";
import { isNative, native, type Permissions } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useSettings } from "@/store/hooks";
import { Button, Icon, SwitchRow } from "@/ui/kit";

type WebPerm = NotificationPermission | "unsupported";
type Notify = ReturnType<typeof useSettings>["notify"];

function Callout({ icon, title, children, action }: { icon: string; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="inset callout">
      <Icon name={icon} size={22} className="text-accent shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <p className="m-0 font-semibold leading-snug">{title}</p>
        <div className="font-body text-sm leading-normal text-text2 flex flex-col gap-1">{children}</div>
        {action ? <div className="flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}

export function NotifySection() {
  const settings = useSettings();
  const n = settings.notify;
  const app = isNative();
  const [perm, setPerm] = useState<Permissions | null>(null);
  const [web, setWeb] = useState<WebPerm>("default");

  const refresh = useCallback(async () => {
    if (app) setPerm(await native.permissions());
    else setWeb(webNotifySupported() ? Notification.permission : "unsupported");
  }, [app]);

  useEffect(() => {
    void refresh();
    const onVis = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refresh]);

  const set = (patch: Partial<Notify>) => actions.updateSettings({ notify: { ...n, ...patch } });

  const allow = async () => {
    if (app) {
      const p = await native.requestNotifications();
      setPerm(p);
      if (p.notifications === "granted") set({ enabled: true });
      else if (p.notifications === "denied") void native.openSettings("notifications");
      return;
    }
    if (!webNotifySupported()) return;
    const r = await Notification.requestPermission();
    setWeb(r);
    if (r === "granted") {
      set({ enabled: true });
      refreshWebReminders();
    }
  };

  const status = app ? perm?.notifications ?? "prompt" : web === "default" ? "prompt" : web;
  const granted = status === "granted";

  return (
    <section aria-labelledby="meldingen" id="sectie-meldingen" className="card meer-card meer-list-card">
      <h2 id="meldingen" className="card-title">
        <Icon name="notification" size={22} />
        Meldingen
      </h2>

      {status === "unsupported" ? (
        <Callout icon="info" title="Deze browser kan geen meldingen tonen">
          <p className="m-0">Installeer de Android-app voor herinneringen en de live timer op je vergrendelscherm.</p>
        </Callout>
      ) : !granted ? (
        <Callout
          icon="bell-slash"
          title={status === "denied" ? "Meldingen zijn geblokkeerd" : "Meldingen staan nog uit"}
          action={
            status === "denied" ? (
              app ? (
                <Button variant="primary" icon="arrow-square-out" onClick={() => void native.openSettings("notifications")}>
                  Open instellingen
                </Button>
              ) : null
            ) : (
              <Button variant="primary" icon="bell-ringing" onClick={() => void allow()}>
                Meldingen toestaan
              </Button>
            )
          }
        >
          <p className="m-0">
            {status === "denied"
              ? app
                ? "Zet meldingen voor Orbit aan in de instellingen van je telefoon."
                : "Sta meldingen voor deze site toe via het slotje naast het adres."
              : "Dan krijg je een seintje voor je voorbereiding, als een activiteit begint en als je focus-timer klaar is."}
          </p>
        </Callout>
      ) : null}

      <div className="divide">
        <SwitchRow icon="bell-ringing" title="Herinneringen" desc="Alles in één keer aan of uit" checked={n.enabled} onChange={(v) => (v && !granted ? void allow() : set({ enabled: v }))} />
        <SwitchRow icon="clipboard-text" title="Voorbereiding" desc="Voor stappen waarbij de bel aan staat" checked={n.prep} disabled={!n.enabled} onChange={(v) => set({ prep: v })} />
        <SwitchRow icon="play" title="Begin van een activiteit" desc="Bij blokken met ‘melding bij de start’" checked={n.start} disabled={!n.enabled} onChange={(v) => set({ start: v })} />
        <SwitchRow
          icon="timer"
          title="Focus-timer"
          desc={app ? "Live aftellen in je meldingen en op het vergrendelscherm" : "Een melding als de timer klaar is"}
          checked={n.timer}
          disabled={!n.enabled}
          onChange={(v) => set({ timer: v })}
        />
        <SwitchRow
          icon="sun-horizon"
          title="Dagplan in de ochtend"
          desc={settings.morningPlan.enabled ? `Om ${settings.morningPlan.time} een voorstel voor je dag` : "Zet eerst het ochtendplan aan bij Planning"}
          checked={n.morning}
          disabled={!n.enabled}
          onChange={(v) => set({ morning: v })}
        />
      </div>

      {app && perm ? (
        <>
          {!perm.exactAlarms ? (
            <Callout icon="alarm" title="Herinneringen op de minuut" action={<Button icon="arrow-square-out" onClick={() => void native.openSettings("exactAlarms")}>Toestaan</Button>}>
              <p className="m-0">Android vraagt apart toestemming voor exacte wekkers. Zonder die toestemming kan een herinnering een paar minuten later komen.</p>
            </Callout>
          ) : null}
          {!perm.batteryUnrestricted ? (
            <Callout icon="battery-medium" title="Zet de batterij voor Orbit op ‘Onbeperkt’" action={<Button variant="primary" icon="arrow-square-out" onClick={() => void native.openSettings("battery")}>Open batterij-instellingen</Button>}>
              <p className="m-0">Samsung legt apps soms in slaap. Dan komen herinneringen te laat of helemaal niet, en stopt de timer op je vergrendelscherm.</p>
              <p className="m-0">Ga naar Instellingen → Apps → Orbit → Batterij en kies Onbeperkt.</p>
            </Callout>
          ) : (
            <div className="inset battery-row">
              <Icon name="battery-medium" size={22} className="text-accent" />
              <span className="flex-1 min-w-0 text-sm leading-snug">Batterij staat op Onbeperkt: herinneringen komen op tijd.</span>
              <Icon name="check-circle" size={22} className="text-accent" label="In orde" />
            </div>
          )}
          <div className="flex flex-col gap-2 pt-2">
            <p className="m-0 font-semibold">Widgets op je startscherm</p>
            {perm.canPinWidgets ? (
              <div className="flex flex-wrap gap-2">
                <Button icon="sun-horizon" onClick={() => void native.pinWidget("today")}>
                  Vandaag
                </Button>
                <Button icon="sparkle" onClick={() => void native.pinWidget("next")}>
                  Wat nu?
                </Button>
                <Button icon="plus-circle" onClick={() => void native.pinWidget("add")}>
                  Snel toevoegen
                </Button>
              </div>
            ) : (
              <p className="m-0 font-body text-sm leading-normal text-text2">Houd je startscherm ingedrukt, kies Widgets en zoek Orbit.</p>
            )}
          </div>
        </>
      ) : null}

      {!app && granted ? (
        <div className="flex flex-col gap-1 pt-1">
          <p className="m-0 font-body text-sm leading-normal text-text2">In de browser komen herinneringen alleen zolang Orbit open is. Met de Android-app krijg je ze altijd, ook met het live aftellen op je vergrendelscherm.</p>
          <div>
            <Button size="sm" variant="ghost" icon="bell-simple-ringing" onClick={() => void showWebNotification("Zo ziet een herinnering eruit", { body: "Orbit · meldingen staan aan", tag: "orbit-test" })}>
              Stuur een testmelding
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
