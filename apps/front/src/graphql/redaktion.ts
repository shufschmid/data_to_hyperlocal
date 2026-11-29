import { gql } from '@apollo/client'

// GraphQL documents live here, one file per area — not inline in components.
//
// Directus derives this API from the data model: a collection `meldungen` gives
// `meldungen`, `meldungen_by_id`, `update_meldungen_item` and so on. Explore it
// at http://localhost:8055/graphql.
//
// Writes to `meldungen` and `laeufe` deliberately do NOT go through GraphQL.
// Every state change there runs through the `redaktion` extension endpoint,
// because that is where the queue and the approval links live. A mutation from
// the browser would bypass none of the rules — the hook still guards the
// transition — but it would skip minting the approval link, so the two paths
// would not be equivalent.
//
// Plain configuration is different. `gemeinden.aktiv` has no state machine, no
// queue and no side effect; Directus permissions already decide who may set it.
// Routing that through an endpoint would be ceremony around a boolean, so it
// uses a mutation, which is the template's default for collection writes.

export interface DatensatzFelder {
  id: string
  externe_id: string
  /** `ods` oder `statbl` — entscheidet, auf welchem Portal die Daten liegen. */
  quelle: { typ: string } | null
  titel: string
  beschreibung: string | null
  status: string
  hat_gemeinde: boolean
  bewertung: string | null
  /** When the portal itself last changed the data — the timeline's date. */
  portal_modified: string | null
  /** When the data moved, as opposed to its description. */
  daten_stand: string | null
  /** `annual`, `daily`, `irregular` … — what the catalogue declares. */
  rhythmus: string | null
  zeilen: number | null
  /** Das Agenda-Thema, zu dem der Datensatz gehoert — dann zeigt die Zeitleiste nur dieses. */
  ankuendigung: { id: string } | null
}

export interface DatensaetzeErgebnis {
  datensaetze: DatensatzFelder[]
}

// One of the three feeds of the timeline. Sorted by the portal's own change
// date, not by ours: the question the row answers is "when did the office touch
// this", and `date_updated` moves whenever we write anything at all.
//
// Only 9 of 188 datasets have an agenda entry, so this feed carries the large
// majority of what actually happens — the continuously updated ones the office
// never announces.
//
// No limit: the inbox files an entry by what it finds here, and a dataset cut
// off the end simply vanished from it — 62 rows matched on 23 November 2026
// against a cap of 60. Only datasets with a municipality column that are new
// or relevant qualify, so this stays in the dozens.
export const DATENSAETZE_QUERY = gql`
  query Datensaetze {
    datensaetze(
      filter: { hat_gemeinde: { _eq: true }, status: { _in: ["neu", "relevant"] } }
      sort: ["-portal_modified"]
      limit: -1
    ) {
      id
      externe_id
      quelle {
        typ
      }
      titel
      beschreibung
      status
      hat_gemeinde
      bewertung
      portal_modified
      daten_stand
      rhythmus
      zeilen
      ankuendigung {
        id
      }
    }
  }
`

export interface DatensatzVerwerfenErgebnis {
  update_datensaetze_item: { id: string; status: string } | null
}

/**
 * „Vergiss es" — für immer.
 *
 * Der Gegenpart zur maschinellen Aussortierung: die Maschine entscheidet, was
 * mechanisch nicht geht (keine Gemeindeebene, tagesaktuelles Register), der
 * Mensch entscheidet über den journalistischen Wert. Und `ignoriert` hält: die
 * tägliche Prüfung lässt diesen Status auch dann stehen, wenn neue Zahlen
 * kommen — nachzulesen in `uebernehme()`.
 */
export const DATENSATZ_VERWERFEN_MUTATION = gql`
  mutation DatensatzVerwerfen($id: ID!, $grund: String!) {
    update_datensaetze_item(id: $id, data: { status: "ignoriert", bewertung: $grund }) {
      id
      status
    }
  }
`

export interface MeldungFelder {
  id: string
  titel: string | null
  lead: string | null
  text: string | null
  status: string
  verarbeitung: string
  /** `cast-csv` in Directus, so a real list here. */
  zeit_warnungen: string[] | null
  fehler: string | null
  publiziert_am: string | null
  /**
   * Who set off the publication — `redaktion` or `zeitlauf`, stamped by the
   * backend's meldung-status hook. Null on everything that is not published
   * yet, and on what was published before the mark existed.
   */
  publiziert_durch: string | null
  /**
   * Set by the revision watchdog on a PUBLISHED article whose source has since
   * revised its figures: the percentages that no longer stand. Null means
   * nothing to report.
   */
  revision_hinweis: string | null
  /**
   * Wann die Meldung fuer die Leserin zaehlt — was der Dorfkoenig als
   * `termin` bekommt: ideal, ende, auftritte (JJJJ-MM-TT). Von der Redaktion
   * aenderbar; nie Teil des Texts.
   */
  termin: { ideal: string; ende: string; auftritte: string[] } | null
  /** Der Termin, wie der Lauf ihn vorschlug — unveraendert. */
  termin_vorschlag: { ideal: string; ende: string; auftritte: string[] } | null
  /** Wichtiger Anlass: frueh ankuendigen, mehrere Auftritte. Das Urteil der Redaktion. */
  wichtig: boolean | null
  /** Ob der Lauf den Anlass als wichtig einstufte. */
  wichtig_vorschlag: boolean | null
  gemeinde: { id: string; name: string; bezirk: string } | null
}

export interface LaufFelder {
  id: string
  periode: string
  status: string
  briefing: string | null
  fehler: string | null
  date_created: string | null
  datensatz: { id: string; titel: string } | null
}

export interface LaeufeErgebnis {
  laeufe: LaufFelder[]
}

// A run does not carry its articles. The reverse side of the M2O was never
// created — `directus_relations.one_field` is null for `meldungen.lauf`, so
// there is no `laeufe { meldungen }` to ask for. They are fetched separately by
// MELDUNGEN_QUERY below, which is also what lets the workspace poll just the
// articles while a run is being written.
//
// No limit, on purpose: the inbox asks "does this dataset already have a
// run?" against this list. A run that fell off the end offers "Meldung
// erzeugen" for something already written, files the entry under «Neu»
// instead of with its drafts, and the endpoint answers with a refusal. That
// is exactly what happened with a cap of 50 (measured 23 November 2026: the
// Abfallmengen run of 27 August was the 54th of 61, its six drafts invisible).
// Runs are one per dataset and period — dozens, not thousands.
export const LAEUFE_QUERY = gql`
  query Laeufe {
    laeufe(sort: ["-date_created"], limit: -1) {
      id
      periode
      status
      briefing
      fehler
      date_created
      datensatz {
        id
        titel
      }
    }
  }
`

export interface MeldungenErgebnis {
  meldungen: MeldungFelder[]
}

// Two things here are easy to get wrong, and both fail as a *validation* error
// rather than an empty result — so the workspace showed nothing at all:
//
//   - `lauf` is a relation, not a column. Directus builds no `_eq` on a relation
//     filter; the comparison goes one level deeper, on the related `id`.
//   - the variable is an `ID`, not a `GraphQLStringOrFloat`. That type is for
//     scalar columns; a relation key is typed `ID`.
export const MELDUNGEN_QUERY = gql`
  query Meldungen($lauf: ID!) {
    meldungen(filter: { lauf: { id: { _eq: $lauf } } }, sort: ["gemeinde.name"], limit: -1) {
      id
      titel
      lead
      text
      status
      verarbeitung
      zeit_warnungen
      fehler
      publiziert_am
      publiziert_durch
      revision_hinweis
      termin
      termin_vorschlag
      wichtig
      wichtig_vorschlag
      gemeinde {
        id
        name
        bezirk
      }
    }
  }
`

