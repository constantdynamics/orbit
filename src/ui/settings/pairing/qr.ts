// QR markup for the pairing link (SPEC-PLANETARIUM §5.15): #0A0C14 modules on #F1EFFF, whole-pixel modules so the
// code stays crisp at any device scale, fitted inside a 168 px tile with a quiet zone of at least 14 px.
import { encode, renderSVG } from "uqr";

export const QR_TILE = 168;
const QUIET = 14;

export function qrMarkup(text: string): { svg: string; px: number } {
  const size = encode(text, { ecc: "M", border: 0 }).size;
  const module = Math.max(2, Math.floor((QR_TILE - 2 * QUIET) / size));
  const px = size * module;
  const svg = renderSVG(text, { ecc: "M", border: 0, pixelSize: module, whiteColor: "#F1EFFF", blackColor: "#0A0C14" }).replace(
    "<svg ",
    `<svg width="${px}" height="${px}" shape-rendering="crispEdges" aria-hidden="true" focusable="false" `,
  );
  return { svg, px };
}
