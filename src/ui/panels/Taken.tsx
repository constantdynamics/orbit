"use client";
import { Panel } from "@/ui/shell/Panel";

export function Taken(_props: { companion?: boolean; list: string | null }) {
  return (
    <Panel title="Taken">
      <p className="text-text2">Wordt gebouwd.</p>
    </Panel>
  );
}
