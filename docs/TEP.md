# Orbit en Tep: wat Tep leest en schrijft

Dit document beschrijft de gegevens die Orbit 2.2 synchroniseert en die Tep (het tabletdashboard) kan lezen of
schrijven. De versleuteling, de sleutels en de server staan in `src/sync/codec.ts` en
`supabase/README-orbit2.md`; hier gaat het over de inhoud van de documenten.

## Kort

| collectie   | sinds | Tep leest | Tep schrijft | id                     |
|-------------|-------|-----------|--------------|------------------------|
| `notes`     | 2.2   | ja        | **ja** (nieuwe notities, `source: "tep"`) | vrije string, uniek |
| `goals`     | 2.2   | ja        | nee          | vrije string           |
| `weeks`     | 2.2   | ja        | **nooit**    | de weeksleutel, bv. `2026-W50` |
| `rewards`   | 2.2   | ja        | nee          | vrije string           |
| `purchases` | 2.2   | ja        | nee          | vrije string           |
| `settings`  | 2.0   | ja (`goals`, `countdown`, `notes`) | nee | altijd `settings` |
| `tasks`, `moments`, … | 2.0 | ja (voor het aftellen) | nee (ongewijzigd) | |

## Regels voor elk document

- Op de lijn: `{k, updated_at, blob}`; versleuteld zit `{c: <collectie>, d: <document>}`.
- Elk document heeft `id`, `createdAt`, `updatedAt` en `deletedAt`:
  - de tijden zijn canonieke `toISOString()`-tijden in UTC (`2026-12-08T09:30:00.000Z`);
  - `updatedAt` moet gelijk zijn aan `updated_at` op de lijn;
  - `deletedAt` is `null`, of een tijd voor een verwijderd document (prullenbak). Na 30 dagen ruimt Orbit zo'n document op.
- **Onbekende collecties negeren.**
  - Een collectienaam volgens `^[a-z][A-Za-z0-9]{0,39}$` (nooit `meta`) die je niet kent, komt van een nieuwere Orbit of van Tep. Sla zo'n document stil over: geen fout, geen waarschuwing, en schrijf het niet terug.
  - Orbit 2.2 doet hetzelfde.
  - Orbit 2.1 meldt zulke documenten nog als "items konden niet worden gelezen". Dat kan geen kwaad: de documenten blijven op de server.
- **Onbekende velden bewaren.** Pas je een document aan, neem dan alle velden over die je niet kent (`{...doc, ...wijziging}`). Orbit doet dat ook, dus velden die Tep toevoegt blijven bestaan.
- **Laatste schrijver wint**, per document, op `updatedAt`. Zet bij elke wijziging een nieuwe `updatedAt`: nu, en altijd later dan de vorige.
- Bedragen, punten en percentages zijn hele getallen, tenzij hieronder anders staat.
- Orbit 2.2 houdt in de koppelgegevens `known = 2` bij.
  - Een apparaat dat van 2.1 naar 2.2 gaat, haalt één keer alles opnieuw op (full pull). Zo krijgt het de documenten van de nieuwe collecties die het eerder oversloeg.
  - Komt er later weer een collectie bij, dan gaat `KNOWN` in `codec.ts` omhoog.

## `notes`: notities

Losse notities: getypt, ingesproken of door Tep geschreven. De datum en tijd van een notitie is `createdAt`.

```jsonc
{
  "id": "n_8f2k…",                       // uniek; Tep mag een eigen vorm kiezen (bv. "tep-" + uuid)
  "createdAt": "2026-12-08T09:30:00.000Z",
  "updatedAt": "2026-12-08T09:30:00.000Z",
  "deletedAt": null,
  "text": "Garage bellen over de APK",    // 1..4000 tekens, regeleinden toegestaan
  "source": "tep",                        // "typed" | "voice" | "tep"; onbekend telt als "typed"
  "taskId": null                          // id van de taak die ervan gemaakt is; null = nog een notitie
}
```

**Tep schrijft notities.**

