import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Build target: "web" (GitHub Pages, service worker) or "native" (Capacitor APK:
// served from https://localhost/, no basePath, no service worker).
const target = process.env.ORBIT_TARGET === "native" ? "native" : "web";

// basePath for GitHub Pages project sites (e.g. /orbit). Empty in dev and native.
const basePath = target === "native" ? "" : process.env.PAGES_BASE_PATH || "";

// Build stamp: semver from package.json + short git SHA + build date.
// Shown in the app (Settings) so a live deploy is verifiable at a glance.
const version = JSON.parse(readFileSync("./package.json", "utf8")).version as string;

function gitSha(): string {
  // GitHub Actions exposes the commit SHA; fall back to local git, then "dev".
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD").toString().trim();
  } catch {
    return "dev";
  }
}

const nextConfig: NextConfig = {
  output: "export", // fully static site for GitHub Pages
  basePath: basePath || undefined,
  assetPrefix: basePath || undefined,
  trailingSlash: true,
  images: { unoptimized: true },
  eslint: { ignoreDuringBuilds: true },
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_TARGET: target,
    NEXT_PUBLIC_APP_VERSION: version,
    NEXT_PUBLIC_BUILD_SHA: gitSha(),
    NEXT_PUBLIC_BUILD_DATE: new Date().toISOString().slice(0, 10),
  },
};

export default nextConfig;
