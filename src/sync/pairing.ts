// Pairing payloads. The QR holds a normal web link, so scanning it with the
// phone camera opens Orbit's pairing screen (#/koppel); the app's own scanner
// reads the same link. The secret travels in the #fragment, which browsers
// never send to a server.
import { renderSVG } from "uqr";

export const PUBLIC_URL = (process.env.NEXT_PUBLIC_PUBLIC_URL || "https://constantdynamics.github.io/orbit").replace(/\/$/, "");

export function pairLink(space: string, secret: string): string {
  return `${PUBLIC_URL}/#/koppel?s=${encodeURIComponent(space)}&k=${encodeURIComponent(secret)}`;
}

export function parsePairPayload(text: string): { space: string; secret: string } | null {
  const raw = text.trim();
  // Accept the full link (".../#/koppel?s=…&k=…" or the older ".../koppel/#s=…") or just "s=…&k=…".
  const cut = Math.max(raw.lastIndexOf("#"), raw.lastIndexOf("?"));
  const params = new URLSearchParams(cut >= 0 ? raw.slice(cut + 1) : raw);
  const space = params.get("s");
  const secret = params.get("k");
  if (space && secret && /^[0-9a-f-]{36}$/i.test(space) && secret.length >= 24) return { space, secret };
  return null;
}

/** QR code as an SVG string (dark modules in `color` on a transparent background). */
export function qrSvg(text: string, color = "#0A0C14", background = "#FFFFFF"): string {
  return renderSVG(text, { ecc: "M", border: 2, pixelSize: 8, whiteColor: background, blackColor: color });
}

/** "XXXX-XXXX" display form of an 8-character code. */
export const formatCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);
