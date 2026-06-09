"use client";

import { useSyncStatus } from "@/store/hooks";

const LABELS: Record<string, string> = {
  local: "Lokaal",
  syncing: "Synct…",
  synced: "Gesynct",
  offline: "Offline",
};

export default function Header() {
  const status = useSyncStatus();
  return (
    <header className="header">
      <div className="brand">
        <span className="brandDot" />
        Orbit
      </div>
      <span className={`syncPill ${status}`}>
        <span className="led" />
        {LABELS[status] ?? "Lokaal"}
      </span>
    </header>
  );
}
