"use client";
import type { ReactNode } from "react";
import { Icon } from "@/ui/kit";

/** One status line of a pairing sheet: an 18 px line icon and a sentence (errors are alerts). */
export function Line({ icon, tone = "text2", children, alert }: { icon: string; tone?: "text2" | "accent" | "danger"; children: ReactNode; alert?: boolean }) {
  const color = tone === "danger" ? "text-danger" : tone === "accent" ? "text-accent" : "text-text2";
  return (
    <p className="m-0 flex items-start gap-2 text-sm leading-normal" role={alert ? "alert" : "status"}>
      <Icon name={icon} size={18} className={`${color} shrink-0 mt-0.5`} />
      <span className={tone === "danger" ? "text-danger" : "text-text"}>{children}</span>
    </p>
  );
}