// Alle Meldungen auf einmal — Statistik wie Sport.
//
// Loest die zwei frueheren Abfragen ab (eine pro Lauf, eine fuer Spielberichte).
// Der Grund ist die neue Aufteilung: die Zeitleiste zeigt die Berichte unter
// ihrem Eintrag, und der Gemeinde-Blog mischt beide Herkuenfte chronologisch.
// Beides braucht denselben Bestand, nur anders gruppiert — zwei Abfragen dafuer
// waeren zwei Wahrheiten.
//
// `lauf` und `spiel` sind beide nullbar und schliessen einander aus: eine
// Meldung gehoert entweder zu einem Datensatz-Lauf oder zu einer Begegnung.
export interface AlleMeldungFelder {
  id: string
  titel: string | null
  lead: string | null
  text: string | null
  status: string
  verarbeitung: string
  zeit_warnungen: string[] | null
  fehler: string | null
  publiziert_am: string | null
  /** See `MeldungFelder.publiziert_durch`. */
  publiziert_durch: string | null
  /**
   * Set by the revision watchdog on a PUBLISHED article whose source has since
   * revised its figures: the percentages that no longer stand. Null means
   * nothing to report.
   */
  revision_hinweis: string | null
  /**
   * Wann die Meldung fuer die Leserin zaehlt — was der Dorfkoenig als
   * `termin` bekommt: ideal, ende, auftritte (JJJJ-MM-TT). Von der Redaktion
   * aenderbar; nie Teil des Texts.
   */
  termin: { ideal: string; ende: string; auftritte: string[] } | null
  /** Der Termin, wie der Lauf ihn vorschlug — unveraendert. */
  termin_vorschlag: { ideal: string; ende: string; auftritte: string[] } | null
  /** Wichtiger Anlass: frueh ankuendigen, mehrere Auftritte. Das Urteil der Redaktion. */
  wichtig: boolean | null
  /** Ob der Lauf den Anlass als wichtig einstufte. */
  wichtig_vorschlag: boolean | null
  /** Only set on waste-collection reminders: the newsletter day they belong to. */
  erscheint_am: string | null
  date_created: string | null
  /** Von Directus bei jedem Schreiben gesetzt; die Delta-Abfrage haengt daran (`deltaAb`). */
  date_updated?: string | null
  gemeinde: { id: string; name: string; bezirk: string } | null
  lauf: { id: string } | null
  spiel: {
    id: string
    heim: string
    gast: string
    datum: string
    sportart: string
    wettbewerb: string
  } | null
  /** Only set on press-review articles: the Wochenblatt candidate behind them. */
  kandidat: { id: string } | null
  /** Set for articles written from an official gazette publication. */
  amtsblattmeldung: { id: string } | null
  /** Set for articles written from a municipality's own news page. */
  gemeindemitteilung: { id: string } | null
  /** Set for articles written from a broadcast contribution. */
  sendungskandidat: { id: string } | null
  /** Set for articles written from a month of the EuroAirport's ILS-33 sheet. */
  suedanflugquote: { id: string } | null
  /** Set for articles written from one Vorlage of one vote day. */
  abstimmung: { id: string } | null
  /** Set for articles written from an Anlass of an events calendar. */
  veranstaltung: { id: string } | null
  /**
   * Set for articles written from a press or police notice of the canton.
   * Optional, `?? null` when read: an older answer may omit the field.
   */
  kantonsmitteilung?: { id: string } | null
  /** Set for an article about a new radar location of the Polizei Basel-Landschaft (Verkehr desk). Optional, like `kantonsmitteilung`. */
  radarstandort?: { id: string } | null
  /** Set for an article about a month of a Gemeindepolizei's speed controls (Verkehr desk). */
  geschwindigkeitskontrolle?: { id: string } | null
  /** Set for an article written from another medium's piece in the SMD dossier (SMD desk). Optional like its siblings. */
  smd_beitrag?: { id: string } | null
  /** Set for an article written from a find of the Buschtelefon (a post in a social-network group). Optional like its siblings. */
  buschtelefon_fund?: { id: string } | null
  /** Decided at publish time on press reviews: interesting for the city too. */
  perle: boolean | null
}

export interface AlleMeldungenErgebnis {
  meldungen: AlleMeldungFelder[]
}

// Ein Fragment, zwei Abfragen: der Vollbestand beim Laden der Seite und die
// Delta danach. Beide muessen dieselben Felder tragen, sonst schreibt die
// Delta halbe Zeilen in den Cache.
export const MELDUNG_FELDER_FRAGMENT = gql`
  fragment MeldungFelder on meldungen {
    id
    titel
    lead
    text
    status
    verarbeitung
    zeit_warnungen
    fehler
    publiziert_am
    publiziert_durch
    revision_hinweis
    termin
    termin_vorschlag
    wichtig
    wichtig_vorschlag
    erscheint_am
    date_created
    date_updated
    gemeinde {
      id
      name
      bezirk
    }
    lauf {
      id
    }
    spiel {
      id
      heim
      gast
      datum
      sportart
      wettbewerb
    }
    kandidat {
      id
    }
    amtsblattmeldung {
      id
    }
    gemeindemitteilung {
      id
    }
    kantonsmitteilung {
      id
    }
    sendungskandidat {
      id
    }
    suedanflugquote {
      id
    }
    abstimmung {
      id
    }
    veranstaltung {
      id
    }
    radarstandort {
      id
    }
    geschwindigkeitskontrolle {
      id
    }
    smd_beitrag {
      id
    }
    buschtelefon_fund {
      id
    }
    perle
  }
`

export const ALLE_MELDUNGEN_QUERY = gql`
  query AlleMeldungen {
    meldungen(sort: ["-date_created"], limit: -1) {
      ...MeldungFelder
    }
  }
  ${MELDUNG_FELDER_FRAGMENT}
`

// Was sich seit einem Zeitpunkt bewegt hat. Gemessen am 29.11.2026: der
// Vollbestand war 2'442 Meldungen und 4,7 MB, und der Arbeitsplatz holte ihn
// nach JEDEM Klick neu — ein einzelner Anlass-Bericht kostete so 10 bis 20
// Sekunden, davon 4 der Modellaufruf. `date_updated` setzt Directus bei jedem
// Schreiben ueber den ItemsService selbst (special date-updated), und der
// Zeitpunkt kommt aus dem Bestand (`deltaAb`), nie von der Uhr des Browsers.
export const MELDUNGEN_SEIT_QUERY = gql`
  query MeldungenSeit($seit: String!) {
    meldungen(
      filter: { _or: [{ date_updated: { _gte: $seit } }, { date_created: { _gte: $seit } }] }
      sort: ["-date_created"]
      limit: -1
    ) {
      ...MeldungFelder
    }
  }
  ${MELDUNG_FELDER_FRAGMENT}
`

export interface ChatNachricht {
  id: string
  rolle: string
  inhalt: string
  position: number
}

export interface ChatErgebnis {
  chat_nachrichten: ChatNachricht[]
}

export const LAUF_CHAT_QUERY = gql`
  query LaufChat($lauf: ID!) {
    chat_nachrichten(
      # Same relation-filter shape as MELDUNGEN_QUERY above.
      filter: { lauf: { id: { _eq: $lauf } } }
      # position first, id as the tie-breaker: two turns can land in the same
      # millisecond and an unstable order would reshuffle the conversation.
      sort: ["position", "id"]
      limit: -1
    ) {
      id
      rolle
      inhalt
      position
    }
  }
`

export interface AnkuendigungFelder {
  id: string
  /** Von der Redaktion abgelegt («Vergiss es») — gilt nur bis zu diesem Tag, siehe `istAbgelegt`. */
  abgelegt_am?: string | null
  titel: string
  status: string
  datum: string | null
  quartal: string | null
  link: string | null
  /** The portal dataset behind this entry, once the backend has found it. */
  datensatz: {
    id: string
    titel: string
    status: string
    hat_gemeinde: boolean
    externe_id: string | null
    quelle: { typ: string } | null
  } | null
  zuordnung_hinweis: string | null
}

export interface AnkuendigungenErgebnis {
  ankuendigungen: AnkuendigungFelder[]
}

// No limit and no sort by status: the workspace shows the agenda the way the
// office publishes it — by quarter, chronological inside — and `nachQuartal`
// does that ordering. A page of 40 cut four entries off the end of the year
// without saying so.
//
// `date_created` is the base order on purpose. Announced entries carry no date,
// so this is all that is left of the order the source listed them in.
export const ANKUENDIGUNGEN_QUERY = gql`
  query Ankuendigungen {
    ankuendigungen(sort: ["date_created", "id"], limit: -1) {
      id
      titel
      status
      datum
      quartal
      link
      datensatz {
        id
        titel
        status
        hat_gemeinde
        externe_id
        quelle {
          typ
        }
      }
      zuordnung_hinweis
      abgelegt_am
    }
  }
`

// «Vergiss es» im Eingangskorb, fuer Eintraege ohne Datensatz: der Tag, an dem
// die Redaktion DIESEN Stand abgelegt hat. Kein Zustandsautomat, keine
// Nebenwirkung — schlichte Konfiguration wie `gemeinden.aktiv`, darum eine
// Mutation. `null` holt den Eintrag zurueck.
export const ANKUENDIGUNG_ABLEGEN_MUTATION = gql`
  mutation AnkuendigungAblegen($id: ID!, $tag: Date) {
    update_ankuendigungen_item(id: $id, data: { abgelegt_am: $tag }) {
      id
      abgelegt_am
    }
  }
`

export const PORTAL_ABLEGEN_MUTATION = gql`
  mutation PortalAblegen($id: ID!, $tag: Date) {
    update_portal_bereiche_item(id: $id, data: { abgelegt_am: $tag }) {
      id
      abgelegt_am
    }
  }
`

export const SUEDANFLUG_ABLEGEN_MUTATION = gql`
  mutation SuedanflugAblegen($id: ID!, $tag: Date) {
    update_suedanflugquoten_item(id: $id, data: { abgelegt_am: $tag }) {
      id
      abgelegt_am
    }
  }
`

export interface AblegenErgebnis {
  [feld: string]: { id: string; abgelegt_am: string | null } | null
}

// Every dataset, for the picker in the agenda tab — including the ones without
// a municipality column and the ones already dealt with. That is the point:
// this list is what an editor reaches for when the automatic match was wrong,
// so filtering it the way DATENSAETZE_QUERY does would hide exactly the entries
// they are looking for. `felder` comes along so the dialog can offer the real
// column names when detection found none.
export interface DatensatzWahlFelder {
  id: string
  externe_id: string
  titel: string
  status: string
  hat_gemeinde: boolean
  gemeindefeld: string | null
  standard_vorgabe: string | null
  felder: { name: string; type: string }[] | null
}

export interface DatensatzWahlErgebnis {
  datensaetze: DatensatzWahlFelder[]
}

export const DATENSATZ_WAHL_QUERY = gql`
  query DatensatzWahl {
    datensaetze(sort: ["titel"], limit: -1) {
      id
      externe_id
      titel
      status
      hat_gemeinde
      gemeindefeld
      standard_vorgabe
      felder
    }
  }
`

export interface AnkuendigungDatensatzErgebnis {
  update_ankuendigungen_item: { id: string } | null
}

/**
 * Assigns the portal dataset to an agenda entry by hand.
 *
 * The nightly matching only looks at entries that have no dataset, so a
 * decision made here is never overwritten by the next guess. Clearing it again
 * (passing null) puts the entry back in the queue, which is what an editor who
 * assigned the wrong one would expect.
 */
