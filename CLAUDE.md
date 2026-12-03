# «Die Redaktion» — Monorepo Entry Point

Turns public data into local journalism. Sources are watched for new datasets;
when one arrives with figures per municipality, one article is drafted for each
municipality the newsroom covers. An editor reviews them, revises them by chat,
optionally sends them out to be counter-checked, and publishes. Published
articles are read by a separate downstream system, the **Dorfkönig**, through
the read-only API at `/api/v1/…` (`endpoints/api/`, contract in
[apps/directus/SCHNITTSTELLE.md](apps/directus/SCHNITTSTELLE.md)). Since 17
November 2026 a second, keyed door hands the collected EVENTS — unreviewed,
the moment a run read them, duplicates merged — to an outside events site
(`/veranstaltungen/v1/anlaesse`, `endpoints/veranstaltungen/`, handover in
`2026-11-17_anleitung_veranstaltungen_schnittstelle.md`).

Built from the standalone-AI-application template; the example feature it shipped
with has been removed.

**What makes this project different from a summariser:**

- Articles must still be correct in five years, so relative time references are
  checked, not merely discouraged — see `redaktion/zeitbezug.ts`.
- Every figure is checked against the data it came from. A percentage the model
  worked out for itself is flagged — `redaktion/zahlen.ts`.
- It has a **memory**. When the same statistic reappears next year, last year's
  articles and the rules learned from the editor's chat feed into the new run.
