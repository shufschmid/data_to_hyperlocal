# apps/directus — Backend

Directus 11 on Postgres 16. This app owns the data model **and all server-side
logic**. There is no separate API service: business logic ships as a Directus
extension bundle running inside the Directus process.

Read the root [CLAUDE.md](../../CLAUDE.md) first — the hard constraints there apply
here.

## Layout

```
apps/directus/
├── extensions/app/          ← ALL server-side logic (one bundle, own package.json)
│   └── src/
│       ├── shared/          claude.ts · env.ts · http.ts   (reusable, no domain logic)
│       ├── redaktion/       the newsroom's rules: prompts, checks, and the learning layer
│       │                    (lernsignale · gedaechtnis · lernen · weiterreichen — see below)
│       ├── dossiers/ punkt6/  the two broadcast pipelines, copied from the sister project
│       ├── endpoints/       custom HTTP routes
│       ├── hooks/           filter/action hooks on collection writes
│       ├── operations/      steps a Flow can call (this is how cron works)
│       └── types/schema.ts  typed view of the collections
├── extensions/.registry/    marketplace extension: TypeScript type generator
├── MEDIUM_ANLEGEN.md        how a second house sets this up: variables, rows, registrations
├── migrations/*.mts         row data and unmanaged indexes only — never the model
├── schema/                  directus-sync dump — the data model, single source of truth
├── templates/*.liquid       invite/reset emails; name and logo come from project settings
├── docker/entrypoint.sh     container boot: bootstrap → start → schema push → data migrations
└── docker-compose.yaml      LOCAL DEV DATABASE ONLY (the full stack is at the repo root)
```

## Commands

| Command                    | What it does                                                              |
| -------------------------- | ------------------------------------------------------------------------- |
| `npm run setup`            | `.env` from the example, install, build the extension bundle              |
| `npm run db:start`         | Postgres in Docker (detached)                                             |
| `npm run directus:init`    | Bootstrap a fresh database, apply the schema, migrate. **First run only** |
| `npm run dev`              | Postgres + Directus on the host                                           |
| `npm run build`            | Compile every extension bundle (`npm ci` per bundle) and any migrations   |
| `npm test`                 | Vitest in the extension bundle                                            |
| `npm run typecheck`        | `tsc --noEmit` for the bundle (and migrations, if any)                    |
| `npm run database:migrate` | Compile `*.mts`, then `directus database migrate:latest` (rare)           |
| `npm run schema:dump`      | Live Directus → `schema/` (**run this after every model change**)         |
| `npm run schema:diff`      | What a push would change                                                  |
| `npm run schema:load`      | `schema/` → live Directus (diff-and-apply, safe to repeat)                |
| `npm run db:reset`         | **Destructive.** Drops the dev database volume                            |

`schema:dump` / `schema:load` need a running Directus plus `DIRECTUS_URL` and either
`DIRECTUS_TOKEN` or `DIRECTUS_ADMIN_EMAIL`/`DIRECTUS_ADMIN_PASSWORD` in `.env`.

## Changing the data model

**Always through schema sync.** `schema/` is the single source of truth for the whole
model: collections, fields, relations, roles, policies, permissions, presets,
dashboards, translations and Flows. The loop never changes:

1. Create/change it at http://localhost:8055 (admin UI).
2. `npm run schema:dump`.
3. Commit `schema/`. Colleagues and every container get it via `schema:load` — a
   diff-and-apply, safe to repeat, and part of the container boot.

A fresh database reaches the current model with `schema:load` alone. That is the whole
mechanism, and it is also the reason it stays reliable: one owner, one artefact to
review in a diff.

**The dump is not the only way to write the snapshot.** `schema:load` is a plain
`directus-sync push` and the container runs it on every boot, so a field file written
by hand is applied like a dumped one. That is the practice for a field a code change
needs: copy a sibling `schema/snapshot/fields/<collection>/<field>.json` (an enum
from `redaktionswissen/geltungsbereich.json`, a text from
`recherchehinweise/kommentar.json`, an m2o from `redaktionswissen/datensatz.json`
plus its `relations/…` twin), check `sort` and `max_length`, and commit it with the
code. The gate is unchanged: `schema:diff` against a running instance must come back
empty, and the next `schema:dump` regenerates `specs/`. Adding a value to an existing
enum is an edit to the field's `choices` — Directus stores no CHECK for it, so the
column takes the new value the moment the code writes it.

Use it for structure _and_ for everything with presentation metadata — interfaces,
field order, icons, translations, roles, permissions, dashboards, Flows. Directus
writes that metadata for you; hand-written SQL does not.

`abgelegt_am` on `suedanflugquoten`, `portal_bereiche` and `ankuendigungen`
(22 November 2026) are three such hand-written files, copied from
`portal_bereiche/stand.json` (a nullable `date`). No code in the bundle reads
or writes them: the workspace sets them through GraphQL («Vergiss es» in the
inbox of «data to hyperlocal», see the root CLAUDE.md), which is why they have
no endpoint. `schema:diff` on the first boot is still owed for them, as for
the two `vorschlag_wert` columns of the same day.

