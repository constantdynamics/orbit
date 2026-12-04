// Generates the duotone icon set from @phosphor-icons/core (MIT):
//   public/icons.svg                 — <symbol> sprite for the web UI
//   src/ui/icons/names.ts            — IconName union + picker groups
//   android/app/src/main/res/drawable/ic_ph_*.xml (when android/ exists)
// Layer "a" (the 20% duotone fill) uses var(--ic2), layer "b" var(--ic1),
// so every icon is recoloured by the active palette.
// Usage: node scripts/gen-icons.mjs
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SRC = path.join(ROOT, "node_modules/@phosphor-icons/core/assets/duotone");

// Picker groups (user-selectable for lists, categories and moments).
export const GROUPS = {
  Algemeen: ["star", "sparkle", "flag", "target", "heart", "lightning", "bell-simple", "tag", "planet", "rocket-launch", "compass", "trophy"],
  Werk: ["briefcase", "laptop", "desktop", "presentation", "chart-line-up", "envelope-simple", "phone-call", "video-camera", "chat-circle", "code", "pen-nib", "graduation-cap", "books", "student"],
  Thuis: ["house", "broom", "washing-machine", "couch", "bed", "bathtub", "plant", "dog", "cat", "baby", "wrench", "hammer", "key", "t-shirt"],
  Eten: ["shopping-cart", "basket", "storefront", "fork-knife", "cooking-pot", "bowl-food", "coffee", "carrot", "pizza", "cookie", "wine", "cake"],
  Sport: ["barbell", "person-simple-run", "bicycle", "swimming-pool", "soccer-ball", "tennis-ball", "basketball", "person-simple-walk", "person-simple-tai-chi", "flower-lotus", "mountains", "sneaker-move"],
  Zorg: ["tooth", "first-aid", "pill", "stethoscope", "heartbeat", "brain", "drop", "moon", "sun", "smiley"],
  Vrije_tijd: ["music-notes", "headphones", "game-controller", "paint-brush", "camera", "film-slate", "television", "book-open", "tent", "campfire", "users-three", "gift"],
  Onderweg: ["car", "train", "bus", "airplane", "suitcase", "map-pin", "globe", "gas-pump", "backpack", "umbrella"],
  Geld: ["money", "wallet", "credit-card", "bank", "piggy-bank", "receipt"],
};

// Interface icons (always available).
const UI = [
  "calendar-blank", "calendar-dots", "calendar-check", "calendar-plus", "calendar-x", "calendar-star", "list-checks", "list-bullets", "list-plus",
  "check-square", "check-circle", "check", "checks", "circle", "clipboard-text", "path", "flag-banner", "dots-three-circle", "dots-three",
  "dots-three-vertical", "gear-six", "sliders-horizontal", "timer", "hourglass-medium", "play", "pause", "stop", "play-circle", "pause-circle",
  "plus", "plus-circle", "minus", "x", "x-circle", "clock", "clock-countdown", "bell", "bell-ringing", "bell-slash", "bell-simple-ringing",
  "bell-z", "alarm", "moon-stars", "sun-horizon", "cloud-sun", "battery-medium", "battery-full", "tray", "infinity", "microphone",
  "microphone-slash", "magnifying-glass", "qr-code", "scan", "devices", "device-mobile", "arrows-clockwise", "palette", "swatches",
  "circle-half", "squares-four", "sidebar-simple", "dots-six-vertical", "caret-left", "caret-right", "caret-down", "caret-up", "arrow-right",
  "arrow-left", "arrow-counter-clockwise", "pencil-simple", "trash", "trash-simple", "archive", "notification", "lightbulb", "eye",
  "eye-slash", "cloud", "cloud-check", "cloud-slash", "wifi-slash", "warning", "warning-circle", "info", "question", "copy", "link",
  "share-network", "download-simple", "upload-simple", "export", "arrow-square-out", "sign-out", "repeat", "skip-forward", "hand-swipe-right", "confetti",
  "text-aa", "vibrate", "keyboard", "funnel", "sort-ascending", "note", "hash", "arrows-out-simple", "arrows-in-simple", "kanban",
];

const names = [...new Set([...UI, ...Object.values(GROUPS).flat()])].sort();