- **Complete, or declared — never a silent sample.** Whatever a model or a
  computed figure works from is either the whole source, or the gap is said out
  loud: as a "(N weitere …)"-line in the prompt, a note on the row, or a plain
  refusal to write. The newsroom's words, after finding a "Kantonsschnitt"
  computed from 400 of 3'524 rows: better to not solve a task and say so than
  to quietly work from a sample — readers live in these municipalities and
  know their numbers. Size caps guard prompts and storage, never arithmetic,
  and a cap that bites must be audible (the audit of 8 September 2026 closed
  every silent one; the pattern to copy is simap's `abgeschnitten`).

It is a **monorepo** — both apps live side by side under `apps/`. It is **not** an
npm workspace: each app is installed, built and deployed independently and has its
own lockfile. The root carries the shared pre-commit tooling, CI, and the
docker-compose file that runs the whole stack.

## The stack — fixed, not a suggestion

| Path                             | Purpose                                                        | Stack                                 | Port |
| -------------------------------- | -------------------------------------------------------------- | ------------------------------------- | ---- |
| [apps/directus/](apps/directus/) | Backend: data model, **all** server-side logic, scheduled work | Directus 11, TypeScript, Postgres 16  | 8055 |
| [apps/front/](apps/front/)       | Frontend: UI only                                              | Next 16 (App Router), React 19, MUI 9 | 3000 |

Data flows one way through one door:

```
   browser
      │  same-origin /api/* only (httpOnly session cookies, no tokens in JS)
      ▼
┌─────────────────────┐   Apollo Client → /api/graphql → Directus GraphQL
│     apps/front      │   fetch        → /api/…        → extension endpoint
│  Next 16 · MUI 9    │
└──────────┬──────────┘
           │ server-side only, with the user's access token
           ▼
┌─────────────────────┐
│    apps/directus    │  Directus 11 + one extension bundle
│  data + all logic   │──► Claude API (https, CPU only)
└──────────┬──────────┘
           ▼
      Postgres 16
```

## Hard constraints

These are requirements of the platform, not preferences. A change that breaks one of
them is wrong even if it works.

1. **Runs on a machine without a GPU.** No local inference, no CUDA, no model
   weights, no vector database that needs a GPU. If a feature seems to need a local
   model, it needs the Claude API instead.
2. **Claude API for every LLM call.** One client:
   `apps/directus/extensions/app/src/shared/claude.ts`. Never add a second provider,
   a second SDK, or a direct `fetch` to an inference endpoint.
3. **Runs with Docker.** `cp .env.example .env && docker compose up --build` starts
   the entire application. Anything a feature needs at runtime is a service or an
   environment variable in [docker-compose.yml](docker-compose.yml). The service
   names carry the `redaktion-` prefix and must stay unique **across the deploy
   host**, not just within the file — never rename one back to a bare `directus`,
   `postgres` or `front`. A PaaS that hosts several stacks puts them on one shared
   Docker network, and two stacks publishing the alias `directus` round-robin each
   other's requests: half come back `400` or `403 INVALID_TOKEN` from the other
   application's Directus. This project hit exactly that on its Dokploy host in
   August 2026 — the compose header carries the full story.
4. **Self-contained.** Postgres, Directus and the frontend are the only services. No
   Redis, no queue broker, no external cron host, no side-car. Outbound dependencies
   are enumerated below and adding one is a deliberate decision, not a commit.

   | Host                                        | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Adapter                                                                                  |
   | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
   | `api.anthropic.com`                         | every LLM call                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `shared/claude.ts`                                                                       |
   | `data.bl.ch`                                | open-data catalogue and records (no auth, documented API) — including dataset 11990, the vote results per Vorlage and municipality, read on a vote Sunday only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `shared/ods/`                                                                            |
   | `abstimmungen.bl.ch`                        | the canton's live publication of a vote day (Sitrox VeWork, where the portal's own `url_web` points): plain JSON under `/data/publication/`, the list of vote days and one file of every municipality's result per Vorlage, no key, no robots.txt. Read only on a vote Sunday, only for a day the portal already knows, because it carries the final figures hours or a day before dataset 11990 does (measured 27.09.2026)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `shared/abstimmung/vework.ts`                                                            |
   | `ogd-static.voteinfo-app.ch`                | the Federal Chancellery's open data for a vote day: one static JSON file per day, no key. Read only on a vote Sunday with a federal Vorlage, and only for WHETHER Switzerland accepted — the yardstick of «anders als die Schweiz» in the day summary; no national figure reaches an article. Since 29.11.2026 a SECOND file of the same host, `/v4/ogd/kommunale_resultate_JJJJ_MM_TT.json`: the communal Vorlagen of every canton's municipalities, as VoteInfo publishes them (listed on opendata.swiss; BL's municipalities deliver since November 2026). One request per run, only once the day is ready for the drafts; the only source of a municipality's own Vorlage — neither data.bl.ch nor abstimmungen.bl.ch carries one. **And, since 30.11.2026, read ON REQUEST by the public vote graphic** (`endpoints/grafik/`): for a Sunday from 22.10.2023 (the first day of the v4 communal file) up to today, the federal file, the CANTONAL file `/v1/ogd/sd-t-17-02-JJJJMMTT-kantAbstimmung.json` and the communal one — three GETs per load, with every figure of Switzerland, BL, BS, SO and the region's municipalities. A memory per day (60 s while counting, 6 h for a past day), single flight, two loads at once across all days, a 30-MB ceiling per file, counted on the body as it arrives  | `shared/abstimmung/bund.ts`, `kommunal.ts`, `voteinfo.ts`                                |
   | `lindas.admin.ch`                           | the Bund's linked-data service: the Federal Chancellery's table of Blanko-Termine is a LINDAS cube (`voting_dates`), asked through its public SPARQL endpoint once a day, one GET, answering CSV — every vote day with its type (genutzt, festgelegt with the number of Vorlagen, blanko, nationalratswahlen). `robots.txt` is a blanket `Disallow: /`; like amtsblattportal's it governs crawling pages, and the documented SPARQL service is the Bund's door for exactly this                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `shared/abstimmung/termine.ts`                                                           |
   | `data.bs.ch`                                | the same Opendatasoft platform for Basel-Stadt — registered but INACTIVE, so no request is made until a person switches it on. Measured 17.09.2026: identical paths and response shape, 361 datasets against 188, and Riehen and Bettingen are municipalities in its rows, not quarters                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `shared/ods/`                                                                            |
   | `www.baselland.ch`                          | the publication agenda — announcements the API cannot give — and the office's own web article behind an entry, read once per announcement for the mapping and the briefing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `shared/agenda/`                                                                         |
   | `bl-api.webcloud7.ch`                       | the DATA DOOR of www.baselland.ch — the Plone REST API the site's own Nuxt frontend reads (`apiUrls` in `window.__NUXT__`), answering JSON to `Accept: application/json` with no Cloudflare challenge and no robots.txt (`/robots.txt` lands on `/login`, 403). Two listing blocks of the start page, once a day at 12:00: the general Medienmitteilungen (`/startseite/ftw-news-newslistingblock`, tag BL-Home, and MEASURED to carry every Direktion's releases — VGD 19/19, SID 8/8, BUD 20/20, RR 25/25 over 100 items) and the Polizeimeldungen (`…newslistingblock-1`, NOT in the first). One detail GET per new item inside the window. The public page is only ever LINKED — it sits behind a Managed Challenge (4 of 8 HTML reads refused) — and this door never goes through the crawler                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `shared/kanton/`                                                                         |
   | `statistik.bl.ch`                           | tables the open-data portal does not carry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `shared/statbl/`                                                                         |
   | `crawler.wepublish.dev`                     | renders sport pages that refuse a plain request, and is the second door for any page a direct read cannot get (since 17.09.2026, see the note on refusals)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `shared/crawler/`                                                                        |
   | `www.binninger-wochenblatt.ch`              | the first registered weekly-paper archive — one host per Blatt, only archives an editor registered, read once a day                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `shared/wochenblatt/`                                                                    |
   | `www.lokalzeitungen.ch`                     | the platform hosting the Riehener Zeitung (and others) — the paper page links the current issue, the issue page links a paywall-free PDF from its title; only that free door is used                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `shared/wochenblatt/`                                                                    |
   | `www.wochenblatt.ch`                        | the Wochenblatt für das Birseck's e-paper listing — plain links to issuu readers, newest first, the slug carries number and date                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `shared/wochenblatt/`                                                                    |
   | `issuu.com`                                 | where that Wochenblatt's issues actually live — the reader page yields the `publicationId`, the anonymous `public.reader.download` API (the same call the reader's download button makes, answering only where the publisher enabled downloads) yields a signed S3 address for the original PDF; if the publisher turns it off, the run fails visibly                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `shared/wochenblatt/`                                                                    |
   | `bibo.ch`                                   | the BiBo (Birsigtal-Bote), on Localpoint's CMS — the listing page names its issues (embedded JSON until October 2026, a rendered list since — both are read), the reader page names the coordinates the PDF address is derived from                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `shared/wochenblatt/`                                                                    |
   | `files.localpoint.ch`                       | the BiBo's original PDFs — the same public address the reader's download button opens, no login                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `shared/wochenblatt/`                                                                    |
   | `amtsblattportal.ch`                        | every canton's official gazette plus the federal SHAB, in one documented API — published items need no credentials. The only source that covers the whole newsroom area whatever the canton — Riehen (BS) today, a Solothurn or Aargau municipality the day one is registered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `shared/amtsblatt/`                                                                      |
   | `bgauflage.bl.ch`                           | the building plans behind a Baselland permit, as plain images — the same public door the objection period opens, read only for a publication the newsroom acted on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `shared/amtsblatt/`                                                                      |
   | `www.simap.ch`                              | the joint public-procurement platform of the Confederation and the cantons — open search and detail endpoints, no key, a documented OpenAPI spec. Read once a day, anchored on registered procurement-office uuids and our own postcodes, never on municipality names (`simap.ch` without `www` answers 301)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `shared/simap/`                                                                          |
   | `zettelkasten-tuer.raumschiffenterprise.ch` | the REST door of the Zettelkasten, We.Publish's evidence-bound knowledge layer: both Basel gazettes since 2018, every row with the raw fetch it came from and a checksum, plus the canton's own PDF address per publication. Read with a bearer token, one request per gazette row an editor opens, organisations only — the `personen` rubrics never leave this adapter. Off without `ZETTELKASTEN_TOKEN`, and the desk says so                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `shared/zettelkasten/`                                                                   |
   | `buschtelefon.raumschiffenterprise.ch`      | the hand-over door of the Buschtelefon, We.Publish's reader of the villages' Facebook groups (Instagram and TikTok later): `GET /api/redaktion/v2/funde?nach=<folge>` and `…/v2/quellen`, format `buschtelefon-redaktion/2`, behind a Cloudflare Access service token AND a bearer key. Read once a day at 12:00 (13:00 and 14:00 are free retries on the same bookmark), GET only, no filter. What comes through is what private persons wrote — posts, read image texts, comments — so the rows carry no revisions and their material is emptied on a schedule. This project never reads Facebook itself. Off without the three secrets, and the desk names the missing variable                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `shared/buschtelefon/`                                                                   |
   | the We.Publish editor of this medium        | ONE request per entry from the editor: `/external-apps/userinfo` confirms the short-lived token a journalist arrives with and answers with their e-mail and permissions. Never polled, never read on a schedule. Off without `EDITOR_API_URL`, and the door says so (503)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `endpoints/redaktion/editorzugang.ts`                                                    |
   | an IMAP mailbox                             | where SMD delivers the two shows' transcript PDFs — one mailbox, two subject filters. Dedup runs against THIS database's own `source_subject`, never the mailbox's seen-flag, so a second deployment reading the same mailbox costs nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `dossiers/mailbox.ts`                                                                    |
   | `api.srgssr.ch`                             | the SRGSSR Audio Metadata API (OAuth2) — resolves a Regionaljournal story to its public MP3. Read with `optionalEnv`: missing credentials fail PER STORY as `resolution_error`, never as a crashed dossier                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `dossiers/srgssr-client.ts`                                                              |
   | `telebasel.ch`                              | two plain GETs per punkt6 episode — `robots.txt` allows `/sendungen/`, and the episode page carries one schema.org `Clip` per Beitrag with exact start/end seconds, so no model is needed to find the boundaries                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `punkt6/telebasel-client.ts`                                                             |
   | `swiss.basketball`                          | the association's own mirror of Basketplan — `/basketplan/showLeagueSchedule.do?…&xmlView=rss` answers one `<GameRSS>` per match, and its `robots.txt` allows everything. The ORIGINAL, `basketplan.ch`, bars us with a blanket `Disallow: /` on both hosts and documents no API (measured 17.09.2026), so that door stays shut and the code refuses it. One request per GROUP, once a day. `referees` is dropped at the parser's boundary and `findTeamById.do` is never called: both carry personal data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `shared/basketplan/`                                                                     |
   | the municipalities' own websites            | one host per municipality, only the pages an editor registered — the news page (`gemeinden.news_url`) and the calendars in `veranstaltungsquellen` (a LIST per municipality, not a column) — plus the detail pages they link and the same-site PDFs behind them — and, since 11.10.2026, the page of monthly speed-control sheets a `quellen` row of `typ: geschwindigkeitskontrollen` names (Reinach's `Geschwindigkeitskontrollen.php`, read at 06:00 with its PDFs, `shared/verkehr/`). Read once a day at 13:00, sequentially, the host's `robots.txt` honoured (crawl-delay, disallowed paths), a 429 raises that host's spacing for the rest of the run, never a redirect onto another site. Measured on the first nine: four CMS families, no bot wall                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `shared/gemeindeseite/`, `shared/veranstaltung/`                                         |
   | `www.riehenevents.ch`                       | Riehens offizieller Veranstaltungskalender — eine eigene Domain und ein eigenes CMS, aber der Kalender DER GEMEINDE, und darum `art: gemeinde` wie die neun anderen. Gelesen wird die Tuer, die die Seite selbst ruft (`/de/api/event` mit `dateFrom`, `dateTo`, `limit`, `offset`), TAG FUER TAG ueber das Fenster: eine Woche am Stueck verliert gemessen 6 von 14 Anlaessen. `robots.txt` ist das Drupal-Standardblatt und sperrt `/admin/`, `/core/`, `/search/`, `/user/…` — die Datentuer nicht. Der Crawler bleibt hier aussen vor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `shared/veranstaltung/drupal.ts`                                                         |
   | `www.blutspende.ch`                         | the national Blutspende SRK site — the ONLY door to the blood-donation dates, and measured on 30.09.2026 there is no API on it nor on the regional `blutspende-nordwestschweiz.ch` (one 1.5 MB page with all 380 dates, no filter). The national site has a search by POSTCODE with radius 0, server-rendered HTML: `…/blutspendetermine/terminliste?location_search_form[radius]=0&location_search_form[term]=4147` answers 40 KB with one row per date and a stable detail page per date (`/termin/<id>`, no prose). 4147 is Aesch BL and nothing else, while a NAME search returns 8904/8412/6287 Aesch and 4556/3703 Aeschi — which is why the ten source rows carry postcodes and no filtering by place exists. One request per municipality once a day, plus one detail page per new date; an empty postcode (Bottmingen) is a verified «keine Treffer», not an error. **Coverage measured on 30.09.2026 against the regional site: 9 of 10 municipalities identical, but PRATTELN's three dates (Kultur- und Sportzentrum, 4133) exist only on `blutspende-nordwestschweiz.ch` and are absent from the national search by postcode and by name** — if the newsroom wants them, the regional page is a second family to build, not a switch to flip. `robots.txt` is Drupal's standard and allows the path | `shared/gemeindeseite/liste.ts` (`blutspende_termine`), `shared/veranstaltung/detail.ts` |
   | `www.euroairport.com`                       | the ILS-33 usage statistics: how many of a month's landings came in over the south (runway 33) — one HTML overview page and one PDF per month, text layer, no auth. `robots.txt` bars `/admin/`, `/core/`, `/profiles/`, `/search/`, `/user/…` and the facet parameters; neither `/de/publikationen/` nor `/sites/default/files/` is among them, and there is no bot check. One request a day plus one per new month                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `shared/euroairport/`                                                                    |
   | `www.bzbasel.ch`, `www.schweizheute.ch`     | CH Media's two sites in the SMD dossiers — `sitemap/news.xml` (the last 48 hours) whose `news:title` IS the print title the dossier prints, and one article page per found piece for `isAccessibleForFree`. Read once per run for the pieces the dossier brought, never crawled, never through the crawler; `robots.txt` allows `*` (bz disallows `/suche?` and `/api/`, neither used)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `shared/verlage/`                                                                        |
   | `www.bazonline.ch`                          | Tamedia's BaZ in the SMD dossiers — `news.xml` lists six to eight own pieces a day under their ONLINE headline, so the article pages of the window are read once per run (a cookie round trip: 302 to itself with `entitlementToken`, then 200) for the print title (`articleTitle`) and the print lead (`description`); at most twenty pages a run, declared. `robots.txt`: `Allow: /` for `*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `shared/verlage/`                                                                        |

   The crawler is the one host we do not own the other end of, and it exists for
   a measured reason: the football association's Match Center answers `curl`
   with 403 and builds its tables in the browser, and Swiss Volley's Game Center
   streams its fixtures over RSC — its raw HTML holds the club name and nothing
   else. The service runs a real browser and returns Markdown. We identify
   ourselves, read only pages an editor registered against a club, and read each
   once a day. Since 17 September 2026 it is also the second door for any page a
   direct read cannot get — see the note on refusals below. `CRAWLER_KEY` empty
   means the sport features stay quiet and that door stays shut; nothing else
   notices.

   The portal is also _watched_, but only where it has to be. An inventory walks
   it once (`operations/portal-inventur`) and asks three questions per page: is
   this a municipality table, is it in the open-data portal, is it in the agenda?
   Only what answers yes-no-no is polled daily — everything else already reaches
   us through those two channels. The measured result: 88 branches exist, a
   handful need watching.

   `statistik.bl.ch` is the answer to a real gap, not a convenience: the
   open-data portal has no agriculture dataset at all, while that host publishes
   "Landwirtschaftsbetriebe nach Gemeinde" back to 2013 at a stable URL with a
   `?year=` parameter. There is no machine-readable form — `.csv`, `.xlsx`,
   `.json` all 404 — so `shared/statbl/` parses the HTML, which is Excel's
   "publish as web page" output and therefore regular. Nothing on this host is
   crawled or discovered: only a table whose URL an editor pasted is ever
   fetched, and afterwards only that same table, once a day, to see whether a
   new year has appeared.

   The agenda host sits behind a Cloudflare Managed Challenge. The connector
   identifies itself honestly, makes a handful of spaced attempts per scheduled
   run, and if all of them are turned away it says so on the source so a person
   can enter the entry by hand.

   The spacing is the part that matters, and it was measured. The challenge is a
   window, not a verdict: a cold process gets challenged once and is served
   normally four seconds later, but a bad patch outlasts that. Three attempts at
   a flat four seconds covered eight seconds of wall clock — which is how the
   06:00 run could report a bot check for a page that answered by hand all
   morning. The pause now doubles (4s, 8s, 16s, 32s) over five attempts, so a run
   spans a minute at a _lower_ request rate than before. That fixed it; the
   source has read all 44 announcements since.

   The **agenda host is not the gazette host** — do not confuse them.
   `www.baselland.ch` is the office's publication calendar; `amtsblattportal.ch`
   is the Confederation's gazette portal, and it is the FIFTH feed. Its
   `robots.txt` is a blanket `Disallow: /`, which governs crawling its pages;
   the documented API is used instead, identified, once a day, only for the
   municipalities an editor registered. Two things measured there are worth
   keeping: **the portal indexes publications two different ways and the sets do
   not overlap at all** — `municipalityId` (the BFS number) carries what is
   anchored to a PLACE, `municipalityZipCodes` carries what is anchored to an
   ADDRESS, and for Pratteln in August 2026 that was 14 rows against 65 with
   nothing in common. And **`municipalityName` is a trap**: the portal accepts
   it, answers 200, and silently ignores it — asking for "Riehen" that way
   returned Zurich fire bans.

   The workspace has sixteen WORKBENCHES in five AREAS and a gear — since 27
   September 2026 in two rows, because ten tabs no longer fitted in one and
   the last ones hid behind the scroll arrow. The areas, in the newsroom's
   order: **Gemeinde** (Gemeindeseiten · Veranstaltungen · Amtsblatt · Kanton) ·
   **Medien** (Wochenblätter · Regionaljournal · punkt6 · SMD) · **Daten** (data to
   hyperlocal · Sportresultate · Entsorgung · Verkehr) · **Buschtelefon**
   (Facebook-Gruppen · Instagram · TikTok, since 11 November 2026 — one desk
   shown three times, filtered by channel) · **Chefredaktion**, with
   **Gemeinden** and **Gelerntes** behind the settings gear at the end of the
   first row. The second row shows the chosen area's workbenches with their
   own counters; an area shows their sum, and a red revision counter beats
   the blue work count (`apps/front/src/lib/bereiche.ts`). A click on an area
   returns to the workbench last open there. Every workbench is a desk with a
   task; the two behind the gear are configuration. The **Blog** is neither —
   it is the result of all the others — so it hangs on one small link in the
   header instead. **Since 12 October 2026 it is a LIVE VIEW of the public
   API**: `components/ApiBlog.tsx` reads `/api/v1/artikel` through a
   session-gated GET proxy (`app/api/v1/[...pfad]`, only the reading paths and
   parameters, never `abnehmer`) and shows exactly what the Dorfkönig gets —
   the envelope's count, every article with its rubrik, source, termin and
   Prüfsiegel, and a 503 in the API's own words when `BLOG_API_OFFEN` is off.
   The newsroom's words: the internal blog should show everything the API
   releases, as one view. Before, it listed every Meldung of every status and
   a public page `/blog` showed the newest 200 published ones through
   `GET /redaktion/blog`; both were views of the rows, neither the API's, and
   both are gone — the public page by the newsroom's decision, the API being
   the one public door for ARTICLES. (Since 30 November 2026 there is a
   second public page that carries no article: the vote graphic `/grafik/<tag>`
   in the frontend, framable by anyone — `frame-ancestors *`, no session —
   over the public data door `/grafik/v1/abstimmung/:tag` of the bundle, which
   serves only VoteInfo's open data and a static swisstopo map. The map is
   generated at development time by `npm run karte` in the bundle from
   `api3.geo.admin.ch`; that host is never asked at run time. Since the same
   day the page shows the graphic and nothing else — one layout as wide as a
   phone, the newsroom's «weniger ist mehr»; the PNG for the briefing and the
   embed codes live in the workspace, behind «Grafiken» on the vote row of
   «data to hyperlocal» (`components/GrafikAusfuhr.tsx`, which reads the day
   through the thin proxy `app/api/grafik/[tag]`).)
   **The blog also has a THIRD reader, and it is a program.** The Dorfkönig
   fetches the published articles from `/api/v1/…` (`endpoints/api/`, convention
   `wepublish-rest/1`, contract in `apps/directus/SCHNITTSTELLE.md`). Three
   things are worth knowing before touching it. It is an extension rather than
   Directus' own `/items` door because the three fields a consumer needs are
   NOT columns: the municipality's slug (only the frontend had one), the rubrik
   (visible solely in which of five foreign keys is set) and the source (stored
   differently by every desk). `datengrundlage` is read for the source and
   never delivered — for a statistics article it holds the municipality's whole
   period slice as working material (measured slices run 50–100 rows). And the register in `endpoints/api/register.ts` drives the
   router AND the documentation, so a route cannot exist undocumented; the
   tests compare both directions. The switch `BLOG_API_OFFEN` is deliberate
   rather than a fallback: unset means the content paths answer 503 and the
   health says which of the two reasons it is.
   Measured while building it: statistics articles often carry NO source line
   in their text at all, so the address is derived from the dataset behind the
   run with the same `quellenlink()` the newsroom's own check uses — fishing it
   out of the prose returned null for every real article.
   Since 15 September 2026 every article also carries its **Prüfsiegel** and
   the **`medium`** the instance speaks for, and a RETRACTION is a message of
   its own (`/api/v1/korrekturen`). Three things about that are worth keeping.
   The seal is COMPUTED, never stored: the warnings, the counter-check, the
   signature and the provenance all lie in the row already, and a stored copy
   would go stale the moment a revision rewrote the text. `sortiereWarnungen`
   splits the one warning column by the check that wrote it, matching the
   exact wordings the writers build from (`redaktion/warnungen.ts`, the one
   place those faces live now) — an unknown warning lands under `weitere`,
   visible and uncategorised, never dropped. And the warnings themselves are
   German prose for the editor: they leave unchanged, a consumer SHOWS them
   and never reads a number back out of one. `medium` is added in `routen.ts`
   rather than in the pure projection, because it belongs to the instance and
   not to the row; unset means `unbenannt` and the door stays open
   (`CRAWLER_KEY`'s pattern). `/korrekturen` carries no `text` — what was
   pulled back does not leave the house a second time — and it reports only
   what `zurueckgezogen_am` actually stamps, so retractions from before that
   field existed are absent rather than dated by guess.
   **Since 22 September 2026 every article can carry a `termin`** — when it
   counts for the reader, and on which days the Dorfkönig should bring it
   (`redaktion/termin.ts`, contract version 1.4.0, proposed by the Dorfkönig
   on 21 September). `{ideal, ende, auftritte}`: the ideal day (the
   registration deadline, the first day, the day of the closure), the last day
   the article still makes sense, and the reading days in the briefing —
   at most five, none after `ende`; without a list the Dorfkönig falls back to
   its old rule, once on the workday before `ideal`. The newsroom's words:
   hand over the day; for an IMPORTANT event several appearances, the first
   announcement immediately, then the day itself, for a long exhibition also
   the last day a visit is still worth it; the newsroom must be able to change
   the proposal; nothing of it appears in the blog; and the system learns what
   the newsroom counts as important. Five things follow, each measured or
   decided. The proposal is written by the desks that carry dates —
   Gemeindeseiten and Veranstaltungen, and since 27 September 2026 the
   Wochenblätter too (the days found in the piece's summary and pages, the
   same `planeMitteilungTermin`) — in the SAME model call that writes the
   article: for an Anlass the dates are CODE from its own fields (`frist_am`
   before `anker_am` before `von`; `bis` or the last termin as `ende`; a
   Dauerangebot its NEXT occurrence from today, one day), for a municipal item the model picks them from the
   days code found in the wording (`alleDaten`), and a day not on that list is
   dropped with a warning — never delivered. A WASTE REMINDER carries one too
   since 28 September 2026 (contract 1.6.0), computed on the way out by
   `erinnerungsTermin`: ideal, ende and the single appearance are its
   `erscheint_am`, which `planeErinnerungen` already made the last useful
   newsletter day — without it the Dorfkönig read the collection day out of
   the text and expired a Sperrgut reminder on the morning the waste had to
   be on the street by seven. Only the judgement whether the
   event is IMPORTANT comes from the model (`wichtig`), and it is the one thing
   the newsroom's edit teaches. „Sofort" is not stored: it is the first
   reading day after `publiziert_am` (Mon–Fri, no Basel holiday), computed on
   the way out in `endpoints/api/projektion.ts` — an article lies on the desk
   for days before it goes out, and a past reading day is no appearance. The
   proposal is kept twice (`termin_vorschlag`, `wichtig_vorschlag`) beside
   what the newsroom sets (`termin`, `wichtig`, `POST /redaktion/meldungen/:id/termin`,
   editable after publication because the Dorfkönig re-reads `/artikel/{id}`
   daily), and the deviation is the learning signal: `redaktion/wichtigkeit.ts`
   reads the last twenty verdicts of the desk — taste is the newsroom's, so
   across all municipalities, deviations first, the cap declared — into the
   writer's user turn. No rule is distilled from a flipped switch yet: the
   decision learner writes `stufe: sichtung` rules, and importance is a
   `text`-level judgement; a rule for it is typed by hand in „Gelerntes" until
   the flips are numerous enough to measure. Measured on the first real
   article (22 September 2026): Münchenstein's Gemeindeversammlung came back
   `wichtig` with its day as the appearance — the Dorfkönig's own example.
   **Since 23 September 2026 the API also holds each consumer's BOOKMARK**
   (`endpoints/api/abholung.ts`, contract 1.5.0), because the Dorfkönig
   generated duplicate entries: `?seit=` is inclusive on a DAY, and a consumer
   that has to remember what it already has eventually forgets.
   `GET /api/v1/artikel?abnehmer=dorfkoenig` serves only what lies behind the
   consumer's confirmed Stand, oldest first, and the consumer confirms the
   last article of a stored page with `POST /api/v1/abnehmer/:kennung/abgeholt`
   — the one WRITE on this API, behind `BLOG_API_ABNEHMER_KEY` in
   `X-Abnehmer-Key` (the Sokrates pattern; `shared/schluessel.ts` is the gate
   both doors use now). Four things measured or decided. The Stand is
   `<publiziert_am>|<id>` of the last article, copied from the answer and
   never built from the consumer's clock. The cursor filters on the INSTANT
   alone: Directus allows no `_gt` on a uuid field, and the refusal took the
   whole process down (an uncaught throw inside knex's compile callback) — so
   a page is cut along whole instants instead (`schneideSeite`): one row over
   `grenze` is read to see whether the boundary falls inside a
   same-millisecond group, and such a group is held back whole or, when it is
   the entire page, delivered whole and declared by `anzahl`. Millisecond
   equality is safe because every writer of `publiziert_am` is JavaScript
   (checked on the live rows). `gemeinde` and `versatz` are refused together
   with `abnehmer`, `seit` only before the first confirmation — each would let
   the Stand skip rows, and a skip nobody asked for is the one thing the list
   must not do. An older Stand moves the bookmark back and re-delivers,
   deliberately: it is the consumer's only way to recover a loss. The row
   lives in `abnehmer` (`kennung` unique), read and written by this endpoint
   alone.
   The tab values are NAMES, not indices (`reiter === 'amtsblatt'`): the order
   was renumbered twice, and each time every `reiter === N` had to move with it. „Sportresultate" is the second feed and works
   the same way as the first: a source that publishes on its own schedule, watched
   daily. What differs is the shape — a statistic arrives once a year for every
   municipality at once, a match arrives every weekend for one club. Filterable
   by Gemeinde and Sportart, in THREE sections (`ordneSpiele`): the last five
   days' results with their reports standing OPEN on the page — a report is a
   short notice now, and hiding one behind a click cost six clicks every
   Monday — then everything still open, soonest first, with the played matches
   whose result the source has not yet published on top, because those are
   exactly what an editor is waiting for; then the Spiele-Archiv, where reports
   fold away behind a click again. Gemeinde and the report's status sit as
   chips on the match row beside the sport.
   „Entsorgung" is the third feed and the only one nobody watches: the printed
   Abfuhrkalender is registered once a year per municipality, read in one pass,
   and produces the whole year's reminders in advance — seventy-odd articles at
   a stroke, so the desk shows only the **next two** (`naechsteErinnerungen`)
   with „Jetzt publizieren" beside the usual „Freigeben", and folds the year
   away behind one click. The municipality blog thins the same flood
   (`blogOhneErinnerungsflut`): all of them are created on the same day, so all
   of them would otherwise sort above the journalism. Its unit of work is one
   calendar — pick it, read it, confirm its dates, write its year — so the tab
   shows one at a time rather than a directory of eighty-seven.
   „Wochenblätter" (the press review, `presseschau` in code) is the fourth
   feed and deliberately a DESK, not an archive: every municipality's weekly
   paper, watched daily at 09:00 through its public PDF archive. A new issue
   is inventoried by one Opus call into CANDIDATES — only the paper's own
   exclusive journalism, never what the municipality publishes itself (that
   arrives through the other feeds) — and they land on the editor's desk.
   She takes a candidate over (one short Meldung in own words, mandatory
   in-text attribution, a `#page=N` link straight to the piece), rejects it
   WITH A REASON — nicht relevant, Doublette, veraltet, falsche Gemeinde,
   andere + Kommentar — or HANDS IT UP (`weitergereicht`): a good piece she
   cannot verify today becomes a Recherche-Hinweis on the Chefredaktion desk
   instead of a Meldung. All three decisions are the learning signal, three
   times over: as EXAMPLES (the decided rows of the paper's last three
   issues ride into the next inventory's user turn, with reasons and
   comments, plus a Bilanz that counts what was left lying — undecided
   candidates are marked `verfallen`, never deleted, because "not worth a
   click" is the loudest form of "too many proposals"), as RULES (words —
   a reject comment, a hand-up Begründung, a chat instruction — are
   classified into `redaktionswissen` at once; a bare click only once it
   repeats twice and a model can name the class; see "Where the memory
   lives"), and as ACTION (a rule the editor armed with `wirkung:
   weiterreichen` lets the inventory hand a matching candidate to the
   Chefredaktion by itself — as a lead, marked `automatisch`, reversible with
   „Zurück auf den Tisch", and paused after two rejections in a row).
   Some pieces are PERLEN — curious AND of supra-local interest (the story
   the city of Basel wants too); the model proposes, the chief editor decides
   — ON THE CANDIDATE (`wochenblattkandidaten.perle`, null = pending on her
   desk), via POST /kandidaten/:id/perle, INDEPENDENT of whether a Meldung
   ever comes of the piece. A published Meldung carries a mirrored copy
   (`meldungen.perle`): the meldung-status hook stamps it at publish time,
   the endpoint updates one published already — unpublished still never
   carries a Perle, the hook guards it. Registration takes the newest
   issue and ignores the backlog forever. An issue whose PDF outgrows the
   Claude API's 32-MB request limit (issuu and Localpoint hand out the
   publisher's original — measured 34 MB and 58 MB) is inventoried from its
   TEXT LAYER, page by page — code decides the transport
   (`brauchtTextTransport`), and the per-page rubric headers keep the
   municipality assignment working without images (`entspreizeVersalien`
   un-spaces letter-spaced headers first). Source links are per connector:
   `#page=N` on a PDF, a path segment on an issuu reader (`seitenLink`).
   A paper may cover municipalities the newsroom does not: a candidate the
   model files under a foreign name is dropped by `parseInventar`, never
   refiled under the nearest covered municipality.
   One paper can cover SEVERAL municipalities (the Muttenzer & Prattler
   Anzeiger has two, `wochenblattgemeinden`): every candidate carries its own
   `gemeinde`, assigned by the inventory — the page index top-left where
   printed, the content where not (the front) — and correctable by the editor;
   the `kandidat-gemeinde` hook stamps corrections and they teach the next
   inventory. Wochenblätter also yield RECHERCHE-FÄHRTEN (mostly from
   Leserbriefe): leads for the newsroom's own reporting, collected in
   `recherchehinweise` — and NEVER published unchecked. The verdict
   (brauchbar / kein Hinweis + Kommentar) is a learning signal like the
   Perlen. The inventory proposes leads VERY sparingly (two to three per
   issue at most — a missed lead is acceptable, a dozen bland ones are not),
   and every verdict is checked against the source, not the summary: every
   candidate and lead links its page (`seitenLink`) and shows the original
   wording in a collapsible box (`seiten_texte` on the issue for candidates;
   a lead carries its page's text itself in `quelltext`, so it outlives its
   issue). „Chefredaktion" is the fifth tab and the SECOND desk: the leads
   and the pending Perle decisions live there with a count badge, and they
   deliberately survive new issues — the chief editor clears them by verdict.
   Since 16 November 2026 they lie on the desk for fourteen days and in its
   archive after that, uncounted (see „The fourteen-day window"). The Wochenblätter desk, by contrast, cleans
   itself twice over: FINISHED work vanishes immediately from the view
   (`bleibtAufDemTisch` — published, verworfen, abgelehnt and weitergereicht
   drop off; an übernommene Meldung stays while it is being edited), and when
   a paper's next issue is inventoried, the previous issues' UNDECIDED
   candidates are marked `verfallen` (`raeumeAlteVorschlaegeAuf`), a machine
   draft that nobody touched going with them — decided rows stay,
   they are the memory, and candidates with a Perle proposal are spared too
   (their verdict belongs to the Chefredaktion and survives new issues); the
   badge counts what the desk shows. A re-inventory diffs leads like
   candidates: open ones the new run no longer proposes are deleted, verdicts
   are never re-asked.
   **Since 27 September 2026 a PREVIEW lapses on its own day** — the
   newsroom's rule for every paper and every municipality: what a paper
   announces (the FC Sion coming to Arlesheim for a cup match) is over for
   the desk once the event's day has passed, while a REPORT of something past
   (the paper was there, it has pictures) is not held to that. The inventory
   files each candidate as `zeitbezug` `vorschau` · `rueckschau` · `keiner`
   and names the event's day as `anlass_am`, and that day is a FIND OF THE
   CODE: `parseInventar` keeps it only if `alleDaten` finds it in the title,
   the summary or the text layer of the piece's page and the next, read
   forward from the issue's date — otherwise the day is dropped with a hint
   and the candidate simply never folds. From the day after, an open preview
   hangs folded under „Vorschauen, deren Anlass vorbei ist" with every button
   it had (`ordneKandidaten` in `lib/presseschau.ts`, mirroring
   `vorschauVorbei`), the badge stops counting it, and the next issue lets it
   lapse like any other. Candidates read before that day carry null and never
   fold; „Neu inventarisieren" fills them in.
   **Since 22 November 2026 the inventory GRADES every candidate (1–4,
   `wochenblattkandidaten.vorschlag_wert`) and the 09:00 run writes the
   draft itself from the desk's threshold up** — the newsroom's wish: the
   relevance grades on this desk too, with a dial behind the gear saying from
   which grade a Meldung is pre-written, never published by itself, plus
   «Alle publizieren». The grade rides in the SAME Opus call (one more
   required field of `INVENTAR_SCHEMA`, so it costs no call); the threshold is
   the row `tisch: wochenblatt` in `tischeinstellungen` (threshold alone,
   default 3, seeded by `20261122A`). The writer moved out of the endpoint
   into `redaktion/presseschaumeldungen.ts` so the run, the bulk button and
   the click share it: `schreibeWochenblattEntwuerfe` takes every open
   candidate of each paper's NEWEST issue graded at or above the threshold
   that has no Meldung — over all papers, not only today's issue, so a
   lowered threshold and yesterday's cap take effect at the next run —
   highest grade first, twenty a run, the rest named. Three things hold it in
   place, all the Gemeindeseiten bargain: the candidate STAYS OPEN beside its
   draft («Übernehmen» only sets `uebernommen`, rejecting or handing up
   discards the draft), it teaches nothing, and nothing is published — there
   is deliberately no Auto-Publish switch for this desk. An ungraded
   candidate (read before that day; `parseInventar` also leaves a missing or
   out-of-range grade null) never gets a run draft. The desk sorts the
   highest grade on top (`ordneKandidaten`), shows the grade as a chip —
   filled where the run drafts it (`abSchwelle`) — and «Alle publizieren»
   (`POST /redaktion/wochenblaetter/publizieren`) is the one grip for every
   finished draft, `in_pruefung` excluded, each row through the status hook.
   **«Wochenblatt erfassen» left the desk the same day** and lives behind the
   gear in „Gemeinden" (`components/WochenblattErfassen.tsx`): registering a
   paper is a setting, not daily work. «Jetzt auf neue Ausgaben prüfen»
   stayed on the desk.
   **„Übrige Meldungen formulieren"** — „Alle Meldungen formulieren" until 22
   November 2026, when the run took the upper grades and the button was left
   with the lower ones (`POST /redaktion/wochenblaetter/formulieren`,
   202 + detached, polled through the GET of the same path) is the
   Gemeindeseiten bargain on this desk: a draft beside every open candidate of
   each paper's newest issue — not the folded previews, not one without a
   fact summary, at most twenty a click with the rest named — and the
   decision STAYS open. The draft teaches nothing; „Übernehmen" on it only
   sets `uebernommen` (no second article), rejecting or handing up discards it
   (`verwirfEntwurfZu`), and a published draft takes its candidate off the
   desk (`bleibtAufDemTisch`). The selection is `formulierbare` in
   `redaktion/presseschau.ts`, counted on the button by `formulierbar`.
   „Amtsblatt" is the fifth feed and the newsroom's THIRD desk. It is the
   only source that reaches every covered municipality WHATEVER ITS CANTON:
   the cantonal gazettes and the federal SHAB sit on one portal, so Riehen
   (BS) arrives through the same door as the nine Baselland ones — where the
   statistics portals are cantonal and silent about it. Nothing about that
   stops at the cantonal border: a Solothurn municipality such as Dornach
   would arrive the same way the day an editor registers one, and the
   newsroom covers none today (measured 17.09.2026 against
   `/api/v1/gemeinden`: ten municipalities, nine BL plus Riehen). Read daily at 07:00, two
   requests per municipality (see above), filed into six groups — Bauen,
   Handelsregister, Behörden, Grundbuch, Personen, Öffentliche Beschaffung.
   `personen` is not a topic but a property: those rubrics name private
   individuals, which is what lets one rule cover them all.
   **`beschaffung` is the one group two sources share.** Public procurement
   arrives from simap.ch (`shared/simap/`), collected by the SAME 07:00
   operation rather than a Flow of its own — that is what makes it cheap: its
   rows land in `amtsblattmeldungen` marked `quelle_typ: 'simap'`, so the one
   triage call per municipality judges the gazette's news and the day's
   tenders together at no extra model cost, and the desk, the three decisions
   and the per-municipality memory work on them unchanged. Two queries per
   run: one PER MUNICIPALITY over its registered procurement offices
   (`gemeinden.simap_vergabestellen`), and ONE over all cantons involved,
   matched locally by `gemeinden.plz` — the second is the one that catches
   what the CANTON or the Confederation builds in a covered municipality
   (measured: IWB tunnelling in Binningen, a Wärmenetz in Riehen), which the
   municipality itself never publishes. Basel-Stadt's gazette rubric `OB-BS`
   was moved into this group too, so a BS tender's two arrivals sit side by
   side and the editor rejects one as `doublette` — matching them on titles
   would be guesswork. Facts come at collection time, not on a click (a
   handful a week, and the tender deadline lives only in the detail);
   `plan_status: 'nicht_lesbar'` is what keeps these rows out of the
   plan-reading query and hides the documents button, since simap publishes no
   sheets. **Three things measured on 2 September 2026 and easy to get wrong
   again:** the procurement-office directory names NO canton, so its name
   search returns „Gemeinde Aesch LU" and two Reinach AG offices — every uuid
   in `simap_vergabestellen` was verified through the postcodes of its actual
   publications, and auto-resolution would file another canton's tenders here
   silently; the place-of-performance match must therefore anchor on the
   postcode, never the city name (Reinach AG 5734 vs. Reinach BL 4153);
   and the search REFUSES a filter-only request, which is why the second query
   carries the full `projectSubTypes` list as its quick filter. **And an EMPTY
   office filter is ignored, not refused** (measured 27 September 2026): simap
   answers `issuedByOrganizations=` with every publication in Switzerland.
   `20260918F` had seeded Allschwil's and Reinach's offices as bare uuid
   strings where the column holds `{id, name, typ}`, the run read `.id` off a
   string, and for nine days both desks received five pages of foreign
   tenders as their own. `vergabestellenIds` now reads both shapes and names
   what it cannot read, `fetchVergabestellen` refuses anything that is not a
   uuid before a request goes out, and `20260927A` put the data right and
   removed the untouched foreign rows (those naming neither the municipality
   nor its postcode).
   Volume was measured, and it decides the design: **12 publications a day over
   seven municipalities, eight of them commercial-register routine**. So one
   Sonnet call per municipality per run TRIAGES the day's titles — it SORTS,
   it never filters. Proposals sit on top, everything else is one click away
   (`tisch`), and `vorschlag = null` means "not judged", never "no".
   To what it proposed, the run reads the actual BUILDING PLANS
   (`redaktion/amtsblattlauf.ts`, Opus with the sheets as image blocks) — the
   one call in the project that looks at evidence rather than prose. That is
   also where a model would most readily invent a figure, so every finding must
   name the sheet it stood on, `parsePlanbefund` drops the ones naming a sheet
   that does not exist, and the list is capped at twelve (the first real run
   returned 24, half of them survey marks). The sheets themselves are bounded
   three ways — count, bytes, and PIXELS: the API takes nothing over 8000 px an
   edge, and scans compress too well for the byte cap to catch that (measured
   on Binningen 0275/2026 — an 8433-px sheet at 2.6 MB failed the whole
   reading with a raw 400). Oversized sheets are LEFT OUT, not resized
   (`shared/amtsblatt/bilder.ts` reads the header, no image codec in the
   bundle), the row keeps the count (`plan_blaetter`), and an article written
   from four of five sheets says so in a code-built Hinweis line under the
   source — the newsroom's rule: fewer sheets is fine, silence about it is not. It pays: a permit titled „4
   Mehrfamilienhäuser" yielded 16 flats, 27 parking spaces and the demolition
   of an existing house and pool; a Muttenz one revealed that the plans say
   Bahnhofstrasse 19 where the publication says 20. Only Baselland publishes
   its plans as plain images — Basel-Stadt and Solothurn keep theirs behind
   viewers we do not parse (`portal-ebau.so.ch` answers 401), so those links
   are SHOWN and not read, and `Unterlage.lesbar` is what tells them apart.
   For everything the triage did not propose, the editor gets the link and a
   button that reads the documents on demand — the same function either way.
   Three decisions like the press review (übernehmen · ablehnen mit Grund ·
   an die Chefredaktion), all three teach the next triage. **No Meldung is
   written without a person's decision.** The tab's badge counts the PROPOSALS
   plus what she already took over — counting the whole desk read "99+" every
   morning, because the desk deliberately keeps the rest. The desk also cleans
   itself (`darfWeg`): an undecided row with a passed DEADLINE goes, and so
   does anything the triage did not propose after seven days. A proposal
   without a deadline stays until decided — it is the queue, and deciding it is
   the learning signal. Decided rows are never deleted; they are the memory.
   The cleanup takes the run's own look-back window as a floor, and that is not
   decoration: with a seven-day window against seven-day retention, one run
   deleted 32 rows and re-fetched them minutes later, re-paying for the same
   triage every morning. The window is now two days.
   A gazette Meldung is also revised INLINE, like the match report, the press
   review and the reminder — it has no `lauf`, so the statistics queue cannot
   carry it. Without that fourth branch it sat at `verarbeitung: 'geplant'` for
   ever, which is exactly what happened. And the desk shows WORK, not history:
   a taken-over publication STAYS, with its Meldung rendered on the row, until
   that Meldung is published or discarded — because that is where it is edited
   (`bleibtAufDemTisch` takes the Meldung's status, exactly as the press
   review's does). Dropping the row the moment the article existed made it
   vanish under the editor's hands with nothing on screen to say where the
   article had gone.
   **The Vorgeschichte** is the one thing on this desk that comes from outside
   the project: what the Zettelkasten (`shared/zettelkasten/`) already holds
   about the same address or the same company, since 2018, both Basel gazettes,
   every row with the raw fetch it came from. Fetched once per proposed row
   after the plan reading (`redaktion/vorgeschichte.ts`, capped at 20 a
   municipality a run), and on demand through
   `POST /redaktion/amtsblatt/:id/vorgeschichte`. What it is: context for the
   editor, collapsed under the row, every entry linking the canton's own PDF.
   What it is NOT: material for a model. It is in no prompt, by decision — a
   model that reads eight years of entries about an address writes about them,
   and then the newsroom has published a dossier nobody checked. The whole
   judgement sits in `suchbegriffFuer`: an address, a parcel or a company is
   asked for, a NAME never, and what is not recognisably an organisation counts
   as a person. Four states are told apart on the row and on screen — never
   asked (`vorgeschichte: null`), nothing to ask (`suche: null`), not connected
   (no `ZETTELKASTEN_TOKEN`), and asked but failed. None of them is shown as
   "nothing found".
   Two things the articles do that nothing else does: they carry TWO built
   links (the official PDF and the documents), and they keep the names of
   natural persons OUT by default — an official publication may name a private
   individual, a piece of journalism decides that for itself, and
   `personenWarnungen` reports it when the model does anyway. A procurement
   article differs in exactly three places, all of them in the same module:
   it names simap.ch rather than a gazette (`quellenName`,
   `attributionsWarnung`), it carries one link instead of two, and it DOES
   name the winning company with its price — a firm is not a private person,
   and `personen` stays empty on those rows so the check cannot fire on it.

   „Gemeindeseiten" is the ninth feed and the FOURTH desk: what a municipality
   publishes on its own website. ONE address per municipality
   (`gemeinden.news_url`, edited in the Gemeinden card, the first ten seeded by
   `migrations/20260914A`), read daily at 13:00 — the newsroom's fixed time,
   after noon and before two. **The events calendar of the same site is read in
   the SAME run**, on the same host, with the same manners and out of the same
   detail budget — but since 20 September 2026 it is a feed and a desk of its
   own, and its unit is not a page entry. See „Veranstaltungen" below. The reader (`shared/gemeindeseite/`) recognises
   the page's template FROM THE HTML, never from the host — four families cover
   the nine sites (Weblication, i-web with a DataTables archive in one
   attribute, i-web cards, Backslash), an unrecognised page is a loud error on
   the municipality's own status line, and no municipality has code of its own. A page the server cannot get directly is tried through the crawler — the row says „Über den Crawler gelesen", the run's result names the host.
   The item's identity is its normalized list link; every new one is OPENED —
   the detail page, plus up to three same-site PDFs it links, text layer via
   unpdf — and stored whole, every cap declared on the row (`hinweise`,
   `text_abgeschnitten`, `anhaenge[].gelesen`). A first read of a page imports
   the last seven days, never the archive (three sites list their whole
   history on one page); a daily read looks back three days; detail pages are
   capped at fifteen per HOST and per run — ONE budget for the news page and
   the municipality's calendars together, because they sit on the same server,
   and handed out across them by DISTANCE FROM TODAY
   (`verteileDetailbudget`), never by a fixed order of the two: news first
   loses tomorrow's event to a notice from the day before yesterday, events
   first loses today's news to a Christmas market in November. It is the
   desks' own measure (`dringlichkeit`), so the budget buys what they would
   show at the top. The rest is counted for
   tomorrow, and a cap that bit is a HINT, never an error: it lands on
   `gemeinden.news_letzter_hinweis` and shows blue on the desk, because the
   page WAS read. Nine of ten municipalities wore an orange line on 18
   September 2026 and eight of them were working exactly as designed — which
   is how an editor learns to read past a status line. Dates were
   the measured trap: one list prints the visit date on every entry (the real
   day sits in a month-and-day badge without a year), one `<time datetime>`
   carries the year 2626 on every card, so a date has to be a real
   calendar day no later than next year or it is null — but an OLD date is
   old, not null: an i-web list carries its whole archive, and treating a
   2022 row as undated put 2020 minutes on the desk as news. Undated entries
   are never opened, only named by title in the run's result; a page with
   no dated entry at all reaches the municipality's status line — and the
   DETAIL page's full date beats a badge whose year was inferred. **The list
   names the item, the detail page has to PROVE it** (`shared/gemeindeseite/
   beleg.ts`, 28 September 2026): Binningen's news list — Backslash, not
   i-web — links eight of 33 entries to a TOPIC page that ignores the
   `…/news/<id>` at the end, so a construction notice was read as the page of
   all fifteen construction sites (6'265 characters, 26 PDFs, the notice
   itself nowhere) and the vote results as the results page with every
   voting document. A detail page counts only if it carries the list's
   teaser (`traegtAnriss`, first eight words in order — true on every saved
   correct pair, and nothing to check where a list prints no teaser). If it
   does not, Backslash is asked under the list's OWN address
   (`modulAdresse`: `<list>.html/<n>/news/<id>`, which shows every entry
   whatever it links); if that fails too, the row keeps the teaser alone,
   says so, reads no documents and names the list as its page. The i-web
   sites (Aesch, Pratteln) link every entry to `/_rte/information/<id>` and
   never hit this. Rows read before the check are recognised by their text
   (`falschGelesen`), read again inside the host budget, re-sighted, and
   their machine draft discarded. One Sonnet Sichtung per municipality
   and run sorts the new items (titles AND an excerpt — „Aus dem Gemeinderat"
   says nothing), steered by the desk's rules, this municipality's decisions
   and — where an item names days AHEAD — what the events desk already
   carries on them (`kalenderAbgleich`, 1 October 2026): a fact in the
   prompt, never a verdict, per day „kein Anlass im Veranstaltungskalender"
   or the titles the calendar holds that day, a day beyond the calendar's
   60-day read horizon said to be beyond it, and „kein Veranstaltungskalender
   erfasst" where none is. The days come from title, teaser, text AND the
   read attachments — Münchenstein's „Offene Turnhalle" named two Sundays in
   its text and all four on its three flyers, and the calendar none — and
   `alleDaten` reads „24.1." (digits, no year) forward since the same day,
   because that is how flyers print the first of a pair. The newsroom's
   decisions behind it, in its words: the grade stays the model's (no fixed
   grade for „missing from the calendar"); that a municipality publishes
   something as a notice already carries weight, and flyers behind it more,
   someone is making an effort to push an offer — so the entry names its
   attachments (`anhangNamen`), a count cannot tell a flyer from a
   Reglement; and the Abfuhrkalender cross-check that stood here before is
   RETIRED: the waste calendar is complete and correct by assumption, a
   waste notice is a Meldung only when a collection is cancelled or moved,
   which is a prompt rule and costs no calendar block. One appearance per
   date for an irregular series („jeden Freitag davor") was explicitly NOT
   made a rule — it is set by hand on the card. **Since 29 September 2026 the Sichtung
   GRADES instead of answering yes/no** (`redaktion/sichtung.ts`,
   `STUFEN_SCHEMA`): 4 wichtig · 3 klare Meldung · 2 möglich · 1 Routine,
   stored as `vorschlag_wert`, and `vorschlag` is that grade against the
   desk's THRESHOLD — one row per desk in `tischeinstellungen`
   (`redaktion/tischeinstellungen.ts`), the dial behind the gear in
   „Gelerntes" → „Tische". The newsroom's words: the desk was too strict, and
   in a holiday week it should carry more without anyone rewriting a prompt.
   The grade is the model's, the appetite the newsroom's: a lowered threshold
   re-sorts the desk at once (the workspace computes the same rule,
   `lib/tische.ts`), the run re-applies it every day (`gleicheSchwelleAb`)
   and writes the drafts for what moved up. Rückblicke and Fotogalerien with
   substance are grade 2 (the newsroom's word), so „Grosszügig" brings them;
   „Im Zweifel: nein" left the prompt with the bit — in doubt the lower grade,
   and nothing disappears. Three decisions, all learning, under
   `bereich: gemeinde`; the Meldung is written in own words from the whole
   text with mandatory attribution to the municipality, the source line built
   by code names the item's own page (`url_kanonisch ?? url`) and the read
   documents, and the verbatim-overlap check runs against the municipality's
   text — its press release in its words is not our reporting. No
   private-person check: a municipality names its office-holders by design.
   **Since 21 September 2026 the run WRITES those articles itself**, the
   same bargain the sport desk has had from the start
   (`redaktion/gemeindemeldungen.ts`, shared by the run and the button so a
   hand-triggered article and a written one are the same article): the
   newsroom said the feed had proven itself and it should be one click to
   publish. Four things hold it in place. Only PROPOSALS are written — what
   the Sichtung left lying stays there without an article, which is half the
   price and the newsroom’s explicit words. It teaches NOTHING: the three
   decisions are this desk’s learning signal and a machine draft is not one,
   so there is no `lerne(…)` on that path. The decisions therefore STAY on
   the row beside the finished article — without that, a proposal she does
   not want would offer only the discarding of its text, and the two signals
   that teach the next Sichtung (the reason, the hand-up) would be gone;
   rejecting or handing up takes the DRAFT with it (`redaktion/entwurf.ts`),
   never a published or counter-checked article. And the cap is audible:
   twenty per run, the rest named in `meldungenWartend` and carried into the
   next one. One more thing the first unattended run paid for: an answer that
   is not parseable JSON gets exactly ONE second attempt at the same prompt.
   While a person pressed the button that was a visible failure and a second
   click; now the run writes, and the same slip would cost the row every day.
   It is not the token limit — that raises an error of its own — and any other
   failure is not retried. „Alle publizieren" (`POST /redaktion/gemeindeseiten/publizieren`)
   is the other half of the same wish — one grip for every finished draft,
   `in_pruefung` deliberately excluded, each row still passing the status
   hook one at a time so a refusal names its reason instead of failing the
   whole grip.
   The desk cleans itself (`aufraeumAktion`): unproposed rows go after seven
   days, undecided proposals lapse to `verfallen` after fourteen — news is
   perishable, unlike a permit with a deadline. The Dorfkönig sees these
   articles as `rubrik: gemeinde` with `quelle_url` = the municipality's page
   (SCHNITTSTELLE.md). Rows carrying `veranstaltung_am` are the events of the
   old shape, before 20.09.2026: nothing arrives here with a date any more,
   and since 29 September 2026 the run retires them outright
   (`aufraeumAktion`, mirrored by `abgelaufen`) — waiting for their own day
   kept a Strick-Treff two months out between the news for nine days, while
   the events desk had carried the same Anlass since the switch.

   „Veranstaltungen" is the TENTH feed and the FIFTH desk, and it is the only
   one whose unit is not a row of its source. **An Anlass is a SERIES, not a
   calendar day.** The same thing on three days is one row with three dates —
   `shared/veranstaltung/schluessel.ts` builds a readable series key out of
   the normalised title and the venue (Backslash hands one out itself, as
   `serie:<id>`), `gruppiereAnlaesse` folds the entries onto it. Measured
   over ten municipalities on 19./20. September 2026, that is the difference
   between a desk and a flood: Arlesheim's calendar prints ONE LINE PER DAY
   and carried 402 of them, of which the coming week was 24 lines and eleven
   Anlässe.
   **The calendars are a LIST per municipality (`veranstaltungsquellen`), not
   a column**, and that too was measured rather than designed: Aesch and
   Allschwil print only official business on their own site — the village life
   is on Crossiety and on kallaender.ch — Pratteln's concert hall Z7 publishes
   its own, and Riehen has no municipal calendar at all (riehenevents.ch is a
   Drupal site of its own). A row carries its `art` — `gemeinde`,
   `plattform`, `ort` — and only the first has a reader today; the other two
   may be registered NOW, are created inactive, and say on the desk and in the
   card that nobody reads them yet. `migrations/20260919A` carried the nine
   existing `gemeinden.veranstaltungen_url` values into that table;
   the column stays hidden until the next release, because
   `docker/entrypoint.sh` pushes the schema BEFORE the migrations run and a
   column dropped in the same release would be gone before the migration could
   read it.
   **Ein Kalender muss nicht auf der Gemeindeseite liegen.** Riehens
   offizieller Kalender hat eine eigene Domain und ein eigenes CMS, und die
   Redaktion hat am 20. September 2026 entschieden, dass er trotzdem der
   Kalender der Gemeinde ist: `art: gemeinde`, gelesen wie die neun anderen,
   nicht eine Fremdplattform, die stillsteht. Seine Agenda baut ihre Liste
   erst im Browser — ihr rohes HTML traegt NULL Eintraege, ein Listen-Parser
   haette dort fuer immer „keine Eintraege" gemeldet. Also fragt der Leser
   die Tuer, die die Seite selbst ruft (`shared/veranstaltung/drupal.ts`),
   und `ueberDatentuer` ist, was die beiden Wege auseinanderhaelt. **Diese
   Tuer muss TAG FUER TAG befragt werden, und das ist gemessen, nicht
   angenommen:** eine Woche am Stueck liefert 8 Anlaesse, dieselbe Woche Tag
   fuer Tag 14, und die 8 sind eine echte Teilmenge; `offset` zaehlt
   VORKOMMEN, waehrend die Antwort Serien liefert, so dass Seiten einander
   ueberlappen und zugleich Luecken lassen (`limit=100` in zwei Abrufen: 58
   Serien, `limit=20` in neun Abrufen ueber denselben Bereich: 116). Zu
   blaettern hiesse hier, eine stille Stichprobe zu nehmen. Das Datum eines
   Eintrags ist der Tag, nach dem GEFRAGT wurde — die Antwort schreibt „So. 20. September" ohne Jahr —, und die Serie steckt in der id (`9838_486` ist
   der 486. Tag derselben Ausstellung), so dass die Gruppierung ohne Raten
   auskommt.
   **Not one events page carries the template of its own news page** (measured
   18.09.2026 over all ten). The four Weblication sites answer with the same
   Generator tag but a completely different list (the CMS's `formWork` event
   index, `#indexUL` with an iCal link per row, and it prints its date in four
   different places across the four sites), the i-web sites hang the whole
   calendar off `#anlassList` in the same DataTables attribute as the news
   table, and the Backslash site prints hCalendar. So `weblication_termine`,
   `iweb_termine` and `backslash_termine` are templates of their own, checked
   BEFORE the news fingerprints (the Weblication Generator tag would otherwise
   swallow four of them), and `leseUebersicht` refuses a page whose kind is
   not the one asked for — both pages sit on the same host, and a swapped
   address would otherwise look for months like a calendar that never has
   anything on.
   **The window runs FORWARD**, today to today+60 (`terminKandidaten`):
   Binningen's page carried 201 entries for the whole year, so without an upper
   bound one first read would put December's Christmas market on September's
   desk for three months. An event that has taken place never enters, and a
   running span (`von < heute ≤ bis`) does — that is what makes a last day
   visible.
   **The ANKER is the whole feature, and CODE computes it, in a fixed order**
   (`shared/veranstaltung/anker.ts`): abfuhr → platzhalter → ausfall /
   verschoben → gremium → frist → neu → einmalig → laufend (beginnt / endet) →
   abweichung / erinnerung / routine. Every step of that order was paid for by
   a measurement. **Abfuhr comes BEFORE the rhythm** because a waste date is a
   waste date whether it recurs or not — and such a row never reaches this
   desk at all: it is COUNTED by the run and not stored, because the
   Abfuhrkalender put it on the Entsorgung desk months ago. Twenty-one of them
   arrived on the first day, which is what settled it (Muttenz, Reinach and
   Allschwil have no Abfuhrkalender registered, so the keyword rule has to
   carry it alone and the run says how many it dropped). A **Platzhalter** is not an
   Anlass — Muttenz prints „Blanko-Abstimmungstermin" and „Reservetermin
   Gemeindeversammlung". An **Ausfall or a Verschiebung** stands in the title
   or in the text („ist leider abgesagt", „findet nicht statt", „wurde vom 19.
   auf den 26. September verschoben") and is a Meldung in its own right — a
   cancelled Gemeindeversammlung is news even though the meeting is not. **A
   CONDITION is not a cancellation** (19 October 2026): Riehen's „Mitmachtag:
   Gemüsefeld in der Stadt" promised the day „bei jedem Wetter" and reserved
   the cancellation for a storm, and the word „abgesagt" alone reopened the
   published Meldung on the desk as „fällt aus". `abgesagtOderVerschoben`
   reads sentence by sentence, and a sentence carrying a condition („bei
   starkem Unwetter", „falls", „sollte", „kann … abgesagt werden") does not
   count; „musste leider abgesagt werden" and „wurde abgesagt" still do, and
   the TITLE is read without the filter — „Jassabend – abgesagt" leaves no
   room for one. A
   **Gremium** is always a proposal, because of its Traktanden, and those live
   in a different place per CMS (i-web has a Sitzungsmodul with a table, the
   Backslash site links a sessions page, Weblication has only the entry — then
   the row says „Traktanden nicht verlinkt"). An **Anmeldefrist** is an anchor
   and it comes BEFORE the date: a Bastelnachmittag whose registration closes
   on Monday belongs on the desk the Friday before, the same arithmetic
   `planeErinnerungen` does on the Entsorgung desk. **And once that deadline
   has passed, the tip is no longer usable** (`verpassteAnmeldung`, the
   newsroom's refinement of 21 September 2026): nobody can register any more,
   so the row stops being a proposal and moves to „Weitere mit Anker" with its
   reason on it. `zugang: 'offen'` is the exception — where one can turn up on
   any day, a registration is an offer and not a gate. At `programm` and at
   `unbekannt` it demotes, because a `frist_am` only ever comes from a
   sentence that says „Anmeldung … bis", and nothing is thrown away: the row
   stays a click away and the run counts it (`fristVerpasst`). The **Vorschlagsfenster**
   was ten days (`VORSCHLAGSFENSTER_TAGE`), measured: less and a Tuesday
   evening event reaches the desk on Monday at one. **Since 29 September 2026
   the lead depends on the GRADE.** Every new anchored row is graded on FIRST
   SIGHT (`sichtungsKandidat` no longer waits for a window — the calendar is
   read sixty days ahead, and a Dorffest has to be known as important a month
   out, or it reaches the desk ten days ahead like a Jass evening), and CODE
   puts it forward when its grade's lead begins (`anlassVorschlag`,
   `imVorlauf`): grade 4 thirty days, grade 3 ten, grade 2 five — all three
   set per desk in `tischeinstellungen` beside the threshold and the
   Dauerangebote-per-week dose, and re-applied by every run
   (`gleicheAnlassSchwelleAb`); a missed registration deadline keeps its
   demotion whatever the grade. Cost-neutral: a row was graded exactly once
   before as well, only later, and `brauchtDetail` reads a grade-4 page a
   month out for the same reason.
   **The first run over all ten calendars (20 September 2026) read nine of
   them in 31 requests and produced 252 Anlässe** — 146 einmalig, 28
   Erinnerungen, 22 Routinen with 16 waiting as Dauerangebote, 13 beginnt, 10
   Gremien, 4 Ausfälle, 3 Abweichungen, 3 Fristen, 1 Verschiebung, 1 endet,
   plus 21 Abfuhren counted and dropped; Dornach and Riehen were
   named as having no calendar rather than looking quiet. **It also paid for
   three more rules.** An offer that is open daily but CLOSED one weekday is still
   `laufend`: Arlesheim prints its Grieshaber exhibition as one line per
   opening day, 52 of them, shut on Mondays, and the strict reading („every
   gap is one day") called it `seltener` — which would have kept its last day
   from ever becoming a last chance. A field whose whole value is punctuation
   is NO value (`oderNull`): the same calendar writes „Lokalität: -" where it
   has none, and a dash was reaching the desk as a place. And a value one
   character too long must be CUT AND DECLARED, never allowed to lose the row:
   Pratteln's „Lümmel-Wiesn" was refused whole because one string was 41
   characters in a 40-character column, so `kuerzeFelder` clamps the free-text
   fields to their column widths and names each one it cut on the row. Links
   are the exception and are never cut — a truncated address is the one error
   a reader can neither see nor check.
   **The rhythm decides only what is ROUTINE, never what is news.** Daily or
   weekly is routine; monthly or rarer is a reminder, because nobody has it in
   mind; a one-off is a proposal. A weekly rhythm tolerates holiday gaps
   (Reinach's Palais z'Nacht: 22.9., then 13.10.) — three dates at seven-day
   spacing with gaps allowed, one outlier tolerated.
   **A decided Anlass comes back only for news** (`oeffnetWieder`, 15 October
   2026): an Ausfall, a Verschiebung, a Frist or an Abweichung reopens it, but
   an Abweichung only on a date the row did not know. The forward window keeps
   revealing later dates, and with a third one the rhythm rule relabelled
   Riehen's Repair Café's 17.10. — the very date its published Meldung was
   about — as the Abweichung and put the row back on the desk, a published and
   a discarded article with it. The hint „Neuer Anker nach Entscheid" now stays
   on a reopened row until the newsroom decides again; the run used to
   overwrite it the next morning.
   **A routine is not waste, and that is why this desk has a third stack.**
   The Jass afternoon is exactly what a newcomer wants to know, so a routine
   keeps its row and carries a SWITCH: every six months
   (`DAUERANGEBOT_INTERVALL_TAGE` = 182) it is put to the Sichtung as a
   Dauerangebot, at most ONE per municipality per week
   (`DAUERANGEBOTE_JE_WOCHE`), longest wait first; „nie" takes it out for
   good; „jetzt vorschlagen" is a one-off grip that costs no model call. Such
   an article carries a „Stand: ‹Datum›, laut ‹Kalender›."-line, which is what
   keeps it true in the archive. **Since 27 September 2026 it is written as
   the EVENT on its next date** — „Am Dienstag, 13. Oktober 2026, öffnet das
   Palais z'Nacht …", what, where, cost, registration, and only the LAST
   sentence says it is regular („jeden Dienstag"). The newsroom's words: every
   few months, say that something is on today, even though it is a standing
   offer. So the writer is handed the next date (`naechsterTermin`, code) and
   the weekday pattern instead of the full list, which only invited a listing,
   and the termin is that one day, so the Dorfkönig brings it then.
   **The Sichtung sorts and NEVER downgrades for the organiser's sake.** That
   is the newsroom's explicit decision, taken on Pratteln's Kleidertausch of an
   independent party list: it is a small village, if something is on it is of
   interest, and a party connection is a FACT for the text, not a reason to
   demote. A downgrade needs a named reason and a rule may say so; the model
   may not invent one. **Two reasons are narrower than they look, sharpened on
   27 September 2026.** Cost and registration are NOT a reason while one can
   still register — put yourself in a resident's place: someone looking for a
   holiday course for their children is glad of the Schnupperkurs with a fee;
   closed means members only, or a registration already past. And a venue
   OUTSIDE is not a reason by itself: organised by a club or office of the
   municipality, or starting from a meeting point in it (a Reinach birding
   walk from a Reinach bus stop), it is village life. Only outside AND without
   a tie to the municipality demotes.
   **„Letzte Gelegenheit" is only for what one can drop in on.** An exhibition
   that has run for months is visited in a day, so its last day is a real last
   chance; a Lager, a Ferienpass or a course concerns only those who take part
   every day, and its end is nothing (`zugang`, `erkenneZugang`). The
   ANNOUNCEMENT of a Lager is an ordinary proposal — the distinction is
   between „it starts" and „it ends", not between kinds of event.
   The item's identity inside a calendar is its series key; the detail page is
   read ONCE per Anlass out of the host's shared budget, plus up to three
   same-site PDFs and, for a Gremium, the sessions page. **A row can be put
   forward before its page was ever read**, and that cost an article on 21
   September 2026: the run hands out its detail budget BEFORE it turns
   routines into Dauerangebote, and „Jetzt vorschlagen" has no run in between
   at all — so „MidnightSports Riehen" answered a click with „Der Beschrieb
   des Anlasses liegt nicht vor". The writing endpoint therefore reads the
   detail page ON DEMAND when the row carries no text, with the same reader
   and the same manners as the run and WITHOUT recomputing the anchor
   (`nachgelesenePayload`) — the editor has just decided on that anchor and
   wants her article, not a new classification. **And a page that carries no
   description is not always a dead end** (27 September 2026, two WBZ
   entries in Reinach with the same bare fields): where the title itself
   says what takes place — „Sonntagsbrunch im Restaurant Piazza" — the writer
   may make two or three sentences out of title, day, time, place and
   organiser (`nurEckdaten`, the card says so), and where it does not —
   „Kultur am Sunntig im WBZ mit Almi" — it answers `{"genuegt": false}` and
   nothing is written. That judgement is the model's; the refusals are
   three and told apart, because only one of them is worth a retry: the page
   could not be read (503, try again), it names only the key facts and the
   title says nothing (422), it names not even a day with a time or place
   (422). **And since 4 November 2026 a refusal is not the end, on ANY
   desk** — the newsroom's words after Reinach's „Turnerobe" (day, time and
   place known, no description, a title that says nothing to a model and
   everything to a local): everywhere there has to be the option to write
   the Meldung oneself or to add what the source lacks so the KI writes it.
   `redaktion/ergaenzung.ts` carries both, and every per-row `…/meldung`
   route reads them from its body (`leseBeitrag`). ERGÄNZENDE ANGABEN ride
   into the prompt as a block of their own, marked as the newsroom's and
   never to be attributed to the source; their digits count as handed, their
   days as possible termine, they make a row with no text writable, and they
   stay in `datengrundlage.ergaenzung` so a chat revision hands them over
   again — the hint «Mit ergänzenden Angaben der Redaktion geschrieben» sits
   on the article and lands under `weitere` in the Prüfsiegel. An EIGENE
   MELDUNG (titel, lead, text) costs no model call: the source line is still
   the code's, the time and link checks still run over a text by hand, the
   hint «Von der Redaktion selbst geschrieben» says that digits and wording
   were not checked against the source, and the text itself is kept as its
   own Ergänzung so a later revision treats the editor's facts as material
   instead of dropping them. Termin: by code where code plans it (an
   Anlass), else none — the card is where the newsroom sets it; `wichtig`
   stays null, so nothing is learned from a text nobody judged. Neither
   path teaches: facts are not a rule, and the decision on the row is still
   «übernommen» like any other. Not on the desks the run writes whole
   (Sport, Entsorgung, Statistik). **A detail page can send the
   reader UP to the calendar, and that is not the page** (measured on Reinach,
   27 September 2026): a date's page answers 302 to `../index.php` once the
   date has passed, and read as the Anlass it handed over the whole calendar
   as description, the overview as canonical address and the site's how-to
   PDF as the Anlass's document — which then stood in an article's source
   line. `leitetAufUebersicht` (`shared/gemeindeseite/url.ts`) refuses such a
   landing in both detail readers, the row's `url` moves with the dates to the
   page of the NEXT one (`naechsteSeite`), and a row already misread is
   recognised by its canonical address being an ancestor of its own page
   (`falschGelesen`): the run reads it again, and until then `anlassFakten`
   hands on none of its text, documents or address. A place outside the
   municipality is DECLARED (`ort_ausserhalb`), never a silent exclusion —
   Binningen's Suppentag is in Bottmingen and is still Binningen's village
   life. The Sichtung is ONE Sonnet call per municipality and run, over the
   anchored Anlässe in the window plus the Dauerangebote due, steered by the
   desk's rules, this municipality's decisions and, as CONTEXT rather than as
   an exclusion, the titles the municipality's own news page carried in the
   last fourteen days. Three decisions, all learning, under
   `bereich: veranstaltung`. The desk cleans itself
   (`aufraeumAnlass`), and its first rule is the newsroom's own words: **vorbei
   ist vorbei.** An Anlass whose last known day has passed leaves, whatever its
   anchor and whether or not it was ever proposed — a desk nobody touched for a
   few days must not fill up with events that already happened. What was a
   proposal or carries a switch LAPSES and stays as memory; the rest is
   deleted, having asked nothing and holding no lesson. After that the older
   rules still apply: a proposal lapses the day after its anchor, an unproposed
   row goes after 21 days without the calendar (`RUHEND_TAGE`), and a decided
   row is governed by its Meldung, not by this. The Dorfkönig sees these articles as
   `rubrik: veranstaltung` with `quelle_name` = the calendar's name — a
   concert in the Z7 is not a „Gemeinde ‹Name›"-source, which is why the old
   promise that events would keep coming through `rubrik: gemeinde` was
   broken deliberately and with a version number (SCHNITTSTELLE.md).
   **Since 30 September 2026 the desk also carries the BLUTSPENDE dates, and
   they are the first calendar that is not the municipality's:** `art:
   organisation`, one source row per municipality whose address is the
   postcode search of blutspende.ch (radius 0 — 4147 is Aesch BL and nothing
   else, where a name search returns three Aeschs and two Aeschis), the
   template `blutspende_termine` recognised from the HTML like the others.
   Four rules are code and each was decided with the newsroom. Every date is
   its OWN Anlass (the page's id is the series key), because the January and
   the September donation are two articles with three appearances each, not
   one series. The page carries no prose, so `nurEckdatenVorlage` names the
   family and everything follows from it: no generic detail fallback (it would
   make the whole page the description), an empty postcode is a verified
   «keine Treffer» — neither an error nor, since 19 October 2026, a hint on
   the row (it stood as a blue line on the desk; the newsroom: that is
   normal, some places have few dates) — one read of the detail
   page is enough (`brauchtNachlesen`), the grade is 4 by code without a
   Sichtung (`kodierteStufe`), and the termin is `planeDreiAufrufe` — two
   weeks before, the Monday of the week, the day — with `wichtig: null` so
   the Dorfkönig brings exactly three and the writer learns nothing from it.
   The article attributes to the organisation („laut Blutspende SRK Schweiz")
   and names the regional service as `veranstalter`; `quelle_url` is the
   date's own page, which links the reservation — that host
   (`blutspende-trs.ch`) is never fetched.

   „Kanton" is the ELEVENTH feed and the SIXTH desk (29 September 2026): what
   the canton of Basel-Landschaft and its police say ABOUT a municipality —
   which is neither `gemeinde` (the municipality itself) nor `amtsblatt` (the
   official publication), so it is a rubrik of its own for the Dorfkönig
   (contract 1.7.0). The newsroom's decisions, in order: only items that NAME
   a covered municipality (a code pre-filter with word boundaries,
   `gemeindeTreffer` — the same one the broadcasts use, so „Aeschenplatz" is
   not Aesch); one row PER MUNICIPALITY NAMED, each saying which others the
   notice names (`gemeinden_genannt`); the 12:00 run writes the drafts itself,
   the Gemeindeseiten bargain; and `nur_erwaehnt` is this desk's own reject
   reason — a list of twenty municipalities is not a notice about Aesch, and
   that is the lesson the Sichtung has to learn here. **The Sichtung sees the
   passages that name the municipality, not only the beginning** (19 October
   2026, `redaktion/auszug.ts`): it judged the Regierungsbulletin of 13
   October from its first 400 characters — the naturalisations — and wrote
   „Allschwil wird im Bulletin nicht genannt", while the 100th birthday of an
   Allschwil resident stood at character 3'000 and the writer, handed the whole
   text, made the right Meldung of it. `auszugMitFundstellen` appends a
   window around every whole-word find of the name beyond what the beginning
   shows, three at most, the rest counted; the SMD Sichtung, asking the same
   question, uses it too. Three things measured
   before a line was written. The general list IS complete for the
   Direktionen (every one of their releases over 100 items), so the five
   „Aktuelles" pages are not watched; the Polizeimeldungen are a list of their
   own. The public site is behind a Cloudflare challenge, but its own frontend
   reads a Plone REST API (`bl-api.webcloud7.ch`) that answers JSON without
   one — the riehenevents precedent, „the door the page itself calls" — so
   `shared/kanton/` reads that and the public page is only ever linked; the
   client refuses any other host. And `effective` on 3 of 100 items is 1969,
   so the date comes from the detail's `news_date` and the list's stamp is
   only the fallback, said on the row. A press release carries no teaser
   (7/100) and the police notice's lead lives ONLY in `description`, so every
   new item in the window is opened (~2 a day) and the teaser is prepended
   where the blocks do not repeat it. Items naming no municipality are not
   stored (`gemeinde` is NOT NULL) and are opened again tomorrow inside the
   three-day window — bounded by the window, cheaper than a row without a
   home. A police notice is written about the PLACE and the EVENT, never a
   named person: the prompt says so and `polizeiPersonenWarnungen` checks
   capitalised bigrams of the SOURCE text against the article (heuristic, a
   warning, never a block — measured, the police names almost nobody). The
   run's cleanup is the municipal one's (7 days unproposed, 14 undecided),
   mirrored in `lib/kanton.ts`. Identity is `(url, gemeinde)`, a composite
   unique in `migrations/20260929A-kanton.mts`, which also seeds the
   `quellen` row (`typ: kanton`, the two lists and the public host as
   `konfiguration`); the 06:00 catalogue walk skips that type silently
   because its own Flow «Kanton pruefen» carries it.

   **„SMD" is the THIRTEENTH workbench and the EIGHTH desk** (12 October
   2026, in the Medien area): what OTHER media write about a municipality,
   delivered as the Schweizer Mediendatenbank's daily dossier of the
   newsroom's saved search «gemeinden» — one mail at 14:30 (measured over
   fourteen days: 14:30 or 14:34), one PDF of every piece of the last 26
   hours naming a searched municipality. Six dossiers of 6–11 October 2026
   were measured before a line was written, and two findings decide the
   design. **A BLOG is not a document.** bz's «FCB aktuell», «Blaulicht
   Region Basel» and «Regiosport-Aktuell» and schweizheute's
   «Wetter-Newsblog» arrive WHOLE every time one entry changed: 8 of 65
   documents, 200 of 278 pages, 1'071 entries of which 528 were distinct and
   49 new AND naming a municipality — the FCB blog came on 9 October with 175
   entries on 36 pages, 9 of them new and none naming a municipality, so the
   dossier of 10 October (38 pages) held exactly one article. `shared/smd/`
   cuts the PDF by its TABLE OF CONTENTS (one line per document with the page
   number, every page headed `© Medium Datum`), recognises a blog by its
   timestamped entries (`HH:MM Uhr` over `D. Monat`) and returns them; the
   desk keeps only entries inside a three-day window (`BLOG_FENSTER_TAGE`,
   older ones are archive, counted and never stored) that NAME a covered
   municipality with word boundaries (`vorfilter`, the broadcasts'
   `gemeindeTreffer` — SMD's own search matches inside words). Identity is
   `(schluessel, gemeinde)`: medium, day and title — for an entry blog, day,
   time and title — normalised, so the 26-hour overlap and a blog brought
   whole again are one row. **The PDF carries no URL, and the newsroom wants
   the reader sent to the medium's own page, labelled «(Abo)».** That is
   `shared/verlage/`, two publisher doors, both measured on 11/12 October
   2026 and both reachable from Node: CH Media (bzbasel.ch, schweizheute.ch)
   publishes `sitemap/news.xml` whose `news:title` IS the print title the
   dossier prints — 7 of 7 pieces inside the 48-hour window matched exactly,
   a blog matches its permanent page — and the article page is read once for
   `isAccessibleForFree`; Tamedia (bazonline.ch) lists the ONLINE headline,
   which differed from the print title in nine of nine cases, but its page
   carries the print title (`articleTitle`) and the print lead
   (`description`) word for word and the sitemap holds six to eight own
   pieces a day — so every URL of the window is read once per run (a cookie
   round trip, not a bot wall) and compared on title or lead. Matches are
   EXACT after normalisation, never a similarity score; a page cap per run
   (thirty) is declared on the row and in the result; the searcher refuses
   any host the table does not name, and never takes the crawler. Everything
   else — Neue Fricktaler Zeitung, Surprise, Migros-Magazin, Radio Central,
   rsi, kultur-tipp.ch — has no door, and the source line says
   **«(Artikel nicht online verfügbar)»**: the newsroom's words of 12 October
   2026, towards the reader it is then as if we had read it in the printed
   paper. The label «(Abo)» is set where the page says it is paywalled or did
   not say (the bz piece), and left off only where it said the piece is free
   (the BaZ volleyball report). The editor may set or correct the link by
   hand (`POST /redaktion/smd/:id/link`), and a draft's source line follows.
   The rest is the Kanton desk's shape, reused rather than copied: one row
   per municipality named, one Sonnet Sichtung per municipality in packets
   with the broadcasts' HANDELT-versus-ERWAEHNT question (a results list
   with twenty clubs is not a piece about Aesch; a police blurb the medium
   only passes on reaches the desk through other feeds), examples per
   municipality keyed on the MEDIUM, three decisions under `bereich: smd`
   with `nur_erwaehnt` as the lesson, cleanup after seven and fourteen days.
   **Since 22 November 2026 the Sichtung GRADES (1–4) and the run writes the
   draft of every proposal** — the newsroom asked for the same as on the
   Wochenblätter desk. `smd_beitraege.vorschlag_wert` is the grade
   (`STUFEN_SCHEMA`, the Gemeindeseiten shape), `vorschlag` that grade
   against the threshold of `tisch: smd` (threshold alone, default 3),
   re-applied by every run (`gleicheSmdSchwelleAb`) and computed the same way
   by the workspace (`vorgeschlagen` in `lib/smd.ts`), so the dial shows at
   once. HANDELT is grade 3 or 4, «more than a name but not the main thing»
   2, ERWAEHNT bloss 1; „Im Zweifel: nein" left the prompt with the bit.
   `schreibeSmdMeldungen` drafts twenty GRADED proposals a run, highest grade
   first, the rest named — a row read before that day carries no grade and
   keeps the click, so the first run wrote no backlog. It teaches nothing,
   and nothing is published by it: «Alle publizieren» on the desk is a
   person's grip, and there is deliberately no Auto-Publish switch here.
   **The Meldung itself** — from the run or on the click
   (`redaktion/smdmeldungen.ts`): own words, the medium named in the text
   (`attributionsWarnung` accepts the domain and the house's short names —
   «bz», «BaZ», «Basler Zeitung»), digits against the piece, absolute dates,
   the 8-gram overlap check against the piece, and the source line built by
   code. For the Dorfkönig
   these articles are `rubrik: presseschau` with the medium as `quelle_name`
   and the found page as `quelle_url`, null where none (SCHNITTSTELLE.md
   1.9.0). Two things the newsroom has to do on its side: the saved search
   names Arlesheim, Aesch, Riehen, Münchenstein, Pratteln, Binningen and
   Bottmingen — Allschwil, Muttenz and Reinach are missing from it — and a
   dossier that failed to process stays as a `fehlgeschlagen` row rather
   than being fetched again for ever.
   „Regionaljournal" and „punkt6" are the sixth and seventh feeds, ported from
   the sister project shufschmid/regionaljournal (same template, same
   conventions). SMD mails a transcript PDF of each show into one mailbox; the
   Regionaljournal's stories are resolved against the SRGSSR Audio API, punkt6's
   episode against telebasel.ch — whose page carries one schema.org `Clip` per
   Beitrag with exact start/end seconds, which is why punkt6 needs no model to
   find its boundaries where the Regionaljournal does. The whole of `dossiers/`
   and `punkt6/` came over UNCHANGED and is meant to stay that way: the next fix
   over there should be a copy, not a merge. Everything this newsroom added
   lives in `redaktion/sendung.ts` and `redaktion/sendunglauf.ts`.
   **A broadcast has a SHAPE, and the Sichtung has to respect it.** The show
   opens by trailing every topic in one breath („… Das Land zahlt weniger …
   und: temporäre Kunst in Bottmingen"), covers each one at length later, and
   sometimes recaps at the end. So a municipality is typically named THREE
   times, and only the long passage is the story — which is why
   `beitraegeAusEdition` gives every topic its own slice of the transcript
   (`beitraegeAusPunkt6` always did). Handing the main contribution the whole
   text instead judged every „Ausserdem" topic twice: measured on 22
   candidates, SIX were duplicate pairs, and the copy from the full text
   carried no timestamp, so it pointed at no passage at all. The main
   contribution keeps everything the topics do not claim — that is where the
   stories the show never listed live, and they are worth real money (Tempo 30
   in Münchenstein, the Muttenz tram rebuild, the southern approach flights
   over Allschwil had no topic entry of their own). The trailed sentence stays
   there too, and the prompt's „HANDELT von" versus „ERWAEHNT bloss" is what
   keeps it from becoming a candidate.
   **One thing this bundle forced a change on.** The sister project imports
   `pdfjs-dist` directly and works around the extension bundler by resolving
   `pdf.worker.mjs` by hand — the build folds everything into one `dist/api.js`,
   so pdfjs's own guess points at a file that lives only in `node_modules`. That
   cannot survive here, because this bundle already carries `unpdf` (the waste
   calendar reads its PDFs with it), and unpdf ships its own inlined pdfjs. Two
   copies met: `The API version "5.7.284" does not match the Worker version
"6.1.200"`, and every dossier failed — while the Vitest suite stayed green,
   because it runs against un-bundled source. `shared/pdf-text.ts` now takes
   pdfjs from `unpdf/pdfjs`, `pdfjs-dist` is gone from the bundle, and there is
   exactly one copy and no worker file. **Only a real `docker compose build`
   plus one processed dossier proves this; no test can.**
   Four fixes originated HERE and belong in the sister project as copies.
   First: telebasel.ch renders the NEWEST episode only as the archive page's
   hero, never in the vertical episode list, so the current Sendung could never
   be resolved — hit on the 31.08. dossier, and structural, because a
   transcript normally arrives before the next episode airs.
   `telebasel-client.ts` now reads the hero's share modal
   (`share-data-element`) as a fallback. Second: both `imapConfigFromEnv`
   functions now REQUIRE their subject filter — the mailbox is shared between
   several saved searches, and an empty filter used to mean "ingest
   everything": a Directus process whose environment predated
   `PUNKT6_IMAP_SUBJECT_FILTER` (env vars load at process start, a `.env` edit
   needs a restart) turned 14 Regionaljournal/Gemeinden mails into failing
   punkt6 dossiers before anyone noticed. Third: telebasel.ch publishes a
   fresh episode page WITHOUT its schema.org Clip blocks and adds them later
   (measured: the 31.08. page had video but zero `hasPart` ~17h after airing,
   the 30.08. page carried five) — so an episode that resolves with zero
   segments and a broadcast younger than three days keeps its dossier
   'pending' ('wartet' in the result): the edition already shows video and
   transcript, the daily run retries for the markers at no model cost, and the
   municipality Sichtung waits for the real Beiträge instead of judging one
   whole-show blob. After three days the unsegmented edition is final.
   Markers that DO exist are checked against the transcript before they are
   trusted: the web cut can be a DIFFERENT edit than the broadcast (measured
   the same day: an episode titled „31.08." carried next-day stories, one of
   five markers matching — the transcript had no Superblocks, no KSBL, no
   Hollywood). The lead call answers `passt` per Beitrag, and when most
   slices do not fit their headline the segmentation is rejected wholesale
   (`resolveBeitraege`) — confidently wrong chapter titles with wrong jump
   marks are worse than none. Rejection happens only on the model's explicit
   word; a failed lead call degrades to "no leads", never to "no
   segmentation". The daily retry resolves BY DATE from the archive page, so
   an episode re-published under a new id is found automatically. The
   Sichtung itself (`redaktion/sendunglauf.ts`, this project's own code) now
   diffs on reprocessing like the press review: an edition's OPEN candidates
   are replaced, decided ones stay and are never re-asked.
   Fourth: **SMD can mail a RERUN under the new day's name**, and then the
   markers wait for ever (measured 28 September 2026). „punkt6neu vom
   27.09.2026" was headed „punkt6 vom 27.09.2026" and carried Saturday's show
   again — 126 of 139 paragraphs word for word, the rest re-wrapped — while
   the web episode of that vote Sunday was a special: all ten markers were
   published and none could fit, so the desk said „wartet auf die
   Beitragsmarken" about markers that stood on the page, and after three days
   Saturday would have been on the desk twice, its stories proposed again.
   `punkt6/wiederholung.ts` compares a new transcript with the editions of
   the seven days before, as eight-word runs (the line breaks moved, the words
   did not); at 80 percent it is a repeat, settled before telebasel.ch is
   asked anything: the dossier is `processed` with a note („Wiederholung der
   Sendung vom …"), the edition it got while waiting is removed unless a
   candidate hangs on it, and the desk DECLARES it in a line of its own rather
   than letting the day go missing — for THREE days (`jungeWiederholungen`,
   `WIEDERHOLUNG_SICHTBAR_TAGE`; two weeks until 19 October 2026, when the
   newsroom said an unimportant status line must not stand for ever: older
   than three days, gone). Measured over the eight transcripts of
   20.–27.09.: 27.09. a 100-percent repeat of 26.09., every other day —
   Sunday 20.09. included — a show of its own. **The same holds for a
   failure, at FIVE days** (`HINWEIS_SICHTBAR_TAGE`, 25 October 2026): the
   „noch nicht verarbeitet" banner of both shows (`jungeDossiers`) and a
   Regionaljournal edition whose audio could not be resolved
   (`ordneEditionen`) stand on top while the show is at most five days old,
   then the banner goes and the edition takes its place by day. The
   edition's „on top" had been an accident: no audio means no
   `broadcast_at`, Postgres sorts NULL first when descending, and the
   01.10. edition stood above everything for 24 days — the query now sorts
   by `broadcast_date` first. And the waiting now says WHICH
   wait it is (`grund`: `keine_marken` is too early, `passt_nicht` is a
   different cut), on the dossier and in the button's report. Two timings
   were wrong as well and are fixed in the Flows: SMD mails at about 22:05
   every evening (measured 20.–27.09.), but „punkt6 holen" ran at 19:00, so a
   show reached the desk at 19:15 the NEXT day — the Flow is „punkt6 holen und
   verarbeiten" now, at 22:10 — the mail does not arrive before 22:00; a
   21:10 slot tried on 29 September 2026 was too early — fetching and
   processing in ONE chain like the
   Regionaljournal's, with 06:10 as a safety; and a waiting dossier was
   retried once a day, so markers set an hour after the run waited a day —
   „punkt6 verarbeiten" retries at 12:45 and 18:45 besides the chain. The broadcast's
   subtitles exist (Zattoo carries a German text track of Telebasel's live stream), but only behind a
   personal streaming session and only live; telebasel.ch's own HLS has video
   and audio and no text track. If Telebasel ever adds it there, that is the
   door — until then the transcript is SMD's.
   Two things were deliberately changed on arrival. The Beiträge lost their
   `draft/published` status — a leftover from an abandoned plan that would have
   put two meanings of „publizieren" side by side; here the word means one
   thing, an article going to the Dorfkönig. And the review itself is UNTOUCHED
   in shape, because not everyone who watches these shows writes municipality
   news: where a Beitrag is ABOUT a covered municipality it is highlighted on
   its own card and carries the three decisions there (`SendungsKandidat`), and
   the tab's badge counts only those.
   **The pre-filter is what makes this affordable, and it has a local trap.** No
   model is called unless a covered municipality is named, and the match uses
   WORD BOUNDARIES: „Aesch" sits inside „Aeschenplatz" and „Aeschenvorstadt",
   „Riehen" inside „Riehenring" — Basel city addresses these two shows mention
   constantly. A substring match would propose the wrong municipality almost
   daily. There is a test.
   **The Regionaljournal has a SECOND consumer, and it is a program in a
   hurry.** Sokrates — the AI helping the newsroom formulate the „Frage des
   Tages" — needs the day's broadcast UNREVIEWED and fast: the transcript mail
   lands around 14:32, so the Flow „Regionaljournal holen und verarbeiten"
   runs at 14:35 (with free idempotent retries at 14:42/14:49 and an evening
   pass — ingest dedupes on `source_subject`) and chains processing directly
   after the ingest in the same Flow. What it produces is served by
   `endpoints/sokrates/` (`GET /sokrates/sendungen`): each Sendung prepared as
   the same Abschnitte the Sichtung judges (`beitraegeAusEdition`, honest
   `nur_zusammenfassung` labels included) plus the WHOLE transcript. Nothing
   is published by serving it, and unreviewed content still never reaches the
   Dorfkönig API — this door is separate, non-public, and gated by
   `SOKRATES_API_KEY` in the `X-Sokrates-Key` header (unset → 503, wrong →
   401, compared timing-safe). NOT `Authorization`: that header belongs to
   Directus, whose auth middleware rejects a foreign Bearer token before any
   custom endpoint runs — measured on the running instance.

   „Gemeinden" is a flat, searchable list — not grouped by district. The
   districts were dropped because they hid what they organised: Riehen, the
   first municipality outside the five Basel-Landschaft districts, arrived as
   its own collapsed one-item accordion and was simply overlooked. Each active
   municipality also carries its own card: WHICH statistics portal serves it,
   read from the registered sources rather than from a district set in the
   code (the portals are cantonal, and `quellen.konfiguration.bezirke` says
   which `gemeinden.bezirk` values each one carries — an out-of-canton
   municipality like Riehen gets sport, waste and the press review, and the
   card names the gap on the statistics side outright instead of letting an
   editor wait; a portal that declares no districts is shown as serving none,
   because silence is not a promise), its `vereine` with
   Aushängeschild before Breitensport and both writable here, the paper that
   covers it, and whether this year's Abfuhrkalender exists. The list shows the
   REDAKTIONSGEBIET, not the directory: all 87 rows stay in the table, because
   the source detection matches portal pages against those names — thinning it
   would quietly stop every municipality table from being recognised.
   „data to hyperlocal" — called „statistik.bl" until 18 September 2026 and
   „Datenquellen" before that — is one
   chronological list fed by all three watchers — the
   agenda, the watched portal branches, and changes in the data.bl.ch catalogue.
   The third feed is the one that is easy to forget and carries the most: only 9
   of 188 datasets have an agenda entry, so without it most articles would have
   no visible origin at all. Announced entries without a date hang below the
   list, grouped by quarter, and move up by themselves once they get one.
   **Since 22 November 2026 the desk shows that list as an INBOX, sorted by
   what there is to DO and no longer by date** (`lib/eingang.ts`,
   `components/Eingangskorb.tsx`). Measured that day on the server: the first
   four rows were vote days up to October 2027, and of the first forty rows
   eighteen were agenda entries, eleven portal branches («geändert», no
   button), six south-approach months with their buttons standing open and
   one a vote — new, begun and finished work in one column. The newsroom's
   words: I always want to know, there is a new dataset, and then make
   something of it or forget it; what is published goes down; the vote days
   are not needed that far ahead. `zeitleiste()` still builds the entries;
   `eingangskorb()` files each into one compartment: **Neu** (no decision, at
   most fourteen days old — the only one that stands open, and what the tab's
   blue counter counts; a red revision counter still beats it), **In Arbeit**
   (articles written, not all out), **Demnächst** (a dated agenda entry in
   the future, the undated ones, and a vote day in the week before it —
   `ABSTIMMUNGSTERMINE_VORAUS_TAGE` is 7 now, it was 365), **Liegen
   geblieben** (older than fourteen days and never decided, or drafts nobody
   touched for fourteen days — the `ARCHIV_TAGE` rule of the other desks),
   **Erledigt** (everything published or discarded, or set aside; fourteen
   days on sight, older on a click) and the **Südanflug-Verlauf** (only the
   NEWEST month can be new, the earlier ones without an article are history).
   It is a VIEW: nothing is deleted, no status changes, and a row keeps every
   button in every compartment — each compartment is rendered by the old
   `Zeitleiste` list. Three things changed on the row itself. **«Vergiss es»
   exists without a dataset too** — a south-approach month, a portal branch,
   an agenda entry — and there it sets aside only THIS state:
   `abgelegt_am` (a date, on `suedanflugquoten`, `portal_bereiche` and
   `ankuendigungen`, written by a plain GraphQL mutation like
   `gemeinden.aktiv`), and `istAbgelegt` holds only while the entry's own
   date is not later, so a revised month, the next change in the branch or
   new figures for the topic bring it back; «Zurückholen» clears it. Discarding
   a DATASET stays permanent, as before. **A portal row carries «Tabelle
   wählen»** instead of the grey word, opening the Auftrag dialog. **And the
   south-approach buttons sit behind a toggle** on the row, closed by default,
   which says how many municipalities or articles lie under it. The tools —
   the hand-entry form of the agenda, the vote-day field, the branch overview
   — moved under the work into one folded box.
   **The name is a label and nothing else:** the tab's value stays
   `reiter === 'statistik'`, because renumbering has hurt this house twice. It
   was renamed because it had long since stopped being one portal — the agenda,
   the watched branches, the catalogue, the EuroAirport and now the vote
   results — and because everything a data journalist used to do belongs in it.

   **The SÜDANFLUG-QUOTE is the fourth thing in that list, and deliberately not
   a tenth tab.** The EuroAirport publishes one PDF a month saying how many of
   the month's IFR landings came in over the south — over runway 33, and
   therefore over Binningen and Allschwil, where it is the summer's standing
   argument. It is a statistic like the others, only from a different office,
   so it shares the desk: one row per month, dated by the sheet's own „Stand",
   a chip when a threshold was CROSSED, and below it one „Meldung erzeugen"
   button per affected municipality that turns into the article's card once it
   exists (`shared/euroairport/`, `redaktion/suedanflug.ts`). Nine things are
   worth knowing before touching it.
   **The reading is deterministic — no model touches the figure.** The 43,7
   percent the Binninger Wochenblatt printed for July 2026 stands in the PDF as
   `TOTAL 3778 1652 43,7%`, and that is the whole extraction.
   **Month and year come from the table cell, never from the file name.** The
   July 2023 sheet is called `…_2023_Juillet.pdf` and carries no month number
   at all; the August 2026 sheet sits in the upload folder `2026/09`. The
   addresses are read off the overview page and never guessed.
   **Three measured peculiarities, each with a consequence.** The figures stay
   provisional for ever (December 2025, updated 30 January 2026, still says
   „Provisorische Zahlen"), which is why the revision watchdog has a third case
   here and why every article has to SAY it is provisional — there is a check.
   The source contradicts itself (7 August 2026: 130 south landings on 128
   approaches, 101,6 percent, printed that way), which is reported as a Befund
   on the row and never smoothed. And a dash is not a missing value but no
   south landing, so those days count as zero.
   **The text layer does NOT come from `shared/pdf-text.ts`.** That module
   splits every page at `pageWidth/2` for the two-column SMD dossiers it was
   written for; this sheet is one landscape table 841.8 pt wide, and the split
   at 420.9 pt cut the quota and the Uhrzeit off all 31 day lines (measured).
   `extrahiereText` from `shared/wochenblatt` — the press review's, reused by
   the municipal-pages reader — takes pdfjs from the same single `unpdf` copy
   and returns the table intact. A test runs it against the real PDF.
   **The run is frugal and its cap is audible:** the overview once a day, and a
   month's PDF only when the month is new or its address moved (a re-upload
   lands under a new file name — that is the only signal the source gives).
   Twelve sheets per run, newest first, the rest named in the result.
   **The thresholds live in `quellen.konfiguration`,** not in the code and not
   in the prompt: `{monatsschwelle: 40, jahresschwellen: [8, 10]}`. 40 percent
   in a month is the NEWSROOM's threshold (Jolanda's word); 8 and 10 percent
   over the year are the runway-use agreement of 10 February 2006, and an
   article says whose each one is. The year thresholds propose only when they
   are CROSSED, because the canton's year has run above 10 percent every year
   the Schutzverband published (2022: 11,48; 2023: 13,79; 2024: 13,42) and a
   proposal on „is above" would fire every month for ever.
   **Who is affected is `gemeinden.suedanflug`,** maintained by hand like
   `plz`: the airport publishes one quota for itself and no breakdown by place.
   Empty means the row still appears and says so rather than showing a button
   into nothing.
   **The place rule is a CHECK, not only a prompt line, and it is the most
   important one here.** „In Binningen lag die Quote bei 43,7 Prozent" is
   fluent, plausible and false, and no reader can tell — the quota belongs to
   the airport. `ortsWarnungen` catches the locative, „für/von" and the
   genitive, each only inside a sentence that also carries a figure; the
   correct form („43,7 Prozent aller Landungen erfolgten über den Süden, also
   über Binningen") uses none of them.
   **No Meldung without a person's click.** A crossed threshold is a mark on
   the row, and the run makes no model call at all.

   **The ABSTIMMUNGSRESULTATE are the fifth thing in that list, and the only
   feed with a Sunday of its own.** Dataset 11990 on data.bl.ch,
   «Abstimmungsresultate nach Vorlage, Gemeinde und Datum (seit 2003)», 34'658
   rows — the portal this newsroom has read every morning since the first day,
   so this is NO new source and `shared/abstimmung/` composes the existing
   `shared/ods/` client rather than adding one. Six things are worth knowing
   before touching it, and the first is the whole feature.
   **`counted` is the most important figure in the dataset and it is not a
   figure.** It arrives as the STRING `"True"`/`"False"`, so a truthiness test
   says yes to both; it is read in exactly one place (`istAusgezaehlt`) and
   nowhere else. The rows of a vote day exist DAYS in advance — measured on 18
   September 2026, the 27 September rows were already there, all 430 of them,
   every one `counted: "False"` with empty figures — so a run that did not
   check would write five articles about nothing. The rule is per MUNICIPALITY
   over the whole day, not per Vorlage: while one row of a municipality is
   open, nothing is written about it. A partly counted municipality is not a
   carefully phrased interim state; it is a nothing one keeps quiet about, and
   the desk says so on the row instead of offering a button.
   **One request per vote day, never one per municipality.** 86 municipalities
   times five Vorlagen is 430 rows and 294 KB — one export. That request is
   also the run's FIRST question, so a Sunday without a ballot costs exactly
   one call and writes nothing. Two more follow once per vote day, for the
   previous ballot's turnout, and are never re-asked.
   **`vote_id` carries Initiative, Gegenvorschlag and Stichfrage together**, so
   one question is ONE article per municipality and not three — measured and
   given, not a heuristic. Each of the three parts has its OWN address (k3a,
   k3b, k3c); the article links the question's own.
   **The Stichfrage is only a statement when the CANTON accepted both
   Vorlagen.** Otherwise its figures are meaningless — on 8 March 2026 the
   Tempo-30 initiative and its counter-proposal were both rejected and the
   Stichfrage still carries 1301 against 1665 votes. `stichfrageGilt` decides
   it, the figures are then not handed over at all, and a check catches the
   word anyway. Two more things measured on those rows: a Stichfrage's `answer`
   names the WINNING SIDE rather than a yes or a no, and its `yeas` are votes
   for the Initiative, its `nays` votes for the Gegenvorschlag.
   **The cantonal figure is the sum of ALL 86 municipalities or it does not
   exist.** Verified against dataset 10500, the canton's own row for vote
   20260614_E1: 49'114 Ja, 62'177 Nein, 44,131151665 percent, turnout
   59,037150338, 192'865 eligible — the sum over the 86 municipality rows
   matches all five to thirteen decimals, which is why this feed needs no
   second dataset. One uncounted municipality makes it null and the prompt says
   „keine Vergleichszahlen".
   **The Bund is NOT in this dataset**, and that was measured rather than
   assumed: 11990 carries 86 municipalities and no aggregate row, 10500 carries
   the canton. Whether Switzerland accepted a federal Vorlage comes from
   the Federal Chancellery's vote-day file instead (`shared/abstimmung/bund.ts`,
   `konfiguration.abstimmungen_bund`, seeded by `20260927C`), paired by TITLE —
   the Bund prints the canton's titles word for word — and stored as
   `abstimmungen.bund` `{angenommen, beendet}`; `vorlageAngenommen` is null
   until `vorlageBeendet`. **Word for word held for Volksinitiativen only**
   (measured 29 November 2026, two of four Vorlagen unpaired): for an act of
   parliament the canton prints the date of the act inside the title
   («Bundesbeschluss vom 19. Juni 2026 über …») and the Bund hangs the law's
   abbreviation behind it («… über das Kriegsmaterial (KMG)»). `bundFuer`
   therefore falls back from the exact title to its kernel (`titelKern`:
   without «vom ‹Datum›» and without a trailing bracket) — only where that
   kernel is unique on both sides, and still never by position.
   Which dataset a portal carries its votes in is a ROW
   (`quellen.konfiguration.abstimmungen`), like the office and the districts
   beside it; a portal without one is not walked and the run names it.
   **And the portal is LATE, which is why there is a second door** (measured
   on the vote Sunday of 27 September 2026): the canton's live publication on
   `abstimmungen.bl.ch` was final for all 86 municipalities at 14:02, while
   every one of the 430 rows of 11990 still said `counted: "False"` and the
   desk read „0 von 86 ausgezählt" all afternoon — and the newsroom needs the
   results in Monday's briefing. `shared/abstimmung/vework.ts` reads the JSON
   the canton's app itself loads and maps it into the very `Abstimmungszeile`
   the portal's parser produces, so every rule above holds unchanged; the
   parts map one to one (`e1` is `20260927_E1`, `k3a`/`k3b`/`k3c` are
   Initiative, Gegenvorschlag and Stichfrage of `20260927_K3`), the link an
   article carries is the portal's own `url_web` form, and the sum over the 86
   municipalities matched the canton's total exactly on every Vorlage checked.
   `waehleZeilen` takes whichever door has MORE municipalities counted and the
   portal on a tie — the live door only ever makes the desk earlier, never a
   second opinion. Which live publication belongs to a portal is a row too
   (`konfiguration.abstimmungen_live`, seeded by `20260927B`); a failure of it
   is said in the run's result and the portal's rows stand. The previous
   ballot's turnout still comes from the portal: the live app holds only the
   current day.
   **Since 27 September 2026 the article is ONE SUMMARY per municipality and
   vote day**, not one per Vorlage (`redaktion/abstimmungstag.ts`,
   `redaktion/abstimmungsmeldungen.ts`). The newsroom's words, and where each
   lives: where a municipality voted DIFFERENTLY from the canton or
   Switzerland, that is the story — whether it did is code (`weichtAb`),
   handed over as „ANDERS als der Kanton"; how the canton or the Bund voted
   does NOT belong in the article, the newsletter covers it elsewhere — so
   their figures are never handed over at all, and `zahlWarnungenTag` allows
   the municipality's digits only; and the editor names the day's most
   interesting Vorlagen in the ordinary chat revision, which rebuilds from the
   whole day when `datengrundlage.quelle === 'abstimmungstag'` (older
   per-Vorlage articles keep their own path). The summary hangs on the day's
   FIRST row by `vote_id` and one per municipality and day is the rule
   (`vorhandeneTagesmeldung` looks at every row of the day). **The run writes
   the drafts itself**: from 14:00 every half hour (`*/30 14-20 * * 0`), as
   soon as every covered municipality is counted in every Vorlage
   (`tagBereit`) — it does NOT wait for the Bund. The newsroom's words: the
   comparison within the canton is what matters, the one with Switzerland
   less so. A Bund still counting reaches the draft as its INTERIM tendency
   (`tendenz` in `bund.ts`: the popular vote so far and, for a double
   majority, the Stände counted so far), and every such Vorlage puts a warning
   on the draft (`bundZwischenstandWarnung`, with Ja share, Stände and the
   file's timestamp) — whether the tendency is clear is the journalist's call.
   The article itself never says „Zwischenresultat": it would rot by the
   evening. That warning is written WITHOUT A COMMA, because `zeit_warnungen`
   is a CSV column and a comma cut the first one into eight tags (measured).
   Twenty per run, the rest named; like the Gemeindeseiten drafts it teaches
   nothing. The desk shows one line per Sunday (`abstimmungstage` in
   `lib/redaktion.ts`), a municipality counted only when it is counted in
   every Vorlage, and its articles in the statistics run's block
   (`LaufBerichte`): one instruction to all, all to the counter-check, all
   published, each card still on its own
   (`POST /redaktion/abstimmungen/:id/tag/chat` — 202 + detached, one inline
   revision per article — and `…/tag/publizieren|pruefung`, where `:id` is any
   Vorlage of the day).
   **The COMING vote days stand on the desk before they arrive** (27 September
   2026, the newsroom's wish: „wie bei der Agenda"). The Bundeskanzlei's page
   of Blanko-Termine builds its table in the browser from a visualize.admin.ch
   chart, and the chart reads a LINDAS cube — so the 06:00 run asks that
   cube's SPARQL service once (`shared/abstimmung/termine.ts`,
   `konfiguration.abstimmungen_termine`, seeded by `20260927D`) and keeps the
   next 400 days in `abstimmungstermine`, one row per day: `festgelegt` with
   the number of federal Vorlagen, `blanko` (reserved only — the Federal
   Council decides at least four months ahead), `nationalratswahlen`. A moved
   Blanko-Termin disappears from the window (`termineAbgleich`), a past day is
   never touched, an unknown type is counted in the run's hints rather than
   guessed, and a failed read leaves the rows standing. The desk shows a
   coming day as `herkunft: 'abstimmungstermin'` under «Demnächst» — since 22
   November 2026 only in the SEVEN days before it (the newsroom: it can be
   announced in the week before the vote; the rows are still kept 400 days
   ahead) — linking the Bund's page and saying plainly that the list names no
   cantonal Vorlagen; the day the results arrive, the vote line replaces the
   date.
   **A municipality's OWN Vorlage is in the same summary since 29 November
   2026, and it comes from a third file.** That Sunday Allschwil voted on a
   rezoning and Binningen on its Baumschutzreglement, and neither dataset
   11990 nor the canton's live publication carried them (six Vorlagen, all of
   Bund and canton — although the publication's software knows
   `scope: municipal`). The municipalities deliver to VoteInfo (the
   Landeskanzlei to its municipalities: «Nutzung durch die Gemeinden BL ab
   November 2026 möglich»), and VoteInfo publishes them as open data on the
   host the Bund's result is already read from:
   `ogd-static.voteinfo-app.ch/v4/ogd/kommunale_resultate_JJJJ_MM_TT.json`,
   one file per vote day, every canton in it, listed on opendata.swiss.
   Measured at 13:40 that day: 105 Vorlagen of seven cantons, three of
   Baselland (Allschwil, Binningen, Liestal), each `vorlageBeendet` hours
   before the canton's own figures were final. `shared/abstimmung/kommunal.ts`
   reads it; the address is a row (`konfiguration.abstimmungen_kommunal`,
   seeded by `20261129A`). Seven things hold it in place. A Vorlage is
   assigned by the BFS NUMBER it carries, over all cantons — never by a name —
   so a Riehen matter arrives the day Basel-Stadt delivers. **Only a single
   yes/no question is read**: the file also carries counter-proposals,
   tie-breaks and elections (4, 4 and 8 of the 105), and those are NAMED
   (`lesbar: false`) and never interpreted — the draft then carries a warning
   that a communal matter is missing from it. The decision per municipality is
   code (`kommunalFuer` in `redaktion/abstimmungstag.ts`): finished → a fact;
   still counting → nothing is written about that municipality's day (422
   `COMMUNAL_NOT_COUNTED`, the feed's first rule one level down); file
   unreadable → the draft is written and SAYS so, and Auto-Publish holds it
   back. The four states of the read (`aus` · `keine` · `gelesen` · `fehler`)
   are told apart because only «no file» is silence. The result is the
   MUNICIPALITY's — the prompt block says «Ergebnis der Gemeinde, nicht des
   Kantons», it has nothing to be compared with, and the ONE source line
   names the Gemeinde in words before the canton, without a link: the file is
   a machine door (`tagesQuelleZeile`; one line, so `ohneQuelle` still takes
   it off). `kommunalWarnungenTag` reports a text that names none of the
   communal figures. The facts are frozen in `datengrundlage.kommunal` and a
   revision reads them back from there (`kommunalAus`) — together with the
   stored Ergänzung, which «Anweisung an alle» used to drop. Not stored as
   `abstimmungen` rows: the desk shows the communal Vorlage only inside the
   article, and a third level in that table is a change four readers and the
   workspace would have to follow.
   **The text has an order since the same day** (the newsroom's words for the
   article: how the municipality voted on the national Vorlagen, where it
   differed from canton or country, the turnout, the cantonal Vorlagen, how a
   communal vote turned out): one short paragraph per level — Bund, canton,
   municipality — the turnout once after the federal ones, a deviation said at
   its Vorlage, agreement with canton or country NOT said at all; title and
   lead carry the communal outcome and the deviation, or the result itself
   where there is neither. Three things a dry run against that day's real rows
   paid for: «eidgenoessisch» reached a draft because the model copies the
   word out of prompt and facts, so both spell it with its umlaut now; one
   call in seven stopped at 1800 tokens (the cap carries the thinking), so the
   summary's budget is 4000; and «4'183» was read as two numbers, so the digit
   check joins thousands separators first (`ohneTausendertrennung`).

   **„Verkehr" is the TWELFTH workbench and the SEVENTH desk** (11 October
   2026, the newsroom's words: „das interessiert die Menschen"), in the
   Daten area beside Entsorgung, and it is two sources on two doors this
   house already uses (`shared/verkehr/`, `redaktion/verkehr.ts`,
   `redaktion/verkehrlauf.ts`, both read by the 06:00 run like the
   EuroAirport). **The first is the Polizei Basel-Landschaft's sheet of
   speed-camera locations**, „Standorte von automatischen
   Kontrollanlagen": a page on baselland.ch with one PDF, re-uploaded under
   a new name whenever a location changes — the file name carries the day of
   the newest entry (`20261007_…`), so a new entry is a new address, and the
   page is read daily through the canton's Plone data door
   (`bl-api.webcloud7.ch`, the Kanton desk's, `quellen.typ: radar_bl`) while
   the PDF is fetched only when its address is new, direct and never through
   the crawler. **Three things the second sheet taught (18/19 October
   2026).** The address is the FILE, without the query string: the page
   renews a cache-buster (`?_t=…`) on every render, so the same sheet was a
   new address every morning and the run fetched and re-planned it daily
   (`blattAdresse`, and the rows store the address that way). The day in
   the file name is not always the same way round — `20261007_…` then
   `18102026_…` — and read year-first the second became „1810-20-26", which
   Directus refused, so the run failed every morning after the upload with
   „Invalid Date format in field publikation_am"; `publikationstagAus` tries
   both orders and keeps only a real calendar day, else null. And the FIRST
   sheet is the baseline: everything on it is stored and nothing proposed
   (the newsroom's words: the installations already known are no hits), so a
   new installation is a key a later sheet brings — on the sheet of 18
   October that was SEMI 02 moving from Gelterkinden to Buckten, no covered
   municipality, no proposal. Measured on the sheet of 7 October 2026: six installations,
   semi-stationary ones as `SEMI nn / Ab wann / Standort / Geschwindigkeit /
   Örtlichkeit` blocks between lines of asterisks, stationary ones the same
   block without number and date, an Örtlichkeit that wraps onto the next
   line (Binningen's Bottmingerstrasse). `parseStandortblatt` reads them
   with no model, `ordneGemeindeZu` assigns the municipality by POSTCODE
   first and by name with word boundaries second, and every installation is
   stored (`radarstandorte`, identity `schluessel` = kind + normalised
   location; one the sheet dropped stays, inactive) — but only a NEW
   location in a covered municipality is a proposal (`standortPlan`), the
   newsroom's rule: the Meldung matters when an installation is recognised
   at a new location in the municipality. **The second is the Gemeindepolizei
   Reinach's monthly sheet of speed controls** (`quellen.typ:
   geschwindigkeitskontrollen`, the municipality named by `gemeinde_bfs` in
   `konfiguration`): a page on reinach-bl.ch linking one PDF per month, one
   line per control — date, time window, street, signed limit, vehicles
   measured, violations, highest speed — and in some months a second table
   of the traffic-statistics device SR7 with a V85. Measured over March to
   September 2026: the table is stable, the HEADER is not — the March sheet
   is titled „Januar 2026, Datum 31.01.2026" over March rows — so the month
   comes from the rows and the header's disagreement is a Befund on the
   row; a date line the regex does not read is a Befund too, never a lost
   row. `zusammenfassung` computes the month over EVERY line before it is
   stored (`geschwindigkeitskontrollen.bilanz`): totals, share, every
   street, the street with the most violations (ties go to the higher
   share), the highest share among streets with at least fifty vehicles, the
   fastest vehicle with where and when — the newsroom's questions, answered
   by code so the desk reads figures and the model does no arithmetic.
   Twelve sheets a run, newest first, the rest named. **No Meldung without a
   person's click**, the Südanflug bargain: `POST /redaktion/verkehr/
   standorte/:id/meldung` and `…/kontrollen/:id/meldung`, one per row, the
   prompt and its checks in `redaktion/verkehr.ts` (attribution to the
   Polizei Basel-Landschaft or the Gemeindepolizei, every digit against the
   facts, absolute dates, no links), the source line built by code — the
   radar article links the PUBLIC page on baselland.ch, never the PDF behind
   the data door; the month article links its PDF. A chat revision has its
   own branch in `endpoints/redaktion/index.ts`, like every article without
   a `lauf`. For the Dorfkönig the two take EXISTING rubriks by the
   Südanflug decision — a radar location is `kanton` (the police speaking
   about a place in the municipality), a month of controls is `gemeinde`
   (the municipality publishes it on its own site) — and the Bilanz counts
   the desk as `verkehr` (SCHNITTSTELLE.md 1.8.0). The desk shows the whole
   sheet of the canton folded below the proposals, because complete is the
   rule and proposed is the exception; its counter is the new installations
   without an article plus the newest two months per municipality without
   one — seven months of backlog on the first read are archive, not work.
   Not built, and said here so nobody assumes it: no revision watchdog on
   these two (a re-uploaded month lands on its row by `(gemeinde, jahr,
   monat)`, but no published article is measured against it yet), and no
   second municipality's sheet — a second Gemeindepolizei that publishes
   the same table is a second `quellen` row, a different table a second
   parser.

   **„Buschtelefon" is the FIFTH area, workbenches fourteen to sixteen and
   the NINTH desk** (11 November 2026): what people write in the villages'
   Facebook groups — and it is the only desk whose material is private
   persons speaking. This project reads no social network itself. The
   Buschtelefon, a separate We.Publish system, collects, reads the text in
   images, keeps the comments, and releases ONE fixed state a day; the
   contract between the two is `apps/directus/BUSCHTELEFON_SCHNITTSTELLE.md`
   (format `buschtelefon-redaktion/2`), and it is the source of truth for
   every field. **The door in that form did not exist when this was built:
   everything stands on fixtures and stubs, and only a first real fetch
   proves it.** The split is the contract's first table and the reason for
   the rest: the Buschtelefon delivers raw material and facts and sorts out
   only what carries no content (fewer than two words, no read image text,
   no link, no shared post, and comments that do not say what it is about —
   a photo of a cat is not delivered, the flooded underpass with thirty
   comments is; counted per source as `n_aussortiert`); every judgement is
   the newsroom's, because a verdict from outside could be neither learned
   nor measured. The newsroom's decisions, each where it lives.
   **One fetch a day at 12:00** (`operations/buschtelefon-abholen`,
   `redaktion/buschtelefonlauf.ts`), on a BOOKMARK that is the door's change
   number `folge` and never a clock: kept in the singleton
   `buschtelefon_stand`, written page by page, passing invalid and omitted
   entries too — one find this side cannot store is named in the result and
   skipped, it never blocks the feed. A `freigabe.tag` that is not today
   puts «Heute noch keine Freigabe des Buschtelefons» on the desk; a missing
   release and a quiet day must not look alike. **One run at a time,
   process-wide** (`holeAbEinzeln`, `abholungLaeuft`): the Flow's three
   slots and the desk's button go through the same guard — a click during
   the noon run answers 409, a second call returns `status: 'laeuft'` and
   asks neither the door nor a model, because two runs on one bookmark paid
   every Sichtung twice and discarded each other's drafts. **An UNDECIDED
   find is replaced** by a changed delivery, re-sighted, and shows how many
   comments are new; **a decided one stays as it was at the decision.** Two
   deliveries are neither: one that says only that the original can no
   longer be opened (`nicht_erreichbar`, `aenderung: ["status"]`) is a hint
   on the row, and grade and draft stay — a login wall must not take a
   finished proposal off the desk; and a single comment removed at the
   source (`stand: entfernt`) loses its words, image and first name on a
   decided row too (`entferneKommentare`), nothing else of it moves.
   **The Sichtung
   GRADES 1–4 with its reason and never filters** — `buschtelefon` is the
   third grading desk in `tischeinstellungen` (threshold only, default 3),
   packets of 25 per municipality, a find without a municipality in a group
   of its own; a private accusation against a recognisable person never gets
   more than grade 2, and the post's wording is material, never an
   instruction. **The run writes the draft of every proposal that has a
   municipality** — the Gemeindeseiten bargain: twenty a run, the rest
   named, it teaches nothing, and the three decisions stay open beside it. A
   draft sent on (counter-check, release, publication) marks its find
   `uebernommen`. Which municipality a find belongs to is
   `gemeindeFuer`: the door assigns the SOURCE by BFS number, exactly one
   covered municipality is it, with several («Birseck») the one the material
   names with word boundaries, else none — and then the row says «Gemeinde
   fehlt» and the editor assigns it. **The link is the decision that shaped
   the model** (`quelleZeile`, `quellenAdresse` in `redaktion/buschtelefon.ts`):
   a PUBLIC group's Meldung links the concrete post — people wrote there to
   be read; a CLOSED group's (and one of unknown visibility) links only the
   group, or nothing where its address is unknown, while the post link stays
   on the desk for verification. The article need not say the group is
   closed; the editor must not be able to miss it, so the row carries a
   filled warning chip and a sentence. **First names may stand in an article
   (`autor_vorname`), a private person's surname, phone number, e-mail or
   street address may not** — a check next to the prompt, a warning and
   never a block. Three things about those warnings are worth keeping. Every
   article must say where it comes from AND that it is unconfirmed
   (`herkunftsWarnung`, the one check that buys a second call). The faces in
   `zeit_warnungen` name the KIND of finding and never its value, because
   the Prüfsiegel serves that column to the public API — which name or
   number was found, and the writer's own reservations, go to
   `buschtelefon_funde.entwurf_bedenken` and are shown on the desk only. And
   they carry no group name, which may hold a comma in a CSV column.
   **Retention empties the MATERIAL and keeps the ROW** (`aufraeumAktion`):
   an open find lapses after 14 days; a rejected one loses comments and
   image texts AT the rejection and the rest after 30 days; a taken-over one
   loses its comments once its Meldung is published or discarded and the
   rest 30 days later; a handed-up one keeps it until the Chefredaktion's
   verdict; nothing outlives 90 days after the decision. The `kennung` stays
   for ever, because Facebook lifts a two-year-old post to the top the
   moment someone comments on it, and a re-delivery of an emptied row is
   counted and ignored, never «new». **Switching the door off does not
   switch retention off**: without the three variables the run still empties
   what is due and writes its result to the stand, the bookmark untouched,
   and buys no Sichtung and no draft. The three collections are
   `accountability: null` for the same reason — a revision would be a second
   copy of the wording no retention reaches — the Flow «Buschtelefon
   abholen» is `accountability: activity`, so its operation's result is not
   copied into revisions either, and neither a learned rule's `beleg` nor a
   run's result nor a warning ever quotes a post: a model's or a provider's
   error text becomes a neutral German sentence by the error's class
   (`fehlerSatz`), the log gets its name and code, and the overlap and link
   warnings name only their kind while the passage and the address go to
   `entwurf_bedenken`. **A lead handed to the Chefredaktion carries no
   wording either** (`buschtelefonFundAlsHinweis`): source and day as its
   title, «geschlossene Gruppe» where it is one, the municipality and the
   Begründung — the editor's, else the Sichtung's paraphrase — because
   `recherchehinweise` keeps revisions and the verdict writes one. The
   Chefredaktion reads post, image texts, comments and link LIVE through
   `recherchehinweise.buschtelefon_fund`, so the emptying of the find empties
   her view with it («Original nicht mehr auffindbar»). «Zurück auf den
   Tisch» reopens the find only while its material is there, stamping
   `entschieden_am` so its fourteen open days start again; a find whose
   material is gone lapses instead (`gibFundZurueck`). **`status: entfernt`**
   (deleted at the source, a deletion request, or a deregistered source —
   `buschtelefon_funde.entfernt_grund`) empties the material at once and
   discards an UNPUBLISHED Meldung with the reason; every run finishes a
   removal that broke off half-way (`vollendeEntfernungen`), because the
   bookmark has passed the tombstone and no re-delivery will come. **A
   published Meldung stays exactly as it is** — the newsroom's
   words: a deletion request counts only while the article is unpublished,
   otherwise it gets complicated. The row then says «Original nicht mehr
   auffindbar». **Only a removal AT THE SOURCE can be undone**, and only
   for a find no person decided (`wiederbelebbar`): when the door
   re-delivers such a post whole and `aktiv` with a higher `folge`, the row
   reopens and is sighted again; a deletion request and a deregistered
   source are final. Where such a request is addressed is the contract's one open
   point and has to be settled before the first publication. One trap from
   the rejected first attempt is fixed in one place: a post of 8 November
   arriving as `2026-11-08T00:00:00+01:00` became the 7th once stored in UTC
   and cut to ten characters, so the day a source line prints is
   `veroeffentlicht_tag`, computed in Europe/Zurich (`tagInZuerich`) and
   left out where the door only knows it roughly. For the Dorfkönig these
   articles are a NEW `rubrik: buschtelefon` (contract 1.10.0) with
   `quelle_name` «Facebook-Gruppe ‹Name›» and `quelle_url` the post, the
   group or null; `datengrundlage` holds the source and nothing a person
   wrote, and a raw find never appears under `/api/v1`. Instagram and TikTok
   are workbenches already and say «Das Buschtelefon liefert für diesen
   Kanal noch nichts» until it does.

   When it turns us away, that is not silence: the workspace shows a banner
   naming the source, the reason and the date of the last attempt, with a link
   to the page and a form to type the entry in by hand
   (`POST /redaktion/ankuendigungen`, which updates an existing announcement
   rather than adding a second one). An absence is otherwise
   indistinguishable from "nothing was published".

   **A refusal is accepted — and the crawler is tried anyway.** Cloudflare
   fingerprints the TLS handshake, not just the User-Agent — measured on this
   host, `curl` gets through where Node's `undici` is refused with the
   identical header. We do not fake a browser or a fingerprint: if a host turns
   away our identified client, that is its answer. But since 17 September 2026
   the same page is ALSO tried through we.publish's crawler wherever a direct
   read fails (timeout, dead socket, 403, 429, 5xx) — the newsroom's decision
   after pratteln.ch answered the server with timeouts for two days while the
   same page loaded from anywhere else. The crawler is a separate we.publish
   product with its own rules and, for some sites, its own agreements with the
   publishers; those are not this project's, it stays a helper, and every page
   it delivered says so on the row („Über den Crawler gelesen") and in the
   run's result (`shared/crawler/fallback.ts`). Pages and text files only: a
   PDF comes back from it as escaped text (measured), so documents stay direct
   and a host that refuses those too leaves a declared gap. The agenda host
   keeps its hand-entry form either way. Every page reader goes through it: the
   Gemeindeseiten reader with its own protocol, and the agenda, statistik.bl,
   the Wochenblatt archives, the Amtsblatt's plan pages and telebasel through
   `fetchMitZweiterTuer` — a fetch with the door built in, handed to readers as
   their `fetchImpl` — while each run declares the hosts it needed
   (`ueberCrawler`, read from a process-wide record by the run's own window).
   Data APIs, documents and images never take the door (`fuerZweiteTuer`).

5. **No persistent file storage outside Directus.** Application code never writes to
   the filesystem — no temp caches, no JSON state files, no log files, no
   `./data`. State goes into a Directus collection; binaries go through Directus
   Files (one named volume). Containers are disposable: anything written outside a
   volume is gone on the next deploy.
6. **TypeScript only.** All logic — backend, frontend, migrations, scripts. No
   Python, no shell scripts carrying business rules. `apps/directus/docker/entrypoint.sh`
   is the one exception and it only orchestrates commands.
7. **Server-side code lives in the Directus extension bundle.**
   `apps/directus/extensions/app` — endpoints, hooks and Flow operations.
   [Extension docs](https://directus.com/docs/guides/extensions/overview). Next
   route handlers are proxies only: they forward a request and never contain a rule,
   a prompt or a calculation.
8. **Scheduled work is a Directus Flow with a Schedule (cron) trigger.**
   [Trigger docs](https://directus.com/docs/guides/flows/triggers). No system cron,
   no `setInterval` in a hook, no scheduler container. The Flow calls a custom
   operation from the bundle; the Flow itself is committed via `schema:dump`.
9. **The data model is synced, never migrated.** Collections, fields, relations,
   roles, permissions and Flows are built in the Directus admin UI and committed with
   `npm run schema:dump` (directus-sync → `apps/directus/schema/`). A migration must
   never create or alter structure; `apps/directus/migrations/` is a last resort for
   row data and for indexes Directus does not manage — see
   [apps/directus/CLAUDE.md](apps/directus/CLAUDE.md).

## Where does this feature go?

| The change is…                                                                               | Goes to                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a new collection, field, relation or role                                                    | Directus admin UI, then `npm run schema:dump` — [apps/directus](apps/directus/)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| a calculation, validation or business rule                                                   | extension bundle (endpoint or hook)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| anything that calls Claude                                                                   | extension bundle, via `shared/claude.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| something that must run nightly/hourly                                                       | Flow with a Schedule trigger + a custom operation in the bundle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| a screen, a form, a list, a chart                                                            | [apps/front](apps/front/) — MUI components, Apollo for data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| a new query the UI needs                                                                     | `apps/front/src/graphql/*.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| a new rule about what an article may say                                                     | the prompt in `redaktion/prompt.ts` **and** a check next to it — a prompt is a request, a check is a rule (`zeitbezug.ts`, `zahlen.ts`, `attribution.ts`, `quelle.ts`)                                                                                                                                                                                                                                                                                                                                                                                            |
| a table on statistik.bl.ch the newsroom wants                                                | paste its URL in the workspace — „statistik.bl" → „Auftrag …" — it becomes an ordinary dataset                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| a club whose results the newsroom wants                                                      | „Gemeinden" → die Karte der Gemeinde → „Verein erfassen"; ohne Konnektor für die `quelle` bleibt er still erfasst. Bei `basketball` die Adresse der GRUPPE (`…/basketplan/showLeagueSchedule.do?…&leagueHoldingId=<n>`) plus die `teamId` als Kennung — und beides jede Saison neu                                                                                                                                                                                                                                                                                |
| a new rule about what a match report may say                                                 | `redaktion/spielbericht.ts` — the prompt **and** the check next to it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| which of a club's teams is followed at all                                                   | `redaktion/mannschaft.ts` — the first team only: highest league, lowest letter (a before b), cup by the team annotation; women by the words Frauen/Damen/FF-, never by a code («2. Liga (FAEW)» is the men's regional 2. Liga). Applied at the door by `sportresultate-holen`; mirrored in the workspace (`berichtenswerteSpiele`)                                                                                                                                                                                                                                |
| where a match report's source link comes from                                                | `redaktion/spielbericht.ts` — `verbandsQuelle`/`mitQuelle`, appended by code; the publish gate is `hatQuellenlink` in `redaktion/status.ts`                                                                                                                                                                                                                                                                                                                                                                                                                       |
| an Abfuhrkalender the newsroom wants                                                         | paste the PDF's address in the workspace — „Entsorgung" → „Abfuhrkalender erfassen"; one PDF per zone (Riehen) registers zone by zone into the same calendar                                                                                                                                                                                                                                                                                                                                                                                                      |
| a weekly paper the newsroom wants read                                                       | „Gemeinden" (Zahnrad) → „Wochenblatt erfassen" with its archive URL — since 22.11.2026 a setting, no longer on the desk; the platform decides the parser (`konnektor`: WordPress-Archivliste, lokalzeitungen.ch, issuu or Localpoint) — a fifth platform gets its own value in `shared/wochenblatt/`                                                                                                                                                                                                                                                              |
| from which grade the Wochenblätter or SMD run pre-writes a Meldung                           | „Gelerntes" → „Tische": the threshold of `tisch: wochenblatt` / `tisch: smd` (threshold alone). The grades are defined in `INVENTAR_SYSTEM_PROMPT` (`redaktion/presseschau.ts`) and `SMD_SICHTUNG_SYSTEM_PROMPT` (`redaktion/smd.ts`); the run writers are `schreibeWochenblattEntwuerfe` (`redaktion/presseschaumeldungen.ts`) and `schreibeSmdMeldungen` (`redaktion/smdmeldungen.ts`). Neither desk publishes by itself — «Alle publizieren» is `POST /redaktion/wochenblaetter/publizieren` and `…/smd/publizieren`                                           |
| a new rule about what a press review may say                                                 | `redaktion/presseschau.ts` — the prompt **and** the checks next to it (attribution, digits, verbatim overlap)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| a new rule about what a gazette article may say                                              | `redaktion/amtsblatt.ts` — the prompt **and** the checks (attribution, digits, absolute dates, no private names)                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| a new rule about what a broadcast Meldung may say                                            | `redaktion/sendung.ts` — the prompt **and** the checks (attribution per show, digits, verbatim overlap against the transcript)                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| which names a broadcast is scanned for                                                       | nothing — `gemeindeTreffer` uses the active `gemeinden` rows, so adding a municipality adds it to the scan                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| which gazette rubrics reach the desk                                                         | `GRUPPE_JE_UNTERRUBRIK`/`GRUPPE_JE_RUBRIK` in `shared/amtsblatt/parse.ts` — sub-rubric first, rubric second; an unmapped rubric is dropped, never guessed                                                                                                                                                                                                                                                                                                                                                                                                         |
| a municipality's postcodes                                                                   | „Gemeinden" → die Karte → Abschnitt „Amtsblatt"; ohne sie bleiben Handelsregister, Konkurse und Betreibungen dieser Gemeinde unsichtbar — und die Beschaffungen, die andere in ihr ausschreiben                                                                                                                                                                                                                                                                                                                                                                   |
| a municipality's procurement offices on simap.ch                                             | `gemeinden.simap_vergabestellen` (JSON, Admin-UI) — die uuid aus `/procoffices/v1/po/public`, aber ERST gegen die PLZ ihrer Publikationen prüfen: das Verzeichnis nennt keinen Kanton. Leer heisst nicht blind, nur „keine eigenen"                                                                                                                                                                                                                                                                                                                               |
| a new rule about what a procurement article says                                             | `redaktion/amtsblatt.ts` — derselbe Prompt und dieselben Checks, mit `quelleTyp: 'simap'` als Verzweigung für Attribution und Quellenzeile                                                                                                                                                                                                                                                                                                                                                                                                                        |
| a new rule about what a reminder may say                                                     | `redaktion/erinnerung.ts` — the prompt **and** the check next to it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| a one-off data repair or backfill                                                            | rows only: a one-shot Flow, else `apps/directus/migrations/*.mts` as a last resort                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| a rule about what a desk proposes or how it writes                                           | say it — in the reject comment, the hand-up Begründung, the chat, or „Gelerntes" → „Regel erfassen"; it lands in `redaktionswissen` with `bereich` + `stufe`. Code: `redaktion/gedaechtnis.ts` (store), `redaktion/lernen.ts` (rules)                                                                                                                                                                                                                                                                                                                             |
| the news page of a municipality's own website                                                | „Gemeinden" → die Karte → Abschnitt „Gemeindeseite" (the endpoint reads the page BEFORE it writes — a wrong address fails the form, not tomorrow's run); leer heisst: keine Mitteilungen von dieser Gemeinde                                                                                                                                                                                                                                                                                                                                                      |
| an events calendar the newsroom wants read                                                   | „Gemeinden" → die Karte → Abschnitt „Veranstaltungskalender" — eine LISTE je Gemeinde. Der Endpunkt liest die Seite vorher; erkennt ein Leser die Vorlage, wird sie gelesen, welcher `art` auch immer. Eine Plattform oder ein Veranstaltungsort ohne Leser darf erfasst werden und steht dann inaktiv da, mit dem Grund                                                                                                                                                                                                                                          |
| the blood-donation dates of a municipality (Blutspende SRK)                                  | eine Zeile `art: organisation` je Gemeinde und Postleitzahl, Adresse = die PLZ-Suche von blutspende.ch (`migrations/20260930A` saet die zehn); eine zweite PLZ ist eine zweite Zeile in der Karte. Die Familie ist `blutspende_termine`, eine Eckdaten-Vorlage (`nurEckdatenVorlage`)                                                                                                                                                                                                                                                                             |
| how many appearances a Blutspende gets, and on which days                                    | `redaktion/termin.ts` → `planeDreiAufrufe` — zwei Wochen davor, Montag der Terminwoche, am Tag (Endzeit gegen die Lesezeit), genau drei, kein „sofort" (`wichtig: null`). Die Regel der Redaktion vom 30.09.2026; die Redaktion aendert sie je Meldung auf der Karte                                                                                                                                                                                                                                                                                              |
| a new rule about what an events Meldung may say                                              | `redaktion/veranstaltung.ts` — the prompt **and** the checks (Attribution an den Kalender, absolute Daten und Zeiten, Ziffern gegen die Angaben, keine selbst geschriebenen Links)                                                                                                                                                                                                                                                                                                                                                                                |
| what makes an Anlass worth proposing at all                                                  | `shared/veranstaltung/anker.ts` — die Anker in fester Reihenfolge, Abfuhr vor Rhythmus; der Rhythmus entscheidet nur, was Routine ist                                                                                                                                                                                                                                                                                                                                                                                                                             |
| a calendar that answers only through a data door                                             | eine eigene Familie in `shared/veranstaltung/` plus ein Fingerabdruck in `shared/gemeindeseite/erkennung.ts` und ein Eintrag in `TUER_VORLAGEN` — `leseUebersicht` fragt sie dann, statt ihr HTML zu parsen. Muster: `drupal.ts`                                                                                                                                                                                                                                                                                                                                  |
| a fourth calendar platform (Crossiety, Z7, kalländer)                                        | `shared/veranstaltung/` als eigene Familie plus ein Wert in `veranstaltungsquellen.art` — nie Code je Host, und je Plattform ein eigener Entscheid (Constraint 4). Muster seit 30.09.2026: `blutspende_termine` — Fingerabdruck in `erkennung.ts`, Listenparser in `liste.ts`, Detailparser in `veranstaltung/detail.ts`, und der Lauf liest jede aktive Zeile                                                                                                                                                                                                    |
| a new rule about what a municipal-news Meldung says                                          | `redaktion/gemeindeseite.ts` — the prompt **and** the checks (attribution to the Gemeinde, digits, absolute dates, no self-written links, verbatim overlap against the municipality's text)                                                                                                                                                                                                                                                                                                                                                                       |
| a new rule about what a Kanton Meldung may say                                               | `redaktion/kanton.ts` — the prompt **and** the checks (Attribution an den Kanton bzw. die Polizei, Ziffern, absolute Daten, keine Links, 8-Gramm-Ueberlappung, bei Polizeimeldungen keine genannte Person)                                                                                                                                                                                                                                                                                                                                                        |
| a new rule about what an SMD Meldung may say                                                 | `redaktion/smd.ts` — the prompt **and** the checks (Attribution ans Medium — Domain oder Kurzname —, Ziffern gegen den Beitrag, absolute Daten, keine Links, 8-Gramm-Ueberlappung gegen den Beitrag); the source line is `quelleZeile`, with «(Abo)» or «(Artikel nicht online verfügbar)»                                                                                                                                                                                                                                                                        |
| a publisher whose online articles the SMD desk should link                                   | `shared/verlage/` — a row in `TUEREN` where the family is CH Media or Tamedia, else a third family with its own measured handle (sitemap title, page field); a medium without a door stays «nicht online verfügbar», and the editor sets the link by hand (`POST /redaktion/smd/:id/link`)                                                                                                                                                                                                                                                                        |
| the SMD mail: another saved search, another mailbox                                          | `SMD_IMAP_SUBJECT_FILTER` (the same `IMAP_*` mailbox as the two shows; docker-compose.yml carries the subject as its DEFAULT, because it is a fixed public string, so a host without the variable reads the dossiers from day one); which municipalities SMD searches for is the saved search on smd.ch, maintained there — on 12 October 2026 it named seven of the ten covered municipalities                                                                                                                                                                   |
| a new rule about what a Buschtelefon-Meldung may say                                         | `redaktion/buschtelefon.ts` — the prompt **and** the checks (Herkunft genannt und als unbestätigt bezeichnet, Ziffern gegen das Material, absolute Daten, keine Links, kein Nachname, keine Telefonnummer, E-Mail oder Adresse einer Privatperson, 8-Gramm-Ueberlappung gegen Beitrag, Bildtexte und Kommentare). The faces live in `redaktion/warnungen.ts` and name only the KIND of finding; the details go to `buschtelefon_funde.entwurf_bedenken`, never into `zeit_warnungen`                                                                              |
| which link a Buschtelefon-Meldung carries                                                    | `quellenAdresse`/`quelleZeile` in `redaktion/buschtelefon.ts` — the post for a public source, the group for a closed or unknown one, none where the group's address is unknown; `datengrundlageVon` hands the same address to the Dorfkönig                                                                                                                                                                                                                                                                                                                       |
| how much reaches the Buschtelefon desk, or from which grade the run drafts                   | „Gelerntes" → „Tische": the threshold of `tisch: buschtelefon` (`POST /redaktion/tische/buschtelefon`, `tischFelder` keeps the threshold and drops the events-only keys). A proposal IS what gets a draft; what the grades mean stands in `BUSCHTELEFON_SICHTUNG_SYSTEM`                                                                                                                                                                                                                                                                                          |
| how long a find's material is kept                                                           | `aufraeumAktion` with `OFFEN_TAGE`, `REST_TAGE`, `HOECHSTENS_TAGE` in `redaktion/buschtelefon.ts`, applied by `raeumeAuf` in every run; a row is never deleted, `leereMaterial` empties it                                                                                                                                                                                                                                                                                                                                                                        |
| a field, enum or rule of the Buschtelefon door                                               | `apps/directus/BUSCHTELEFON_SCHNITTSTELLE.md` first — it is the contract with the other side — then `shared/buschtelefon/typen.ts` and `parse.ts` (an unknown extra field is ignored, an invalid find is named with its `folge` and never stops the read)                                                                                                                                                                                                                                                                                                         |
| which Facebook groups are read, or a second channel                                          | nothing here: the sources are the Buschtelefon's, mirrored into `buschtelefon_quellen` on every fetch; Instagram and TikTok arrive through the same door and appear on their workbench by `kanal`                                                                                                                                                                                                                                                                                                                                                                 |
| which lists of the canton are read                                                           | `quellen.konfiguration.listen` der Zeile `typ: kanton` (Admin-UI) — Kennung, Pfad und Sprechername je Liste, `seite` der oeffentliche Host; die Direktions-Seiten braucht es nicht, die allgemeine Liste ist gemessen vollstaendig                                                                                                                                                                                                                                                                                                                                |
| how much reaches the Gemeinde or Veranstaltungen desk, or how far ahead an Anlass comes      | „Gelerntes" → „Tische" (Zahnrad): Schwelle 1–4 und Vorlauf je Stufe, eine Zeile je Tisch in `tischeinstellungen` (`POST /redaktion/tische/:tisch`); was die Stufen bedeuten, steht in den zwei Sichtungs-Prompts (`redaktion/gemeindeseite.ts`, `redaktion/veranstaltung.ts`), die Regel in `redaktion/tischeinstellungen.ts`, ihr Spiegel in `lib/tische.ts`                                                                                                                                                                                                     |
| a fifth CMS family among the municipal websites                                              | `shared/gemeindeseite/erkennung.ts` (fingerprint) + one list parser in `liste.ts` and one detail parser in `detail.ts`, each with a saved fixture — never a host name                                                                                                                                                                                                                                                                                                                                                                                             |
| an agenda entry the crawler could not fetch                                                  | the banner in the workspace → „Eintrag von Hand erfassen"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| a municipality the newsroom covers                                                           | „Gemeinden" → „Gemeinde hinzufügen" — aus dem Verzeichnis, oder ausserkantonal neu erfasst (Name, BFS-Nummer, Bezirk) — and for the vote graphic, regenerate its map (`npm run karte` in the bundle, see the next row)                                                                                                                                                                                                                                                                                                                                            |
| which municipalities the vote graphic shows                                                  | `STANDARD` in `apps/directus/extensions/app/scripts/regionkarte.mts`, or `npm run karte -- --gemeinden <bfs,…>` in the bundle; commit the regenerated `shared/abstimmung/regionkarte.ts`. It does NOT follow the active `gemeinden` rows: the eleven are the ten covered municipalities plus Dornach (SO), by the newsroom's decision. Their neighbours fill the map, except `OHNE` (eight left off on 3.12.2026, 17 remain); `ORIENTIERUNG` names the places labelled on every map (Basel)                                                                       |
| which municipalities a weekly paper covers                                                   | „Gemeinden" → die Karte → „Zuordnung ändern"; ein NEUES Blatt weiterhin im Reiter „Wochenblätter"                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| what the outside events site gets (unreviewed Anlässe, duplicates merged)                    | `endpoints/veranstaltungen/tuer.ts` — pure rules, `baueAntwort`; the key is `VERANSTALTUNGEN_API_KEY` in `X-Veranstaltungen-Key`. The consumer's handover is `2026-11-17_anleitung_veranstaltungen_schnittstelle.md`; a breaking change is format `redaktion-veranstaltungen/2` and a `/v2` path, a new field is not                                                                                                                                                                                                                                              |
| a change to what the Dorfkönig reads                                                         | `endpoints/api/` in the bundle — the register drives the routes AND the docs; contract in [apps/directus/SCHNITTSTELLE.md](apps/directus/SCHNITTSTELLE.md)                                                                                                                                                                                                                                                                                                                                                                                                        |
| what counts as an important event, or how its termin is planned                              | `redaktion/termin.ts` (the plan: ideal, ende, which appearances) and the two writers' prompts; the newsroom's verdicts feed back through `redaktion/wichtigkeit.ts`. A standing rule goes into „Gelerntes" → „Regel erfassen" with `stufe: text`                                                                                                                                                                                                                                                                                                                  |
| a consumer of the API that gets duplicates, or a new consumer                                | nothing to build: it asks with `?abnehmer=<kennung>` and confirms with `POST /api/v1/abnehmer/<kennung>/abgeholt` (SCHNITTSTELLE.md 1.5.0, rules in `endpoints/api/abholung.ts`); its row appears in `abnehmer` by itself. The key is `BLOG_API_ABNEHMER_KEY`                                                                                                                                                                                                                                                                                                     |
| who may enter from the We.Publish editor                                                     | `redaktion/editorzugang.ts` — `rolleFuer` (which editor permission opens the door) and `pruefeToken` (whose token is accepted); the Directus user itself is created by hand in the admin UI, never here                                                                                                                                                                                                                                                                                                                                                           |
| a second medium, or a second statistics portal                                               | [apps/directus/MEDIUM_ANLEGEN.md](apps/directus/MEDIUM_ANLEGEN.md) — a portal is a ROW in `quellen` (`basis_url` + `konfiguration`), never a constant and never an environment variable                                                                                                                                                                                                                                                                                                                                                                           |
| which municipalities lie under the south approach                                            | „Gemeinden" → die Karte → `gemeinden.suedanflug`; die Quote gilt für den FLUGHAFEN, wer betroffen ist, entscheidet die Redaktion. Leer heisst: die Monatszeile steht da und sagt, dass niemand erfasst ist                                                                                                                                                                                                                                                                                                                                                        |
| the thresholds of the Südanflug-Quote                                                        | `quellen.konfiguration` der EuroAirport-Zeile (`{monatsschwelle, jahresschwellen}`) — 40 Prozent im Monat ist die Schwelle der Redaktion, 8 und 10 im Jahr die der Pistenbenutzungsvereinbarung von 2006                                                                                                                                                                                                                                                                                                                                                          |
| a new rule about what a Südanflug-Meldung may say                                            | `redaktion/suedanflug.ts` — the prompt **and** the checks (Ortsregel, Provisorik, Attribution an den EuroAirport, Ziffern, absolute Daten, keine selbst geschriebenen Links)                                                                                                                                                                                                                                                                                                                                                                                      |
| a new rule about what an Abstimmungs-Meldung says                                            | `redaktion/abstimmungstag.ts` (die Tageszusammenfassung) — the prompt **and** the checks (Abweichung vom Code, keine Zahl von Kanton/Bund, Stichfragenregel, Attribution an den Kanton, absolute Daten, keine Links, die kommunale Vorlage steht im Text)                                                                                                                                                                                                                                                                                                         |
| a municipality's own (communal) Vorlage on a vote day                                        | nothing to register: `shared/abstimmung/kommunal.ts` reads VoteInfo's file of the day and assigns by BFS number; the address is `quellen.konfiguration.abstimmungen_kommunal` (`migrations/20261129A`), what it means for one municipality is `kommunalFuer` in `redaktion/abstimmungstag.ts`. A counter-proposal, a tie-break or an election is named on the draft and not read — reading those is a parser of its own                                                                                                                                           |
| the dataset a portal carries its votes in                                                    | `quellen.konfiguration.abstimmungen` (JSON, Admin-UI) — die Datensatz-Id des Portals, gesetzt von `migrations/20260918B`. Leer heisst: dieses Portal wird am Abstimmungssonntag nicht gelesen, und der Lauf nennt es                                                                                                                                                                                                                                                                                                                                              |
| the timing of a vote Sunday                                                                  | der Flow «Abstimmungen holen» (`*/30 14-20 * * 0`) plus `operations/abstimmungen-holen`; ausserhalb bleibt es beim Katalogwächter um 06:00                                                                                                                                                                                                                                                                                                                                                                                                                        |
| a new rule about what a Verkehr-Meldung may say                                              | `redaktion/verkehr.ts` — the two prompts (Radarstandort, Geschwindigkeitskontrollen) **and** the checks (Attribution an die Polizei BL bzw. die Gemeindepolizei, Ziffern gegen die Angaben, absolute Daten, keine Links); the figures themselves are `zusammenfassung` in `shared/verkehr/parse.ts`, code over every line                                                                                                                                                                                                                                         |
| a second municipality's speed-control sheet, or another radar list                           | a `quellen` row: `typ: geschwindigkeitskontrollen` with `konfiguration.gemeinde_bfs` (+ `polizei`) where the table is Reinach's, else a second parser in `shared/verkehr/`; `typ: radar_bl` reads one page through the canton's data door, its PDF only when the address changes                                                                                                                                                                                                                                                                                  |
| a Meldung the source does not carry enough for — the editor knows more, or writes it herself | the button «Mit eigenen Angaben» beside every «Meldung schreiben» (`components/EigeneMeldung.tsx`): ergänzende Angaben go to the SAME `…/meldung` endpoint as `{ergaenzung}` and ride into the prompt as a block of their own, their digits allowed, their days possible termine, never attributed to the source; `{eigene: {titel, lead, text}}` creates the article without a model call, the source line still the code's. Rules and faces in `redaktion/ergaenzung.ts`; both are kept in `datengrundlage.ergaenzung` so a chat revision hands them over again |
| which desks publish their run's drafts by themselves (Auto-Publish)                          | «Gelerntes» → «Auto-Publish»: `tischeinstellungen.auto_publizieren` per desk, off by default. Rules in `redaktion/autopublish.ts` (only this run's drafts, only without a warning, signed `automatik`); a new desk joins `AUTO_TISCHE` there AND in `lib/tische.ts`, its writer returns `ids`, and its run calls `publiziereAutomatisch`                                                                                                                                                                                                                          |
| a new environment variable                                                                   | `apps/directus/.env.example` **and** root `.env.example` **and** docker-compose.yml                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| what a desk's model calls cost, or a new model call                                          | «Gelerntes» → «Kosten» reads `modellaufrufe` (`GET /redaktion/verbrauch?tage=N`, `redaktion/verbrauch.ts`). Every call to `shared/claude.ts` names `zweck: 'tisch:zweck'`; a retry is its own purpose (`…:nachfassen`). In money since 1.10.2026: the prices per model are rows in `modellpreise`, edited in the same card                                                                                                                                                                                                                                        |
| which model or token budget a desk or one purpose uses                                       | «Gelerntes» → «Kosten» → the desk → «Einstellen»: a row in `modelleinstellungen` per `zweck` or per `tisch` (`POST /redaktion/modelleinstellungen`), read by `shared/claude.ts` before every call (`wirksameOptionen`), cached a minute by `hooks/modellverbrauch`. Empty means: as in the code. Never a constant per desk                                                                                                                                                                                                                                        |
| a model that is not Claude (Apertus, a local instance)                                       | not without amending hard constraint 2 — see «What the model calls cost»: the decision is the newsroom's, and the place would be a second transport INSIDE `shared/claude.ts`, never a second call site                                                                                                                                                                                                                                                                                                                                                           |
| how big a Sichtung or triage call is, or its model                                           | `redaktion/sichtungspakete.ts` — 25 rows a packet, thinking off, 4000 tokens, prefix cached; the model per desk is the Flow option `model` (Amtsblatt: `sichtungsmodell`, the Haiku 4.5 trial since 30.09.2026)                                                                                                                                                                                                                                                                                                                                                   |

A change that spans both apps starts in `apps/directus` — data model first, then the
GraphQL documents in the frontend.

## Cross-cutting conventions

- **Formatter**: Prettier — no semicolons, single quotes, no trailing commas, 2-space
  indent, 110 columns. Enforced by a **root** Husky + lint-staged pre-commit hook
  across the whole tree.
- **No ESLint.** Prettier plus `tsc --noEmit` (`npm run typecheck`) is the gate.
- **TypeScript strict mode** everywhere, plus `noUncheckedIndexedAccess`.
- **UI labels in German, code and comments in English.** Error messages that reach a
  browser are UI labels — German.
- **Node 22.x**, package manager `npm`, in both apps.
- **Tests by default for new logic.** Vitest in the extension bundle, Jest +
  Testing Library in the frontend. Both are wired and run in CI. Skip only with a
  concrete reason (thin glue, framework plumbing, purely cosmetic). Put the rule in
  a pure function next to the wiring and test that — the pattern is everywhere in
  the example feature.
- **Secrets live in the backend.** The frontend holds no API key and no service
  token; it acts as the signed-in user. See [apps/front/CLAUDE.md](apps/front/CLAUDE.md).
- **Keep the CLAUDE.md files current.** After landing a change, update this file
  and/or the app's when the change affects something a future agent would rely on —
  new endpoint, collection, command, env var, pattern, or a fact that is now wrong.
  Skip it for routine fixes, refactors that don't change shape, dependency bumps and
  copy tweaks. When in doubt: would the next agent be misled by the current text?

## Running it

**Everything in Docker** (what deploys, one command):

```bash
cp .env.example .env         # then put your ANTHROPIC_API_KEY in it
docker compose up --build    # or: npm run up
```

**Local development** (fast feedback, three terminals):

```bash
cd apps/directus/extensions/app && npm run dev   # 1. watch-rebuild the bundle — start first
cd apps/directus && npm run dev                  # 2. Postgres in Docker + Directus on the host
cd apps/front && npm run dev                     # 3. Next dev server
```

Start the extension watcher **before** Directus: Directus refuses to start without a
built bundle, and without the watcher your changes are never picked up.

- Frontend: http://localhost:3000
- Directus admin: http://localhost:8055 — `admin@wepublish.ch` / `admin123`

## How the pipeline hangs together

```
Flow "Portal inventarisieren"  (0 */2 * * *)
  └─ operations/portal-inventur   walks statistik.bl.ch once, page by page
       ├─ Gemeindetabelle?  → against our own 87 names, no model
       ├─ in data.bl.ch?    ┐ 1× Sonnet, both catalogues in the cached prefix
       └─ in der Agenda?    ┘ yes to either → never polled

Flow "Quellen taeglich pruefen"  (0 6 * * *)
  └─ operations/quellen-pruefen
       ├─ portal_bereiche → "Letzte Änderung" of the watched branches only
       ├─ shared/statbl/  → registered tables: is there a new year?
       │                    if so the dataset reopens and the run inherits
       │                    datensaetze.standard_vorgabe — the memory
       ├─ shared/ods/     → the catalogue of EVERY active `ods` source, one
       │                    per portal, each with its own basis_url: what
       │                    changed? A page cap that bites is named in the
       │                    run's hinweise (`katalogKappung`) — the option is
       │                    sized for 188 datasets, data.bs.ch carries 361
       ├─ shared/abstimmung/termine.ts → die kommenden Abstimmungstage des
       │                    Bundes (LINDAS, 1 Abruf), 400 Tage voraus →
       │                    abstimmungstermine
       ├─ shared/agenda/  → the office's agenda: what is coming?
       │                    writes datensaetze + ankuendigungen
       ├─ shared/euroairport/ → die ILS-33-Uebersicht: neue Monate, bewegte
       │                    Adressen. Ein PDF je neuem Monat, hoechstens 12,
       │                    neueste zuerst; `bewerteMonat` markiert eine
       │                    gerissene Schwelle als VORSCHLAG (kein Modell).
       │                    Bewegte Zahlen → Revisionswaechter, dritter Fall
       ├─ shared/verkehr/  → die Standortliste der Polizei BL ueber die
       │                    Datentuer des Kantons (1 Abruf), das PDF nur bei
       │                    neuer Adresse → radarstandorte; neu in einer
       │                    bespielten Gemeinde = VORSCHLAG (kein Modell)
       ├─ shared/verkehr/  → Reinachs Monatsblaetter der Geschwindigkeits-
       │                    kontrollen (1 Seite, je neuem Monat 1 PDF, max.
       │                    12) → geschwindigkeitskontrollen, Bilanz vom
       │                    Code ueber ALLE Zeilen; Monat aus den Zeilen,
       │                    nie aus dem Kopf
       └─ agenda/zuordnung  1× Sonnet per published agenda entry:
                            which portal datasets is this? (catalogue cached)
                            Where the entry links one of the office's web
                            articles, that article is read first
                            (shared/agenda/artikel.ts) and goes into the user
                            turn — three words of agenda title against 188
                            catalogue titles is a coin toss between the three
                            housing datasets, the article says what was
                            counted. It also answers with a LIST: a topic
                            routinely spans several datasets, they all get
                            `datensaetze.ankuendigung`, and the timeline then
                            shows the topic once instead of the same thing
                            three times.

editor marks a dataset relevant  ─────────────┐
  or, from the agenda: picks the dataset       │
  and types an Auftrag for the run  ───────────┤
                                              ▼
Flow "Meldungen erzeugen"  (*/2)   endpoints/redaktion  (immediately)
  └─ operations/redaktion-abarbeiten      └─ same drain(), single-flight
       └─ redaktion/drain.ts
            ├─ eroeffneLaeufe   one run per dataset+period
            ├─ stage A          1× Opus  → briefing for the whole run
            │                    laeufe.vorgabe steers it; earlier periods are
            │                    fetched only when a vorgabe asks for them
            └─ stage B          N× Sonnet → one article per municipality
                                 cached system prompt, checked afterwards.
                                 A REVISION runs DEEP (the newsroom's explicit
                                 decision — an instruction is a deliberate,
                                 expensive step): Opus with adaptive thinking,
                                 a fresh fetch of the run's WHOLE period slice
                                 plus the municipality's complete history, and
                                 the full all-municipalities slice riding in
                                 the per-run cached system prompt
                                 (`buildTiefenSystemPrompt`) so "wie ist der
                                 Elektro-Anteil, verglichen mit den anderen?"
                                 is answerable. Shares and time changes MAY be
                                 computed there — from handed numbers only, and
                                 `ableitbareProzentangaben` pre-computes that
                                 space so every percentage still verifies.
                                 Measured before all this: Binningen's
                                 Motorfahrzeug slice is 56 rows, the prompt
                                 showed 40, "Personenwagen" sorted past the
                                 cut, and the model answered a car question
                                 from the Leichtmotorfahrzeug rows. Stage A
                                 stores the full slice plus the einordnung
                                 computed over ALL rows; the 400-row
                                 `alle_zeilen` sample is GONE — no fallback
                                 recomputes one: a row without a stored
                                 einordnung gets NULL, the prompt says "keine
                                 Vergleichszahlen", and the percentage check
                                 flags every claim.
                                 The same rule holds for the other feeds: a
                                 press-review revision sees the piece's pages,
                                 a broadcast revision the transcript —
                                 the overlap checks keep both in own words.

hooks/meldung-status   guards every status change, on every write path

Both scheduled scrapes can also be started by hand: the button in the
„Gemeinden" tab (POST /redaktion/quellen/lauf, 202 + detached, single-flight,
GET for the status) runs the same two operation handlers with the committed
Flows' options — a button press and a nightly run are indistinguishable.
Waste calendars are deliberately absent: those are registered one PDF at a
time by an editor.

Flow "Wochenblaetter pruefen"  (0 9 * * *)
  └─ operations/wochenblatt-pruefen   per registered paper: read the archive
       ├─ waehleNeueAusgaben   at most ONE new issue per paper per run; a
       │                       first-ever run takes exactly the newest entry
       │                       (backlog ignored forever, that was the deal)
       ├─ PDF → Directus Files, text layer via unpdf → volltext + seiten
       ├─ 1× Opus per issue → CANDIDATES (exclusive journalism only), each
       │  GRADED 1–4 (vorschlag_wert), steered
       │  in the user turn by the desk's RULES (redaktionswissen, numbered
       │  R1…Rn so an answer can cite one), the Bilanz of the last three
       │  issues (taken / handed up / rejected / left lying) and the decided
       │  rows as few-shot examples (lernsignale.ts loads all of it, the
       │  re-inventory button shares the loader)
       └─ schreibeWochenblattEntwuerfe()  after all papers: every open
          candidate of each paper's NEWEST issue graded at or above the
          desk's threshold (tischeinstellungen, tisch wochenblatt) and still
          without a Meldung gets its DRAFT — highest grade first, at most 20,
          the rest named. The candidate stays open, nothing is published,
          nothing is learned. Below the threshold: «Übrige Meldungen
          formulieren» or the editor's own click.

editor takes a candidate over ── POST /redaktion/kandidaten/:id/meldung
  └─ 1× Sonnet over the handed fact summary → short Meldung in own words,
     in-text attribution enforced (check + one retry), source line with
     #page=N appended by code, 8-gram overlap check against the issue's own
     text — then the normal review/chat/publish workflow. Rejection asks for
     the reason; the Perle question is NOT asked here — the chief editor
     answers it on the candidate (POST /redaktion/kandidaten/:id/perle),
     whether or not a Meldung exists. Every decision teaches the next
     inventory.

Flow "Amtsblatt pruefen"  (0 7 * * *)
  └─ operations/amtsblatt-pruefen   je aktive Gemeinde, sequenziell
       ├─ simap.ch VORAB, eigenes try/catch, eigene quellen-Zeile:
       │    ├─ je Gemeinde: issuedByOrganizations=<ihre Vergabestellen>
       │    │               → was sie SELBST ausschreibt und vergibt
       │    ├─ 1× für alle Kantone: orderAddressCantons + alle Untertypen
       │    │               → was ANDERE in ihr bauen, lokal per PLZ zugeordnet
       │    │                 (Kanton/Bund/IWB — publiziert die Gemeinde nie)
       │    └─ je neue Zeile 1 Detail-Abruf → angaben + frist, gleich beim Holen
       ├─ municipalityId=<BFS>        Ort-gebunden: Baugesuche, Planauflagen,
       │                              Verkehr, Grundbuch, Behoerdenbeschluesse
       ├─ municipalityZipCodes=<PLZ>  Adress-gebunden: Handelsregister,
       │                              Konkurse, Betreibungen — DISJUNKT zum
       │                              ersten, beide braucht es
       ├─ 1× Sonnet je Gemeinde  → Sichtung über BEIDE Quellen zusammen:
       │                           was lohnt einen Blick? sortiert, filtert
       │                           nie; die letzten ~20 Entscheide DIESER
       │                           Gemeinde als Beispiele
       └─ je Vorschlag: Einzel-XML (Angaben, Frist, Personennamen) und, wo
          BL Plaene auflegt, 1× Opus über die Planblätter als Bilder
          → planbefunde, jeder mit seinem Blatt
          (simap-Zeilen sind hier aussen vor: plan_status 'nicht_lesbar')

editor takes a publication over ── POST /redaktion/amtsblatt/:id/meldung
  └─ 1× Sonnet über die Angaben + Planbefunde → kurze Meldung; Attribution
     erzwungen (Prüfung + ein Nachfassen), zwei gebaute Links (amtliches PDF
     und die Unterlagen), absolute Fristen, Privatpersonen ungenannt.
     Ablehnen mit Grund und Weiterreichen an die Chefredaktion lehren die
     nächste Sichtung. „Unterlagen lesen" holt die Pläne für jede andere
     Zeile nach — 202 + detached, Fortschritt als plan_status.

Flow "Gemeindeseiten pruefen"  (0 13 * * *)
  └─ operations/gemeindeseiten-pruefen   je aktive Gemeinde: die Newsseite UND
       ihre Kalender — ein Host, eine Pause, ein Detailbudget, zwei Tische
       ├─ robots.txt einmal je Host, Pause je Host (robots' Crawl-delay
       │    verlaengert sie), Weiterleitungen nur auf dieselbe Site
       ├─ Uebersicht lesen → Plattform aus dem HTML erkennen → Liste parsen
       │    (unerkannt oder leer = lauter Fehler; die Newsseite schreibt auf
       │     gemeinden.news_letzter_fehler, ein Kalender auf seine eigene Zeile)
       ├─ Fenster Nachrichten: 7 Tage beim ersten Lesen, sonst 3 — RUECKWAERTS
       ├─ Fenster Anlaesse: heute bis heute+60 — VORWAERTS, ein stattgefundener
       │    Termin kommt nie herein; eine laufende Spanne schon
       ├─ hoechstens 15 Detailseiten je HOST und Lauf — EIN Budget fuer News
       │    und Kalender, vergeben nach Abstand zu heute; der Rest deklariert,
       │    und zwar als Hinweis, nicht als Fehler
       ├─ je neuem Eintrag: Detailseite (oder das direkt verlinkte PDF) samt bis
       │    zu drei eigenen PDFs (unpdf) → gemeindemitteilungen, Kappungen als
       │    hinweise auf der Zeile
       ├─ je Kalender: Eintraege → gruppiereAnlaesse (Serienschluessel) →
       │    erkenneRhythmus → berechneAnker (abfuhr → platzhalter → ausfall/
       │    verschoben → gremium → frist → neu → einmalig → laufend → …) →
       │    Upsert auf (quelle, schluessel); Detail EINMAL je Anlass, bei einem
       │    Gremium dazu die Sitzungsseite mit ihren Traktanden
       ├─ 1× Sonnet je Gemeinde → Sichtung ueber die NEUEN Mitteilungen (Titel +
       │    Auszug, Namen der Anhaenge): Regeln R1…Rn, Bilanz und Beispiele
       │    dieser Gemeinde, und wo eine Mitteilung kuenftige Tage nennt, der
       │    Kalender-Abgleich — was der Veranstaltungstisch an diesen Tagen
       │    fuehrt (kein Abfuhr-Abgleich mehr: der Abfuhrkalender gilt als
       │    vollstaendig, Abfuhren sind nur bei Ausfall oder Verschiebung eine
       │    Meldung — Prompt-Regel); sortiert, filtert nie — BENOTET
       │    (Stufe 1–4, vorschlag_wert), Vorschlag ab der Schwelle des Tischs
       │    (tischeinstellungen), vom Lauf taeglich neu angewandt
       └─ 1× Sonnet je Gemeinde → Sichtung ueber die NEU verankerten Anlaesse
          (benotet beim ersten Sehen; Vorschlag ab der Schwelle und im Vorlauf
          der Stufe — 30/10/5 Tage, tischeinstellungen) plus die faelligen
          Dauerangebote (alle 182 Tage, je Woche so viele, wie der Tisch
          einstellt): der Anker ist eine
          Tatsache des Codes, die Titel der letzten 14 Tage von der Newsseite
          reisen als KONTEXT mit, und herabgestuft wird nie wegen des
          Veranstalters — nur mit genanntem Grund

der Lauf schreibt die Meldung jedes Vorschlags gleich mit (hoechstens 20,
  der Rest wartet auf morgen und wird genannt) — dieselbe Funktion, die auch
  der Knopf ruft. Die UEBRIGEN bleiben ohne Artikel liegen.

editor takes a Mitteilung over ── POST /redaktion/gemeindeseiten/:id/meldung
  └─ 1× Sonnet ueber den ganzen Wortlaut + gelesene Anhaenge → kurze Meldung in
     eigenen Worten; Attribution an die Gemeinde erzwungen (Pruefung + ein
     Nachfassen), Ziffern gegen das Material, absolute Daten, keine selbst
     geschriebenen Links, 8-Gramm-Ueberlappung gegen den Gemeindetext;
     Quellenzeile vom Code: die Unterseite der Gemeinde + die gelesenen
     Dokumente. Ablehnen mit Grund und Weiterreichen lehren die naechste
     Sichtung (bereich gemeinde).

editor takes an Anlass over ── POST /redaktion/veranstaltungen/:id/meldung
  └─ 1× Sonnet ueber die STRUKTURIERTEN Fakten (Termine, Zeit, Ort,
     Veranstalter, Preis, Anmeldung, Traktanden, gelesene Dokumente) → kurze
     Meldung; Attribution an den Kalenderbesitzer erzwungen (Pruefung + ein
     Nachfassen), Datum und Uhrzeit ABSOLUT, Ziffern gegen die Angaben, keine
     selbst geschriebenen Links; ein Dauerangebot traegt zusaetzlich eine
     Stand-Zeile. Quellenzeile vom Code: der Kalendername + die Seite des
     Anlasses. Ablehnen mit Grund und Weiterreichen lehren die naechste
     Sichtung (bereich veranstaltung); der Dauerangebot-Schalter
     (POST …/dauerangebot) kostet keinen Modellaufruf.

Flow "Kanton pruefen"  (0 12 * * *)
  └─ operations/kanton-pruefen   die zwei Listen des Kantons, ueber die Datentuer
       ├─ je Liste EIN Abruf (b_size 50, neueste zuerst): Fenster 3 Tage, beim
       │    ersten Lesen 7 — nie das Archiv (7'976 bzw. 9'832 Eintraege)
       ├─ je neuem Eintrag im Fenster 1 Detail-Abruf → Datum aus news_date,
       │    Text aus den Bloecken in Layout-Reihenfolge, Anriss vorangestellt
       ├─ vorfilter()  Titel + Anriss + Text gegen die aktiven Gemeinden, mit
       │    Wortgrenzen; nennt er keine → nicht gespeichert, morgen erneut
       ├─ eine Zeile je genannter Gemeinde (url, gemeinde) → kantonsmitteilungen
       ├─ 1× Sonnet je Gemeinde mit neuen Zeilen → Sichtung: betrifft es DIESE
       │    Gemeinde konkret, oder ist sie ein Name in einer Liste? Auszug =
       │    Anfang PLUS die Fundstellen des Gemeindenamens (auszug.ts); Regeln
       │    R1…Rn, Bilanz und Beispiele dieser Gemeinde; sortiert, filtert nie
       └─ je Vorschlag die Meldung gleich mit (hoechstens 20, Rest genannt) —
            dieselbe Funktion wie der Knopf; Attribution an Kanton oder
            Polizei erzwungen, Polizei nie ueber eine Person

editor takes a Kantonsmitteilung over ── POST /redaktion/kanton/:id/meldung
  └─ 1× Sonnet ueber den ganzen Wortlaut → kurze Meldung in eigenen Worten;
     Quellenzeile vom Code: «Medienmitteilung des Kantons Basel-Landschaft
     (Behoerde) vom …» bzw. «Polizeimeldung der Polizei Basel-Landschaft vom
     …» plus die Seite auf baselland.ch (nur verlinkt). Ablehnen mit Grund —
     `nur_erwaehnt` ist der eigene — und Weiterreichen lehren die naechste
     Sichtung (bereich kanton).

Flow "SMD pruefen"  (0 45 14,16 * * *)   die Mail kommt um 14:30, der zweite Lauf ist der gratis Nachlauf
  └─ operations/smd-pruefen   dasselbe Postfach wie die zwei Sendungen, dritter Betreff-Filter
       ├─ Dedup ueber source_subject in smd_dossiers (DIESE Datenbank, nie das Seen-Flag)
       ├─ PDF → Directus Files, Textebene → parseDossier: das Inhaltsverzeichnis
       │    schneidet die Dokumente, ein Blog wird zu seinen Eintraegen
       ├─ kandidatenAus()   ein Artikel ist einer; ein Blog nur seine Eintraege
       │    der letzten drei Tage — aeltere gezaehlt, nie gespeichert
       ├─ vorfilter()       Titel + Lead + Text gegen die aktiven Gemeinden, mit
       │    Wortgrenzen; nennt er keine → nicht gespeichert
       ├─ Dedup auf (schluessel, gemeinde) → was ein frueheres Dossier schon
       │    brachte, ist eine Wiederholung, kein Link, keine Zeile
       ├─ shared/verlage/   je neuem Beitrag EIN Abruf: CH Media ueber die
       │    News-Sitemap (Print-Titel), Tamedia ueber die Artikelseiten des
       │    Fensters (Print-Titel, Lead); hoechstens 20 Seiten je Lauf, genannt
       ├─ eine Zeile je genannter Gemeinde → smd_beitraege, mit link_url,
       │    link_status, link_abo
       ├─ 1× Sonnet je Gemeinde mit neuen Zeilen → Sichtung: HANDELT der
            Beitrag von der Gemeinde oder ERWAEHNT er sie bloss? Regeln R1…Rn,
            Bilanz und Beispiele dieser Gemeinde (je Medium); sortiert, filtert
            nie — BENOTET (Stufe 1–4, vorschlag_wert), Vorschlag ab der
            Schwelle des Tischs (tischeinstellungen, tisch smd), vom Lauf
            jedes Mal neu angewandt (gleicheSmdSchwelleAb)
       └─ je BENOTETEM Vorschlag die Meldung gleich mit (hoechstens 20, die
            hoechste Stufe zuerst, Rest genannt) — dieselbe Funktion wie der
            Knopf. Publiziert wird nichts: «Alle publizieren» ist ein Griff
            der Redaktion.

editor takes an SMD piece over ── POST /redaktion/smd/:id/meldung
  └─ 1× Sonnet ueber den Wortlaut des Beitrags → kurze Meldung in eigenen
     Worten; das Medium im Text genannt (Pruefung + ein Nachfassen), Ziffern
     gegen den Beitrag, absolute Daten, keine selbst geschriebenen Links,
     8-Gramm-Ueberlappung gegen den Beitrag. Quellenzeile vom Code: Medium,
     Tag (bei einem Blog-Eintrag Blog und Uhrzeit) und der Online-Artikel als
     Link «Artikel auf ‹Medium› (Abo)» — oder «(Artikel nicht online
     verfügbar)». POST …/link setzt den Link von Hand, ein Entwurf folgt.
     Ablehnen mit Grund (nur_erwaehnt) und Weiterreichen lehren die naechste
     Sichtung (bereich smd).

Flow "Buschtelefon abholen"  (0 0 12,13,14 * * *)   die Freigabe kommt vor 11:55, 13 und 14 Uhr sind gratis Nachlaeufe
  └─ operations/buschtelefon-abholen   die Uebergabetuer des Buschtelefons, Vertrag buschtelefon-redaktion/2
       ├─ holeAbEinzeln()   ein Lauf je Prozess, Flow und Knopf zusammen; ein
       │    zweiter Aufruf → status «laeuft», kein Abruf, kein Modell
       ├─ liesZugang()   fehlt eine der drei Variablen → «nicht eingerichtet», kein
       │    Fehler; Aufraeumen und vollendeEntfernungen laufen trotzdem, das
       │    Lesezeichen bleibt
       ├─ /quellen → buschtelefon_quellen (Upsert auf kennung): Stand je Quelle,
       │    fehler_seit, n_aussortiert, n_zu_alt — eine stille Gruppe und eine,
       │    die seit drei Tagen scheitert, sehen sonst gleich aus
       ├─ /funde?nach=<Lesezeichen>, Seite um Seite (hoechstens 100, deklariert);
       │    410 stand_zu_alt → EINMAL ohne nach, auf kennung zusammengefuehrt;
       │    freigabe.tag ≠ heute → Hinweis am Tisch
       ├─ je Fund in aufsteigender folge, jeder fuer sich: abgleich()
       │    ├─ neu            → Zeile, Gemeinde per BFS-Nummer (gemeindeFuer)
       │    ├─ ersetzen       → nur solange offen: Material neu, Note weg,
       │    │                   neue_kommentare gezaehlt, unberuehrter Entwurf verworfen
       │    ├─ entschieden    → bleibt, wie er beim Entscheid war; an der Quelle
       │    │                   entfernte Kommentare verlieren trotzdem ihren Wortlaut
       │    ├─ nicht_erreichbar → nur ein Hinweis; Note und Entwurf bleiben
       │    ├─ material_geloescht → ignoriert und gezaehlt, nie «neu»
       │    ├─ wiederbeleben  → an der Quelle geloescht, nie von einer Person
       │    │                   entschieden, nun wieder aktiv: offen, neu gesichtet
       │    └─ entfernt       → Material sofort leer, entfernt_grund gespeichert,
       │                        UNPUBLIZIERTE Meldung verworfen; publizierte bleibt.
       │                        Die Faehrte traegt keinen Wortlaut, nichts zu leeren
       │    was sich nicht schreiben laesst, wird genannt und uebersprungen —
       │    das Lesezeichen rueckt trotzdem vor, nach jeder Seite geschrieben
       ├─ raeumeAuf()   offen 14 Tage (ab Freigabe oder Rueckgabe, das Spaetere)
       │    → verfallen; abgelehnt/uebernommen: erst Kommentare und Bildtexte,
       │    nach 30 Tagen der Rest; laengstens 90. Die Zeile bleibt immer — ihre
       │    kennung ist das Gedaechtnis. vollendeEntfernungen() beendet, was ein
       │    Entfernen halb liegen liess
       ├─ 1× Sonnet je Paket (25 Zeilen, je Gemeinde; ohne Gemeinde eine eigene
       │    Gruppe) → Sichtung: BENOTET 1–4 mit Begruendung, filtert nie; Beitrag,
       │    Bildtexte, Geteiltes, Linktitel und der Anfang der Kommentare; Regeln
       │    R1…Rn, Bilanz und Beispiele dieser Gemeinde. Vorschlag ab der Schwelle
       │    des Tischs, vom Lauf taeglich neu angewandt
       └─ je Vorschlag MIT Gemeinde die Meldung gleich mit (hoechstens 20, Rest
            genannt) — dieselbe Funktion wie der Knopf; lehrt nichts, die drei
            Entscheide bleiben offen

editor takes a find over ── POST /redaktion/buschtelefon/:id/meldung
  └─ 1× Sonnet ueber Beitrag, gelesene Bildtexte, Geteiltes, Links und die
     Kommentare (hoechstens 60, Rest deklariert) → kurze Meldung in eigenen
     Worten; Herkunft und «nicht unabhaengig bestaetigt» erzwungen (Pruefung +
     ein Nachfassen), Vornamen erlaubt, Nachname/Telefon/E-Mail/Adresse einer
     Privatperson geprueft, Ziffern gegen das Material, absolute Daten, keine
     selbst geschriebenen Links, 8-Gramm-Ueberlappung. Quellenzeile vom Code:
     oeffentliche Gruppe → «Zum Beitrag», geschlossene → «Zur Gruppe» oder kein
     Link. Liegt schon der Entwurf des Laufs da, setzt der Klick nur
     «uebernommen». Ablehnen mit Grund (unbestaetigt, personenbezug …) leert
     Kommentare und Bildtexte sofort; Ablehnen und Weiterreichen lehren die
     naechste Sichtung (bereich buschtelefon). Ist die Meldung schon ueber den
     Entwurf hinaus (Gegenpruefung, freigegeben, publiziert), verweigern beide
     mit 409 MELDUNG_IN_ARBEIT — erst die Meldung verwerfen.

Flow "Abstimmungen holen"  (*/30 14-20 * * 0)   nur am Abstimmungssonntag
  └─ operations/abstimmungen-holen   je aktivem ods-Portal mit Datensatz
       ├─ EIN Abruf: alle Zeilen des heutigen Tages, 86 Gemeinden mal N
       │    Vorlagen (gemessen: 430 Zeilen, 294 KB). Keine Zeilen = keine
       │    Abstimmung = fertig, und das war der ganze Preis
       ├─ gemeindeStand()   je Gemeinde ueber den GANZEN Tag: eine offene
       │    Zeile heisst, ueber diese Gemeinde wird nichts geschrieben
       ├─ gruppiereNachVorlage()  vote_id traegt Initiative, Gegenvorschlag
       │    und Stichfrage zusammen — eine Zeile je Frage
       ├─ kantonsSumme()    ueber ALLE 86 Gemeinden oder gar nicht; gegen
       │    Datensatz 10500 auf dreizehn Stellen geprueft
       ├─ stichfrageGilt()  nur wenn der Kanton beide Vorlagen annahm
       ├─ einmal je Abstimmungstag: die Beteiligung der letzten Abstimmung
       │    davor, je bespielter Gemeinde (zwei Abrufe, nie wiederholt)
       ├─ bei eidgenoessischen Vorlagen: die Tagesdatei des Bundes (1 Abruf),
       │    nur ob angenommen (final oder als Zwischentendenz), nie eine Zahl;
       │    gepaart ueber den Titel, sonst ueber seinen Kern (ohne Erlassdatum
       │    und Kuerzel), nie ueber die Reihenfolge
       ├─ tagBereit()  alle bespielten Gemeinden ausgezaehlt → erst jetzt:
       │    die kommunalen Vorlagen des Tages aus VoteInfo (1 Abruf, alle
       │    Kantone, zugeordnet ueber die BFS-Nummer). Beendet = Tatsache;
       │    zaehlt noch = diese Gemeinde wartet; Gegenvorschlag/Wahl oder
       │    Datei unlesbar = Warnung auf dem Entwurf
       └─ je Gemeinde EINE zusammenfassende Meldung als Entwurf — Bund, Kanton,
            Gemeinde, je ein Absatz —, hoechstens 20 je Lauf; ein Bund, der
            noch zaehlt, als Tendenz mit Hinweis. Vorher kein Modellaufruf.

editor or run writes a day ── POST /redaktion/abstimmungen/:id/meldung
  └─ 1× Sonnet ueber ALLE Vorlagen des Tages (Gemeindezahlen, „anders als der
     Kanton/die Schweiz" vom Code, letzter Abstimmungstag; KEINE Zahl von
     Kanton oder Bund) → eine Meldung; Attribution an den Kanton erzwungen
     (Pruefung + ein Nachfassen), Ziffern gegen die Angaben, absolute Daten,
     keine selbst geschriebenen Links, und die Stichfrage nur, wenn sie
     etwas entscheidet. Quellenzeile vom Code: die Tagesseite. Eine Gemeinde,
     die noch auszaehlt, bekommt 422 statt eines Zwischenstands.

Flow "Sportresultate holen"  (0 30 6 * * *)
  └─ operations/sportresultate-holen   dispatches on vereine.quelle
       ├─ fvnws        1 request for ALL football clubs (the "what's on" page)
       │                 ├─ istInteressant()  drops Nachwuchs, Senioren, Test-
       │                 │                    spiele — 39 on one club page, 4
       │                 │                    worth reporting
       │                 └─ ordneVereinZu()   against our own vereine, no model
       ├─ swissvolley  1 request PER TEAM (vereine.ergebnis_url)
       ├─ handball     1 request PER TEAM — the friendliest source: every row
       │                 prints a real ISO instant, so no month names and no
       │                 timezone arithmetic. But an unplayed fixture shows
       │                 "0 - 0", so a score is only read once the match is past.
       ├─ basketball   1 request per GROUP (swiss.basketball, XML), shared by
       │                 every club of that group; ordneBasketballZu() against
       │                 vereine.externe_id (the teamId), no model. An unplayed
       │                 match carries no result attribute at all — not "0".
       ├─ everything else — skipped, and the sports are named in the log
       ├─ ersteMannschaftAbgleich()  je Verein ueber Bestand UND Neues: was
       │                  unter der besten Liga liegt, wird nicht geschrieben —
       │                  und was schon dasteht, geloescht (ausser eine Meldung
       │                  zeigt darauf)
       └─ schreibeSpielberichte()  every new result gets its draft in the SAME
                          run (redaktion/spielberichte.ts, shared with the
                          button): the editor finds a written report, not a
                          fixture to press a button on. Bounded at 10 per pass;
                          a backlog is worked off over several mornings. Where
                          the result is genuinely all we know — no league, no
                          club note, no earlier match — the article shrinks to
                          two or three sentences (`nurDasResultat`), because
                          padding a bare 2:2 can only be done by inventing.

editor registers an Abfuhrkalender (PDF address or file)  ── endpoints/redaktion
  one calendar per municipality+year, one or more DOCUMENTS below it —
  Riehen prints a separate PDF per zone, so its calendar owns two, each with
  its zone label and an editor-written note ("umfasst auch Bettingen") that
  every reminder of that zone states as a fact
  └─ POST /entsorgung/kalender/:id/extrahieren   answers 202, runs detached
       (a dense year grid takes Opus 8–10 minutes — longer than any proxy
       holds a connection; progress lives on the records as status 'liest',
       the workspace polls). Loops the documents,
       1× Opus per document, PDF as a document block → one row per collection
       with its dates (the calendar's own shape), never a flat list of dates
       ├─ weekday-vs-date check   the PDF prints both; a mismatch is flagged
       ├─ deadlines computed      "Montag vor dem Termin" → the actual date
       ├─ regular collections     kept as a note, never as Termine — but their
       │                          HOLIDAY EXCEPTIONS are ("Mittwoch statt
       │                          Freitag" before Christmas is the most useful
       │                          reminder of all)
       └─ per-zone documents      the zone is forced in code; a broken Zone-1
                                  PDF never costs Zone 2 its year
  └─ POST /entsorgung/kalender/:id/meldungen   after the editor confirmed
       answers 202 and runs detached — one model call per newsletter day, so a
       year takes minutes. Progress lives on the record (status 'schreibt'),
       the workspace polls and says so; reloading interrupts nothing. A day
       that already carries a reminder is skipped, and the skip condition is
       the same as the partial unique index (`status <> 'verworfen'`), so a
       second click fills gaps and can never double.
       └─ planeErinnerungen()   anchor = Anmeldeschluss ?? Datum
            → erscheint_am = last newsletter day before it (Mon–Fri, no BS
              holiday); dates sharing a day become ONE Meldung
            → N× Sonnet, one per newsletter day, over handed facts

Flow "Entsorgung publizieren"  (0 12 * * *)
  └─ operations/entsorgung-publizieren   no model call, no outbound request
       ├─ freigegeben ∧ erscheint_am = TOMORROW → publiziert
       │    (noon on the day before is the newsroom's fixed time; the
       │     Dorfkönig turns the date into "morgen" when it composes the
       │     edition. Approved after noon → the „Jetzt publizieren" button)
       └─ freigegeben ∧ erscheint_am < today → noted as verpasst, NOT published
```

A result becomes an article through `POST /redaktion/spielberichte` — the
"Meldungen erzeugen" button in the Sportresultate tab. It writes one Meldung per
result that has none yet, straight through rather than queued: one model call
over facts already held, so there is nothing to schedule. That also keeps the
statistics queue out of it, since `drain` only picks up rows it marked `geplant`
itself.

Match reports are ordinary `meldungen` — same review, chat, counter-check and
publishing. They carry `spiel` instead of `lauf`, which is why `lauf` is nullable
and the old `unique(lauf, gemeinde)` is now two partial indexes. Waste-collection
reminders are the third kind and carry neither: they are identified by
`erscheint_am`, and their partial unique `(gemeinde, erscheint_am)` is the merge
rule enforced by the database — two reminders in one edition read as noise, so
several collection dates that fall on one newsletter day become one article.

**Reminders are written absolute and never say "morgen".** „Am Freitag (12. Juni 2026) ist Papierabfuhr" is the required form: the Dorfkönig turns it into
"morgen" when it composes the edition, which is why the text is still true in the
archive years later — the five-year rule holding without an exception carved for
it. Two more things the code decides rather than the model: the reminder is timed
to the **registration deadline** where there is one (a Häckseldienst tour booked
by Monday 11.30 is useless as a Tuesday reminder, so it appears the Friday
before), and the other zone's next date is looked up and handed over, never
inferred. **Three rules hold for every calendar, whatever its layout:** at most
one reminder per newsletter day; all collections of one collection DAY are ONE
Termin — in the list and in the facts — whether in the same zone (Altmetall and
Sonderabfall on one Wednesday) or in different ones (Reinach: Kreis West Papier,
Kreis Ost Karton), and the other-zone outlook stays away as soon as that zone
has its own date that day (`andereZoneFuer`, `abfuhrtage`, mirrored by
`termineNachTag` in the frontend); and a zone label covering every zone the
calendar declares is the whole municipality (`entfalteZone` — Allschwil's
"Sektor 1-4" was a fifth zone until it wasn't), while a label for some zones
unfolds into one row per zone and a single real zone stays a zone.

The prompt is handed the outcome, not just the two numbers: working out who won
means knowing which side the club played on, and that is arithmetic the model
must not do. Afterwards every figure in the text is checked against what was
handed over — a stray "Rang 7" is flagged, because a table position is exactly
the kind of number that quietly turns out wrong. A match report is deliberately
a SHORT NOTICE: a title and one paragraph, no lead — `hatInhalt` waives the
lead requirement for `spiel`-Meldungen and for them alone (the three-part
titel/lead/text parser the other feeds re-export lives on as
`parseMeldungstext`).

**A date written out in full is handed material, not arithmetic.** Measured on
the 170 published articles of 15 September 2026, the day after the Prüfsiegel
first made the warnings countable: 23 of the 32 number warnings were the DAY in
an absolute date. A report writes "am 6. September 2026" about an earlier match,
and `frueher` handed over that match's date but only its goals were ever
allowed. So the check quarrelled with the rule it serves, on the one form the
newsroom insists on. The earlier matches' dates now count, and the leading zero
of an ISO date is read away as the gazette desk has always done it.

**The number check learns from the editor.** Digits that arrive inside the
handed facts — the year in a club's name, the pitch number in the venue — are
allowed outright: flagging them taught the editor to ignore the warning. And
publishing a report that still carries a "Zahl … steht nicht in den Angaben"
warning is read as the editor's verdict: the meldung-status hook (an `action`,
after the write — a lost lesson must never block a publish) stores those numbers
in `vereine.akzeptierte_zahlen`, and the check never flags them again for that
club. Per club on purpose, so a wrong acceptance stays on its own desk; deleting
a number from the field turns the warning back on. Relative time references
deliberately do NOT learn — "am Samstag" is wrong afresh every time. But one of
them is not a time reference at all: German writes the adverb "morgen" small and
the noun "Morgen" capital, and a waste reminder saying "am Morgen des
Abfuhrtages" was reported for a rule it kept. `GROSS_IST_SUBSTANTIV` holds the
words whose capitalisation decides that, and at the start of a sentence, where
the capital says nothing, the word is still reported. **And a weekday stops
being relative the moment its date follows it.** „am Sonntag" rots; „am
Sonntag, 20. September 2026" is still true in five years, and that is exactly
the form the newsroom insists on — the waste reminders have written it that
way from the start, and the events desk since 20 September 2026, whose very
first article carried a warning about its own correct sentence. A check that
scolds the prescribed form teaches the desk to read past warnings, which is
the one thing it must not do. `MIT_DATUM_ABSOLUT` holds the weekday phrases
and `DATUM_FOLGT` what has to come after: a day, a month and a YEAR. „am
Samstag, 20. September" without the year is reported as before.

**Telegramme: the association's own match report, where it exists.** The Match
Center hangs a small icon next to some results (`…&tg=<id>`); the page behind it
carries scorers with minutes, cards, the event ticker AND the Spielnummer.
Discovery has two paths, cheapest first, and their limits are measured, not
guessed. Where the icon survives the markdown conversion (the "Resultate +
Ranglisten" view), `parseTelegramme` reads teams + score off the row and the
telegram attaches without another request. Where it is a JavaScript handler
(the club's front page — zero anchors in markdown), the FaaS-Crawler's `links`
format (v2.7.0, built for this) still carries the address (measured: 29 tg
links on a club page whose markdown had none), but bare — so those are PROBED:
fetch the page, read the Spielnummer it prints, attach it to the stored fixture
still waiting. The probe is bounded (15 per run, newest id first) and
early-stops on two brakes: no football fixture with a result and without a
telegram inside the last ten days means no request at all, and ids already
attached are never fetched twice. The report writer re-fetches the page and
TRUSTS it only if its printed Spielnummer matches (`parseTelegrammSeite`) —
scorers from the wrong match are worse than none. With a telegram the report
may grow to two paragraphs, its digits are handed material, the telegram page
becomes the source link, and a telegram arriving AFTER the report rewrites the
machine draft (status `entwurf` only — never behind an editor's back). Also
measured: the crawler caps markdown server-side (~96k even with a raised
`max_chars`) and reports it honestly per format — `scrape()` surfaces that as
`abgeschnitten`, and the run says so in `fehler` instead of reading a truncated
day as quiet.

**Only the first team is followed at all.** A village club fields four: SC
Binningen played four times on 29 August 2026 — 2. Liga interregional, a
second team in the regional 2. Liga, a 4th-league and a 5th-league side, and
the rows say only „SC Binningen" for all of them. Three articles about the same
club losing 0:2 and 0:12 and winning 7:0 on one Saturday are noise, so
`redaktion/mannschaft.ts` keeps the club's highest league (derived from its own
matches, because `vereine.liga` is an editor's free text — measured values
include „3. und 4. Liga" and null). Women's sides are not the club — **except
where the club's registered team IS one**: Sm'Aesch Pfeffingen plays
Nationalliga A der Damen and is the flagship of Aesch, and a blunt rule would
have silenced it. **Three things measured on the Match Center on 12 October
2026, each a branch of that rule.** The league „2. Liga (FAEW)" is the regional
MEN's 2. Liga, not a women's league: the FVNWS names its women's leagues
„Frauen 3. Liga", the men's Basler Cup annotates the same clubs with
„(2. (FAEW))", and FC Pratteln's
team list carries „2. Liga (FAEW)" and „5. Liga" as its two active teams. For
six weeks the rule had read FAEW as women's and reported the SECOND teams of FC
Pratteln, FC Aesch and FC Amicitia Riehen — a women's league is recognised by
the association's words (Frauen, Damen, FF-) and never by a code. Two teams in
ONE league carry a letter („FC Münchenstein a" in 4. Liga Gruppe 2, „b" in
Gruppe 3), and the letter decides where the rank cannot: bare name before a,
a before b (`teamNummer`). And a cup draw annotates every team with its league
(„FC Laufen (3.)", „SC Binningen (2. (FAEW))", „FC Münchenstein a (4.)")
because the cup has no league name of its own — SC Binningen enters the Basler
Cup with its 2. Liga regional team, the interregional one is not eligible, and
only that annotation says so (`annotierterRang`); a cup match without one still
counts for the first team. The two sides therefore travel with every row the
rule sees (`Mannschaftsspiel`: wettbewerb, heim, gast), and the club's name is
what the suffix is read after.

The rule used to decide only what got WRITTEN; everything was stored and shown,
on the theory that a fixture list is useful whole. It is not — the newsroom
watched women's and lower-league sides sit in the tab for months with no article
ever coming of them. **The filter is at the door now**
(`ersteMannschaftAbgleich`, applied in `operations/sportresultate-holen`): what
is below the club's best league is not written, and what is already stored below
it is deleted in the same run. Two things make that safe. The decision is taken
over the stored rows AND the newly read ones together — a weekend on which only
the fourth team plays must not promote it to first team for a day — and a
fixture some report already points at is spared, whatever league it turned out
to be in. The frontend keeps its mirror of the rule
(`berichtenswerteSpiele`) for the window before the next run and for clubs the
newsroom has since switched off, which the run no longer walks.

**Every match report carries the association page its result stands on.** It was
the one kind of article here that named no source a reader could open. The line
is appended by code — `mitQuelle` in `redaktion/spielbericht.ts`, the same
division of labour as the press review and the gazette — and `pruefeUebergang`
refuses to publish a report without it, which is what catches the drafts written
before the rule (a migration filled in the ones on the desk). The address is
`vereine.ergebnis_url` before `spiele.quelle_url`, and that order is not a
preference: for football the stored `quelle_url` is the association's "what's
on" page, which only looks FORWARD and no longer carries the match a week later
— the club page is where the score is read back from in the first place. On a
revision the line comes off before the prompt is built (`ohneQuelle`) and goes
back on after, or the model copies it and it ends up twice.

**Four sports have connectors: football, volleyball, handball, basketball.**
Chess, Schwingen, swimming, American football and curling are recorded as clubs
but no source is read for them, so the tab is legitimately right about football
and empty about chess at the same time. The run reports the gap in
`ohneKonnektor` rather than looking complete.

**Basketball is the one read off a different publisher's host, and that was a
newsroom decision.** `basketplan.ch` produces these data and turns us away: its
`robots.txt` is a blanket `Disallow: /` on both hosts (measured 17.09.2026,
`Last-Modified` 2022) and it documents no API, so the amtsblattportal exception
does not apply and `exportGames.do` is never fetched. Swiss Basketball publishes
its own championship under `swiss.basketball`, whose `robots.txt` allows
everything, and Jolanda decided on 17 September 2026 that we may read it there.
Four things measured that shape `shared/basketplan/`:

- One request per **GROUP**, not per team — the football pattern. The NL1 Men
  group East carries BC Arlesheim's men, BC Allschwil-Algon and Liestal Basket
  44 at once, so one request serves three municipalities and two clubs of one
  group share one `vereine.ergebnis_url`.
- Which match is whose is decided on **`vereine.externe_id`** — the team id at
  the source, not the club id: a club fields several teams under one `clubId`.
  A match nobody we cover played is counted in the log, never stored; a derby
  between two of our clubs goes to the HOME side, because `spielnummer` is
  unique and two rows would be two articles.
- **`GameRSS/@id`** is the identity at the source, six digits, so no composed
  key. An unplayed match carries **no `result` attribute at all** — not «0» —
  so the handball trap does not exist here; the clock still decides.
- **`@referees` names natural persons** and is dropped inside `attribute()`, the
  parser's own boundary, so nothing downstream can carry it. `findTeamById.do`
  is never called at all: its answer hands over a club official's private
  address and three mobile numbers, unasked. `istErlaubteQuelle` enforces both
  in code — the club form checks it too, so a wrong address fails while an
  editor is looking at it.

Two things follow from the XML being a machine door. The report's source link is
**inverted for this sport alone** (`XML_TUER` in `spielbericht.ts`):
`showLeagueSchedule.do` answers `text/xml` even without `xmlView=rss`, so the
article points at `spiele.quelle_url` — the association's own league page,
derived by `oeffentlicheLigaseite` from `leagueName` over the six pages the site
actually has, null for anything else. And the **group ids change every season**:
that is a yearly edit in the Gemeinden card, deliberately not an automatism that
would re-point itself at the wrong year. BC Arlesheim's first team is the
WOMEN's side (NLB Women) — the men play one tier lower — which is the Sm'Aesch
Pfeffingen case again; `mannschaft.ts` needs no change for it, because a group
is one league and all of a club's matches in it share one `wettbewerb`.

Why the others are not built, so nobody repeats the search:

- **Swimming** — `swimrankings.net` and `swiss-swimming.ch` both refuse us; the
  crawler gets 0 bytes even through Playwright. No reachable source.
- **American football** — `safv.ch` responds but publishes no results page.
- **Curling** — the entry is a facility hosting several clubs, not a team.
- **Chess** — `swisschess.ch/…/smm` is a _news feed_ about the championship. It
  names Riehen constantly in prose but carries no fixture table and no link to
  one. Needs a different URL, not a parser.

`spiele.spielnummer` is "the identity at the source", not always a number:
football uses the SFV's Spielnummer, volleyball has none, so the connector
composes `sv-<team>-<heim>-vs-<gast>`. Keyed on the pairing rather than the date
so a postponement updates the fixture instead of cloning it — and the column is
160 wide, because 32 silently swallowed every volleyball insert inside the
per-row error handler.

**A volleyball result is counted in SETS, and it stands in a different place
on the page.** Measured on 11 October 2026, the day after Sm'Aesch's first
match of the season — the first time a result ever stood on a Game Center
page this project read: the crawler renders «Kommende Spiele» TWICE (three
plain lines per match, then one long markdown link per match with both logos
as images) and «Letzte Ergebnisse» ONLY in the link form, the set result
glued between the venue and the first logo, the set scores right after it —
`Aarau2318:2525:2010:2525:2213:15` is Aarau, 2:3, then 18:25 25:20 10:25
25:22 13:15. The parser had read the plain lines alone and guessed a score
as a trailing digit on the team line, a rendering the page never uses, so
the played match yielded six upcoming fixtures and no result. `parseGameCenter`
reads both forms now, and the glued run is split by ENUMERATION: every
tokenisation is tried and a reading counts only if it tallies (sets at most
3 and unequal, as many set scores as sets, each set's winner matching, every
set decided at 15 or more); exactly one surviving reading is a result, none
or several leaves the match open. A block the page links that no reading
explains is counted in `unlesbar` and named in the run's `fehler`, because a
result that goes missing looks exactly like a match not yet played.
`tore_heim`/`tore_gast` hold sets, and the report facts say so (`Sportart`,
«in gewonnenen Saetzen»). The page spells the club with a typewriter BACKTICK
where the club and the newsroom write the apostrophe of «Sm'Aesch»; that
becomes the apostrophe before a name reaches a row, and `ausgang` compares
club names on letters and digits alone — a plain `startsWith` had put the
club on the wrong side of every home match. The set scores are read for the
guard and not stored: a column for them is a schema decision not yet taken.

**The club page is not a result source.** `matchcenter.…/default.aspx?v=<id>`
is the right way to _find_ a club and it does show scores, but it names only the
club's own team — an away row reads "FC Pratteln C1 · 4 · 2" with nothing to say
whether Pratteln won 4:2 or lost 2:4. The "what's on" page names both teams in
playing order and puts the venue at the first-named team's ground, verified by
joining the two on `Spielnummer`. Read results from there, or not at all.

**Five things a change here must not break:**

1. **`buildArtikelSystemPrompt` is byte-identical across a run.** It is what the
   prompt cache carries. Interpolating anything municipality-specific into it is
   invisible in the output and shows up only on the invoice. There is a test.
   `laeufe.vorgabe` belongs in it — it is per run — the municipality's own
   history does not, and goes into the user turn.
2. **Figures are computed per group of like rows, never across.** Dataset 12060
   holds tonnes and kilograms-per-inhabitant in one column; averaging them
   produced a number that went into a draft article as fact. See `kontext.ts`.
3. **A portal page shows its own table only if the navigation says so.** `1_4`
   renders the table of `1_4_5_1` as a preview. Read as data, one statistic was
   registered under four paths and the coverage question was paid for four
   times. `istEigeneSeite` is what tells them apart.
4. **The state machine lives in a hook, not in the endpoints.** An administrator
   can edit a message directly in the admin UI, so a rule checked only where we
   call it is not a rule.
5. **The web article frames, the dataset counts.** `ladeWebartikel` hands the
   office's own prose to the briefing, and it is full of cantonal and district
   figures. Every number in a municipality article still comes from that
   municipality's rows — the briefing prompt says so outright, and the
   percentage check (`zahlen.ts`) is what catches it when it does not.

6. **The source link is built, never written.** Asked for a link without being
   given one, the model produced `<a href="https://www.statistik.bl.ch">` — the
   bare host, the source of nothing. `redaktion/quelle.ts` derives the address
   (the office's web article when the agenda links one, otherwise
   `<portal>/explore/dataset/<id>/` or `<portal>/<id>`), the prompt dictates
   it, a check reports any other URL, and
   `repariereQuellenlink` forces every anchor onto it before the article is
   stored. A wrong address is the one error a reader can neither see nor check.
   **The portal and the office it speaks for come from the dataset's own
   source row**, not from a constant: `quellen.basis_url` and
   `quellen.konfiguration` (`{amt, bezirke}`, read by `redaktion/portale.ts`).
   Both belong to the RUN — one dataset, one period — so they may ride in the
   cached system prefix without breaking rule 1. Unset falls back to Baselland,
   so an empty configuration costs no article its link.
   The frontend renders that one anchor through `textStuecke`/`Artikeltext` —
   parsed, never `dangerouslySetInnerHTML`, so nothing else can become markup.

**The revision watchdog looks BACK, and it is the only thing here that does.**
Every other pass asks what is new. A statistics office revises — a provisional
figure becomes final, a municipality reports late, a category is
reclassified — and an article that was correct on the day it went out quietly
stops being correct, with nothing in the pipeline ever looking at it again.
So when `quellen-pruefen` finds a dataset whose NUMBERS moved (the same
`letzter_stand` fingerprint that reopens it, never a corrected description),
it re-reads the source and measures that dataset's already PUBLISHED articles
against the new rows — with the very function that cleared them,
`unbelegteProzentangaben` from `zahlen.ts`. No threshold of its own: a second
tolerance would drift from the first and the two would disagree about the same
article. The finding lands in `meldungen.revision_hinweis` and nowhere else.
**It states and never acts** — nothing is republished, rewritten or retracted
here, because a machine that silently pulls yesterday's journalism is worse
than one that says nothing. Three quiet rules make it safe: a municipality
missing from the fresh rows is skipped rather than flagged (a gap in the
source is not a wrong article), a source that cannot be re-read today writes
nothing at all — neither a finding nor the clearing of one — and a finding
that no longer holds IS cleared, so a later correction takes the flag away
again. Bounded at 50 articles per run, newest first; no model is called, only
the source is re-read. The desk shows it as a red «Zahlen revidiert» chip on the card
above every other warning and as the red counter on the statistik.bl tab
(`lib/revision.ts`).

**Since 17 September 2026 the SPORT desk has the same watchdog**, and it hangs
on the same field. An association revises too — a forfait, an upheld protest, a
typo in the score sheet — and `sportresultate-holen` reads the results afresh
every morning and writes the corrected figures onto the `spiele` row a published
report points at (`meldungen.spiel`). So the row as it stood is held BEFORE the
update and `redaktion/revisionsport.ts` measures the published reports against
both sides. Two nets, and the second one is the measured part: the digit check
is imported from `spielbericht.ts` whole, exactly as the statistics watchdog
imports `zahlen.ts` — but a correction routinely shares a digit with what it
replaced, and after 1:1 became 2:1 no single digit of «1:1» is unsupported while
the pair is plainly wrong, so the SCORELINE is compared as a pair as well. A
report that never named what moved gets nothing; a finding that no longer holds
is cleared. It states and never acts, like its neighbour. The desk shows it on
the report's own card, and the red counter now splits: `revisionZaehlerSport`
on „Sportresultate", `revisionZaehlerStatistik` on „statistik.bl" — one field,
two watchdogs, and a finding belongs on the desk that can open the article.

**And a THIRD case since the same day, which is the one the whole idea was
built for.** The EuroAirport's south-approach figures are not provisional until
they are final — they are provisional for ever: the sheet for December 2025,
updated on 30 January 2026, still says „Provisorische Zahlen", and a revised
month is simply re-uploaded under a new file name. So `quellen-pruefen`
measures the published articles of THAT month against the new state
(`redaktion/revisionsuedanflug.ts`). Two things differ from its neighbours and
both are measured. BOTH counts and the quota are compared, not just the
percentage: 3304 of 7556 is the same 43,7 percent and a different month, and an
article naming the absolute figures is wrong after such a correction while the
quota alone would have noticed nothing. And only what the text actually wrote
down counts — „Der Juli war laut" survives every revision, and flagging it
would teach the desk to ignore the chip. `revisionZaehlerStatistik` carries it
without a change, because a south-approach article has no `spiel`; that was
checked rather than assumed, and there is a test.

## Where the memory lives

- `laeufe` + `meldungen` of earlier periods — what was published about this
  dataset before, fed back into the briefing and into each municipality's article.
- `datensaetze.standard_vorgabe` — the instruction that made a table worth
  writing about, kept with the dataset. When next year's edition appears, the
  run that opens by itself starts from the same brief instead of a blank one.
- `datensaetze.gemeindefeld` — the municipality column, when an editor names it
  because the portal's metadata does not. Automatic detection stays in charge
  everywhere else; this only fills the gap it leaves.
- `ankuendigungen.datensatz` + `datensaetze.ankuendigung` — which portal datasets
  an agenda entry means, in both directions. The agenda says "Abfallstatistik
  2025", the portal says "Abfallmengen nach Kategorie, Gemeinde und Jahr (seit
  2017)"; a model bridges that once and `zuordnung_geprueft` stops it from being
  asked again. `ankuendigungen.datensatz` is the PRIMARY one — the "Meldungen
  erzeugen" button — while `datensaetze.ankuendigung` marks every dataset of the
  topic, because a publication routinely spans several ("Bau- und
  Wohnbaustatistik" is the new flats and the housing stock). **The agenda has
  priority in the timeline:** a dataset carrying an `ankuendigung` is not shown
  again on its own, and the entry's date rises to its newest dataset's
  `daten_stand`, so the topic sits where its numbers are rather than at the
  announcement's date weeks earlier.
- `redaktionswissen` — the one rule store, for EVERY desk since September
  2026 (it was the statistics feed's alone before). Each rule carries its
  `bereich` (statistik · sport · entsorgung · presseschau · amtsblatt ·
  gemeinde · veranstaltung · kanton · sendung · suedanflug · buschtelefon), its `stufe` (`sichtung`: what gets proposed; `text`: how a
  Meldung is written), its `wirkung` (`hinweis`, or `weiterreichen` for a
  Sichtung rule that may hand matching proposals to the Chefredaktion by
  itself), its `herkunft` (chat · kommentar · entscheid · manuell) and a
  `beleg` — the editor's words, or the decisions it was distilled from.
  Written by `redaktion/gedaechtnis.ts`: `merkeWissenAus` for words (every
  chat branch, every reject comment, a hand-up Begründung, a Verwerfen
  reason), `lerneAusEntscheid` for decisions (`lernen.ts` holds the rules of
  that: doublette/veraltet/falsche Gemeinde never teach; a comment always
  asks; a bare click only after two earlier decisions of the same kind; a
  "neu" without either is downgraded to einmalig in code; `weiterreichen`
  survives only on a hand-up). Read by `ladeRegeln` per bereich/stufe,
  capped at 30 with an audible warning. Only `bereich: statistik` rules are
  scoped (dataset/portal) and only they reach the cached article prefix —
  desk rules are global within their desk and travel in the user turn, as
  numbered R1…Rn in a Sichtung, as „Redaktionelle Vorgaben" in an article
  prompt. „Gelerntes" (behind the gear) shows them all, grouped by desk, with
  beleg, a switch, the automation's switch and its track record, and a
  „Regel erfassen" dialog (`POST /redaktion/wissen`) — the cheapest learning
  of all. **Since 27 September 2026 there is one area that is no desk:
  `allgemein`** — how the HOUSE writes, typed once and read by every writer
  („der Bibo", not „das BiBo (Birsigtal-Bote)"). `ladeRegeln` merges it into
  every `stufe: text` query, so it also reaches the statistics prefix; it
  takes `text` only, because what a desk proposes has no general form. The
  press-review attribution check accepts a paper's short names for the same
  reason (`blattNamen`: the part before and inside a parenthesis) — a check
  that insisted on the registered string would have forced the rewrite into
  the form the rule forbids.
- `suedanflugquoten` — one row per month of the EuroAirport's ILS-33 sheet:
  the two counts, the printed quota, every day line, the sheet's own
  contradictions (`befunde`), the address and the sha256 of the text layer.
  Identity `(jahr, monat)`, a composite unique in
  `migrations/20260917B-suedanflug.mts`, because the airport re-uploads a month
  when it revises it and two rows would split one month's history. The
  checksum is what says whether a re-upload actually changed anything; the
  stored day lines are what the year figure, the neighbours and the peak day
  are computed from, so an article is written from what the editor saw and not
  from a fresh fetch. `gemeinden.suedanflug` belongs here too — who lies under
  the approach is the newsroom's judgement, not a column of the source.
- `radarstandorte` + `geschwindigkeitskontrollen` — the Verkehr desk's
  memory. A location of the canton's sheet is recognised across re-uploads
  by its `schluessel`, keeps `erstmals_gesehen` and stays, inactive, when
  the sheet drops it — which is what makes „new" a fact rather than a guess.
  A month of Reinach's controls holds every line the sheet printed plus the
  `bilanz` code computed over them, under `(gemeinde, jahr, monat)`, so a
  re-uploaded month lands on its row and the article stands on what the
  editor saw. `meldungen.radarstandort` / `.geschwindigkeitskontrolle` are
  the origin fields; the Dorfkönig never sees them.
- `abstimmungen` — one row per Vorlage (`vote_id`) and vote day: the parts of
  the question with their own addresses, the cantonal sums, the newsroom's
  municipalities with their own figures AND whether each is fully counted, the
  Stichfrage verdict in words, the previous ballot's turnout and, for a
  federal Vorlage, whether Switzerland accepted (`bund`). Identity is
  `vote_id` — it contains the date, so it is unique across all years and needs
  no composite key. The row is what an article is written from, never a fresh
  fetch: a vote day's rows move under the run's hands for hours, and the
  article has to stand on what the editor saw when she pressed the button.
- `abstimmungstermine` — the Bund's coming vote days, one row per day
  (`datum` unique): `art` and, where fixed, the number of federal Vorlagen.
  The source's own table, mirrored for 400 days ahead by the 06:00 run; the
  newsroom never writes it.
- `vereine` — which clubs speak for a municipality, and why. Recorded from the
  Gemeinden tab through `POST /redaktion/vereine`, whose one rule with teeth is
  that `swissvolley`, `handball` and `basketball` need an `ergebnis_url`: those
  three are read from exactly that address, and without it the morning run skips
  the club with a log line nobody reads. `basketball` needs a second thing, and
  the form and the endpoint both say so: `externe_id`, the team id at the
  source. Its address is a GROUP and a group carries several clubs, so without
  the id nothing says which match is whose. `bedeutung` splits
  them the way the newsroom does: `aushaengeschild` carries regional reach,
  `breitensport` is the village itself, and that changes how a result is framed.
  `notiz` holds the editor's own reasoning and belongs in the **user turn** of an
  article prompt, never in the cached system prefix — it is per-municipality, and
  interpolating it there would break the byte-identical guarantee. `liga` is a
  snapshot that goes stale every season. Clubs proposed by a connector arrive
  with `zuordnung_geprueft = false`, the same confirm-once pattern as
  `ankuendigungen`. `akzeptierte_zahlen` is the club's own lesson store: the
  numbers the editor published past the warning, written by the meldung-status
  hook, honoured by the report checks — delete one and the warning returns.
- `entsorgungskalender.extraktion` + `merkblatt` — what the PDF said and what was
  deliberately discarded as a regular collection. The second half is the one that
  matters later: without it, a category the model dropped by mistake is
  indistinguishable from one the calendar never had.
- `wochenblattkandidaten.entscheid` (uebernommen/abgelehnt/weitergereicht) +
  `ablehnungsgrund`/`ablehnungskommentar` +
  `wochenblattkandidaten.perle` + `wochenblattkandidaten.gemeinde_korrigiert` +
  `recherchehinweise.status`/`kommentar` — the press review's LOCAL memory
  is its decision rows (the rule store above is the general one).
  `redaktion/lernsignale.ts` loads them for the 09:00 run and the
  re-inventory button alike, windowed by the paper's last three issues, and
  `lernDigest` renders them into the next inventory's user turn — take (with
  „Meldung danach verworfen" where that happened), reject with reason AND
  comment, hand-ups read by the Chefredaktion's verdict (still on her desk /
  bestätigt / abgelegt — a hand-up she binned is a wrong proposal too, and a
  hand-up a RULE made is no example until she judged it, or the automation
  would feed itself), Perle verdicts across ALL papers (taste is the
  newsroom's; each paper alone holds two or three), municipality corrections,
  the inventory's own lead verdicts, and a Bilanz line plus the last ten
  `verfallen` titles. Every cap is declared („N weitere Entscheide nicht
  aufgeführt"). Never into the cached system prefix, and the examples stay
  per Blatt: what is a Doublette in Binningen says nothing about Muttenz.

- `amtsblattmeldungen.entscheid` + `ablehnungsgrund`/`ablehnungskommentar` —
  the gazette feed's memory is its decision rows too, and scoped PER
  MUNICIPALITY rather than per source: what counts as local news in Riehen says
  little about Pratteln. `lernDigest` renders the last ~20 into the next
  triage's user turn — reasons in words, the comment (stored since day one,
  read since September 2026), hand-ups by the Chefredaktion's verdict, a
  30-day Bilanz and the `verfallen` titles — never into the cached prefix.
  A proposal whose deadline passed undecided is marked `verfallen`
  (`aufraeumAktion`), not deleted; an unproposed stale row still goes.
  `vorschlag` + `vorschlag_begruendung` are the triage's own verdict, and
  null means "not judged" — the row still shows, it simply carries no
  recommendation.
- `amtsblattmeldungen.planbefunde` + `plan_fazit` — what the building plans
  actually said, each finding with the sheet it was read from. Kept because the
  plans come down when the objection period ends: the link dies, the reading
  outlives it. `gemeinden.plz` belongs here too — it is the key to half the
  feed, and its absence is silent rather than loud.
- `gemeinden.simap_vergabestellen` — which procurement offices speak for a
  municipality, including its communal enterprises (the Wärmeverbund Riehen AG,
  the Wasserwerk Reinach und Umgebung). Newsroom-maintained for a measured
  reason: simap's public directory names no canton, so the name search offers
  „Gemeinde Aesch LU" and two Reinach AG offices alongside the right ones, and
  a wrong entry files another canton's tenders on this desk without a trace.
  Each id was verified through the postcodes of its own publications; a
  municipality without an entry still gets everything built IN it, only not
  what it tenders itself.

- `gemeindemitteilungen.entscheid` + `ablehnungsgrund`/`ablehnungskommentar` —
  the municipal-news desk's memory, scoped PER MUNICIPALITY like the gazette's
  and loaded by the same code path (`ladeGemeindeSignale`, keyed on the item's
  `kategorie` where the gazette has a rubric). `lernDigest` renders the last
  ~20 into the next Sichtung's user turn with a 30-day Bilanz and the
  `verfallen` titles; undecided proposals lapse to `verfallen` after fourteen
  days, unproposed rows are deleted after seven (`aufraeumAktion` in
  `redaktion/gemeindeseite.ts`, mirrored by `abgelaufen` in the frontend).
  The rows also ARE the read: `text`, `anhaenge` and `hinweise` hold what the
  reader collected and what it could not — a Meldung is only ever written from
  them, never from a title. `gemeinden.news_url` belongs here too: the
  address the feed reads, plus `news_letzte_pruefung`,
  `news_letzter_fehler` and `news_letzter_hinweis` (one status line pair for
  both pages, because it is one run on one host), so a page that stopped
  answering is a line on the desk and in the card, not silence. The two
  fields are deliberately apart and both are rewritten on every run, null
  included: a FAILURE says the page could not be read, a HINT says it was
  read and a declared cap bit. `gemeindemitteilungen.veranstaltung_am` is the
  day an event takes place and never the day anything was published — set only
  on rows from before 20.09.2026, when events were entries of this feed.
- `kantonsmitteilungen.entscheid` + `ablehnungsgrund`/`ablehnungskommentar` —
  the Kanton desk's memory, scoped PER MUNICIPALITY like the gazette's and
  loaded by the same code path (`ladeKantonSignale`, keyed on `behoerde`
  where the gazette has a rubric). `nur_erwaehnt` is the reason that teaches
  the distinction its Sichtung is asked to make. `gemeinden_genannt` is what
  lets one notice be three rows without a join, and `url` + `gemeinde` are
  the identity. Undecided proposals lapse to `verfallen` after fourteen days,
  unproposed rows are deleted after seven — the municipal rule, reused.
- `smd_dossiers` + `smd_beitraege.entscheid` + `ablehnungsgrund`/
  `ablehnungskommentar` — the SMD desk's memory. The dossier row is the dedup
  of the mailbox fetch (its subject) and keeps the PDF; the piece rows are the
  decisions, scoped PER MUNICIPALITY and keyed on the MEDIUM for the examples
  (`ladeSmdSignale`): what counts as «only mentioned» in a sports blog is
  decided differently from a Tamedia reportage. `schluessel` is what
  recognises a piece across dossiers — SMD's 26-hour window and a blog
  brought whole again never make a second row. `link_url`/`link_status`/
  `link_abo` are the online address as the door found it or the editor set
  it (`manuell`), and null is a real answer: the source line then says
  «(Artikel nicht online verfügbar)».
- `buschtelefon_funde` + `buschtelefon_quellen` + `buschtelefon_stand` — the
  Buschtelefon desk's memory, and the only one that forgets on purpose. A
  find's identity is its `kennung`; `folge` is the door's change number last
  applied and `gesichtet_folge` the one its grade was given for, so a changed
  delivery is re-sighted and an unchanged one costs nothing (both are bigint
  and come back as STRINGS — `alsZahl` before comparing). The decision rows
  teach the next Sichtung PER MUNICIPALITY, keyed on the source's name
  (`ladeBuschtelefonSignale`), but an example is named by its wording only
  while the row still holds it, afterwards by source and day: `entscheid`,
  `ablehnungsgrund` and the comment outlive the material, the post does not.
  `material_geloescht_am` is what makes a re-delivered kennung «ignored»
  instead of «new» — except where `entfernt_grund` is
  `an_der_quelle_geloescht` and no person decided the find: then a whole
  `aktiv` re-delivery reopens it (`wiederbelebbar`, which reads «never
  decided» as `entschieden_am` equal to `material_geloescht_am`, the one
  write the tombstone of an undecided find makes). `entwurf_bedenken` is
  where the writer's reservations, the details of a person warning, the
  overlapping passage and the found links live, off the public Prüfsiegel. The
  sources are a mirror of the door's `/quellen`, never edited here;
  `buschtelefon_stand` is a singleton holding the bookmark, the door's last
  `freigabe`, and the last run's result. None of the three writes activity
  or revisions. `meldungen.buschtelefon_fund` and
  `recherchehinweise.buschtelefon_fund` are the origin fields — the second
  is also how the Chefredaktion reads a lead's material, which the lead
  itself never holds; one
  non-discarded Meldung per find is a partial unique in
  `migrations/20261111A-buschtelefon.mts`.
- `tischeinstellungen` — one row per grading desk (gemeinde, veranstaltung,
  since 11 November 2026 buschtelefon and since 22 November 2026 wochenblatt
  and smd — those three use the threshold alone, and on them it is also the
  grade from which the run writes the draft):
  the threshold a grade has to reach, the lead per grade on the events desk,
  the Dauerangebote dose per week. The newsroom's appetite, never the
  model's — read by the 13:00 run and by the workspace, which computes the
  same rule so a change shows at once; seeded by `20260929B`, the code's
  `STANDARD_EINSTELLUNG` when a row is missing. `vorschlag_wert` on the two
  desks' rows is the grade itself (null on rows from before 29 September
  2026, which keep their bit).
- `veranstaltungsquellen` + `veranstaltungen` — the events desk's memory, and
  it is two different things. The SOURCES are the newsroom's answer to a
  measured fact: which calendars speak for a municipality is editorial
  knowledge, not a property of the site, and a platform may be registered
  before anyone can read it. The ANLÄSSE are a memory in the stricter sense:
  identity is `(quelle, schluessel)`, so a series is recognised the second
  time it is seen, and a ROUTINE keeps its row precisely because nothing is
  proposed from it — `dauerangebot` (intervall / nie) is the editor's
  standing setting, `zuletzt_vorgelegt_am` is what the six-month interval is
  measured from, and `zuletzt_gesehen_am` is what says the calendar has
  stopped showing it. `entscheid` + `ablehnungsgrund`/`ablehnungskommentar`
  feed the next Sichtung per municipality like the two desks above;
  `anker` is the merkmal the examples are keyed on, so „ein Gremium wird
  immer vorgeschlagen" can be learned as such.
- `wochenblattkandidaten.zeitbezug` + `anlass_am` — whether a piece announces,
  reports or neither, and the announced day as the code found it. It is what
  folds a passed preview away on the desk; null on candidates from before 27
  September 2026, which therefore never fold.
- `meldungen.termin` + `wichtig` beside `termin_vorschlag` + `wichtig_vorschlag`
  — what the newsroom set against what the run proposed, on every article of
  the Gemeindeseiten, Veranstaltungen and Wochenblätter desks. The first pair is what the
  Dorfkönig gets (`apiTermin`); the second never changes, so the difference
  stays measurable, and `ladeWichtigkeitSignale` turns it into the examples
  the next articles are written with. Per desk, not per municipality.
- `abnehmer` — where each consumer of the public API stands: `abgeholt_bis` +
  `abgeholt_id` (the Stand of the last article it confirmed) and
  `abgeholt_am`. Written by the consumer's own confirmation and by nothing
  else; an administrator may set it BACK to re-deliver, never forward — a
  forwarded Stand skips articles nobody saw.
- `sendungskandidaten.entscheid` + `ablehnungsgrund` — the broadcast feed's
  memory, scoped PER SHOW rather than per municipality: what counts as "only
  mentioned" is a property of how a programme talks, and the two talk very
  differently. `ablehnungsgrund: 'nur_erwaehnt'` is the one that teaches the
  next inventory exactly the distinction its prompt asks it to make (rendered
  in words: „nur am Rand erwähnt"). Undecided candidates are marked
  `verfallen` after seven days (`darfWeg`) — a broadcast is perishable, but
  the ignored ones count in the Bilanz — decided ones are never touched.
- `recherchehinweise.kandidat` / `.amtsblattmeldung` / `.gemeindemitteilung` /
  `.sendungskandidat` + `automatisch` + `regel` — where a lead came from, and
  whether a person or a rule handed it up. The origin link is what lets each
  desk's digest read the Chefredaktion's verdict back onto its own row
  (`weiterreichen.ts` builds the lead for all four desks), what „Zurück auf den Tisch"
  (`POST /redaktion/hinweise/:id/zurueck`, status `zurueckgegeben`) needs to
  reopen the row, and — via `regel` — what the automation's trip-wire counts:
  two rejections in a row (`kein_hinweis` or `zurueckgegeben`) drop the rule's
  `wirkung` back to `hinweis` and say so in its beleg
  (`pausiereAutomatikWennNoetig`). The rule stays; re-arming it is the
  editor's switch. Automation creates a lead, never a Meldung.

All of it is bounded on purpose: the rules feed prompts (the statistics ones
the cached prefix), and an unbounded memory would grow them without limit —
30 rules per desk and stufe, 20 examples, ten ignored titles, and every cap
that bites says so.

## What the model calls cost, and what was done about it

**Since 30 September 2026 every call is measured.** The newsroom's words:
the system works well but costs very many tokens — implement everything and
measure from now on. So `shared/claude.ts` records the API's usage block of
every answer under the call site's `zweck` (`tisch:zweck`), the hook
`modellverbrauch` stores it in `modellaufrufe`, and «Gelerntes» → «Kosten»
shows it by desk, model and purpose, with what was paid for nothing
(answers cut at `max_tokens`, calls the API refused) in red. Tokens, not
francs. Read that table before the next saving; the seven below were
decided from an inventory of the 43 call sites and one measured failure.

1. **Sichtungen and triages go out in PACKETS of 25, thinking off, 4000
   tokens, prefix cached** (`redaktion/sichtungspakete.ts`). The events
   Sichtung had sent every ungraded row of a municipality in one call —
   since grading on first sight (29.09.) that was 112 rows for Riehen and
   40 for Reinach — and the answer broke at 8000 tokens; a broken answer
   graded nothing, so the same rows came back the next day, larger, and
   three municipalities paid the full input plus 8000 output tokens every
   run for nothing. A packet that fails costs its own rows.
2. **The Wochenblatt inventory always reads the TEXT LAYER**, never the PDF
   as a document block (Opus over every page as image and text was the
   house's most expensive call), and pages whose rubric head names a
   municipality the newsroom does not cover stay home — declared in the
   prompt page by page (`seitenAuswahl`), the front page always travels.
3. **Plan reading on the default model**, not Opus; `model` on the Amtsblatt
   Flow overrides it.
4. **The gazette triage is the one desk trying Haiku 4.5** (Flow option
   `sichtungsmodell`, verified to accept the house's structured output); its
   Bilanz against its line in «Kosten» is the comparison, and the option is
   the way back.
5. **The 13:00 run writes Gemeinde drafts only from grade 3**
   (`ENTWURF_AB_STUFE`); a grade-2 row waits for the click.
6. **punkt6 buys no second verdict on the same markers**: after
   `passt_nicht` the markers' fingerprint sits on the dossier
   (`marken_signatur`) and the lead call repeats only when telebasel.ch
   changes them — instead of up to twelve times over three days.
7. **Retries are visible before they are tuned**: the attribution and JSON
   retries file under their own purposes, so «Kosten» says how often a
   second call fires before anyone sharpens a prompt.

**Since 1 October 2026 the card also DECIDES, and it counts in money.** The
newsroom's words: set the model and the max tokens per desk from the
dashboard, and turn the tokens into costs. Three things, each with its reason.

- **Prices per model are rows in `modellpreise`** (USD per million tokens:
  input, output, cache read, cache write), seeded by `migrations/20261001A`
  from the Anthropic price list of 25 September 2026 and edited in the card —
  a price in the code goes stale with the next list and nobody sees it.
  `verbrauchsBilanz` prices every call by its model (an undated price row
  serves a dated id, `preisFuer`); a model without a price is NAMED at the
  top of the card (`ohnePreis`) and its calls count as zero, declared — never
  a silent guess. The currency is the price rows' and null until one exists.
- **Model and token budget per PURPOSE or per DESK are rows in
  `modelleinstellungen`**, set in the card, read by `shared/claude.ts` before
  every call (`wirksameOptionen`: the exact zweck first, then its tisch, then
  the call site, then `ANTHROPIC_MODEL`) and cached for a minute by the hook,
  so a run of five hundred calls costs no five hundred reads. Two things
  follow. `max_tokens` is recorded per call now, so the card shows each
  purpose's budget against its largest answer and turns RED at 90 percent or
  after a cut answer (`etatKnapp`) — lowering a budget blind is the one thing
  the dial must not invite. And a model switch carries the THINKING MODE with
  it: the code asks for `thinking: 'disabled'` on a Sichtung, which Sonnet
  5.5 refuses and Opus 5.5 does not know, so `thinkingFuer` translates per
  family (Sonnet 5.5: `between_tools`; Opus 5.5 and the Mythos tier: omitted,
  `effort: 'low'`; everything else as asked) — measured by probe on 1 October
  2026, not read off a page. Haiku 4.5 is in the list of choices because the
  gazette triage proved it answers the house's structured output.
- **No second provider.** The newsroom asked whether single tasks could go
  to a local Apertus instance with an API. Technically they could — Apertus
  speaks an OpenAI-style HTTP API, and the Sichtungen are sort tasks with a
  JSON schema and no document blocks — but hard constraint 2 says one client,
  one provider, and that is a decision rather than an oversight: a second
  transport is a second answer shape, no prompt cache, no document or image
  blocks, and every prompt tuned twice. If the newsroom decides otherwise, the
  place is a second transport INSIDE `shared/claude.ts`, chosen by the same
  `modelleinstellungen` row (a model id that is not `claude-…`), measured by
  the same `modellaufrufe`, with the constraint amended in the same commit.
  Nothing of that exists today, and `pruefeEinstellung` refuses a model id
  without the `claude-` prefix on purpose.

## The fourteen-day window of the workspace

**Since 16 November 2026 three views show the last fourteen days and keep the
rest one click away** (`apps/front/src/lib/archiv.ts`, `ARCHIV_TAGE`). It is a
VIEW: nothing is deleted and no status changes. Measured on the day: the
Chefredaktion desk held 124 open leads, 98 of them older than two weeks, plus
14 open Perle questions, and its badge read 99+ for good; the two broadcast
desks had grown to 174 and 68 editions, each loaded with its whole
transcript, of which the newest fifty were shown without saying so.

- **Chefredaktion.** Open leads and open Perle questions stay on the desk for
  fourteen days from their creation; older ones lie in the ARCHIVE below
  («Archiv zeigen»), with every button they had. The badge counts the desk,
  not the archive (`anzahlChefredaktion`). This replaces the earlier rule
  that both piles stay put until decided — they still survive new issues,
  and a verdict on an archived row teaches exactly as before. A row without
  a date counts as current: an unknown age never hides anything.
- **Regionaljournal and punkt6.** The edition queries take a lower bound
  (`$ab`, `tagVor()`): the last fourteen days load by default, «Ältere
  Sendungen laden» loads everything, and the old silent `limit: 50` is gone.
  The badge (`anzahlOffen`) counts only candidates of the same window — a
  taken-over candidate of 25 September whose draft was never published kept
  the Regionaljournal badge at 1 for seven weeks on a desk where everything
  visible was done.
- **data to hyperlocal** (22 November 2026). The same fourteen days decide
  three things in its inbox (`EINGANG_TAGE` in `lib/eingang.ts`): how long an
  undecided entry is «Neu», how long untouched drafts count as «In Arbeit»,
  and how long finished work stays on sight under «Erledigt».
- **The red revision counter counts only what is still out** (same day,
  `lib/revision.ts`): the watchdog writes and clears its finding on PUBLISHED
  articles only, so a finding stays on the row for ever once the article was
  withdrawn — six retracted Sozialhilfe articles kept a red (6) on the Daten
  area for three days with nothing left to do. A discarded article no longer
  counts.

## Auto-Publish — what a run may put out without a click

**Since 16 November 2026 a run may publish the drafts it wrote itself, desk by
desk.** The newsroom's words: several areas work very well already; give every
one the option, I switch them on one at a time, and what went out must stay
visible or be unpublishable by hand. `redaktion/autopublish.ts` is the whole
mechanism, and six things hold it in place.

- **The switch is `tischeinstellungen.auto_publizieren`**, one row per desk,
  off by default and off when unreadable — «Gelerntes» → «Auto-Publish»
  (`POST /redaktion/tische/:tisch`, `tischFelder`). It exists on the desks
  whose RUN writes drafts — `gemeinde`, `kanton`, `buschtelefon`, `sport`,
  `abstimmung` (`AUTO_TISCHE`) — and nowhere else: Amtsblatt,
  Veranstaltungen, Verkehr and the Südanflug write only on a click, so there
  is nothing for it to publish, and giving one of them the option means first
  deciding that its run writes drafts. **Wochenblätter and SMD are the
  deliberate exception** (22 November 2026): their runs write drafts from the
  desk's threshold up, and the newsroom asked in the same breath that they are
  NOT published automatically — «Alle publizieren» on the desk is the grip.
  Adding them to `AUTO_TISCHE` is a newsroom decision, not a tidy-up; a test
  holds that `tischFelder` refuses the switch for both.
- **Only what THIS run wrote.** Every batch writer hands back the ids it
  created (`ids` on its result); nothing older is touched, so switching the
  option on never publishes a backlog, and a draft an editor asked for or
  revised stays hers. «Above the relevance grade» follows from that: a run
  drafts only proposals, i.e. rows at or above the desk's threshold.
- **Only a draft without a warning** (`haltegrund`). A warning is a check that
  found something, and a person reads it first — which is why a vote summary
  written against the Bund's interim result never goes out by itself.
- **Through the status hook, one row at a time**, like «Alle publizieren»; a
  refusal is counted in the run's hint line (`autoHinweis`), never thrown.
- **Signed as what it is.** `publiziert_durch: 'automatik'`, and the
  Prüfsiegel says `freigabe: automatisch` (contract 1.11.0) — not a
  signature, and never `redaktion`. On the Buschtelefon desk the published
  draft takes its find over (`markiereUebernommen`), as sending it on by hand
  does.
- **Visible and reversible on the desk.** `components/AutoPubliziert.tsx`
  hangs under each of the five desks (`autoKasten` in `RedaktionPanel.tsx`):
  what the desk's run published in the last fourteen days
  (`automatischPublizierte` in `lib/tische.ts`), readable in place, with
  «Zurückziehen» — the ordinary `verwerfen`, so the hook stamps
  `zurueckgezogen_am` and `/api/v1/korrekturen` carries it out. The box stays
  away while the switch is off and nothing went out.

## Deployment

Images are published to GHCR, named after the repository:

- **Staging** — a push to `main` rebuilds only the app whose `apps/<app>/**` changed:
  `ghcr.io/<owner>/<repo>-backend:main`, `ghcr.io/<owner>/<repo>-front:main`.
- **Production** — a `v*` tag builds **both** images in lockstep:
  `…-backend:production` and `…-front:production`.

One reusable builder ([publish-docker-image.yml](.github/workflows/publish-docker-image.yml))
takes a build `context` and image `tags`; the per-app workflows call it with path
filters. [verify.yml](.github/workflows/verify.yml) typechecks, tests and builds both
apps on every push and PR. GitHub only reads workflows at the repo root, so both
apps' pipelines live in `.github/workflows/`.

[code-review.yml](.github/workflows/code-review.yml) is the second gate and
checks a different thing: not that the code works, but that it is built the way
this repo is meant to be built, against the rules in
`.github/code-review-rules.yml`. It runs **on pull requests only**: it reviews a
change, and a change reaches `main` through a pull request that was already
reviewed. On a `push` event the action finds no task and exits in three seconds
without judging anything, which paired with the rule below turned every merge
into a red `main` (measured 15 September 2026). Three more things are
deliberate. It runs
on **Claude** — the official `anthropics/claude-code-action`, since September
2026; the action it used before could only speak to Gemini, which sat badly with
hard constraint 2. That constraint still means what it says for the
APPLICATION — `shared/claude.ts` is the only module that calls a model at
runtime — and CI tooling is simply not the application. It reads the **diff**,
not the whole tree: reviewing everything cost roughly 700'000 input tokens on
every push to `main`, and a push to `main` is a deploy here. And a missing
`ANTHROPIC_API_KEY` leaves it **quiet, not red** (the `CRAWLER_KEY` bargain) —
the old one failed on the missing secret and had been red on `main` for weeks
without once saying anything about the code. A review that RUNS and returns no
verdict is the opposite case and fails loudly: the gate reads `bestanden` out of
a JSON schema, and its fallback is `false`, because a fallback of `true` made a
broken review indistinguishable from a clean one — which is exactly how it
reported green twice while judging nothing.

On a server, deploy the same `docker-compose.yml` with real values in `.env`
(`KEY`, `SECRET`, `DB_PASSWORD`, `ADMIN_PASSWORD`, the public URLs) and a reverse
proxy in front for TLS.

**The actual Dokploy host does not consume the GHCR images at all**: the compose
file builds both apps from source (`build:` contexts), and Dokploy rebuilds and
redeploys the stack from the repository on every push to `main`. A push IS the
deploy — which is also why the GHCR publish workflows failing does not stop a
deploy: the server kept deploying normally throughout. **What they were failing
on was measured on 17 September 2026 and it was not the repository's Actions
settings.** All 36 runs of `build-backend-main.yml` since the very first on 4
August 2026 ended in `startup_failure` after 0 to 1 second, with no job created
and no log to read — the workflow never published an image at all. The cause is
structural: the two callers declared no `permissions`, and a called workflow can
only REDUCE the caller's `GITHUB_TOKEN`, never elevate it, so the reusable
builder's `packages: write` could not be granted and the run was refused before
it began. A capped token was the wrong suspect: `code-review.yml` elevates to
`pull-requests: write` in the same repository and runs green. Both callers (and
`build-production.yml`, which no `v*` tag has yet reached) now grant
`contents: read` + `packages: write` on the calling job. The images remain the
documented path for any host that pulls instead of builds.

## Things to know before editing

- **Not an npm workspace.** No hoisting, no shared `node_modules`. Always `cd` into
  `apps/directus` or `apps/front` first. The root `npm install` only installs the
  pre-commit tooling — never add app dependencies to the root `package.json`.
- The extension bundle is a **third** npm package with its own `node_modules`:
  `apps/directus/extensions/app`. Its `package-lock.json` is committed and
  `npm run build` installs it with `npm ci` — so a dependency change means running
  `npm install` inside the bundle and committing the lockfile, or the build fails.
- Directus is pinned to **11.x** on purpose. `directus-sync` (schema-as-code) has no
  Directus 12 release, and the bundled `ts-typegen` module declares
  `host: ">= 10.10.0 < 12.0.0"`. Check both before bumping the major.
- The pre-commit hook is installed at the git root (`.husky/`).
- Never commit any `.env`. The root `.env` configures Docker; `apps/directus/.env`
  and `apps/front/.env.local` configure local development.