- Tep maakt een nieuw document met `source: "tep"` en `taskId: null`.
- Tep zet `createdAt` en `updatedAt` op hetzelfde moment.
- Een notitie van Tep verschijnt in Orbit onder **Notities**. De gebruiker kan er daar met één tik een taak van maken. Orbit zet dan `taskId`.
- Tep past bestaande notities niet aan, behalve:
  - eigen notities verwijderen (`deletedAt` zetten, `updatedAt` vernieuwen);
  - de tekst van een eigen notitie wijzigen zolang `taskId` `null` is.

## `goals`: weekdoelen

Doelen per ISO-week. De weeksleutel is `JJJJ-Www`: het ISO-jaar van de donderdag van die week, bv. `2026-W50`. Een week loopt van maandag tot en met zondag.

```jsonc
{
  "id": "g_…", "createdAt": "…", "updatedAt": "…", "deletedAt": null,
  "week": "2026-W50",
  "title": "3× sporten",
  "kind": "count",        // "check" (gedaan of niet) | "count" (0..n keer)
  "target": 3,            // ≥ 1; bij "check" altijd 1
  "done": 2,              // ≥ 0; mag boven target uitkomen, de score telt maximaal target
  "points": 30,           // ≥ 0: punten als het doel helemaal gehaald is
  "order": 1              // volgorde in de lijst
}
```

**Score van een week.** Tep kan die zelf uitrekenen voor de lopende week; `src/domain/goals.ts` doet hetzelfde.

```
voortgang(doel) = min(done, target) / target          (een deels gehaald teldoel telt naar rato)
verdiend        = Σ points × voortgang
percentage      = verdiend / Σ points × 100           (alle punten 0 ⇒ elk doel weegt even zwaar)
medaille        = goud als percentage ≥ goud, anders zilver ≥ zilver, anders brons ≥ brons, anders "geen"
```

Het percentage wordt naar beneden afgerond voor weergave. Vergelijk het onafgeronde percentage met de grenzen.
Alleen documenten met `deletedAt: null` tellen mee.

## `weeks`: afgesloten weken

Als een week voorbij is, schrijft Orbit **één keer** de uitslag. Het id is de weeksleutel. De uitslag wordt daarna nooit opnieuw berekend. Ook als iemand later doelen van die week aanpast of de grenzen wijzigt, blijft de uitslag staan.
**Tep schrijft nooit in `weeks`.** Twee schrijvers zouden de spaarpot laten verschillen tussen apparaten.

```jsonc
{
  "id": "2026-W49", "createdAt": "…", "updatedAt": "…", "deletedAt": null,
  "week": "2026-W49",
  "earned": 30,           // verdiende punten, afgerond op hele punten
  "total": 40,            // te verdienen punten
  "percent": 75,          // 0..100, naar beneden afgerond
  "tier": "brons",        // "geen" | "brons" | "zilver" | "goud"
  "minimum": 60,          // het minimum dat gold bij het afsluiten
  "banked": 30,           // in de spaarpot: earned als percent ≥ minimum, anders 0
  "goals": [              // de doelen zoals ze waren bij het afsluiten
    { "title": "3× sporten", "kind": "count", "target": 3, "done": 2, "points": 30, "earned": 20 },
    { "title": "Aangifte", "kind": "check", "target": 1, "done": 1, "points": 10, "earned": 10 }
  ],
  "closedAt": "2026-12-08T07:02:11.000Z"
}
```

`goals[].earned` mag een kommagetal zijn (twee decimalen).

Orbit sluit een week af bij de eerste start na zondagnacht. Een gekoppeld apparaat wacht eerst op de eerste
synchronisatie, zodat twee apparaten dezelfde week niet elk anders afsluiten. Gebeurt dat toch, dan wint de laatste
schrijver.

## `rewards`: beloningen

Dingen die de gebruiker met punten uit de spaarpot kan kopen.

```jsonc
{
  "id": "r_…", "createdAt": "…", "updatedAt": "…", "deletedAt": null,
  "title": "Bioscoop",
  "cost": 25,             // prijs in punten, ≥ 1
  "icon": "film-slate",   // Phosphor-icoonnaam (zie src/ui/icons/names.ts) of null
  "order": 1
}
```