// The relation trap again, this time on the write side: `datensatz` is not an
// `ID` here but `update_datensaetze_input`, so the value is `{ id }` and never
// the bare uuid. An `ID` variable is rejected as a validation error, which
// arrives looking exactly like a permission problem.
export const ANKUENDIGUNG_DATENSATZ_MUTATION = gql`
  mutation AnkuendigungDatensatz($id: ID!, $datensatz: update_datensaetze_input, $hinweis: String) {
    update_ankuendigungen_item(id: $id, data: { datensatz: $datensatz, zuordnung_hinweis: $hinweis }) {
      id
    }
  }
`

export interface GemeindeFelder {
  id: string
  name: string
  bezirk: string
  bfs_nummer: number
  /**
   * The municipality's postcodes. The gazette portal indexes half its
   * publications by PLACE and the other half by ADDRESS — commercial register,
   * bankruptcies, payment orders. Without this, that half stays invisible, and
   * the Gemeinden card says so rather than showing an empty desk.
   */
  plz: string[] | null
  aktiv: boolean
  /**
   * The news page of the municipality's own website — what the Gemeindeseiten
   * feed reads once a day. Null means the municipality is absent from that
   * feed; the card and the desk say so rather than showing nothing.
   */
  news_url: string | null
  news_letzte_pruefung: string | null
  /** Why the last read failed, in words — shown on the desk and the card. */
  news_letzter_fehler: string | null
  /**
   * What the last read declared WITHOUT failing — a cap that bit, in words.
   * Its own field and its own colour on the desk: the page was read, and
   * tomorrow goes on.
   */
  news_letzter_hinweis: string | null
  /**
   * Whether the municipality lies under the approach to the EuroAirport's
   * runway 33. Editorial knowledge, not a field of the source: the airport
   * publishes ONE quota for the whole airport and no breakdown by place.
   */
  suedanflug: boolean
}

export interface GemeindenErgebnis {
  gemeinden: GemeindeFelder[]
}

export const GEMEINDEN_QUERY = gql`
  query Gemeinden {
    gemeinden(sort: ["bezirk", "name"], limit: -1) {
      id
      name
      bezirk
      bfs_nummer
      plz
      aktiv
      news_url
      news_letzte_pruefung
      news_letzter_fehler
      news_letzter_hinweis
      suedanflug
    }
  }
`

// The clubs a municipality is known for.
//
// Written from the Gemeinden tab through the extension endpoint (`POST
// /redaktion/vereine`), not through a mutation: the rules that matter — an
// `ergebnis_url` is mandatory for the sources read one request per team —
// belong on the server, where they also hold when someone edits the row in the
// Directus admin.
export interface VereinFelder {
  id: string
  name: string
  sportart: string
  /** `aushaengeschild` — regional reach — or `breitensport`, the village itself. */
  bedeutung: string
  /** A snapshot: placements change every season. Never authoritative on its own. */
  liga: string | null
  spielort: string | null
  /** `manuell`, `fvnws`, `swissvolley`, `handball`, `basketball`, `swissunihockey`. */
  quelle: string | null
  /**
   * Bei swissvolley und handball zwingend: dort wird pro Mannschaft gelesen.
   * Bei basketball ebenso — dort aber pro GRUPPE, und eine Gruppe traegt
   * mehrere Vereine.
   */
  ergebnis_url: string | null
  /** Kennung der Mannschaft an der Quelle; bei basketball zwingend (teamId). */
  externe_id: string | null
  /** Warum der Verein fuer die Gemeinde zaehlt — geht in den Spielbericht. */
  notiz: string | null
  /** False while the club is only a proposal from a source. */
  zuordnung_geprueft: boolean
  aktiv: boolean
  gemeinde: { id: string } | null
}

export interface VereineErgebnis {
  vereine: VereinFelder[]
}

// Fetched flat and grouped in the browser rather than nested under `gemeinden`:
// the relation is a plain m2o on `vereine`, so Directus exposes no reverse field
// to nest through.
export const VEREINE_QUERY = gql`
  query Vereine {
    vereine(sort: ["name"], limit: -1) {
      id
      name
      sportart
      bedeutung
      liga
      spielort
      quelle
      ergebnis_url
      externe_id
      notiz
      zuordnung_geprueft
      aktiv
      gemeinde {
        id
      }
    }
  }
`

// Matches — played and still to come. Written by the connector, read-only here.
//
// `gemeinde` and `sportart` are stored on the row rather than reached through
// `verein`, so the two filters the workspace offers are plain field reads.
export interface SpielFelder {
  id: string
  spielnummer: string
  datum: string
  heim: string
  gast: string
  /** Both null until the source shows a complete result. */
  tore_heim: number | null
  tore_gast: number | null
  wettbewerb: string
  ort: string | null
  status: string | null
  sportart: string
  gemeinde: { id: string; name: string } | null
  /** `liga` kommt mit, damit der Sport-Reiter die erste Mannschaft erkennt. */
  verein: { id: string; name: string; liga: string | null } | null
}

export interface SpieleErgebnis {
  spiele: SpielFelder[]
}

// Newest first: a newsroom looks at what just happened before what is coming.
// The split into past and future is made in the browser against the current
// clock, so it stays right without a refetch.
export const SPIELE_QUERY = gql`
  query Spiele {
    spiele(sort: ["-datum"], limit: -1) {
      id
      spielnummer
      datum
      heim
      gast
      tore_heim
      tore_gast
      wettbewerb
      ort
      status
      sportart
      gemeinde {
        id
        name
      }
      verein {
        id
        name
        liga
      }
    }
  }
`

export interface GemeindeAktivErgebnis {
  update_gemeinden_item: { id: string; aktiv: boolean } | null
}

/**
 * Switches one municipality on or off.
 *
 * `aktiv` decides who gets an article on the next run, so this is the single
 * most consequential setting in the workspace — one more municipality is one
 * more paid call per run.
 */
export const GEMEINDE_AKTIV_MUTATION = gql`
  mutation GemeindeAktiv($id: ID!, $aktiv: Boolean!) {
    update_gemeinden_item(id: $id, data: { aktiv: $aktiv }) {
      id
      aktiv
    }
  }
`

// The portal inventory. Two levels, because "Letzte Änderung" is published per
// branch and not per table — the branch is the only unit that can be watched,
// while the pages under it are what decide whether it is worth watching.
export interface PortalBereichFelder {
  id: string
  pfad: string
  titel: string
  stand: string | null
  /** Von der Redaktion abgelegt («Vergiss es») — gilt nur bis zu diesem Tag, siehe `istAbgelegt`. */
  abgelegt_am?: string | null
  beobachten: boolean
  inventur_offen: boolean
  unklar: number
  letzte_pruefung: string | null
  letzter_fehler: string | null
}

export interface PortalSeiteFelder {
  id: string
  pfad: string
  titel: string
  art: string
  form: string | null
  gemeindeebene: boolean
  treffer: number
  ods_datensatz: string | null
  beobachten: boolean
  hinweis: string | null
  bereich: { id: string } | null
  datensatz: { id: string; titel: string; status: string } | null
  ankuendigung: { id: string; titel: string } | null
}

export interface PortalErgebnis {
  portal_bereiche: PortalBereichFelder[]
  portal_seiten: PortalSeiteFelder[]
  /** Directus returns aggregate counts as strings in GraphQL. */
  offen: { count: { id: number } }[]
}

/**
 * Branches, the tables that matter, and how much of the inventory is left.
 *
 * Only pages that are a municipality table are fetched: the portal has some
 * 2'800 pages and all but a fraction are navigation or cantonal tables, which
 * an editor never needs to see.
 */
export const PORTAL_QUERY = gql`
  query Portal {
    portal_bereiche(sort: ["pfad"], limit: -1) {
      id
      pfad
      titel
      stand
      abgelegt_am
      beobachten
      inventur_offen
      unklar
      letzte_pruefung
      letzter_fehler
    }
    portal_seiten(filter: { gemeindeebene: { _eq: true } }, sort: ["pfad"], limit: -1) {
      id
      pfad
      titel
      art
      form
      gemeindeebene
      treffer
      ods_datensatz
      beobachten
      hinweis
      bereich {
        id
      }
      datensatz {
        id
        titel
        status
      }
      ankuendigung {
        id
        titel
      }
    }
    offen: portal_seiten_aggregated(filter: { art: { _eq: "offen" } }) {
      count {
        id
      }
    }
  }
`

export interface PortalBeobachtenErgebnis {
  update_portal_bereiche_item: { id: string; beobachten: boolean } | null
}

/**
 * Switches the daily check for one branch.
 *
 * Derived by the inventory, but overridable: the coverage question is a model's
 * judgement, and an editor who knows better should not have to argue with it.
 */
export const PORTAL_BEOBACHTEN_MUTATION = gql`
  mutation PortalBeobachten($id: ID!, $beobachten: Boolean!) {
    update_portal_bereiche_item(id: $id, data: { beobachten: $beobachten }) {
      id
      beobachten
    }
  }
`

export interface QuelleFelder {
  id: string
  name: string
  typ: string
  basis_url: string
  /** Adapterspezifische Optionen; bei den Statistik-Portalen `amt` und `bezirke`. */
  konfiguration: Record<string, unknown> | null
  letzte_pruefung: string | null
  letzter_fehler: string | null
}

export interface QuellenErgebnis {
  quellen: QuelleFelder[]
}

/**
 * The sources and whether the last check worked.
 *
 * The agenda host sits behind a Cloudflare Managed Challenge. When it turns us
 * away, the run writes the reason here — and until now that reason lived only
 * in the Directus admin, which is the one place an editor never looks. A source
 * that cannot be read is news, so it belongs on the front page of the
 * workspace.
 */
