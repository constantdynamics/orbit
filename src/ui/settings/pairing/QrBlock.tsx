"use client";
// QR block (SPEC-PLANETARIUM §5.15): a light 168×168 tile (#F1EFFF, radius 20, regardless of the variant) with
// the QR in #0A0C14 and a quiet zone of at least 14 px; below it the code (26/600, letter-spacing .08em,
// tabular) and the expiry line (13 px, text2).
import { useMemo } from "react";
import { spelled } from "./copy";
import { QR_TILE, qrMarkup } from "./qr";

export function QrBlock({ link, code, expiry }: { link: string; code: string; expiry: string }) {
  const { svg } = useMemo(() => qrMarkup(link), [link]);
  return (
    <div className="flex flex-col items-center gap-2.5 py-2">
      <div
        role="img"
        aria-label="QR-code met de koppellink"
        className="grid place-items-center"
        style={{ width: QR_TILE, height: QR_TILE, borderRadius: 20, backgroundColor: "#F1EFFF" }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <p className="m-0 tnum" style={{ fontSize: 26, fontWeight: 600, letterSpacing: "0.08em", lineHeight: 1.2 }} aria-label={`Code: ${spelled(code)}`} data-testid="pair-code">
        {code}
      </p>
      <p className="m-0 tnum text-text2" style={{ fontSize: 13 }}>
        {expiry}
      </p>
    </div>
  );
}