The three `buschtelefon_*` collections (11 November 2026) were written this way
whole, and two of their properties had no sibling to copy: `accountability: null`
(no activity, no revisions — the rows hold what private persons wrote, and a
revision would be a copy no retention reaches) and `singleton: true` on
`buschtelefon_stand`. Both are modelled on the `kantonsmitteilungen` collection
file with those two values changed, and `folge`/`gesichtet_folge` are the
snapshot's first `bigInteger` columns. `buschtelefon_funde.entfernt_grund`
(string 30, the contract's three reasons, sort 55) followed the same day for the
revival rule. The Flow «Buschtelefon abholen» is `accountability: activity`, so
the operation's result is not kept as a revision either. **None of it had seen a
running instance when it was committed** — `schema:diff` on the first boot is the
gate that is still owed. `src/buschtelefon-modell.test.ts` holds what can be held
without one: the field list, widths, uniques, the relation twins, the Flow with
its accountability and its operation.

After changing the model, update `extensions/app/src/types/schema.ts` and the
frontend's GraphQL documents (`apps/front/src/graphql/`).

### Migrations are the exception, not the alternative

**Never create or alter a collection, field or relation in a migration.** Two owners
drift, quietly: a detail the migration got wrong or left out can survive the schema
push, and the same collection is then defined twice, in two files that no longer
agree. A table without `directus_collections`/`directus_fields` rows is also a
collection your colleagues can neither see nor edit in the admin UI. If a model
change _feels_ like it needs a migration, the answer is still: do it in the admin UI
and dump. (This repo carried its model in migrations until August 2026; they are
deleted, their net state lives in `schema/`, and `directus_migrations` still lists
them on old databases — that is harmless.)

What a migration is still for — `20260824A-stammdaten.mts` (seeds and indexes),
`20260824B-entsorgung-indizes.mts` (indexes only),
`20260914A-gemeindeseiten.mts` (one partial unique index whose predicate matches
the endpoint's own guard, plus nine seeded addresses written only where the
field is still empty), `20260917B-suedanflug.mts` (the composite unique
`(jahr, monat)` on `suedanflugquoten`, plus the EuroAirport source row seeded
**inactive**), `20260918B-abstimmungsdatensatz.mts` (which dataset the
data.bl.ch row carries its vote results in — one key in `konfiguration`, written
only where it is absent, with a real `down`), `20261129A-abstimmungen-kommunal.mts`
(the same for `konfiguration.abstimmungen_kommunal`: where VoteInfo's file of
the municipalities' own Vorlagen is read, on the data.bl.ch row — a copy of
`20260927C`), `20260929B-tischeinstellungen.mts` (the two settings rows of the grading
desks, seeded with the code's standard, insert-only), `20260930A-blutspende.mts`
(ten `veranstaltungsquellen` rows, `art: organisation`, one per covered
municipality with its POSTCODE in the blutspende.ch search address — seeded
ACTIVE because the newsroom asked for exactly these, `plattform` stamped so the
card does not read „noch kein Leser" before the first run, `down` throws), `20261011A-verkehr.mts` (the composite unique `(gemeinde, jahr, monat)` on `geschwindigkeitskontrollen`, plus the two Verkehr source rows — the canton's radar list through the data door, Reinach's speed-control page — seeded ACTIVE because the newsroom asked for both), `20261111A-buschtelefon.mts` (the partial unique on `meldungen.buschtelefon_fund` — one non-discarded Meldung per find, the predicate the endpoint's own guard uses — plus the `tischeinstellungen` row `tisch: buschtelefon` with threshold 3, insert-only; the three collections themselves are snapshot files, and `kennung` is `is_unique` THERE, not here; `down` drops the index and removes the row only while it still carries the seeded threshold), `20261122A-stufen-wochenblatt-smd.mts` (two `tischeinstellungen` rows, `tisch: wochenblatt` and `tisch: smd`, threshold 3, insert-only — the two desks that grade since that day; the two `vorschlag_wert` columns are snapshot field files copied from `buschtelefon_funde/vorschlag_wert.json`, and `tischeinstellungen/tisch.json` got the two choices; `down` removes a row only while it still carries the seeded threshold), `20261012A-smd.mts` (indexes only: the dossier's subject as the mailbox dedup, the composite unique `(schluessel, gemeinde)` on `smd_beitraege` — one piece naming three municipalities is three rows, and SMD's 26-hour window must not make a second — and the partial unique on `meldungen.smd_beitrag`; no source row, the desk's configuration is the mailbox and the publishers' doors are a table in code), `20261001A-modellpreise.mts` (one `modellpreise` row per
model from the Anthropic price list of 25.09.2026, insert-only so an edited
price survives a redeploy, `down` removes only the rows still carrying that
`quelle`),
`20260929A-kanton.mts` (the
composite unique `(url, gemeinde)` on `kantonsmitteilungen` — one notice is one
row per municipality it names, so `url` alone is NOT unique — plus the partial
unique on `meldungen.kantonsmitteilung`, and the `quellen` row `typ: kanton`
seeded ACTIVE with the two lists and the public host as `konfiguration`;
`down` drops the indexes and leaves the row, said in the file) and
`20260920A-riehen-kalender.mts` (one row: Riehens offizieller Kalender, der
auf einer eigenen Domain liegt und den `20260919A` darum nicht finden konnte —
er hebt eine schon von Hand erfasste Plattform-Zeile desselben Kalenders,
statt sie zu verdoppeln) und
`20260919A-veranstaltungsquellen.mts` (three indexes — the series unique
`(quelle, schluessel)` on `veranstaltungen`, `(gemeinde, url)` on
`veranstaltungsquellen` and the partial unique on `meldungen(veranstaltung)`
— plus one calendar row per municipality that still carries a
`gemeinden.veranstaltungen_url`):

- **Row data a fresh install needs without a human clicking**: the 87 municipalities,
  the three watched sources, the newsroom's registered clubs. Insert-only and
  idempotent, so an editor's later changes are never undone.
- **Indexes and constraints Directus does not manage, with a comment saying why**:
  composite uniques, the two partial unique indexes on `meldungen`, the CHECK on
  `chat_nachrichten`. Single-column uniques and indexes belong in the snapshot
  (`is_unique`, `is_indexed`) — not here.

Rules for the rare migration you do write:

- **Migrations run AFTER the schema push** (see `docker/entrypoint.sh`): they may
  assume the model exists, and must never create it. This is deliberately the
  opposite of the old boot order — a row-data migration on a fresh database needs
  the tables the snapshot builds. It also decides when a column may go:
  `gemeinden.veranstaltungen_url` was replaced by the `veranstaltungsquellen`
  rows on 20.09.2026 and is only HIDDEN, not dropped, because a column removed
  from the snapshot in the same release would be gone before the migration that
  reads it ever ran. It goes in the release after.
- Filename `YYYYMMDDA-description.mts` — the leading number must be unique and sorts
  the run order. Directus records applied versions in `directus_migrations`.
- Write **`.mts`**, never `.js`: `npm run database:migrate` compiles them to `.mjs`
  (Directus' migration runner only loads `.js`/`.mjs`/`.cjs` and ignores `.ts`). The
  compiled files are gitignored.
- Export `up(knex)` and `down(knex)`. Assume it may run against a database that
  already has data — `ON CONFLICT DO NOTHING`, `IF NOT EXISTS`, guarded
  `ADD CONSTRAINT`.
- **A change that must not be undone gets a `down` that THROWS, never an empty
  one.** Seeded rows an editor has since edited, a source line published
  articles now stand on: undoing those destroys work. An empty body looks like
  a rollback and performs none, and the architecture rule
  `migrations-reversible-mts` reads it as a missing `down` — a throw with the
  reason is the form it accepts. `20260903A-simap-quelle.mts` and
  `20260907A-spielbericht-quelle.mts` are the two examples.
- Never edit a migration that has run somewhere. Add a new one.

## Adding server-side logic

Everything goes into the single bundle at `extensions/app`. Three entry types, and
the choice matters:

### Endpoint — the frontend calls it

`src/endpoints/<name>/index.ts`, registered under `directus:extension.entries` in
`extensions/app/package.json`. Mounted at `/<name>`.
`src/manifest.test.ts` compares that list with the source tree in both directions —
an operation folder without an entry still builds (an endpoint may import its
handler) and fails only when its Flow fires.

```ts
export default defineEndpoint((router, { services, getSchema, logger }) => {
  router.post('/:id', async (req: ApiRequest, res, next) => {
    if (!isAuthenticated(req)) return next(new ForbiddenError())
    const meldungen = new ItemsService('meldungen', {
      schema: await getSchema(),
      accountability: req.accountability
    })
    // …
  })
})
```

- **Endpoints are public by default** — Directus mounts them before its permission
  layer. Every endpoint must decide explicitly who may call it. This is the most
  common security bug in a Directus extension.
- Pass `accountability` to a service so the caller's permissions apply. Omit it only
  where the code must deliberately act as the system, and say why in a comment.
- Read and write through `services.ItemsService`, not raw `database` — services run
  hooks, validation and permissions. Use knex only for reporting-style queries.
- **`readOne` never returns `null`.** It throws `ForbiddenError` for an item that is
  missing _or_ not readable by the caller, and for a malformed key. Do not write a
  `=== null` check — it is dead code. Match on it with
  `isDirectusError(error, ErrorCode.Forbidden)` and answer **403**, never your own
  404: the ambiguity is deliberate, because two different answers let a caller probe
  which ids exist. Re-wrap it only to get a German message, and let anything else
  from the read fall through to a logged 500 instead of being mislabelled.
- Return errors via `createError` from `@directus/errors` and `next(err)`. Log the
  cause; never return a raw provider error to the browser (it can contain the prompt).
- Wrap only the part that can genuinely fail. A single `try` around the whole
  handler turns every bad request into the same 502: give the caller's mistakes
  their own 4xx (see `LeereAnweisung` in `redaktion`) and keep the generic
  5xx for what really is a fault.
- Working example: `src/endpoints/redaktion/` — note the deliberately public `/freigabe` routes and why they are safe.
- **The vote graphic's data door** (`src/endpoints/grafik/`, 30 November
  2026, mounted at `/grafik/v1/…`): public by design and without a switch,
  because it serves only VoteInfo's open vote-day files and a static map, reads
  no collection and writes nothing. `GET /grafik/v1/abstimmung/:tag` takes a
  SUNDAY between `FRUEHESTER_TAG` (22.10.2023, the first day of the communal
  file) and Zurich's today, checked before any request leaves (`leseTag`);
  the rules are pure in `tuer.ts` (`baueAntwort`: who sees what, whether a
  tie-break counts, why a federal Vorlage failed, which view a hint concerns).
  What protects VoteInfo is `zwischenspeicher.ts`: in memory only, 20 days
  with figures evicted least-recently-ASKED first and never Zurich's today,
  empty Sundays in a memory of their own, single flight per day and at most
  two loads at once across all days, with at most ten loads of OTHER days
  waiting (one more is refused, 502) and today's load at the head of the
  line; no timer. An EXPIRED answer is served at once (downstream 10 s) while
  its reload runs in the background — today expires every minute on a vote
  Sunday, and its readers must never wait behind someone walking the
  archive. A reload that LOST a file the stored answer had read, and gained
  none, keeps the stored answer with «Ältere Fassung vom …»; where the
  failures only moved from one file to another the newer answer is served
  (`schlechterAls`). The readers (`shared/abstimmung/voteinfo.ts`) never
  throw and refuse a file over 30 MB — a declared Content-Length before a
  byte is read, otherwise by COUNTING the body as it arrives and cancelling
  the read, so a chunked or compressed answer is capped too. A day without
  any file is not `fertig` (`ohneDatei`): the files may still appear, and
  the page keeps reloading. Hints carry `fuer` (`tag` for the whole view,
  `vorlage` for a single embedded Vorlage, null for both), so an embed of one
  Vorlage counts only its own municipalities. A municipality the file of a
  Vorlage it votes on lacks is NAMED, federal and cantonal alike, and the
  map draws it «nicht geliefert», never «keine Abstimmung».
  The map is `shared/abstimmung/regionkarte.ts`, GENERATED by `npm run karte`
  (`scripts/regionkarte.mts`, swisstopo via `api3.geo.admin.ch` at
  development time only); that is why the bundle's `tsconfig.json` includes
  `scripts/**/*.mts` with `allowImportingTsExtensions` and `noEmit` — tsc
  only type-checks, the build is esbuild. The municipalities the graphic
  shows are the module's `bespielt` flags, fixed at generation time
  (`STANDARD` in the script: the ten covered municipalities plus Dornach) —
  they do NOT follow the active `gemeinden` rows. Around them the map carries
  every neighbour with a shared border stretch EXCEPT those in `OHNE`
  (Augst, Frenkendorf, Füllinsdorf, Gempen, Hochwald, Pfeffingen, Duggingen,
  Schönenbuch — left off by the newsroom on 3 December 2026, they made the
  region bigger than it had to be and harder to recognise; 17 municipalities
  remain), and `ORIENTIERUNG` (Basel) sets the
  `orientierung` flag the frontend names on every map. A municipality left
  off the map is left out of the answer too: the door only speaks about the
  map's municipalities.
- **The one endpoint that is public by design over DATA and answers 404 instead of 403** (the vote graphic above reads no collection):
  `src/endpoints/api/` (mounted at `/api/v1/…`), the read-only API the Dorfkönig
  fetches published articles from. The 403 rule above protects data a caller
  must not probe for; here everything that answers is published and public, so
  there is nothing to hide and the convention (`wepublish-rest/1`, R9) asks for 404. It avoids `readOne` entirely — `readByQuery` with a hard-wired
  `status = publiziert` and a uuid-shape check before the query, so a caller's
  typo cannot become a 500 from Postgres. Two more properties worth keeping:
  the route REGISTER drives both the router and `/beschreibung`+`/openapi.json`
  (a route cannot be undocumented, and the tests compare both directions), and
  every outside thing is injected, so the whole API is unit-tested without a
  database. The switch `BLOG_API_OFFEN` is explicit and never a fallback — and
  it gates `inhalt: true`, which is not the same as «carries an article»:
  `/api/v1/bilanz` serves nothing but counters and sits behind the switch all
  the same, because how much unpublished work lies inside is not less private
  than what has already gone out. A monitor that only needs to know whether the
  service carries asks `/api/v1/gesundheit`, which answers either way.
  Since 23 September 2026 it also carries the ONE write of this API: a
  consumer confirming where it got to (`POST /v1/abnehmer/:kennung/abgeholt`,
  rules in `abholung.ts`, row in `abnehmer`), behind `BLOG_API_ABNEHMER_KEY`
  in `X-Abnehmer-Key` — the Sokrates gate, now shared as
  `shared/schluessel.ts`. Two things measured while building it: Directus
  allows no `_gt` on a uuid field, and the refusal escaped as an UNCAUGHT
  crash of the whole process (thrown inside knex's compile callback), so the
  cursor filters on the instant alone and cuts pages along whole instants
  (`schneideSeite`) rather than keying on `(publiziert_am, id)`; and
  `publiziert_am` carries no microseconds anywhere, because every writer is
  JavaScript — which is what makes millisecond equality safe.
  Contract for consumers: [SCHNITTSTELLE.md](SCHNITTSTELLE.md).
- **The one endpoint that trades a foreign token for a session:**
  `POST /redaktion/editor-zugang` (`src/endpoints/redaktion/editorzugang.ts`,
  one line of wiring in `index.ts`; the rules in
  `src/redaktion/editorzugang.ts`, pure and tested). Deliberately public like
  `/freigabe` — the journalist coming out of the We.Publish editor is not
  signed in yet, that is the point — and it carries three gates of its own.
  **One.** The `aud` of the token must be `EDITOR_HERKUNFT`, the origin THIS
  instance is registered under as an External App. Not decoration: the editor's
  own `/external-apps/userinfo` accepts any token whose `aud` matches ANY
  registered app of that house, so without this check a token for another tool
  in the same editor would buy a newsroom session (read in the editor's repo on
  17 September 2026). **Two.** `EDITOR_API_URL/external-apps/userinfo` must
  confirm it (6-second timeout) and answer with an e-mail and the account's
  permissions; `CAN_PUBLISH_ARTICLE` gets in, `CAN_GET_ARTICLES` alone is
  refused with its own sentence (there is no Directus reader role, and creating
  one is a rights decision, not a code change), anything else is refused.
  **Three.** That e-mail must already be an ACTIVE `directus_users` row. **No
  user is ever created here** — who may work in the newsroom is decided by a
  person in the admin UI, and a missing account gets a German sentence saying
  so. Missing or suspended are told the same thing, so a caller cannot probe
  which e-mails exist.
  The session itself is **not** signed by hand and **not** taken from
  `AuthenticationService.login` — that one ends in `LocalAuthDriver.login`,
  which verifies a password this door does not have. Instead the door writes one
  row into `directus_sessions`, exactly the row `login` writes, and calls
  `AuthenticationService.refresh` on it: the role tree, the claims, the
  signature, the rotation and the expiry are then Directus' own code, which is
  what keeps this working across minor versions. The seed row expires in a
  minute, so a failure in between leaves nothing behind.
  Both variables empty → 503 and the door says so (the `CRAWLER_KEY` bargain).
  The front half of this — why the session travels as a marker and not as a
  cookie — is in [apps/front/CLAUDE.md](../front/CLAUDE.md).
- **The endpoints gated by a key instead of a login:** `src/endpoints/sokrates/`
  and, since 17 November 2026, `src/endpoints/veranstaltungen/` (below).
  `GET /sokrates/sendungen` serves the day's Regionaljournal editions —
  Abschnitte plus whole transcript — to Sokrates, the „Frage des Tages" AI.
  The key (`SOKRATES_API_KEY`) travels in the **`X-Sokrates-Key` header, never
  in `Authorization`**: Directus' own auth middleware runs before every custom
  endpoint and answers 401 `INVALID_CREDENTIALS` to any Bearer token it cannot
  resolve as one of its own — a foreign key in that header never reaches the
  endpoint's code (measured here). Unset key → 503 on the content route, wrong
  key → 401, comparison timing-safe (`pruefeZugang`). The rules live in
  `sokrates.ts` next to the wiring and are unit-tested without a database.
- **The events door** (`src/endpoints/veranstaltungen/`, 17 November 2026):
  `GET /veranstaltungen/v1/anlaesse` hands an outside events site EVERY
  coming Anlass (today to +60 days) the moment a run collected it —
  unreviewed, no Meldung, no counter-check, which is why it is a door of its
  own and not a route of `/api/v1`. Key `VERANSTALTUNGEN_API_KEY` in
  `X-Veranstaltungen-Key` (the Sokrates gate, `shared/schluessel.ts`), errors
  in the API's `{fehler:{code,meldung}}` shape, `/v1/gesundheit` without key.
  Every answer is the WHOLE state with a stable `kennung` — no bookmark, no
  paging; the consumer replaces its copy. The rules are pure in `tuer.ts`
  (`baueAntwort`), and four of them were measured on production rows before
  the first answer went out: a past Anlass is `ausserhalb`, checked BEFORE
  „gone from the calendar" (the other order called 205 past rows vanished);
  „gone" means `zuletzt_gesehen_am` before the source's last SUCCESSFUL read,
  except on a day that read's `letzter_hinweis` names (Riehen's day-by-day
  door answered 500 for 12.12.); a series whose calendar prints only first
  and last day (Münchenstein's monthly „Suppentopf") reads „Monatlich bis …",
  never as a span; and only weekly-paper previews of `typ` veranstaltung,
  service or vereinsleben are Anlässe — interviews and background pieces
  announce votes. Duplicates between sources (calendar vs. preview, two
  calendars) are MERGED here, without a model: same municipality, a common
  day (`anlassAnTag`), a similar title (`gleicherTitel`, or two calendar-title
  words in the preview's headline plus summary); the higher-ranking source
  stays and the other rides in `weitere_quellen` with its own kennung.
  Placeholders and rows rejected as `doublette`/`veraltet`/`falsche_gemeinde`
  stay out; `nicht_relevant` does not, it judges the newsletter. Handover
  for the consumer: `2026-11-17_anleitung_veranstaltungen_schnittstelle.md`
  at the repo root.

- **The press-review writer is a module, not a closure** (22 November 2026):
  `src/redaktion/presseschaumeldungen.ts` holds `ladePresseschauFakten`,
  `presseschauMitChecks`, `legePresseschauMeldungAn`, `formulierAuswahl` and
  the run's `schreibeWochenblattEntwuerfe`, with the services injected — it
  lived inside `endpoints/redaktion/index.ts` while only people triggered it,
  and the 09:00 operation cannot import an endpoint's closure. The endpoint
  keeps thin wrappers of the same names (they add `regelnFuer` and turn
  `KeineZusammenfassung` into the 4xx `NichtsZuTun`). The candidate is READ
  with a system-level service and WRITTEN with the caller's, as before.
  `POST /redaktion/wochenblaetter/publizieren` is the desk's «Alle
  publizieren», the twin of `…/kanton/publizieren` and `…/smd/publizieren`.

### Hook — react to a write, from any source

`src/hooks/<name>/index.ts`. A hook fires for every write path (admin UI, REST,
GraphQL, other extensions), which makes it the right place for invariants.

- `filter('<collection>.items.create'|'.update')` runs **before** the write and must
  return the payload — the only place that can still change what gets stored.
- `action(...)` runs after and cannot change anything: use it for side effects.
- Hooks block the request. Nothing slow belongs here — that is what Flows are for.
- Anything derived by an LLM is a cache: invalidate it in a hook when its source
  changes, so a stale summary can never outlive the text it describes. Example:
  `src/hooks/meldung-status/` — it guards the editorial state machine on every write path.
  `src/hooks/modellverbrauch/` is the odd one out: it reacts to no write at all
  and only hands `shared/claude.ts` the writer for `modellaufrufe` at boot —
  and, since 1 October 2026, the READER for `modelleinstellungen`
  (`registriereEinstellungen`, cached a minute, emptied by that collection's
  own create/update/delete actions) — the one place with services that every
  model call, in any operation or endpoint, then reaches.
  `src/hooks/entsorgung-termin/` is the same principle applied to a derived
  article: correcting a collection date — including in the admin UI, which no
  endpoint sees — un-confirms the date and discards the reminder written from
  it, because an article is a cache of the facts it was written from.
- The same hook carries the two marks the public API needs and the timestamps
  alone could not give it (`stempel` in `redaktion/status.ts`, pure and tested):
  `publiziert_durch` says whether a person at the desk or the scheduled run set
  off the publication — `context.accountability.user` is what tells them apart,
  and the Flow „Entsorgung publizieren" writes without one — and
  `zurueckgezogen_am` records a retraction while `publiziert_am` stays put, so
  `/api/v1/korrekturen` can report it without the history losing its shape.

### Operation — a step a Flow can call. **This is how scheduled work is done.**

`src/operations/<name>/{api.ts,app.ts}` — `api.ts` is the handler, `app.ts` describes
it in the Flow editor.

To schedule it ([Directus trigger docs](https://directus.com/docs/guides/flows/triggers)):

1. Settings → Flows → Create Flow → Trigger **Schedule (cron)**, e.g. `0 7 * * *`.
2. Add your operation, fill in its options, save.
3. `npm run schema:dump` — the Flow is now in version control and every environment
   gets it.

Crons fire in the **process timezone**: `TZ=Europe/Zurich` is set in the Dockerfile
and compose so `0 7` means 07:00 Swiss wall-clock all year.

Write scheduled handlers to be idempotent and **bounded** — a scheduled run can
overlap a previous one, and an unbounded run is how a nightly job turns into a
surprise API bill. Example: `src/operations/quellen-pruefen/` (two separate budgets
option, one Claude call per item, one bad item skipped rather than aborting).

## Calling Claude

`src/shared/claude.ts` is the only place that talks to a model.

```ts
const answer = await completeJson<unknown>({
  system: SYSTEM_PROMPT,
  prompt,
  maxTokens: 1024
})
const validated = parseSummary(answer) // never trust the shape
```

- **A PDF goes in through `completeChat`/`completeChatJson`**, as a `document`
  content block in the user turn — `completeText`/`completeJson` take a plain
  string and cannot carry one. `redaktion/entsorgung.ts` builds that message.
  Still keep the answer small — the waste calendar is read as one row per
  collection with its dates, not as a flat list of a hundred dates. Requests
  with `maxTokens` ≥ 8192 stream under the hood (`sendToClaude`), because the
  SDK refuses a plain request that large; callers see no difference. A call
  that big takes minutes, so its endpoint must not hold the HTTP connection
  open — the calendar extraction answers 202 and runs detached, with progress
  on the records (`status: 'liest'`) and a per-process single-flight set.
- `completeText` / `completeJson` throw `ClaudeTruncatedError` when the model hit
  `max_tokens`. A truncated answer looks valid to the caller and truncated JSON is
  the classic silent failure — never "recover" by using a partial answer.
- `completeJson` strips code fences and surrounding prose (`extractJson`), but the
  type parameter is a promise, not a proof. Validate before writing to a collection.
- Both take an optional `MessageSender` so tests inject a stub and never hit the
  network. See `src/shared/claude.test.ts`.
- Keep prompts in their own module next to the handler
  (`redaktion/prompt.ts`) so prompt building and answer validation are
  unit-testable without a network call. Do this for every AI feature.
- **Store each part of an answer in its own field.** Packing structured output into
  one text column (`summary\n\n#tag #tag`) forces the frontend to parse it back
  apart, which is the same format written twice in two packages — they drift. Use a
  `cast-csv` column for a list (`meldungen.zeit_warnungen`; Directus exposes it as
  `[String]` in GraphQL) or `cast-json` for anything nested. The mapping from
  validated answer to columns is one pure function (`summaryFields`), shared by the
  endpoint and the Flow operation so the two cannot diverge.
- Model: `ANTHROPIC_MODEL`, default `claude-sonnet-5`. Reach for `claude-opus-5` for
  genuinely hard reasoning, not by default. **Since 1 October 2026 the newsroom
  overrides both per purpose or per desk** without a deploy: a row in
  `modelleinstellungen` (`zweck` = `tisch:zweck` or the bare tisch, `modell`,
  `max_tokens`, each nullable) is applied by `wirksameOptionen` before every
  call — exact zweck, then tisch, then the call site's `model`/`maxTokens`,
  then the environment. `thinkingFuer` carries the thinking mode across a
  model switch (a Sichtung's `'disabled'` becomes `between_tools` on Sonnet
  5.5 and `effort: 'low'` on Opus 5.5 — probed, not assumed). The reader is
  the hook's; a reader that throws costs the call nothing (there is a test).
  `POST /redaktion/modelleinstellungen` upserts by zweck and DELETES the row
  when both fields come back empty; `pruefeEinstellung` is the validation
  (`redaktion/modelleinstellungen.ts`, with `MODELLE`, the list the card
  offers) and it refuses any id without the `claude-` prefix — hard
  constraint 2, enforced where a setting enters.
- `ANTHROPIC_API_KEY` lives **here**, never in the frontend.
- **Every call names its desk and purpose — `zweck: 'tisch:zweck'` — and every
  call is MEASURED** (30 September 2026). `send()` records the API's usage
  block after each answer — input, output, cache read, cache write, duration,
  whether the answer hit `max_tokens`, or why the call failed — and the hook
  `hooks/modellverbrauch` writes it to `modellaufrufe` as the system. The
  client itself has no services: the hook registers a writer at boot
  (`registriereVerbrauch`), and without one nothing is recorded, which is what
  keeps tests silent. `GET /redaktion/verbrauch?tage=N` aggregates it by desk,
  model and purpose (`redaktion/verbrauch.ts`, pure) for «Gelerntes» →
  «Kosten». In money since 1 October 2026: `modellpreise` holds one row per
  model (USD per million tokens, four prices), seeded by `migrations/20261001A`
  from the Anthropic list of 25.09.2026 and edited in the card
  (`POST /redaktion/modellpreise`, `pruefePreis`); `verbrauchsBilanz(zeilen,
tage, preise)` prices each call by its model, a dated id falls back to its
  undated price (`preisFuer`), and a model without one is named in
  `ohnePreis` with its calls counted at zero — declared, never guessed. Every
  row also records the call's `max_tokens`, which is what lets the card show
  a purpose's budget against its largest answer (`ausgabe_max`). A retry is a
  purpose of its own (`…:nachfassen`, `…:json-wiederholung`), so the rate of
  second calls is readable before anyone sharpens a prompt.
- **A Sichtung sorts and does not deliberate** (`redaktion/sichtungspakete.ts`,
  30.09.2026): every Sichtung and triage goes out in packets of 25 rows,
  thinking off, 4000 tokens, system prompt cached. Measured: the events
  Sichtung sent 112 ungraded rows of Riehen in one call, the answer broke at
  8000 tokens, nothing was graded, and the same rows came back the next day
  with the new ones on top — three municipalities paid the full input plus
  8000 output tokens every run for nothing. A packet that fails costs its
  own rows and the run says which. The gazette triage is the one desk trying
  Haiku 4.5 (`sichtungsmodell` on its Flow, verified to accept the house's
  structured output); its Bilanz against «Kosten» is the comparison.

## Learning from the editor

Every desk decision in the workspace is used three times — as an EXAMPLE in the
next Sichtung's user turn, as a candidate RULE in `redaktionswissen`, and, for one
armed kind of rule, as an ACTION. Four modules in `src/redaktion/` carry it, and
the split between them is the split between pure and Directus-bound code:

| Module             | Pure? | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lernsignale.ts`   | no    | ONE loader per desk (`ladeWochenblattSignale`, `ladeAmtsblattSignale`, `ladeGemeindeSignale`, `ladeVeranstaltungSignale`, `ladeSendungSignale`, `ladeBuschtelefonSignale`) for the scheduled run and the re-inventory button alike: decided rows of the window (last three issues / 30 days), the Verwerfen join, the Chefredaktion's verdict via the lead's origin FK, the `verfallen` titles and a `Bilanz`. The three municipality-scoped desks share one private loader — the events desk keys its examples on the `anker` where the gazette uses the rubric, so „a Gremium is always proposed" can be learned as such. Pure helpers `bilanzZeile`, `deklariereKappung`.                                                   |
| `lernen.ts`        | yes   | The rules of learning: `lohntLernen` (a comment always, a bare click only after two same-direction decisions, doublette/veraltet/falsche Gemeinde never), the Lern prompt and schema, `parseLernUrteil` with its code guards, `regelnBlock` (R1…Rn for a Sichtung), `vorgabenZeilen` (for an article prompt), `automatischeWeitergabe` (fail-closed) and `automatikPausieren` (two rejections in a row).                                                                                                                                                                                                                                                                                                                       |
| `gedaechtnis.ts`   | no    | The store: `ladeRegeln(bereich, stufe)` capped at 30 with a warning, `merkeWissenAus` for words (chat, comments, Begründungen), `lerneAusEntscheid` for decisions (fire-and-forget, `logger.warn` on failure, one promise chain per desk so two quick decisions cannot create twin rules) and `pausiereAutomatikWennNoetig`.                                                                                                                                                                                                                                                                                                                                                                                                   |
| `weiterreichen.ts` | mixed | One pure mapper per desk builds a lead from a candidate / publication / municipal item / Anlass / broadcast candidate / Kanton notice / SMD piece / Buschtelefon find with its origin FK (the last, `buschtelefonFundAlsHinweis`, carries no wording — `quelltext` null, `titel` from `fundOhneWortlaut` (source and day), «geschlossene Gruppe» in `fundort` where it is one; the Chefredaktion reads post, comments and link live through `buschtelefon_fund`, because `recherchehinweise` keeps revisions); `reicheWeiter` creates the lead FIRST and marks the origin `weitergereicht` second. The endpoints and the Sichtungen share it — an automatic hand-up is `automatisch: true` plus the `regel` that asked for it. |

Four things a change here must keep:

- **Desk rules never reach the cached prefix.** `buildArtikelSystemPrompt` is
  byte-identical across a run; only `bereich: statistik` rules go through `drain.ts`
  into it. Every other desk gets its rules in the USER turn — numbered in a
  Sichtung, as „Redaktionelle Vorgaben" in an article prompt. There are tests.
- **Learning never blocks a write.** `lerneAusEntscheid` runs after the row is
  stored and swallows its own failure. A lost lesson is a warning in the log; a
  blocked reject would be a bug.
- **Automation creates a lead, never a Meldung.** `automatischeWeitergabe` answers
  only for `empfehlung: 'weiterreichen'` with a cited rule that is loaded, active,
  `stufe: sichtung` and `wirkung: weiterreichen`. Anything else is null.
- **Automatic hand-ups are no examples until judged.** `lernDigest` skips a lead
  that is `automatisch` and still `offen`, or the automation would feed itself.

Endpoints of the learning layer, all in `src/endpoints/redaktion/`:

- `POST /redaktion/wissen` — a rule entered by hand in „Gelerntes"
  (`wissenFelderManuell` validates, German messages); `herkunft: manuell`.
- `POST /redaktion/hinweise/:id/zurueck` — „Zurück auf den Tisch": the lead must be
  `offen` and carry an origin FK; the origin goes back to `offen`, the lead becomes
  `zurueckgegeben`, and a `regel` on it counts toward the pause. A Buschtelefon
  find is the exception (`gibFundZurueck`): it reopens only while its material
  is there, with `entschieden_am` stamped NOW so retention counts its fourteen
  open days from the hand-back; a find whose material is gone or that was
  removed at the source lapses to `verfallen` instead. The answer says which
  (`ursprung_entscheid`), and the lead is closed either way.
- `POST /redaktion/hinweise/:id/bewerten`, the four `…/ablehnen`, the four
  `…/weiterreichen`, `…/kandidaten/:id/perle` and `…/meldungen/:id/verwerfen` all
  store first and then call `lerne(signal)`; the optional `kommentar` in their
  bodies is what makes the lesson immediate.
- `POST /redaktion/gemeindeseiten/pruefen` (202, single-flight; `GET
/redaktion/gemeindeseiten/lauf` mirrors its state for the button, like
  `quellen/lauf`) and
  `POST /redaktion/gemeindeseiten/:id/{meldung,ablehnen,weiterreichen}` — the
  municipal-news desk, same shape as the gazette's; `/meldung` refuses (422) a
  row whose reader stored no text, because a Meldung from a title alone reads
  complete and is not.
- `POST /redaktion/gemeinden/:id/news-url` — the news page of a
  municipality's own website (`gemeinden.news_url`; empty clears the field),
  in `endpoints/redaktion/gemeindeseitenadresse.ts`, with one rule: the page is
  READ BEFORE IT IS WRITTEN, so a mistyped address fails the form and never
  becomes a row that errors every day at one. The read also checks WHICH of the
  two lists the page is — the templates say so — because the news page and the
  calendar sit on the same host and a swapped address would otherwise look for
  months like a page that never has anything recent. 202 on success, and the
  run starts at once so the editor sees the page's items within a minute.
- `POST /redaktion/veranstaltungen/:id/{meldung,ablehnen,weiterreichen,dauerangebot}`
  — the events desk. `/meldung` writes from the STRUCTURED facts of the row
  (`endpoints/redaktion/veranstaltung.ts` maps it, `redaktion/veranstaltung.ts`
  prompts and checks it) and refuses 422 where neither a description nor a read
  document carries text; 409 where a Meldung already exists.
  `/dauerangebot` takes `{modus: 'intervall' | 'nie' | 'jetzt'}` — the first
  two are the editor's standing setting on a routine, `jetzt` writes a
  proposal directly and costs NO model call, because she has already decided
  what the Sichtung would be asked.
- `POST /redaktion/veranstaltungsquellen`, `POST /redaktion/veranstaltungsquellen/:id`
  and `POST /redaktion/veranstaltungsquellen/:id/loeschen` — the calendars a
  municipality reads, a LIST rather than a column
  (`endpoints/redaktion/veranstaltungsquelle.ts`). The same handshake as the
  news address: the page is read before the row is written, whatever its
  `art`, and the TEMPLATE decides whether a reader exists — since 30
  September 2026 an `organisation` (Blutspende SRK's postcode search on
  blutspende.ch, family `blutspende_termine`) is read like the municipality's
  own calendar. A `plattform` or an `ort` (Crossiety, the Z7) whose page no
  reader recognises may still be registered — the row is created
  `aktiv: false` with the reason in `letzter_hinweis`, so the newsroom's list
  of calendars is complete before its readers are; only `art: gemeinde`
  refuses outright, because there an unreadable page is a wrong address.
  Editing takes only the switch and the name; deleting is a POST verb because
  the frontend proxy forwards GET and POST only.
- `GET /redaktion/buschtelefon/lauf`, `POST /redaktion/buschtelefon/pruefen`
  (202, 409 `RUN_IN_PROGRESS` while one runs — ANY run: the guard is
  process-wide in `redaktion/buschtelefonlauf.ts` (`holeAbEinzeln`,
  `abholungLaeuft`), shared by the button and the Flow's operation, which
  are bundled into one module; `/lauf` reports a Flow run as `laeuft` too) and
  `POST /redaktion/buschtelefon/:id/{meldung,ablehnen,weiterreichen,gemeinde}`
  — the Buschtelefon desk (11 November 2026). The routes and the decisions as
  functions over injected services are in
  `src/endpoints/redaktion/buschtelefon.ts` (`verdrahteBuschtelefon`, one call
  in `index.ts`); the rules in `redaktion/buschtelefon.ts`, the writer in
  `redaktion/buschtelefonmeldungen.ts`, the run in
  `redaktion/buschtelefonlauf.ts`. `/lauf` also says whether the door is set
  up (`eingerichtet`, `fehlend` — the variable names, never a value). Things
  this desk does that its neighbours do not:
  - `/meldung` takes `{}`, `{ergaenzung}` or `{eigene}`. With the run's draft
    already lying there, an empty body on an `offen` row only sets
    `uebernommen` — no second article; a body, or a row already taken over,
    is 409. It refuses 422 a find without a municipality
    (`FUND_OHNE_GEMEINDE`), one whose material retention emptied
    (`FUND_OHNE_MATERIAL`) and one the writer found too thin
    (`MATERIAL_GENUEGT_NICHT`).
  - `/ablehnen` empties comments and image texts IN THE SAME WRITE as the
    decision (`leereKommentare`) and discards an unpublished draft; a
    published article is never touched by a rejection. `/ablehnen` and
    `/weiterreichen` both refuse 409 `MELDUNG_IN_ARBEIT` while the find's
    article is past the draft (counter-check, approved, published): the row
    would leave the desk with the article still under it.
  - `/weiterreichen` creates the lead through a SYSTEM-level service, after
    the find was read with the caller's own — `recherchehinweise` keeps
    revisions — and the lead carries no wording (`buschtelefonFundAlsHinweis`).
  - `/gemeinde` `{gemeinde: uuid}` assigns an active municipality by hand,
    and refuses once a non-discarded Meldung exists.
  - **Every decision stamps `entschieden_am`**, because retention counts from
    it and a decided row without it is treated as old and emptied by the
    next run. `POST /redaktion/meldungen/:id/(publizieren|pruefung|freigeben)`
    therefore marks a still-open find `uebernommen` too
    (`markiereUebernommen`) — a status change made directly in the admin UI
    does not, and that find then lapses after fourteen days.
  - **Nothing a person wrote reaches a place the retention cannot reach**: a
    warning in `meldungen.zeit_warnungen` names the kind of finding only
    (the details are in `buschtelefon_funde.entwurf_bedenken`), a learned
    rule's `beleg` names the case as «Beitrag aus Facebook-Gruppe «X» vom …»,
    `buschtelefon_stand.ergebnis` names finds without their wording, and a
    failed chat revision writes a neutral sentence into `meldungen.fehler`,
    since a provider error can carry the prompt. The same holds for the run
    and the routes: a run's error lines are `fehlerSatz` (the desk's and the
    door's own sentences as they are, a model error as a fixed German
    sentence by class, anything else «Unerwarteter Fehler … Einzelheiten im
    Protokoll»), a route's foreign error is a neutral 502 `REQUEST_FAILED`,
    and the log gets the error's name and code (the routes also its
    status), never its message. The Flow «Buschtelefon
    abholen» is `accountability: activity`, so the operation's result is not
    copied into revisions.
  - `/meldung` does not call `lerne` — a take-over teaches nothing on any
    desk; the reject, the hand-up, the lead's verdict and a discard with a
    comment do.
  - The scheduled run acts as the system (`operations/buschtelefon-abholen`
    builds `ItemsService` without accountability — a run has no user); the
    routes act as the caller, and the collections carry no permission rows,
    so today the desk works for administrators only, like the Kanton desk.
- `POST /redaktion/suedanflug/:id/meldung` — the south-approach article, ONE
  model call per municipality: the month's row in the path, the municipality in
  the body (`{gemeinde}`), because one sheet yields one article per affected
  place. The wiring is in `index.ts`, the rest in
  `src/endpoints/redaktion/suedanflug.ts` and `src/redaktion/suedanflug.ts`.
  Three things it refuses rather than fudges: a municipality that is not
  `gemeinden.suedanflug` (422 — who is affected is the newsroom's judgement,
  and the article's whole point is „also über dieser Gemeinde"), a row without
  figures or without the month's PDF address (422 — the source line is built by
  code and carries exactly one address), and a second article for the same
  month and municipality (409). The figures come out of the STORED row, never
  from a fresh fetch: the article has to stand on what the editor saw when she
  pressed the button, and the revision watchdog is what notices when they move
  afterwards.
- `POST /redaktion/abstimmungen/:id/meldung` — the vote article, ONE model call
  per municipality: the Vorlage in the path, the municipality in the body
  (`{gemeinde}`), because one question yields one article per covered place.
  The wiring is in `index.ts`, the rest in
  `src/endpoints/redaktion/abstimmung.ts` and `src/redaktion/abstimmung.ts`.
  Four things it refuses rather than fudges: a municipality still counting on
  that day (422 — the rule the whole feed exists for, and the endpoint holds it
  a second time after the run), a municipality the dataset does not carry at all
  (422 — Riehen belongs to Basel-Stadt), a row without the canton's own address
  (422 — the source line is built by code and carries exactly one), and a second
  article for the same Vorlage and municipality (409). The figures come out of
  the STORED row, never from a fresh fetch: a vote day's rows move under the
  run's hands for hours, and the article has to stand on what the editor saw.
- `POST /redaktion/gemeinden/:id/news-url` — the one address the feed reads
  per municipality. Validated by READING the page first (`leseUebersicht`:
  template recognised, list non-empty), so a mistyped address fails the form
  with a German reason instead of becoming a row that errors every day at one;
  a successful save starts a run so the editor sees the page's items within a
  minute. Empty clears the field.

`src/shared/buschtelefon/` is the newest reader (11 November 2026) and the one
written against a CONTRACT instead of a measured source
([BUSCHTELEFON_SCHNITTSTELLE.md](BUSCHTELEFON_SCHNITTSTELLE.md), format
`buschtelefon-redaktion/2`): `typen.ts` holds its shapes and enums — and
`types/schema.ts` imports them, its first import, so the contract is defined
once — `parse.ts` is pure, `client.ts` owns the two GETs. Four rules of the
parser are worth knowing before touching it. Only an ENVELOPE that is not the
contract's throws (`AntwortFormatFehler`); a find that fails validation is
returned in `ungueltig` with its `folge`, so the bookmark passes it — in the
rejected first attempt one unstorable find blocked the feed. A nested entry
that fails (one image, one comment) is left out and declared in the find's
`kuerzungen`; an over-long text is cut and declared, but an identity or an
address (`kennung`, `link`, a url) is NEVER cut — that find is invalid, named.
The contract's privacy rules are enforced at this boundary, each declared
without the value: an `autor_name` without an `autor_rolle`, a first name that
is not one word, an image text under any status but `gelesen` become null.
And `tagInZuerich` is the only way a calendar day is taken from an instant —
`.slice(0, 10)` on a UTC timestamp printed a post a day early. `holeFunde`
follows `weiter`, throws on a failed FIRST page (that is where the run catches
`stand_zu_alt` and reads once more without `nach`) and returns what it read
plus `abbruch` on a later one; `jeSeite` lets the run store a page and write
the bookmark before the next is fetched. The fixtures are invented, like every
name in them.

`src/shared/abstimmung/` is the reader before that and adds no client at all: it
composes `shared/ods/`, because dataset 11990 on data.bl.ch is a dataset on the
portal this newsroom already reads every morning. `parse.ts` is the ONE place
the portal's spellings are known — `counted` as the string `"True"`/`"False"`,
the three `type` values, a Stichfrage's `answer` naming the winning side, the
two shapes of `date` — and `index.ts` asks the three questions the feed has: the
whole of one vote day in ONE export, the previous vote day, and that day's rows
for our municipalities only. The rules on top are pure and live in
`redaktion/abstimmunglauf.ts`.

`src/shared/euroairport/` is the reader before it and the smallest: `parse.ts`
pure (the overview table, the monthly sheet's text layer, and three checks that
report and never correct), `index.ts` for the two requests. **Its one departure
from the house style is measured:** the text layer comes from `extrahiereText`
(`shared/wochenblatt`) and NOT from `shared/pdf-text.ts`, whose column splitter
cuts this 841.8-pt landscape table in half at 420.9 pt and lost the quota and
the time window from all 31 day lines. Both take pdfjs from the same single
`unpdf` copy, which is the one thing `pdf-text.ts` exists to guarantee. There
is a test against the real August 2026 PDF.

The reader behind that feed, `src/shared/gemeindeseite/`, is the pattern for
any further HTML source: pure parsers per template family (`erkennung`,
`liste`, `detail`, `datum`, `url`, `text`, `robots`), tested against saved
fixtures, and one impure `erstelleLeser` that owns politeness — identified UA,
sequential requests, a per-host pause `robots.txt` may lengthen, disallowed
paths never fetched, redirects only within the site, charset-aware decoding,
size caps. Platform detection is by fingerprint in the HTML, never by host: the
newsroom's rule is that a rule holds for a kind of page, not for one
municipality. Since 18.09.2026 it reads TWO pages per municipality, and the
events templates are values of their own (`weblication_termine`,
`iweb_termine`, `backslash_termine`, checked before the news fingerprints):
measured over all ten registered municipalities, not one events page carries
the template of its own news page. The events window runs FORWARD — a news item
is past, an event lies ahead — and the event date never shares a column with a
publication date.

### The termin of an article, and what „wichtig" teaches

Since 22 September 2026 an article of the Gemeindeseiten and Veranstaltungen
desks carries a `termin` (`{ideal, ende, auftritte}`) and a `wichtig` flag —
what the Dorfkönig receives as SCHNITTSTELLE 1.4.0 (`redaktion/termin.ts`).
The run proposes both in the same call that writes the article and keeps the
proposal in `termin_vorschlag`/`wichtig_vorschlag`; the newsroom edits through
`POST /redaktion/meldungen/:id/termin` (validated with `pruefeTermin`, the same
check the Dorfkönig would apply; allowed on a published article, because the
Dorfkönig re-reads `/api/v1/artikel/{id}` daily). The LEARNING here is the
examples layer only: `redaktion/wichtigkeit.ts` loads the last twenty verdicts
of the desk — deviations first, desk-wide because taste is the newsroom's —
into the writer's user turn. It deliberately does NOT go through
`lerneAusEntscheid`: that learner distils `stufe: sichtung` rules, and
importance is a `text`-level judgement. A standing rule is typed by hand in
„Gelerntes" with `stufe: text` until the flips are numerous enough to justify
a learner of their own.

**A Blutspende is the one termin the newsroom fixed as a RULE** (30 September
2026): `planeDreiAufrufe` in `redaktion/termin.ts` — two weeks before the day
(the same weekday, else the reading day before), the Monday of the event's week
(a holiday moves it to the next reading day, a Monday event to the reading day
before) and the day itself, where the END time decides against the 10:00
reading time (a 17–20 h donation → the day; a Saturday or an unknown time →
the reading day before). Exactly three, no „sofort": the article is stored
with `wichtig: null` and `wichtig_vorschlag: null`, which is what keeps it out
of `ladeWichtigkeitSignale` — a `false` would teach the writer that blood
donations are unimportant desk-wide. Days already past when the article is
written are dropped. The route picks the rule by the row's template
(`nurEckdatenVorlage`), never by a host; the row itself is graded 4 by code in
`schreibeAnlaesse` (`kodierteStufe`), so the desk's grade-4 lead (30 days by
default) puts it forward in time for the first appearance, and no Sichtung
call is spent on it.

## Environment variables

`.env` locally (from `.env.example`), the `directus` service in the root
`docker-compose.yml` in Docker. Adding one means editing **three** files:
`apps/directus/.env.example`, the root `.env.example`, and `docker-compose.yml`.

Read them through `shared/env.ts` (`requireEnv` names the missing variable in the
error) — never `process.env` scattered across handlers.

`EDITOR_API_URL` and `EDITOR_HERKUNFT` are the newest two (17 September 2026) and
both are read with `optionalEnv`: empty means the editor door answers 503 and
names itself, never a silent yes. `EDITOR_HERKUNFT` must be the NAKED origin —
the editor mints the token with `audience: app.url` and its own `userinfo`
compares that against `new URL(app.url).origin`, so an External App registered
with a path (or a trailing slash) can never authenticate at all.

`BLOG_API_ABNEHMER_KEY` (23 September 2026) is the newest and follows
`SOKRATES_API_KEY`: `optionalEnv`, empty means the consumer's confirmation
answers 503 `nicht_konfiguriert` and every read stays open. It is a shared
secret with the Dorfkönig, travels in `X-Abnehmer-Key`, and is compared
timing-safe in `shared/schluessel.ts`.

`VERANSTALTUNGEN_API_KEY` (17 November 2026) follows `SOKRATES_API_KEY`
exactly: `optionalEnv`, read per request, empty means the events door answers
503 `nicht_konfiguriert`; travels in `X-Veranstaltungen-Key`.

`BUSCHTELEFON_URL`, `BUSCHTELEFON_CF_CLIENT_ID`, `BUSCHTELEFON_CF_CLIENT_SECRET`
and `BUSCHTELEFON_SCHLUESSEL` (11 November 2026) are the newest four, read by
`liesZugang` in `shared/buschtelefon/client.ts` with `optionalEnv`. The address
has a default (compose carries it, the `ZETTELKASTEN_URL` pattern) and must be
`https://host` without a path, or the client refuses it; the three secrets
empty means the run answers `nicht_eingerichtet`, names the missing variables
and is no error (the `CRAWLER_KEY` bargain) — but retention still runs, because
the duty to forget does not depend on the door. The door sits behind Cloudflare
Access AND a bearer key, so an HTML or redirect answer is classified before
anything is parsed (`BuschtelefonFehler.art`), and no message ever carries a
secret or a response body.

**Not everything configurable is a variable.** Which statistics portals are read
lives in `quellen` — one row per portal, `basis_url` for the address and
`konfiguration` (`{amt, bezirke}`) for the office it speaks for and the
`gemeinden.bezirk` values it carries figures about. Which dataset a portal
carries its VOTE results in lives there too
(`konfiguration.abstimmungen`, `20260918B` writes `11990` onto the data.bl.ch
row): a portal without it is not walked on a vote Sunday, and the run names it
rather than guessing an id. The EuroAirport's
south-approach feed is a `quellen` row for the same reason (`typ:
'euroairport'`), and its `konfiguration` carries the thresholds
(`{monatsschwelle: 40, jahresschwellen: [8, 10]}`) rather than the code or the
prompt — the newsroom moves its own threshold without a deploy. The migration
seeds that row **inactive**: whether this source is read at all is a person's
decision, not a deploy's, and the daily check only walks `aktiv = true`. A dataset already knows its
portal through `datensaetze.quelle`, and the daily catalogue check already walks
the sources one by one, so a list of hosts in the environment would be a second
truth about the same thing. The rule is a pure function, `redaktion/portale.ts`.
The whole picture for a second house is in [MEDIUM_ANLEGEN.md](MEDIUM_ANLEGEN.md).

## Types

`src/types/schema.ts` is hand-maintained, or regenerated by the bundled
**TypeScript Types** module in the admin UI (`extensions/.registry`, from
`directus-extension-ts-typegen`) — paste its output over the file. The frontend does
not import it; it generates its own types from GraphQL.

## Container boot

`docker/entrypoint.sh`, in order: `directus bootstrap` (installs on an empty
database; the project's own migrations are excluded via `MIGRATIONS_PATH`) → start
Directus → wait for `/server/health` → `directus-sync push` → `directus database
migrate:latest` (row data and unmanaged indexes, now that the model exists). It is
idempotent: a redeploy re-runs all of it against the existing database.
`RUN_SCHEMA_SYNC=false` skips the schema push **and** the data migrations — it means
"touch nothing".
