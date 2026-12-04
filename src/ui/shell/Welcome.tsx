"use client";
import { useState } from "react";
import type { Collections } from "@/domain/types";
import { refreshWebReminders, webNotifySupported } from "@/lib/webReminders";
import { isNative, native } from "@/native/bridge";
import { actions } from "@/store/actions";
import { useApp } from "@/store/hooks";
import { store } from "@/store/instance";
import { Button, Icon, Sheet } from "@/ui/kit";
import { navigate } from "./router";

const isFresh = (db: Collections) => !Object.values(db.tasks).some((t) => !t.deletedAt) && !Object.values(db.moments).some((m) => !m.deletedAt);

function finish() {
  actions.updateSettings({ onboarded: true });
}

async function askNotifications(): Promise<boolean> {
  if (isNative()) return (await native.requestNotifications()).notifications === "granted";
  if (!webNotifySupported()) return false;
  return (await Notification.requestPermission()) === "granted";
}

/** First run on a fresh device: pair with an Orbit you already use, or start fresh. */
export function Welcome() {
  const show = useApp((s) => !s.migration && s.sync.phase === "off" && !s.db.meta.settings.onboarded && isFresh(s.db));
  const [step, setStep] = useState<"start" | "notify">("start");
  if (!show) return null;

  const enableNotifications = async () => {
    const ok = await askNotifications();
    if (ok) {
      const n = store.getState().db.meta.settings.notify;
      actions.updateSettings({ notify: { ...n, enabled: true }, onboarded: true });
      refreshWebReminders();
    } else finish();
  };

  return (
    <Sheet open onClose={finish} title={step === "start" ? "Welkom bij Orbit" : "Herinneringen aan?"}>
      {step === "start" ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-text2">Je dag, je vaste week, je voorbereiding en je taken op één plek.</p>
          <button
            type="button"
            className="row rounded-2xl bg-surface2 px-4 text-left"
            onClick={() => {
              finish();
              navigate("/meer/sync");
            }}
          >
            <Icon name="devices" size={26} className="text-accent" />
            <span className="flex-1 min-w-0 py-3">
              <span className="block font-semibold">Ik gebruik Orbit al</span>
              <span className="block text-sm text-text2">Koppel dit apparaat met de QR-code van je andere apparaat. Al je gegevens komen mee.</span>
            </span>
            <Icon name="caret-right" size={18} className="text-text3" />
          </button>
          <button type="button" className="row rounded-2xl bg-surface2 px-4 text-left" onClick={() => setStep("notify")}>
            <Icon name="sparkle" size={26} className="text-accent" />
            <span className="flex-1 min-w-0 py-3">
              <span className="block font-semibold">Nieuw beginnen</span>
              <span className="block text-sm text-text2">Begin met een lege agenda. Koppelen kan later altijd nog, onder Meer.</span>
            </span>
            <Icon name="caret-right" size={18} className="text-text3" />
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="m-0 text-text2">
            Orbit geeft een seintje voor je voorbereiding, als een activiteit begint en als je focus-timer klaar is
            {isNative() ? ". De timer telt live af op je vergrendelscherm." : "."}
          </p>
          <div className="flex flex-col gap-2">
            <Button variant="primary" block icon="bell-ringing" onClick={() => void enableNotifications()}>
              Meldingen toestaan
            </Button>
            <Button variant="ghost" block onClick={finish}>
              Later
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
