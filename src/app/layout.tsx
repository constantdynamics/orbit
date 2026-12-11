import type { Metadata, Viewport } from "next";
import { THEME_BOOT_SCRIPT } from "@/ui/shell/theme";
// Self-hosted variable fonts (OFL-1.1): Next copies the woff2 files to _next/static/media
// and applies basePath/assetPrefix, so they load on Pages (/orbit), natively and offline.
import "@fontsource-variable/outfit";
import "@fontsource-variable/inter";
import "./globals.css";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const isWeb = process.env.NEXT_PUBLIC_TARGET !== "native";

export const metadata: Metadata = {
  title: "Orbit",
  description: "Je persoonlijke assistent: vandaag, je week, voorbereiding en taken.",
  applicationName: "Orbit",
};

export const viewport: Viewport = {
  themeColor: "#0E0B24",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        {isWeb ? <link rel="manifest" href={`${basePath}/manifest.json`} /> : null}
        <link rel="icon" href={`${basePath}/icon.svg`} type="image/svg+xml" />
        <link rel="apple-touch-icon" href={`${basePath}/icon-180.png`} />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
      </head>
      <body>
        {children}
        {isWeb ? (
          <script
            dangerouslySetInnerHTML={{
              __html: `if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('${basePath}/sw.js').catch(function(){})})}`,
            }}
          />
        ) : null}
      </body>
    </html>
  );
}
