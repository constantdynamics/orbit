// App version, stamped at build time from package.json + git (see next.config.ts).
// Used to show a verifiable build marker in the UI so a live deploy is visible.
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "0.0.0";
export const BUILD_SHA = process.env.NEXT_PUBLIC_BUILD_SHA || "dev";
export const BUILD_DATE = process.env.NEXT_PUBLIC_BUILD_DATE || "";

// e.g. "v1.1.0 · a4dcda4 · 2026-06-12"
export const VERSION_LABEL = [
  `v${APP_VERSION}`,
  BUILD_SHA && BUILD_SHA !== "dev" ? BUILD_SHA : null,
  BUILD_DATE || null,
]
  .filter(Boolean)
  .join(" · ");