export const QUELLEN_QUERY = gql`
  query Quellen {
    quellen(filter: { aktiv: { _eq: true } }, sort: ["name"], limit: -1) {
      id
      name
      typ
      basis_url
      konfiguration
      letzte_pruefung
      letzter_fehler
    }
  }
`

export interface WissenFelder {
  id: string
  regel: string
  geltungsbereich: string
  herkunft: string
  aktiv: boolean
  /** Welcher Tisch die Regel liest. */
  bereich: string
  /** Sichtung (was vorgeschlagen wird) oder Text (wie geschrieben wird). */
  stufe: string
  /** Nur bei Sichtungsregeln: „weiterreichen" reicht Passendes selbst an die Chefredaktion. */
  wirkung: string
  /** Woraus die Regel entstand — die Worte des Editors oder die Entscheide dahinter. */
  beleg: string | null
  date_created: string | null
  datensatz: { id: string; titel: string } | null
}

export interface WissenSchalterErgebnis {
  update_redaktionswissen_item: { id: string }
}

export const WISSEN_AKTIV_MUTATION = gql`
  mutation WissenAktiv($id: ID!, $aktiv: Boolean!) {
    update_redaktionswissen_item(id: $id, data: { aktiv: $aktiv }) {
      id
      aktiv
    }
  }
`

export const WISSEN_WIRKUNG_MUTATION = gql`
  mutation WissenWirkung($id: ID!, $wirkung: String!) {
    update_redaktionswissen_item(id: $id, data: { wirkung: $wirkung }) {
      id
      wirkung
    }
  }
`

export interface WissenErgebnis {
  redaktionswissen: WissenFelder[]
}

// Alle Regeln, auch die ausgeschalteten: „Gelerntes" zeigt sie eingeklappt,
// damit eine falsch ausgeschaltete wieder eingeschaltet werden kann.
export const WISSEN_QUERY = gql`
  query Redaktionswissen {
    redaktionswissen(sort: ["bereich", "-date_created"], limit: -1) {
      id
      regel
      geltungsbereich
      herkunft
      aktiv
      bereich
      stufe
      wirkung
      beleg
      date_created
      datensatz {
        id
        titel
      }
    }
  }
`

// --- Tische: Schwelle und Vorlauf je Tisch ------------------------------------
//
// Eine Zeile je benotendem Tisch. Gelesen vom Arbeitsplatz, weil der Tisch die
// Regel selbst rechnet: ein Umstellen hinter dem Zahnrad wirkt sofort.

export interface TischeinstellungFelder {
  id: string
  tisch: string
  schwelle: number
  vorlauf_stufe4: number
  vorlauf_stufe3: number
  vorlauf_stufe2: number
  dauerangebote_je_woche: number
  /** Auto-Publish: der Lauf publiziert seine eigenen Entwürfe ohne Warnung. Optional, weil eine ältere Antwort das Feld nicht kennt. */
  auto_publizieren?: boolean | null
}

export interface TischeinstellungenErgebnis {
  tischeinstellungen: TischeinstellungFelder[]
}

export const TISCHEINSTELLUNGEN_QUERY = gql`
  query Tischeinstellungen {
    tischeinstellungen(limit: -1) {
      id
      tisch
      schwelle
      vorlauf_stufe4
      vorlauf_stufe3
      vorlauf_stufe2
      dauerangebote_je_woche
      auto_publizieren
    }
  }
`

// --- Entsorgung ------------------------------------------------------------
//
// The printed waste calendar of a municipality, and the exceptional collection
// dates read out of it. Both are small collections — one row per municipality
// and year, a hundred or so dates below each — so both are fetched whole and
// grouped in the browser, like the timeline.

export interface EntsorgungsdokumentFelder {
  id: string
  zone: string | null
  zusatz: string | null
  status: string
  quelle_url: string | null
  fehler: string | null
  pdf: { id: string } | null
}

export interface EntsorgungskalenderFelder {
  id: string
  jahr: number
  status: string
  merkblatt: string | null
  gemeinde: { id: string; name: string } | null
  /** One per zone — the Riehen case — or a single one for the whole municipality. */
  dokumente: EntsorgungsdokumentFelder[]
}

export interface EntsorgungskalenderErgebnis {
  entsorgungskalender: EntsorgungskalenderFelder[]
}

export const ENTSORGUNGSKALENDER_QUERY = gql`
  query Entsorgungskalender {
    entsorgungskalender(sort: ["-jahr", "gemeinde.name"], limit: -1) {
      id
      jahr
      status
      merkblatt
      gemeinde {
        id
        name
      }
      dokumente {
        id
        zone
        zusatz
        status
        quelle_url
        fehler
        pdf {
          id
        }
      }
    }
  }
`

export interface EntsorgungsterminFelder {
  id: string
  kategorie: string
  zone: string | null
  datum: string
  anmeldeschluss: string | null
  anmeldeschluss_zeit: string | null
  bereitstellung: string | null
  anmeldung: string | null
  warnung: string | null
  geprueft: boolean
  meldung: { id: string } | null
}

export interface EntsorgungstermineErgebnis {
  entsorgungstermine: EntsorgungsterminFelder[]
}

// The relation filter needs the nested `{ id: { _eq: ... } }` shape and an `ID!`
// variable — a plain uuid or `GraphQLStringOrFloat` is rejected. Both traps are
// documented at the top of this file.
export const ENTSORGUNGSTERMINE_QUERY = gql`
  query Entsorgungstermine($kalender: ID!) {
    entsorgungstermine(
      filter: { kalender: { id: { _eq: $kalender } } }
      sort: ["datum", "kategorie"]
      limit: -1
    ) {
      id
      kategorie
      zone
      datum
      anmeldeschluss
      anmeldeschluss_zeit
      bereitstellung
      anmeldung
      warnung
      geprueft
      meldung {
        id
      }
    }
  }
`

// --- Presseschau: Wochenblaetter, Ausgaben, Kandidaten ----------------------

export interface KandidatFelder {
  id: string
  titel: string
  seite: number | null
  typ: string
  /** Zuordnung des Inventars — bei Mehr-Gemeinden-Blättern korrigierbar. */
  gemeinde: { id: string; name: string } | null
  gemeinde_korrigiert: boolean
  frontseite: boolean
  warum_exklusiv: string | null
  zusammenfassung: string | null
  /** Die Relevanz-Stufe des Inventars, 1–4; null bei Kandidaten von vor dem 22.11.2026. */
  vorschlag_wert?: number | null
  perle_vorschlag: boolean
  perle_begruendung: string | null
  /** vorschau · rueckschau · keiner — vom Inventar; null vor dem 27.09.2026. */
  zeitbezug: string | null
  /** Der Tag des angekuendigten Anlasses, vom Code im Beitrag gefunden. */
  anlass_am: string | null
  entscheid: string
  ablehnungsgrund: string | null
  ablehnungskommentar: string | null
}

export interface AusgabeFelder {
  id: string
  schluessel: string
  nummer: string | null
  datum: string | null
  seite_url: string | null
  pdf_url: string | null
  seiten: number | null
  status: string
  fehler: string | null
  /** Textlayer je Seite — die Ausklappbox „Originaltext" neben jedem Vorschlag. */
  seiten_texte: string[] | null
  kandidaten: KandidatFelder[]
}

export interface WochenblattFelder {
  id: string
  name: string
  archiv_url: string
  aktiv: boolean
  letzte_pruefung: string | null
  letzter_fehler: string | null
  gemeinde: { id: string; name: string } | null
  /** Alle Gemeinden, über die das Blatt schreibt — der Anzeiger hat zwei. */
  abdeckungen: Array<{ id: string; gemeinde: { id: string; name: string } | null }>
  /** Die neuesten Ausgaben zuerst; die Ansicht zeigt die erste. */
  ausgaben: AusgabeFelder[]
}

export interface WochenblaetterErgebnis {
  wochenblaetter: WochenblattFelder[]
}

export const WOCHENBLAETTER_QUERY = gql`
  query Wochenblaetter {
    wochenblaetter(sort: ["gemeinde.name"], limit: -1) {
      id
      name
      archiv_url
      aktiv
      letzte_pruefung
      letzter_fehler
      gemeinde {
        id
        name
      }
      abdeckungen {
        id
        gemeinde {
          id
          name
        }
      }
      ausgaben(sort: ["-datum"], limit: 1) {
        id
        schluessel
        nummer
        datum
        seite_url
        pdf_url
        seiten
        status
        fehler
        seiten_texte
        kandidaten(sort: ["seite"], limit: -1) {
          id
          titel
          seite
          typ
          gemeinde {
            id
            name
          }
          gemeinde_korrigiert
          frontseite
          warum_exklusiv
          zusammenfassung
          vorschlag_wert
          perle_vorschlag
          perle_begruendung
          zeitbezug
          anlass_am
          entscheid
          ablehnungsgrund
          ablehnungskommentar
        }
      }
    }
  }
`

// --- Recherche-Faehrten: nie Inhalt, immer Arbeit --------------------------