## `purchases`: gekochte beloningen

Het moment van kopen is `createdAt`. Een aankoop verwijderen (`deletedAt`) geeft de punten terug.

```jsonc
{
  "id": "p_…", "createdAt": "2026-12-08T18:00:00.000Z", "updatedAt": "…", "deletedAt": null,
  "rewardId": "r_…",      // de beloning, of null (beloning weg of los gekocht)
  "title": "Bioscoop",    // titel en prijs op het moment van kopen
  "cost": 25
}
```

**Spaarpot** = Σ `banked` van weken zonder `deletedAt` − Σ `cost` van aankopen zonder `deletedAt`. Het saldo kan
negatief worden als twee apparaten tegelijk kopen; Tep toont dan gewoon het getal.

## `settings`: wat Tep ervan gebruikt

Het document `settings` (id `settings`) heeft drie nieuwe velden. Ontbreekt een veld, gebruik dan de standaardwaarde.

```jsonc
{
  "goals":     { "brons": 60, "zilver": 80, "goud": 100, "minimum": 60 },   // hele procenten 0..100, brons ≤ zilver ≤ goud
  "countdown": { "show": true, "windowMin": 120, "notify": true, "leadMin": 10 },
  "notes":     { "tidy": true }
}
```

- `goals`: de grenzen voor de medailles, en het minimum om punten te sparen.
- `countdown.show`: toon "begint over …" bij taken met een tijd en afspraken van vandaag.
  - Het aftellen begint `windowMin` minuten (1..1440) voor de start.
  - Tot 15 minuten is het de accentkleur, daarna oranje; vanaf 5 minuten is het rood.
  - Binnen de laatste minuut staat er "begint nu".
- `countdown.notify` + `leadMin`: een melding "Zo meteen" `leadMin` minuten (1..1440) voor de start. Daarvoor moeten ook de meldingen aan staan (`notify.enabled`).
  - De melding komt bij taken met `due` + `dueTime` (vandaag of morgen) en bij afspraken met `remindAtStart`.
  - Orbit doet dit op elk apparaat zelf. Tep hoeft niets te sturen, maar kan dezelfde regel gebruiken voor een eigen aftelling.
- `notes.tidy`: of Orbit de knop "Opruimen" aanbiedt (zie hieronder). Tep negeert dit veld.

## Opruimen met Claude (`orbit-tidy`)

Orbit kan een notitie laten opruimen: leestekens en zinnen netjes, plus een voorstel of het een notitie, taak of
afspraak is. Dat loopt via de Supabase Edge Function `orbit-tidy`
(`supabase/functions/orbit-tidy/index.ts`). De API-sleutel staat alleen daar, nooit in de app of in Tep.

```
POST {SUPABASE_URL}/functions/v1/orbit-tidy
headers: apikey: <anon key>, Authorization: Bearer <anon key>, Content-Type: application/json
body:    {"space": "<uuid>", "auth": "<43 tekens>", "text": "…", "today": "2026-12-08", "now": "09:30"}

200 {"ok": true, "text": "…", "kind": "note" | "task" | "appointment",
     "title": "…" | null, "date": "YYYY-MM-DD" | null, "time": "HH:MM" | null, "endTime": "HH:MM" | null}
4xx/5xx {"ok": false, "error": "bad-request" | "auth" | "rate" | "refusal" | "unavailable" | "failed"}
```

- `space` en `auth` zijn dezelfde als voor de synchronisatie. Alleen gekoppelde apparaten mogen opruimen.
- Limieten: 20 per uur en 100 per dag per space, 400 per dag in totaal. Daarboven volgt `429 rate`.
- De tekst gaat onversleuteld naar de functie en naar Anthropic. De functie bewaart en logt hem niet.
- Orbit toont het voorstel; de gebruiker kiest zelf wat er bewaard wordt.
- Tep mag deze functie ook gebruiken voor eigen notities, maar het hoeft niet: een notitie van Tep mag gewoon ruwe tekst zijn.
