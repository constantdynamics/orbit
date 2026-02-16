import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Orbit - Persoonlijke Assistent",
  description:
    "Je persoonlijke assistent die je helpt taken te organiseren en betere gewoontes op te bouwen.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="nl" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