export interface RecherchehinweisFelder {
  id: string
  titel: string
  fundort: string | null
  seite: number | null
  begruendung: string | null
  /** Der Wortlaut der Fundseite, beim Anlegen kopiert — die Fährte überlebt ihre Ausgabe. */
  quelltext: string | null
  status: string
  kommentar: string | null
  date_created: string | null
  /** Von einer gelernten Regel weitergereicht, nicht von einer Person. */
  automatisch: boolean
  /** Die Regel, die es tat — für die Bilanz in „Gelerntes" und die Pause nach zwei Rückweisungen. */
  regel: { id: string; regel: string } | null
  /** Herkunft eines Weiterreichens — höchstens eines gesetzt; alle null heisst: Fährte des Inventars. */
  kandidat: { id: string } | null
  amtsblattmeldung: { id: string } | null
  gemeindemitteilung: { id: string } | null
  veranstaltung: { id: string } | null
  kantonsmitteilung?: { id: string } | null
  /**
   * Der Fund hinter einer Fährte des Buschtelefons, LIVE über den Fremdschlüssel
   * gelesen: die Fährte selbst trägt keinen Wortlaut (ihre Sammlung führt
   * Revisionen, die Funde nicht), und was der Fund heute nicht mehr hält, zeigt
   * auch die Chefredaktion nicht mehr.
   */
  buschtelefon_fund?: BuschtelefonHinweisFund | null
  sendungskandidat: { id: string; quelle: string } | null
  gemeinde: { id: string; name: string } | null
  ausgabe: {
    id: string
    nummer: string | null
    pdf_url: string | null
    wochenblatt: { id: string; name: string } | null
  } | null
}

export interface RecherchehinweiseErgebnis {
  recherchehinweise: RecherchehinweisFelder[]
}

export const RECHERCHEHINWEISE_QUERY = gql`
  query Recherchehinweise {
    recherchehinweise(sort: ["-date_created"], limit: -1) {
      id
      titel
      fundort
      seite
      begruendung
      quelltext
      status
      kommentar
      date_created
      automatisch
      regel {
        id
        regel
      }
      kandidat {
        id
      }
      amtsblattmeldung {
        id
      }
      gemeindemitteilung {
        id
      }
      veranstaltung {
        id
      }
      kantonsmitteilung {
        id
      }
      buschtelefon_fund {
        id
        status
        material_geloescht_am
        text
        bilder
        geteilt
        verlinkt
        kommentare
        kommentare_stand
        kommentare_fehlend
        link
        quelle_name
        quelle_sichtbarkeit
        veroeffentlicht_tag
      }
      sendungskandidat {
        id
        quelle
      }
      gemeinde {
        id
        name
      }
      ausgabe {
        id
        nummer
        pdf_url
        wochenblatt {
          id
          name
        }
      }
    }
  }
`

// Die Gemeinde-Korrektur an einem Kandidaten laeuft ueber den Endpoint
// (POST /redaktion/kandidaten/:id/gemeinde) — dieselbe Falle wie bei den
// Ankuendigungen: die GraphQL-Mutation typt die Relation als Create-Input
// und will eine ganze neue Gemeinde statt einer Referenz. Der Hook
// `kandidat-gemeinde` markiert die Korrektur auf jedem Schreibweg als
// Lernsignal (`gemeinde_korrigiert`).

/**
 * Ein Kandidat mit Perlen-Vorschlag, dessen Urteil noch aussteht — der
 * Perlen-Stapel auf dem Tisch der Chefredaktion. Das Urteil hängt am
 * KANDIDATEN und ist unabhängig davon, ob je eine Meldung daraus wird;
 * darum überlebt der Stapel auch neue Ausgaben (das Aufräumen verschont
 * Perlen-Vorschläge). `seiten_texte` kommt mit, damit sie das Urteil am
 * Original fällt statt an der Zusammenfassung.
 */
export interface PerleFelder {
  id: string
  titel: string
  seite: number | null
  zusammenfassung: string | null
  perle_begruendung: string | null
  entscheid: string
  /** Wann der Kandidat entstand — nach vierzehn Tagen liegt die Perlen-Frage im Archiv (`lib/archiv.ts`). */
  date_created?: string | null
  gemeinde: { id: string; name: string } | null
  ausgabe: {
    id: string
    nummer: string | null
    pdf_url: string | null
    seiten_texte: string[] | null
    wochenblatt: { id: string; name: string } | null
  } | null
}

export interface PerlenErgebnis {
  wochenblattkandidaten: PerleFelder[]
}

export const OFFENE_PERLEN_QUERY = gql`
  query OffenePerlen {
    wochenblattkandidaten(
      filter: { perle_vorschlag: { _eq: true }, perle: { _null: true } }
      sort: ["-date_created"]
      limit: -1
    ) {
      id
      titel
      seite
      zusammenfassung
      perle_begruendung
      entscheid
      date_created
      gemeinde {
        id
        name
      }
      ausgabe {
        id
        nummer
        pdf_url
        seiten_texte
        wochenblatt {
          id
          name
        }
      }
    }
  }
`

// The official gazette desk.
//
// Read wholesale rather than paged: a run collects a measured 12–23
// publications a day over the covered municipalities, and the desk has to be
// filterable across all of them at once. What the list does NOT carry is the
// single publication's `angaben` — those are fetched per row when somebody
// acts on it, which is why they can be null here.
export interface AmtsblattFelder {
  id: string
  publikations_id: string
  publikationsnummer: string | null
  /** `amtsblatt` | `simap`. Null on rows written before simap.ch arrived. */
  quelle_typ: string | null
  kanton: string | null
  /** `bauen` | `wirtschaft` | `behoerden` | `grundbuch` | `personen` | `beschaffung`. */
  gruppe: string | null
  rubrik_name: string | null
  titel: string
  publiziert_am: string | null
  /** Objection or inspection deadline — the figure that makes an article urgent. */
  frist: string | null
  amt: string | null
  pdf_url: string | null
  angaben: { bezeichnung: string; wert: string }[] | null
  unterlagen: { art: string; bezeichnung: string; url: string; lesbar: boolean }[] | null
  planbefunde: string[] | null
  /** `offen` | `liest` | `gelesen` | `nicht_lesbar` | `fehler`. */
  plan_status: string
  plan_fazit: string | null
  /** Null means the triage has not judged it — NOT that it said no. */
  vorschlag: boolean | null
  vorschlag_begruendung: string | null
  entscheid: string
  ablehnungsgrund: string | null
  /**
   * What the Zettelkasten holds about this address or this company.
   *
   * Null means nobody asked yet. `status` distinguishes the three other
   * states: `ok` with `suche: null` is "there was nothing to ask",
   * `nicht_konfiguriert` is "the Zettelkasten is not connected here", and
   * `fehler` is "we asked and it went wrong" — never shown as "nothing found".
   */
  vorgeschichte: {
    status: string
    suche: string | null
    treffer: {
      publikationsnummer: string
      datum: string
      rubrik: string
      titel: string
      adresse: string | null
    }[]
    gesamt: number
    abgeschnitten: boolean
    vorbehalt: string
  } | null
  vorgeschichte_stand: string | null
  gemeinde: { id: string; name: string } | null
}

export interface AmtsblattErgebnis {
  amtsblattmeldungen: AmtsblattFelder[]
}

export const AMTSBLATT_QUERY = gql`
  query Amtsblattmeldungen {
    amtsblattmeldungen(sort: ["-publiziert_am", "titel"], limit: -1) {
      id
      publikations_id
      publikationsnummer
      quelle_typ
      kanton
      gruppe
      rubrik_name
      titel
      publiziert_am
      frist
      amt
      pdf_url
      angaben
      unterlagen
      planbefunde
      plan_status
      plan_fazit
      vorschlag
      vorschlag_begruendung
      entscheid
      ablehnungsgrund
      vorgeschichte
      vorgeschichte_stand
      gemeinde {
        id
        name
      }
    }
  }
`

// The municipal-news desk: one row per item from a municipality's own news
// page, the detail page collected whole.
//
// Read with a FILTER, unlike the gazette's wholesale query: decided rows are
// the run's memory, not the desk's, and here they accumulate at some two
// thousand a year. What the desk needs is the open pile and the taken-over
// rows still being edited.
export interface MitteilungAnhangFelder {
  bezeichnung: string
  url: string
  /** `pdf` was read (or tried), `link` is listed only. */
  typ: string
  gelesen: boolean
  /** Why an attachment was not read: deckel, zu_gross, kein_pdf, nicht_erreichbar, robots, fremde_site, kein_text. */
  grund?: string | null
}

export interface GemeindemitteilungFelder {
  id: string
  /** The normalized list link — the identity. */
  url: string
  /** The page the item is shown on, where the site names one; the desk links this first. */
  url_kanonisch: string | null
  quelle_seite: string | null
  titel: string
  teaser: string | null
  publiziert_am: string | null
  /**
   * The day the event takes place — set only on a row from the events page.
   * Never the same thing as `publiziert_am`: the Sichtung judges the event,
   * the cleanup the publication.
   */
  veranstaltung_am: string | null
  kategorie: string | null
  /** `html`, or `pdf` when the list linked a document directly. */
  inhalt_typ: string
  text: string | null
  text_abgeschnitten: boolean
  anhaenge: MitteilungAnhangFelder[] | null
  /** Every cap and inference the reader made, in words. */
  hinweise: string[] | null
  gelesen_am: string | null
  /** Null means the Sichtung has not judged it — NOT that it said no. */
  vorschlag: boolean | null
  /** Die Stufe der Sichtung (1–4); optional, weil aeltere Antworten sie nicht tragen. */
  vorschlag_wert?: number | null
  vorschlag_begruendung: string | null
  entscheid: string
  ablehnungsgrund: string | null
  date_created: string | null
  gemeinde: { id: string; name: string } | null
}

export interface GemeindemitteilungenErgebnis {
  gemeindemitteilungen: GemeindemitteilungFelder[]
}

export const GEMEINDEMITTEILUNGEN_QUERY = gql`
  query Gemeindemitteilungen {
    gemeindemitteilungen(
      filter: { entscheid: { _in: ["offen", "uebernommen"] } }
      sort: ["-publiziert_am", "-date_created"]
      limit: -1
    ) {
      id
      url
      url_kanonisch
      quelle_seite
      titel
      teaser
      publiziert_am
      veranstaltung_am
      kategorie
      inhalt_typ
      text
      text_abgeschnitten
      anhaenge
      hinweise
      gelesen_am
      vorschlag
      vorschlag_wert
      vorschlag_begruendung
      entscheid
      ablehnungsgrund
      date_created
      gemeinde {
        id
        name
      }
    }
  }
`

