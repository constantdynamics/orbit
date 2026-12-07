# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

Orbit — a personal-assistant PWA. Next.js 15 (App Router), React 19, Tailwind v4,
**static export** to GitHub Pages. Local-first store with optional Supabase cloud
sync. The UI language is **Dutch** — keep user-facing strings in Dutch.

- `src/domain` — pure domain core: types, deterministic suggestion engine
  (`engine/`), habit math (`habits/`), planners (`planning/`), time helpers.
- `src/store` — central store via `useSyncExternalStore`, with swappable
  persistence (local cache) and cloud-sync adapters.
- `src/components` — UI panels: Nu, Taken, Gewoontes, Timer, Planning, Inzichten,
  Gamification, Instellingen (`SettingsPanel`), WeekPlanner.
- `src/lib` — theming, notifications, reminder scheduler, sync client, version stamp.

## Versioning & "staat het live?" — STANDARD WORKFLOW

The user verifies that a deploy actually landed by reading a **visible version
number** in the app. This is the agreed approach — follow it on every change:

1. **Bump `version` in `package.json` on every user-facing change**, in the same
   commit/PR. Semantic versioning:
   - **PATCH** (`1.1.x`) — bugfix, no new behaviour.
   - **MINOR** (`1.x.0`) — new feature or visible improvement.
   - **MAJOR** (`x.0.0`) — large rework or a breaking data/schema change.
2. The build stamps `version · short-git-sha · build-date`. See
   `next.config.ts` (`NEXT_PUBLIC_APP_VERSION` / `NEXT_PUBLIC_BUILD_SHA` /
   `NEXT_PUBLIC_BUILD_DATE`), surfaced through `src/lib/version.ts` and shown in
   **Instellingen**, at the bottom. The git SHA changes every commit, so even a
   build without a version bump is uniquely identifiable.
3. **When you report that something is live, state the version string**
   (e.g. `v1.1.0 · a4dcda4`). The user compares it against Instellingen → bottom.
   Matches ⇒ the new build is live. Doesn't match ⇒ the cache hasn't refreshed yet
   (reload once more while online).

## Deploy

- `.github/workflows/deploy.yml` builds the static export and publishes to GitHub
  Pages on push to `main` and `claude/orbit-assistant-app-vvwym` (**the live
  branch**). A build takes ~1 minute.
- Live URL: <https://constantdynamics.github.io/orbit/>
- Flow: develop on a feature branch → open a PR into the live branch → merge →
  Pages build runs → live.
- The service worker (`public/sw.js`) serves **HTML network-first**, so a fresh
  deploy shows up on the next reload when online; hashed JS/CSS/images stay cached
  (stale-while-revalidate). If you change the SW's caching strategy, **bump its
  `CACHE` name** (`orbit-vN`) so old caches are purged on activate.

## Verify before pushing

- `npx tsc --noEmit` — typecheck must pass.
- `npm run build` — the static export must succeed.

## GitHub Actions storage (free plan: 0.5 GB)

The free Actions storage is small and has filled up before, turning every build red. So:

- Give **every** `actions/upload-artifact` a `retention-days` (default 1; at most 14 for something truly needed). Never leave the 90-day default.
- Upload only what is needed (test reports, an APK), not build folders, caches or logs.
- If a run fails with "Artifact storage quota has been hit", delete old artifacts (Actions, three dots on a run, "Delete all logs and artifacts") or ask the owner; it is not a code bug.
