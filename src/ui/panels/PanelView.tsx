"use client";
import { LIST_IDS } from "@/domain/seed";
import type { TabId } from "@/domain/types";
import type { Route } from "@/ui/shell/router";
import { Doelen } from "./Doelen";
import { Focus } from "./Focus";
import { Meer } from "./Meer";
import { Notities } from "./Notities";
import { Planning } from "./Planning";
import { Taken } from "./Taken";
import { Vandaag } from "./Vandaag";
import { Week } from "./Week";

export function PanelView({ tab, route, companion }: { tab: TabId; route: Route | null; companion?: boolean }) {
  switch (tab) {
    case "vandaag":
      return <Vandaag companion={companion} />;
    case "week":
      return <Week compact={companion} />;
    case "planning":
      return <Planning companion={companion} />;
    case "taken":
      return <Taken companion={companion} list={route?.sub[0] ?? null} />;
    case "lijsten":
      return <Taken companion={companion} list={LIST_IDS.boodschappen} />;
    case "focus":
      return <Focus />;
    case "notities":
      return <Notities companion={companion} />;
    case "doelen":
      return <Doelen companion={companion} />;
    case "instellingen":
    case "meer":
    default:
      return <Meer section={route?.sub[0] ?? null} query={route?.query ?? null} />;
  }
}