// --- Kanton: was der Kanton und seine Polizei ueber eine Gemeinde sagen ----
//
// Eine Zeile je genannter Gemeinde: dieselbe Mitteilung liegt dreimal da, wenn
// sie drei bespielte Gemeinden nennt, und jede Zeile sagt, welche weiteren.
// `url` ist die oeffentliche Seite auf baselland.ch — verlinkt, nie geholt.

export interface KantonsmitteilungFelder {
  id: string
  /** The public page on baselland.ch — the identity together with the municipality. */
  url: string
  /** `medienmitteilung` or `polizeimeldung` — which of the two lists it came from. */
  quelle: string
  /** The office behind it, read off the path: a Direktion, the Regierungsrat, the police. */
  behoerde: string | null
  titel: string
  teaser: string | null
  text: string | null
  text_abgeschnitten: boolean
  publiziert_am: string | null
  gelesen_am: string | null
  /** Every inference the reader made, in words. */
  hinweise: string[] | null
  /** Every covered municipality the notice names — this row's own included. */
  gemeinden_genannt: string[] | null
  /** Null means the Sichtung has not judged it — NOT that it said no. */
  vorschlag: boolean | null
  vorschlag_begruendung: string | null
  entscheid: string
  ablehnungsgrund: string | null
  date_created: string | null
  gemeinde: { id: string; name: string } | null
}

export interface KantonsmitteilungenErgebnis {
  kantonsmitteilungen: KantonsmitteilungFelder[]
}

export const KANTONSMITTEILUNGEN_QUERY = gql`
  query Kantonsmitteilungen {
    kantonsmitteilungen(
      filter: { entscheid: { _in: ["offen", "uebernommen"] } }
      sort: ["-publiziert_am", "-date_created"]
      limit: -1
    ) {
      id
      url
      quelle
      behoerde
      titel
      teaser
      text
      text_abgeschnitten
      publiziert_am
      gelesen_am
      hinweise
      gemeinden_genannt
      vorschlag
      vorschlag_begruendung
      entscheid
      ablehnungsgrund
      date_created
      gemeinde {
        id
        name
      }
    }
  }
`

// --- SMD: was andere Medien ueber eine Gemeinde schreiben --------------------
//
// Eine Zeile je genannter Gemeinde, wie beim Kanton. Ein Beitrag ist ein
// Artikel des Dossiers oder ein NEUER Eintrag eines Newsblogs; `link_url` ist
// die Seite beim Medium, ueber die Verlagstuer gefunden oder von Hand gesetzt
// — leer heisst «(Artikel nicht online verfuegbar)».

export interface SmdBeitragFelder {
  id: string
  /** `artikel` or `blogeintrag`. */
  art: string
  medium: string
  datum: string
  /** Blog entries only: `HH:MM`. */
  zeit: string | null
  /** Blog entries only: the blog's name. */
  blog: string | null
  rubrik: string | null
  titel: string
  lead: string | null
  autor: string | null
  text: string | null
  text_abgeschnitten: boolean
  seite_von: number | null
  seite_bis: number | null
  /** Every covered municipality the piece names — this row's own included. */
  gemeinden_genannt: string[] | null
  link_url: string | null
  /** gefunden · nicht_gefunden · keine_tuer · fehler · manuell */
  link_status: string
  /** True behind the paywall, false when free, null when the page did not say. */
  link_abo: boolean | null
  link_titel: string | null
  link_hinweis: string | null
  hinweise: string[] | null
  /** Null means the Sichtung has not judged it — NOT that it said no. */
  vorschlag: boolean | null
  /** Die Stufe der Sichtung, 1–4; null bei Zeilen von vor dem 22.11.2026 — die behalten ihr Bit. */
  vorschlag_wert?: number | null
  vorschlag_begruendung: string | null
  entscheid: string
  ablehnungsgrund: string | null
  date_created: string | null
  gemeinde: { id: string; name: string } | null
  dossier: { id: string; datum: string | null } | null
}

export interface SmdBeitraegeErgebnis {
  smd_beitraege: SmdBeitragFelder[]
}

export const SMD_BEITRAEGE_QUERY = gql`
  query SmdBeitraege {
    smd_beitraege(
      filter: { entscheid: { _in: ["offen", "uebernommen"] } }
      sort: ["-datum", "-date_created"]
      limit: -1
    ) {
      id
      art
      medium
      datum
      zeit
      blog
      rubrik
      titel
      lead
      autor
      text
      text_abgeschnitten
      seite_von
      seite_bis
      gemeinden_genannt
      link_url
      link_status
      link_abo
      link_titel
      link_hinweis
      hinweise
      vorschlag
      vorschlag_wert
      vorschlag_begruendung
      entscheid
      ablehnungsgrund
      date_created
      gemeinde {
        id
        name
      }
      dossier {
        id
        datum
      }
    }
  }
`

// --- Veranstaltungen: ein Anlass, nicht eine Kalenderzeile ------------------
//
// Die Einheit ist die SERIE: dasselbe an drei Tagen ist eine Zeile mit drei
// Terminen, nicht drei Zeilen. Was daran eine Meldung werden koennte, hat der
// Lauf als `anker` ausgerechnet — der Tisch zeigt ihn, entscheidet ihn aber
// nie neu. Eine Routine bleibt stehen, damit der naechste Lauf sie kennt und
// die Redaktion ihren Dauerangebot-Schalter daran findet.

/** Ein Dokument, das die Anlass-Seite verlinkt — dieselbe Form wie bei einer Mitteilung. */
export type VeranstaltungDokumentFelder = MitteilungAnhangFelder

export interface VeranstaltungFelder {
  id: string
  /** Der lesbare Serienschluessel — die Identitaet innerhalb eines Kalenders. */
  schluessel: string
  titel: string
  /** Alle bekannten Tage, aufsteigend. */
  termine: string[] | null
  von: string
  bis: string | null
  zeit: string | null
  rhythmus: string
  /** `offen` heisst: man kann an einem Tag hingehen — nur dann ist ein letzter Tag eine letzte Gelegenheit. */
  zugang: string
  /** Was eine Meldung tragen koennte, vom Code ausgerechnet; null heisst: nichts steht an. */
  anker: string | null
  anker_am: string | null
  anker_grund: string | null
  frist_am: string | null
  lokalitaet: string | null
  adresse: string | null
  ort: string | null
  /** Der Anlass findet ausserhalb der Gemeinde statt — deklariert, nicht ausgeschlossen. */
  ort_ausserhalb: boolean
  veranstalter: string | null
  kategorie: string | null
  preis: string | null
  anmeldung: string | null
  beschreibung: string | null
  text_abgeschnitten: boolean
  dokumente: VeranstaltungDokumentFelder[] | null
  /** Die Traktanden eines Gremiums, wo der Kalender sie verlinkt. */
  traktanden: string[] | null
  traktanden_url: string | null
  url: string
  url_kanonisch: string | null
  plattform: string | null
  hinweise: string[] | null
  gelesen_am: string | null
  zuletzt_gesehen_am: string
  /** Null heisst: die Sichtung hat nicht geurteilt — nicht, dass sie Nein sagte. */
  vorschlag: boolean | null
  /** Die Stufe der Sichtung (1–4); ob sie heute ein Vorschlag ist, rechnet `lib/tische.ts`. */
  vorschlag_wert?: number | null
  vorschlag_begruendung: string | null
  entscheid: string
  ablehnungsgrund: string | null
  /** Der Schalter der Redaktion auf einer Routine: alle sechs Monate erinnern, oder nie. */
  dauerangebot: string | null
  zuletzt_vorgelegt_am: string | null
  zuletzt_gemeldet_am: string | null
  date_created: string | null
  gemeinde: { id: string; name: string } | null
  quelle: { id: string; name: string; url: string } | null
}

export interface VeranstaltungenErgebnis {
  veranstaltungen: VeranstaltungFelder[]
}

export const VERANSTALTUNGEN_QUERY = gql`
  query Veranstaltungen {
    veranstaltungen(
      filter: { entscheid: { _in: ["offen", "uebernommen"] } }
      sort: ["anker_am", "von"]
      limit: -1
    ) {
      id
      schluessel
      titel
      termine
      von
      bis
      zeit
      rhythmus
      zugang
      anker
      anker_am
      anker_grund
      frist_am
      lokalitaet
      adresse
      ort
      ort_ausserhalb
      veranstalter
      kategorie
      preis
      anmeldung
      beschreibung
      text_abgeschnitten
      dokumente
      traktanden
      traktanden_url
      url
      url_kanonisch
      plattform
      hinweise
      gelesen_am
      zuletzt_gesehen_am
      vorschlag
      vorschlag_wert
      vorschlag_begruendung
      entscheid
      ablehnungsgrund
      dauerangebot
      zuletzt_vorgelegt_am
      zuletzt_gemeldet_am
      date_created
      gemeinde {
        id
        name
      }
      quelle {
        id
        name
        url
      }
    }
  }
`

/**
 * Die Kalender, die eine Gemeinde liest — eine Liste, keine zweite Spalte.
 *
 * Heute ist es je Gemeinde der eigene Veranstaltungskalender; Plattformen wie
 * Crossiety und Orte wie das Z7 duerfen erfasst werden, bevor es einen Leser
 * fuer sie gibt: die Zeile steht dann inaktiv da und sagt warum. Auch die
 * inaktiven kommen mit, sonst waere ein abgeschalteter Kalender aus der Karte
 * verschwunden statt abgeschaltet.
 */