const circle = (cx, cy, r) => `M${cx - r},${cy}a${r},${r},0,1,0,${2 * r},0a${r},${r},0,1,0,${-2 * r},0Z`;
const rect = (x, y, w, h, rx = 0) =>
  rx
    ? `M${x + rx},${y}H${x + w - rx}A${rx},${rx},0,0,1,${x + w},${y + rx}V${y + h - rx}A${rx},${rx},0,0,1,${x + w - rx},${y + h}H${x + rx}A${rx},${rx},0,0,1,${x},${y + h - rx}V${y + rx}A${rx},${rx},0,0,1,${x + rx},${y}Z`
    : `M${x},${y}H${x + w}V${y + h}H${x}Z`;

function layers(name) {
  const svg = fs.readFileSync(path.join(SRC, `${name}-duotone.svg`), "utf8");
  const out = { a: [], b: [] };
  for (const [, tag, attrs] of svg.matchAll(/<(path|circle|rect|ellipse)\b([^>]*?)\/?>/g)) {
    const get = (k) => (attrs.match(new RegExp(`\\b${k}="([^"]*)"`)) || [])[1] ?? null;
    let d;
    if (tag === "path") d = get("d");
    else if (tag === "circle") d = circle(+get("cx"), +get("cy"), +get("r"));
    else if (tag === "ellipse") {
      const rx = +get("rx"), ry = +get("ry"), cx = +get("cx"), cy = +get("cy");
      d = `M${cx - rx},${cy}a${rx},${ry},0,1,0,${2 * rx},0a${rx},${ry},0,1,0,${-2 * rx},0Z`;
    } else d = rect(+get("x") || 0, +get("y") || 0, +get("width"), +get("height"), +(get("rx") || 0));
    (get("opacity") ? out.a : out.b).push(d);
  }
  return { a: out.a.join(" "), b: out.b.join(" ") };
}

const missing = names.filter((n) => !fs.existsSync(path.join(SRC, `${n}-duotone.svg`)));
if (missing.length) throw new Error(`Missing icons: ${missing.join(", ")}`);

const data = Object.fromEntries(names.map((n) => [n, layers(n)]));

// Sprite
const symbols = names
  .map((n) => {
    const { a, b } = data[n];
    return `<symbol id="${n}" viewBox="0 0 256 256">${a ? `<path d="${a}" style="fill:var(--ic2,currentColor);opacity:var(--ic2o,.28)"/>` : ""}<path d="${b}" style="fill:var(--ic1,currentColor)"/></symbol>`;
  })
  .join("");
fs.writeFileSync(path.join(ROOT, "public/icons.svg"), `<svg xmlns="http://www.w3.org/2000/svg">${symbols}</svg>`);

// Names module
const ts = `// Generated by scripts/gen-icons.mjs — do not edit.
export const ICON_NAMES = ${JSON.stringify(names)} as const;
export type IconId = (typeof ICON_NAMES)[number];
export const ICON_GROUPS: Record<string, readonly IconId[]> = ${JSON.stringify(
  Object.fromEntries(Object.entries(GROUPS).map(([k, v]) => [k.replace("_", " "), v])),
  null,
  2,
)};
`;
fs.writeFileSync(path.join(ROOT, "src/ui/icons/names.ts"), ts);

// Android vector drawables (white; tinted at runtime). Layer a keeps 30% alpha.
const res = path.join(ROOT, "android/app/src/main/res/drawable");
if (fs.existsSync(path.dirname(res))) {
  fs.mkdirSync(res, { recursive: true });
  for (const f of fs.readdirSync(res)) if (f.startsWith("ic_ph_")) fs.unlinkSync(path.join(res, f));
  for (const n of names) {
    const { a, b } = data[n];
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<!-- Phosphor Icons (MIT) — generated by scripts/gen-icons.mjs -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="256" android:viewportHeight="256">
${a ? `  <path android:fillColor="#FFFFFFFF" android:fillAlpha="0.3" android:pathData="${a}"/>\n` : ""}  <path android:fillColor="#FFFFFFFF" android:pathData="${b}"/>
</vector>
`;
    fs.writeFileSync(path.join(res, `ic_ph_${n.replace(/-/g, "_")}.xml`), xml);
  }
}
console.log(`icons: ${names.length}, sprite: ${fs.statSync(path.join(ROOT, "public/icons.svg")).size} bytes`);
