# Orbit Feedback — native Android-app

Een **native Kotlin (Jetpack Compose)** app die het feedback-systeem uit
`feedbacksysteemblueprint.md` implementeert, gericht op **subsysteem C** (de autonome
fix-loop). De app is bedoeld om je **alleen via de Google Play test-omgeving** te
verspreiden (internal testing track) — hij komt niet in de publieke Play Store.

```
Gebruiker typt feedback ─▶ on-device gesplitst in punten ─▶ orbit_feedback (INSERT)
                                                               │
                                              SQL-trigger ─ pg_net ─▶ Claude Code routine
                                                               │
                                       routine: status + dev_reply terug ─▶ app toont het
```

## Wat zit erin

- **Fundament (§1)** — one-tap account via de `instant-account` edge function, plain
  HTTP (geen Supabase-SDK), tokens in **EncryptedSharedPreferences**, transparante
  refresh ~60s vóór expiry.
- **Feedback (§2, tekst)** — losse notitie → `FeedbackText.toPoints` (pure, geteste
  splitter) → idempotente push naar `orbit_feedback` → poll elke 30s → toont
  `status`/`dev_reply`; gebruiker kan punten `resolved`/`reopened` zetten. Server-only
  crash-tickets (`client_id` begint met `crash-`) verschijnen automatisch.
- **Subsysteem C (§4)** — `AFTER INSERT`-trigger op `orbit_feedback`/`orbit_diagnostics`
  vuurt via `pg_net` de Claude Code routine af. Token/URL staan in **Supabase Vault**
  (no-op tot je ze invult, dus inserts falen nooit vóór de setup).

> Spraak-invoer (A) en de crash-reporter (B) zijn bewust nog niet gebouwd — de pure
> laag en de `orbit_diagnostics`-tabel/trigger staan er al klaar voor.

## Backend — al ingericht

Supabase-project **`eten-avontuur`** (`wmdopfocqufsquzvemka`, gedeeld; alles met
`orbit_`-prefix):

| Onderdeel | Status |
|---|---|
| `public.orbit_feedback` (RLS owner, `unique(user_id, client_id)`) | ✅ |
| `public.orbit_diagnostics` (RLS owner, `fingerprint`-index) | ✅ |
| `instant-account` edge function (`verify_jwt=false`) | ✅ (hergebruikt) |
| `pg_net` + `vault` extensies | ✅ |
| `fire_orbit_routine()` + `AFTER INSERT`-triggers | ✅ (no-op tot Vault gevuld) |

URL + anon key zitten al in `app/build.gradle.kts` (anon key is publiek; RLS beschermt
de data). Override eventueel via `-PSUPABASE_URL=…` of env-vars.

## Subsysteem C aanzetten

1. Maak een **Claude Code routine** met een **API-trigger**, Supabase-connector aan,
   deze repo gekoppeld, push beperkt tot `claude/*`, **geen** auto-merge. Plak
   `docs/routine-prompt.md` als instructie.
2. Zet de routine-URL + token (en evt. de juiste `anthropic-beta`-header) in Vault:

   ```sql
   select vault.create_secret('https://…/fire', 'orbit_routine_url');
   select vault.create_secret('<routine-token>', 'orbit_routine_token');
   -- optioneel, als de standaard beta-header niet klopt:
   select vault.create_secret('experimental-cc-routine-…', 'orbit_routine_beta');
   ```

   Vanaf nu vuurt elke `verstuur`-actie in de app de routine precies één keer af.

## Bouwen

Lokaal heb je de Android SDK nodig:

```bash
cd android
./gradlew :app:testDebugUnitTest   # pure-core unittests
./gradlew :app:assembleDebug       # app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:bundleRelease       # app/build/outputs/bundle/release/app-release.aab
```

Geen SDK? **GitHub Actions** (`.github/workflows/android.yml`) bouwt bij elke push naar
`android/**` de tests, de debug-APK en de release-AAB en zet ze als
**workflow-artifacts** klaar om te downloaden.

## Naar de Google Play test-omgeving

1. **Upload-keystore** maken (eenmalig):
   ```bash
   keytool -genkeypair -v -keystore orbit-upload.jks -alias orbit \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
2. (Voor signing in CI) zet repo-**secrets**: `ORBIT_KEYSTORE_BASE64`
   (`base64 -w0 orbit-upload.jks`), `ORBIT_KEYSTORE_PASSWORD`, `ORBIT_KEY_ALIAS`,
   `ORBIT_KEY_PASSWORD`. Zonder deze bouwt CI de AAB ongesigneerd.
3. In de **Play Console**: maak de app aan → **Testing → Internal testing** → maak een
   release → upload de `.aab` → voeg testers toe (e-mail of een mailinglijst) → publiceer
   naar de interne track. Alleen jouw testers zien hem; hij blijft uit de publieke Store.
4. Schakel **Play App Signing** in (aanbevolen) zodat Google de uiteindelijke
   ondertekening beheert; jouw keystore is dan de *upload*-key.

Bump `versionCode`/`versionName` in `app/build.gradle.kts` voor elke nieuwe testrelease.