export interface VeranstaltungsquelleFelder {
  id: string
  name: string
  url: string
  /** `gemeinde` | `plattform` | `ort` | `organisation` — gelesen wird, was ein Leser erkennt. */
  art: string
  /** Die im HTML erkannte Vorlage — Auskunft, kein Schalter. */
  plattform: string | null
  aktiv: boolean
  letzte_pruefung: string | null
  letzter_fehler: string | null
  /** Deklariert, ohne gescheitert zu sein: ein Deckel, ein fehlender Leser. */
  letzter_hinweis: string | null
  gemeinde: { id: string; name: string } | null
}

export interface VeranstaltungsquellenErgebnis {
  veranstaltungsquellen: VeranstaltungsquelleFelder[]
}

export const VERANSTALTUNGSQUELLEN_QUERY = gql`
  query Veranstaltungsquellen {
    veranstaltungsquellen(sort: ["name"], limit: -1) {
      id
      name
      url
      art
      plattform
      aktiv
      letzte_pruefung
      letzter_fehler
      letzter_hinweis
      gemeinde {
        id
        name
      }
    }
  }
`

// The broadcast candidates — a contribution of the Regionaljournal or punkt6
// that is ABOUT a covered municipality.
//
// Read wholesale: there are a handful a day at most, and the two tabs need to
// look them up per contribution while rendering the review.
export interface SendungskandidatFelder {
  id: string
  /** `regionaljournal` | `punkt6`. */
  quelle: string
  titel: string
  /** The handed fact list — the only source the drafting call ever sees. */
  zusammenfassung: string | null
  begruendung: string | null
  /** Where the contribution starts in the show. */
  zeitmarke_sekunden: number | null
  entscheid: string
  ablehnungsgrund: string | null
  gemeinde: { id: string; name: string } | null
  /** Exactly one of the two is set. */
  edition: { id: string } | null
  punkt6_edition: { id: string } | null
  /** When the candidate was found — the badge counts the last fourteen days only (`lib/archiv.ts`). */
  date_created?: string | null
}

export interface SendungskandidatenErgebnis {
  sendungskandidaten: SendungskandidatFelder[]
}

export const SENDUNGSKANDIDATEN_QUERY = gql`
  query Sendungskandidaten {
    sendungskandidaten(sort: ["-date_created"], limit: -1) {
      id
      quelle
      titel
      zusammenfassung
      begruendung
      zeitmarke_sekunden
      entscheid
      ablehnungsgrund
      date_created
      gemeinde {
        id
        name
      }
      edition {
        id
      }
      punkt6_edition {
        id
      }
    }
  }
`

// Die Südanflug-Quote des EuroAirport — ein Monatsblatt je Zeile.
//
// Steht in derselben chronologischen Liste wie alles andere im Reiter
// „statistik.bl": es ist eine Statistik unter anderen, nur von einem anderen
// Amt. `vorschlag` markiert einen Monat, der eine Schwelle gerissen hat — eine
// Markierung, keine Meldung.
export interface SuedanflugFelder {
  id: string
  /** Von der Redaktion abgelegt («Vergiss es») — gilt nur bis zu diesem Tag, siehe `istAbgelegt`. */
  abgelegt_am?: string | null
  jahr: number
  monat: number
  anfluege: number | null
  suedlandungen: number | null
  /** Wie das Blatt sie druckt. Sie gilt für den Flughafen, nicht für eine Gemeinde. */
  quote: number | null
  aktualisiert_am: string | null
  /** Gemessen: das Blatt nennt seine Zahlen auch Monate später noch provisorisch. */
  provisorisch: boolean
  vorschlag: boolean
  vorschlag_begruendung: string | null
  /** Wo das Blatt sich selbst widerspricht — gemeldet, nie geglättet. */
  befunde: string[] | null
  quelle_url: string | null
}

export interface SuedanflugErgebnis {
  suedanflugquoten: SuedanflugFelder[]
}

export const SUEDANFLUG_QUERY = gql`
  query Suedanflugquoten {
    suedanflugquoten(sort: ["-jahr", "-monat"], limit: 60) {
      id
      jahr
      monat
      anfluege
      suedlandungen
      quote
      aktualisiert_am
      provisorisch
      vorschlag
      vorschlag_begruendung
      befunde
      quelle_url
      abgelegt_am
    }
  }
`

// Der Verkehr-Tisch: die Radarstandorte der Polizei Basel-Landschaft und die
// Monatsblaetter der Geschwindigkeitskontrollen einer Gemeindepolizei.
//
// Ein Standort ist eine Zeile je Anlage auf dem Blatt des Kantons; `vorschlag`
// markiert eine neue Anlage in einer bespielten Gemeinde — eine Markierung,
// keine Meldung. Ein Monat traegt seine Bilanz vom Code gerechnet (`bilanz`),
// damit der Tisch Zahlen liest und nicht rechnet.
export interface RadarstandortFelder {
  id: string
  art: string
  kennung: string | null
  ab_wann: string | null
  standort: string
  plz: string | null
  ort: string | null
  strasse: string | null
  geschwindigkeit: number | null
  oertlichkeit: string | null
  gemeinde: { id: string; name: string } | null
  aktiv: boolean
  erstmals_gesehen: string | null
  zuletzt_gesehen: string | null
  publikation_am: string | null
  quelle_url: string | null
  vorschlag: boolean
  vorschlag_begruendung: string | null
}

export interface RadarstandorteErgebnis {
  radarstandorte: RadarstandortFelder[]
}

export const RADARSTANDORTE_QUERY = gql`
  query Radarstandorte {
    radarstandorte(sort: ["-erstmals_gesehen", "standort"], limit: 200) {
      id
      art
      kennung
      ab_wann
      standort
      plz
      ort
      strasse
      geschwindigkeit
      oertlichkeit
      gemeinde {
        id
        name
      }
      aktiv
      erstmals_gesehen
      zuletzt_gesehen
      publikation_am
      quelle_url
      vorschlag
      vorschlag_begruendung
    }
  }
`

export interface GeschwindigkeitskontrolleFelder {
  id: string
  jahr: number
  monat: number
  stand: string | null
  polizei: string | null
  /** `zusammenfassung()` ueber alle Kontrollzeilen, vom Lauf gespeichert — `alsBilanz` liest es geprueft. */
  bilanz: unknown
  hinweise: string[] | null
  quelle_url: string | null
  gemeinde: { id: string; name: string } | null
}

export interface GeschwindigkeitskontrollenErgebnis {
  geschwindigkeitskontrollen: GeschwindigkeitskontrolleFelder[]
}

export const GESCHWINDIGKEITSKONTROLLEN_QUERY = gql`
  query Geschwindigkeitskontrollen {
    geschwindigkeitskontrollen(sort: ["-jahr", "-monat"], limit: 60) {
      id
      jahr
      monat
      stand
      polizei
      bilanz
      hinweise
      quelle_url
      gemeinde {
        id
        name
      }
    }
  }
`

// Die Abstimmungsresultate je Gemeinde — eine Vorlage je Zeile.
//
// Stehen in derselben chronologischen Liste wie alles andere im Reiter
// „data to hyperlocal": es ist eine Statistik unter anderen, nur von einem
// anderen Amt und an einem Sonntag. `gemeindezahlen` sagt je bespielter
// Gemeinde, ob sie fertig ausgezählt ist — das ist das Tor vor jedem Artikel.
export interface AbstimmungsGemeindezahlen {
  bfs: string
  gemeinde: string
  ausgezaehlt: boolean
  ergebnisse: {
    art: string
    antwort: string | null
    ja: number | null
    nein: number | null
    prozentJa: number | null
    beteiligung: number | null
  }[]
}

export interface AbstimmungsFelder {
  id: string
  vote_id: string
  datum: string
  titel: string | null
  ebene: string | null
  gemeindezahlen: AbstimmungsGemeindezahlen[] | null
  gemeinden_total: number | null
  gemeinden_ausgezaehlt: number | null
  ausgezaehlt: boolean
  stichfrage_gilt: boolean
  stichfrage_grund: string | null
  quelle_url: string | null
}

/** A coming federal vote day, from the Bund's table of Blanko-Termine. */
export interface AbstimmungsterminFelder {
  id: string
  datum: string
  art: 'genutzt' | 'festgelegt' | 'blanko' | 'nationalratswahlen'
  vorlagen: number | null
}

export interface AbstimmungenErgebnis {
  abstimmungen: AbstimmungsFelder[]
  abstimmungstermine: AbstimmungsterminFelder[]
}

export const ABSTIMMUNGEN_QUERY = gql`
  query Abstimmungen {
    abstimmungen(sort: ["-datum", "vote_id"], limit: 30) {
      id
      vote_id
      datum
      titel
      ebene
      gemeindezahlen
      gemeinden_total
      gemeinden_ausgezaehlt
      ausgezaehlt
      stichfrage_gilt
      stichfrage_grund
      quelle_url
    }
    abstimmungstermine(sort: ["datum"], limit: 20) {
      id
      datum
      art
      vorlagen
    }
  }
`

// --- Buschtelefon: was in den sozialen Netzwerken der Gemeinden steht --------
//
// Ein Fund ist EIN Beitrag (Post) mit allem, was an ihm haengt — Bildtexte,
// Verlinktes, Geteiltes, Kommentare —, wie ihn das Buschtelefon einmal am Tag
// freigibt (Vertrag `buschtelefon-redaktion/2`,
// apps/directus/BUSCHTELEFON_SCHNITTSTELLE.md). Die json-Felder tragen die
// Formen des Vertrags; jedes kann null sein, weil das Material nach dem
// Entscheid geleert wird und nur die Zeile bleibt.

