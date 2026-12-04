import type { CapacitorConfig } from "@capacitor/cli";

// Android shell for Orbit v2. The web app is the Next.js static export in
// `out/` (built with `npm run build:native`); `npx cap sync android` copies it
// into android/app/src/main/assets/public. The native side (plugin
// "OrbitNative", widgets, notifications) lives in android/app/src/main/java.
const config: CapacitorConfig = {
  appId: "io.github.constantdynamics.orbit",
  appName: "Orbit",
  webDir: "out",
  backgroundColor: "#0B1020",
  android: {
    backgroundColor: "#0B1020",
  },
  plugins: {
    // Capacitor 9 core plugin: edge-to-edge with --safe-area-inset-* CSS vars,
    // light status/navigation bar icons on the dark UI.
    SystemBars: {
      insetsHandling: "css",
      style: "DARK",
    },
  },
};

export default config;