/** Ein Bild oder Video des Beitrags — nur sein TEXT wechselt das System, nie die Datei (Vertrag 4.5). */
export interface BuschtelefonBild {
  nr: number
  /** foto · flyer · screenshot · textkachel · dokument · privatchat · ausweis_dokument · video · unbekannt */
  art: string
  /** gelesen · kein_text · nicht_lesbar · nicht_versucht · zurueckgehalten — fuenf Zustaende, nie verwechseln. */
  text_status: string
  text: string | null
  text_abgeschnitten?: boolean
  beschreibung?: string | null
}

/** Ein Link, den der Beitrag traegt (Vertrag 4.6). */
export interface BuschtelefonVerlinkt {
  url: string
  kurzlink?: boolean
  titel?: string | null
  text_status?: string
  text?: string | null
  text_abgeschnitten?: boolean
}

/** Der Beitrag, den dieser Beitrag teilt — oft die eigentliche Nachricht (Vertrag 4.6). */
export interface BuschtelefonGeteilt {
  /** Nur bei einer Organisation gesetzt; bei einer Privatperson null. */
  link?: string | null
  quelle_name?: string | null
  autor_art?: string | null
  autor_rolle?: string | null
  autor_name?: string | null
  veroeffentlicht_am?: string | null
  datum_genauigkeit?: string | null
  text?: string | null
  text_abgeschnitten?: boolean
  bilder?: BuschtelefonBild[] | null
  n_bilder?: number | null
  verlinkt?: BuschtelefonVerlinkt[] | null
}

/** Ein Kommentar im Wortlaut (Vertrag 4.7). Die Liste ist kumulativ. */
export interface BuschtelefonKommentar {
  kennung: string
  kennung_art?: string
  /** sichtbar · nicht_mehr_gesehen · entfernt */
  stand: string
  erstmals_freigegeben_am?: string | null
  /** `kennung` des Elternkommentars; null auf oberster Ebene. */
  antwort_auf: string | null
  /** Platzhalter innerhalb des Fundes: A schrieb den Beitrag, B, C … die weiteren. */
  autor_ref: string | null
  autor_art?: string | null
  autor_rolle?: string | null
  /** Nur bei einer Organisation. */
  autor_name?: string | null
  autor_vorname?: string | null
  veroeffentlicht_am?: string | null
  datum_genauigkeit?: string | null
  text: string | null
  text_abgeschnitten?: boolean
  bilder?: BuschtelefonBild[] | null
  n_reaktionen?: number | null
}

export interface BuschtelefonFundFelder {
  id: string
  /** aktiv · nicht_erreichbar · entfernt */
  status: string
  /** facebook · instagram · tiktok */
  kanal: string
  quelle: string | null
  quelle_name: string | null
  quelle_art: string | null
  /** oeffentlich · geschlossen · unbekannt — entscheidet, was eine Meldung verlinken darf. */
  quelle_sichtbarkeit: string | null
  /** Die Adresse der Gruppe — was die Meldung einer geschlossenen Gruppe verlinkt. */
  quelle_url: string | null
  gemeinde: { id: string; name: string } | null
  /** Der Permalink des Beitrags. Steht immer am Tisch; in der Meldung nur bei einer oeffentlichen Gruppe. */
  link: string | null
  veroeffentlicht_am: string | null
  /** Der Kalendertag in Europe/Zurich, vom Code gerechnet. */
  veroeffentlicht_tag: string | null
  datum_genauigkeit: string | null
  autor_art: string | null
  autor_rolle: string | null
  autor_name: string | null
  autor_vorname: string | null
  autor_ref: string | null
  text: string | null
  text_abgeschnitten: boolean | null
  bilder: BuschtelefonBild[] | null
  n_bilder: number | null
  verlinkt: BuschtelefonVerlinkt[] | null
  geteilt: BuschtelefonGeteilt | null
  kommentare: BuschtelefonKommentar[] | null
  kommentare_stand: string | null
  kommentare_fehlend: number | null
  n_kommentare: number | null
  n_reaktionen: number | null
  n_geteilt: number | null
  /** Die Kennung des Originals, wenn dieser Fund eine Doublette ist. */
  doublette_von: string | null
  erstmals_freigegeben_am: string | null
  /** Wann die Redaktion das Material einer bestehenden Zeile zuletzt ersetzt hat. */
  aktualisiert_am: string | null
  /** Kommentare, die die letzte Ersetzung dazubrachte. */
  neue_kommentare: number | null
  hinweise: string[] | null
  /** Null heisst: die Sichtung hat nicht geurteilt — NICHT, dass sie nein sagte. */
  vorschlag: boolean | null
  /** Die Stufe 1–4 der Sichtung. */
  vorschlag_wert: number | null
  vorschlag_begruendung: string | null
  /** Die Vorbehalte des Schreibers — nur am Tisch, nie in den Warnungen der Meldung. */
  entwurf_bedenken: string | null
  entscheid: string
  ablehnungsgrund: string | null
  /** Gesetzt, sobald das Rohmaterial geleert wurde — die Zeile bleibt als Gedaechtnis. */
  material_geloescht_am: string | null
  date_created: string | null
}

/** Was die Chefredaktion von einem Fund liest — über `recherchehinweise.buschtelefon_fund`, nie aus einer Kopie. */
export type BuschtelefonHinweisFund = Pick<
  BuschtelefonFundFelder,
  | 'id'
  | 'status'
  | 'material_geloescht_am'
  | 'text'
  | 'bilder'
  | 'geteilt'
  | 'verlinkt'
  | 'kommentare'
  | 'kommentare_stand'
  | 'kommentare_fehlend'
  | 'link'
  | 'quelle_name'
  | 'quelle_sichtbarkeit'
  | 'veroeffentlicht_tag'
>

export interface BuschtelefonFundeErgebnis {
  buschtelefon_funde: BuschtelefonFundFelder[]
}

export const BUSCHTELEFON_FUNDE_QUERY = gql`
  query BuschtelefonFunde {
    buschtelefon_funde(
      filter: { entscheid: { _in: ["offen", "uebernommen"] } }
      sort: ["-erstmals_freigegeben_am"]
      limit: -1
    ) {
      id
      status
      kanal
      quelle
      quelle_name
      quelle_art
      quelle_sichtbarkeit
      quelle_url
      gemeinde {
        id
        name
      }
      link
      veroeffentlicht_am
      veroeffentlicht_tag
      datum_genauigkeit
      autor_art
      autor_rolle
      autor_name
      autor_vorname
      autor_ref
      text
      text_abgeschnitten
      bilder
      n_bilder
      verlinkt
      geteilt
      kommentare
      kommentare_stand
      kommentare_fehlend
      n_kommentare
      n_reaktionen
      n_geteilt
      doublette_von
      erstmals_freigegeben_am
      aktualisiert_am
      neue_kommentare
      hinweise
      vorschlag
      vorschlag_wert
      vorschlag_begruendung
      entwurf_bedenken
      entscheid
      ablehnungsgrund
      material_geloescht_am
      date_created
    }
  }
`

/** Eine Quelle des Buschtelefons, wie `/quellen` sie beschreibt (Vertrag 3.5) — eine Gruppe, eine Seite, ein Konto. */
export interface BuschtelefonQuelleFelder {
  id: string
  kennung: string
  kanal: string | null
  art: string | null
  name: string | null
  url: string | null
  sichtbarkeit: string | null
  zugang: string | null
  aktiv: boolean | null
  /** gelesen · teilweise · fehlgeschlagen · nicht_versucht — im Lauf der letzten Freigabe. */
  stand: string | null
  zuletzt_vollstaendig_gelesen_am: string | null
  n_beitraege_gesehen: number | null
  /** Was das Buschtelefon als inhaltslos nicht geliefert hat (Vertrag 1.1). */
  n_aussortiert: number | null
  /** Erstmals gesehene Beitraege, die aelter waren als das Aufnahmefenster. */
  n_zu_alt: number | null
  /** Was es hat, aber nicht uebergeben kann (kein Link, keine stabile Kennung). */
  n_ausgelassen: number | null
  fehler_seit: string | null
  letzter_fehler: string | null
  hinweise: string[] | null
}

export interface BuschtelefonQuellenErgebnis {
  buschtelefon_quellen: BuschtelefonQuelleFelder[]
}

export const BUSCHTELEFON_QUELLEN_QUERY = gql`
  query BuschtelefonQuellen {
    buschtelefon_quellen(sort: ["name"], limit: -1) {
      id
      kennung
      kanal
      art
      name
      url
      sichtbarkeit
      zugang
      aktiv
      stand
      zuletzt_vollstaendig_gelesen_am
      n_beitraege_gesehen
      n_aussortiert
      n_zu_alt
      n_ausgelassen
      fehler_seit
      letzter_fehler
      hinweise
    }
  }
`

/** Der Stand des Abrufs — ein Singleton: wann zuletzt geholt wurde und was dabei zu sagen war. */
export interface BuschtelefonStandFelder {
  /** Das `freigabe`-Objekt der letzten Antwort der Tuer (Vertrag 3.2). */
  freigabe: { tag?: string | null; freigegeben_am?: string | null } | null
  letzter_abruf: string | null
  letzter_fehler: string | null
  /** Zum Beispiel: «Heute noch keine Freigabe des Buschtelefons (letzte: …)». */
  letzter_hinweis: string | null
  ergebnis: Record<string, unknown> | null
}

export interface BuschtelefonStandErgebnis {
  buschtelefon_stand: BuschtelefonStandFelder | null
}

export const BUSCHTELEFON_STAND_QUERY = gql`
  query BuschtelefonStand {
    buschtelefon_stand {
      freigabe
      letzter_abruf
      letzter_fehler
      letzter_hinweis
      ergebnis
    }
  }
`
