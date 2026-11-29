import type { AnkuendigungFelder, MeldungFelder } from '@/graphql/redaktion'

// Presentation helpers. Pure, so they can be tested without a browser.

const STATUS_TEXT: Record<string, string> = {
  entwurf: 'Entwurf',
  in_pruefung: 'In Gegenprüfung',
  freigegeben: 'Freigegeben',
  publiziert: 'Publiziert',
  verworfen: 'Verworfen'
}

const STATUS_FARBE: Record<string, 'default' | 'warning' | 'info' | 'success' | 'error'> = {
  entwurf: 'default',
  in_pruefung: 'warning',
  freigegeben: 'info',
  publiziert: 'success',
  verworfen: 'error'
}

export function statusText(status: string): string {
  return STATUS_TEXT[status] ?? status
}

export function statusFarbe(status: string): 'default' | 'warning' | 'info' | 'success' | 'error' {
  return STATUS_FARBE[status] ?? 'default'
}

const LAUF_TEXT: Record<string, string> = {
  geplant: 'Eingeplant',
  briefing: 'Briefing läuft',
  schreibt: 'Meldungen werden geschrieben',
  bereit: 'Bereit zur Durchsicht',
  fehler: 'Fehler'
}

export function laufStatusText(status: string): string {
  return LAUF_TEXT[status] ?? status
}

/**
 * Whether anything is still being worked on — drives the polling.
 *
 * Structural on purpose: the workspace holds `AlleMeldungFelder`, the run view
 * `MeldungFelder`, and both answer the only question asked here.
 */
export function istBeschaeftigt(meldungen: readonly { verarbeitung: string }[]): boolean {
  return meldungen.some((m) => m.verarbeitung === 'geplant' || m.verarbeitung === 'laeuft')
}

/** How many articles are queued or being written right now. */
export function anzahlBeschaeftigt(meldungen: readonly { verarbeitung: string }[]): number {
  return meldungen.filter((m) => m.verarbeitung === 'geplant' || m.verarbeitung === 'laeuft').length
}

/** Spielraum der Delta-Abfrage: was in den letzten Minuten vor dem juengsten Stempel geschrieben wurde, kommt nochmals mit. */
const DELTA_SPIELRAUM_MS = 5 * 60_000

interface Gestempelt {
  id: string
  date_created: string | null
  date_updated?: string | null
}

/**
 * Ab wann die Delta-Abfrage fragen muss: der juengste Stempel im Bestand,
 * minus Spielraum. Vom SERVER gestempelt — die Uhr des Browsers spielt nicht
 * mit, eine falsch gehende kann also nichts ueberspringen. Der Spielraum deckt
 * eine Zeile, die frueher gestempelt, aber spaeter festgeschrieben wurde.
 *
 * Null heisst: kein Bestand, kein lesbarer Stempel — dann den Vollbestand holen.
 */
export function deltaAb(bestand: readonly Gestempelt[]): string | null {
  let juengster = Number.NEGATIVE_INFINITY
  for (const m of bestand) {
    for (const stempel of [m.date_updated, m.date_created]) {
      const zeit = typeof stempel === 'string' ? Date.parse(stempel) : Number.NaN
      if (!Number.isNaN(zeit) && zeit > juengster) juengster = zeit
    }
  }
  if (!Number.isFinite(juengster)) return null
  return new Date(juengster - DELTA_SPIELRAUM_MS).toISOString()
}

/**
 * Die Delta in den Bestand einfuegen: was es schon gibt, wird ersetzt, Neues
 * kommt dazu, sortiert wie die Abfrage selbst (neueste zuerst; ohne
 * Erstelldatum zuletzt). Eine geloeschte Zeile bleibt bis zum naechsten
 * Laden der Seite stehen — die Endpunkte loeschen keine Meldung, sie verwerfen.
 */
export function fuegeMeldungenEin<T extends Gestempelt>(bestand: readonly T[], delta: readonly T[]): T[] {
  if (delta.length === 0) return [...bestand]
  const neu = new Map(delta.map((m) => [m.id, m]))
  const ersetzt = bestand.map((m) => {
    const frisch = neu.get(m.id)
    if (frisch === undefined) return m
    neu.delete(m.id)
    return frisch
  })
  if (neu.size === 0) return ersetzt
  const zeit = (m: T) => (m.date_created === null ? Number.NEGATIVE_INFINITY : Date.parse(m.date_created))
  // Stabil: gleiche Stempel behalten ihre Reihenfolge.
  return [...neu.values(), ...ersetzt].sort((a, b) => {
    const abstand = zeit(b) - zeit(a)
    return Number.isNaN(abstand) ? 0 : abstand
  })
}

export interface Fortschritt {
  fertig: number
  gesamt: number
  prozent: number
}

export function fortschritt(meldungen: readonly MeldungFelder[]): Fortschritt {
  const gesamt = meldungen.length
  const fertig = meldungen.filter((m) => m.titel !== null && m.verarbeitung === 'idle').length

  return {
    fertig,
    gesamt,
    prozent: gesamt === 0 ? 0 : Math.round((fertig / gesamt) * 100)
  }
}

/**
 * Warnings worth putting in front of the editor.
 *
 * An article that is otherwise fine but carries a soft time reference is not
 * broken — it just wants a glance. Showing nothing at all when the list is
 * empty keeps the ones that do matter visible.
 */
export function warnungen(meldung: MeldungFelder): string[] {
  const gesammelt = [...(meldung.zeit_warnungen ?? [])]
  if (meldung.fehler !== null && meldung.fehler.trim() !== '') {
    gesammelt.push(meldung.fehler)
  }
  return gesammelt
}

/**
 * The seal on a published card: who signed, and how much is still open.
 *
 * Only on published articles. Before that nothing is signed, and a chip on
 * every draft would cost room without saying anything.
 *
 * `null` for `publiziert_durch` is not an error but an honest gap: the articles
 * that went out before the backend started stamping it carry no signature, and
 * naming one would be a guess. The full seal — every warning sorted by the
 * check that raised it — travels through the API (`/api/v1/artikel`); the desk
 * shows the short form and the warnings themselves in their own box above.
 */
export function pruefsiegelText(
  meldung: Pick<MeldungFelder, 'status' | 'publiziert_durch' | 'zeit_warnungen'>
): string | null {
  if (meldung.status !== 'publiziert') return null

  const unterschrift =
    meldung.publiziert_durch === 'redaktion'
      ? 'publiziert von der Redaktion'
      : meldung.publiziert_durch === 'zeitlauf'
        ? 'publiziert vom Zeitlauf'
        : meldung.publiziert_durch === 'automatik'
          ? 'automatisch publiziert'
          : 'publiziert, Unterschrift unbekannt'

  const offen = meldung.zeit_warnungen?.length ?? 0
  const warnung = offen === 0 ? 'keine Warnung' : offen === 1 ? '1 Warnung' : `${offen} Warnungen`

  return `${unterschrift}, ${warnung}`
}

export function formatiereDatum(wert: string | null): string {
  if (wert === null) return '—'
  const datum = new Date(wert)
  if (Number.isNaN(datum.getTime())) return '—'

  return datum.toLocaleDateString('de-CH', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  })
}

/**
 * One piece of a paragraph: plain prose, or the source link.
 *
 * Articles carry exactly one anchor — the source, put there by the backend and
 * forced onto the verified address (`redaktion/quelle.ts`). Rendering it needs
 * markup, and the safe way to get markup out of model-written text is NOT to
 * hand the string to `dangerouslySetInnerHTML`: it is to parse the one shape we
 * allow and let React escape everything else. Nothing here can inject markup,
 * because nothing here produces markup — only data the caller renders.
 */
export type TextStueck = { art: 'text'; inhalt: string } | { art: 'link'; inhalt: string; url: string }

// Deliberately narrow: a double-quoted http(s) href and no other attribute.
// Anything else stays prose and shows up as the literal characters it is.
const QUELLEN_ANKER = /<a\s+href="(https?:\/\/[^"\s]+)"\s*>([\s\S]*?)<\/a>/gi

/** Splits one paragraph into prose and at most a few links. */
export function textStuecke(absatz: string): TextStueck[] {
  const stuecke: TextStueck[] = []
  let zuletzt = 0

  for (const treffer of absatz.matchAll(QUELLEN_ANKER)) {
    const start = treffer.index ?? 0
    if (start > zuletzt) {
      stuecke.push({ art: 'text', inhalt: absatz.slice(zuletzt, start) })
    }
    stuecke.push({
      art: 'link',
      inhalt: (treffer[2] ?? '').replace(/<[^>]*>/g, ''),
      url: treffer[1] ?? ''
    })
    zuletzt = start + treffer[0].length
  }

  if (zuletzt < absatz.length) {
    stuecke.push({ art: 'text', inhalt: absatz.slice(zuletzt) })
  }
  return stuecke
}

/** Splits an article body into paragraphs for rendering. */
export function absaetze(text: string | null): string[] {
  if (text === null) return []
  return text
    .split(/\n{2,}/)
    .map((a) => a.trim())
    .filter((a) => a !== '')
}

/**
 * Filters the municipality list for the workspace, alphabetically.
 *
 * The district accordions this replaces hid more than they organised: a
 * municipality outside the five Basel-Landschaft districts — Riehen is the first
 * — arrived as its own collapsed one-item group and was easy to miss entirely.
 * A flat list with a search box has no such corner to hide in, and `nurAktive`
 * answers the question actually asked most often, which is "what is switched on
 * right now".
 *
 * Matching is case- and accent-insensitive so that typing "munchenstein" or
 * "zurzach" finds the place without the editor hunting for the umlaut, and the
 * BFS number is searchable because that is the identity the data carries.
 */
export function filterGemeinden<
  T extends { name: string; bezirk: string; bfs_nummer: number; aktiv: boolean }
>(gemeinden: readonly T[], suche: string, nurAktive: boolean): T[] {
  const begriff = normalisiere(suche.trim())

  return gemeinden
    .filter((g) => !nurAktive || g.aktiv)
    .filter(
      (g) =>
        begriff === '' ||
        normalisiere(g.name).includes(begriff) ||
        normalisiere(g.bezirk).includes(begriff) ||
        String(g.bfs_nummer).includes(begriff)
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'de-CH'))
}

function normalisiere(text: string): string {
  // NFD splits "ü" into "u" plus a combining mark; dropping every mark then
  // leaves the bare letter. `\p{M}` rather than a literal character range —
  // combining characters are invisible in a diff and break silently.
  return text.toLocaleLowerCase('de-CH').normalize('NFD').replace(/\p{M}/gu, '')
}

export interface SpielAbschnitte<T> {
  /** Played within the last days, with a result — the news of the tab. */
  aktuelle: T[]
  /** What is scheduled, plus what is freshly over but has no score yet. */
  anstehend: T[]
  /** Everything older — history, kept but out of the way. */
  archiv: T[]
}

/** How long a played match counts as news before it moves to the archive. */
export const AKTUELL_TAGE = 5

/**
 * The tab's three sections, in the order an editor actually works.
 *
 * At the top the fresh results (newest first, at most five days old) — that is
 * where the reports sit. Then everything still open, soonest first: the
 * scheduled fixtures, and BEFORE them the matches that are over but have no
 * score on the source yet, because a finished match without a published result
 * is exactly the one the editor is waiting for. Everything older drops into the
 * archive, newest first — a result older than five days is history, and so is a
 * fixture whose score never arrived.
 */
export function ordneSpiele<T extends { datum: string; tore_heim: number | null; tore_gast: number | null }>(
  spiele: readonly T[],
  jetzt: Date = new Date()
): SpielAbschnitte<T> {
  const grenze = jetzt.getTime()
  const archivGrenze = grenze - AKTUELL_TAGE * 24 * 60 * 60 * 1000

  const aktuelle: T[] = []
  const anstehend: T[] = []
  const archiv: T[] = []

  for (const spiel of spiele) {
    const zeit = new Date(spiel.datum).getTime()
    if (Number.isNaN(zeit)) continue

    const hatResultat = spiel.tore_heim !== null && spiel.tore_gast !== null
    if (zeit > grenze) anstehend.push(spiel)
    else if (zeit < archivGrenze) archiv.push(spiel)
    else if (hatResultat) aktuelle.push(spiel)
    else anstehend.push(spiel)
  }

  aktuelle.sort((a, b) => new Date(b.datum).getTime() - new Date(a.datum).getTime())
  anstehend.sort((a, b) => new Date(a.datum).getTime() - new Date(b.datum).getTime())
  archiv.sort((a, b) => new Date(b.datum).getTime() - new Date(a.datum).getTime())
  return { aktuelle, anstehend, archiv }
}

/**
 * Date and kick-off time, Swiss style: `21.08.2026, 20:00`.
 *
 * A fixture without its time is half an announcement — the reader needs to know
 * whether it is an afternoon or an evening match. Rendered in the viewer's
 * timezone from the stored instant, so it stays right across the October
 * changeover.
 */
export function formatiereZeitpunkt(wert: string | null): string {
  if (wert === null) return '—'
  const datum = new Date(wert)
  if (Number.isNaN(datum.getTime())) return '—'
  return datum.toLocaleString('de-CH', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

/** `3:1`, or an em dash while the source has not published a full result. */
export function resultat(toreHeim: number | null, toreGast: number | null): string {
  if (toreHeim === null || toreGast === null) return '–'
  return `${toreHeim}:${toreGast}`
}

/**
 * Buckets clubs by municipality id.
 *
 * "Aushängeschild" first, then alphabetically: the newsroom's own split, and it
 * is also the reading order — a Nationalliga result carries regional weight, a
 * village derby carries local weight, and the flagship is what a reader
 * recognises the place by.
 */
export function vereineNachGemeinde<
  T extends { name: string; bedeutung: string; gemeinde: { id: string } | null }
>(vereine: readonly T[]): Map<string, T[]> {
  const nach = new Map<string, T[]>()

  for (const verein of vereine) {
    if (verein.gemeinde === null) continue
    const bisher = nach.get(verein.gemeinde.id)
    if (bisher === undefined) nach.set(verein.gemeinde.id, [verein])
    else bisher.push(verein)
  }

  for (const liste of nach.values()) {
    liste.sort((a, b) => {
      if (a.bedeutung !== b.bedeutung) return a.bedeutung === 'aushaengeschild' ? -1 : 1
      return a.name.localeCompare(b.name, 'de-CH')
    })
  }

  return nach
}

export interface AgendaQuartal<T = AnkuendigungFelder> {
  /** The heading as the office writes it, e.g. "3. Quartal: Juli–September". */
  quartal: string
  eintraege: T[]
}

/**
 * The agenda as the office publishes it: by quarter, chronological inside.
 *
 * Published entries carry a date and sort by it. Planned ones carry only their
 * quarter, so they keep the order they arrived in — which for an import of the
 * whole page is the order the page lists them in. There is no date to sort them
 * by, and inventing one would put a claim on screen the source never made.
 */
export function nachQuartal<T extends { quartal: string | null; datum: string | null }>(
  eintraege: readonly T[]
): AgendaQuartal<T>[] {
  const gruppen = new Map<string, T[]>()

  for (const e of eintraege) {
    const schluessel = e.quartal ?? OHNE_QUARTAL
    const bisher = gruppen.get(schluessel)
    if (bisher === undefined) gruppen.set(schluessel, [e])
    else bisher.push(e)
  }

  return [...gruppen.entries()]
    .map(([quartal, liste]) => ({ quartal, eintraege: sortiereQuartal(liste) }))
    .sort((a, b) => quartalNummer(a.quartal) - quartalNummer(b.quartal))
}

const OHNE_QUARTAL = 'Ohne Quartalsangabe'

/** Reads the leading digit of "3. Quartal: …". Anything else sorts last. */
function quartalNummer(quartal: string): number {
  const treffer = /^(\d)\./.exec(quartal)
  return treffer === null ? 99 : Number(treffer[1])
}

// Array.prototype.sort is stable in every engine we ship to, which is what
// keeps the planned entries in the order they came in.
function sortiereQuartal<T extends { datum: string | null }>(liste: readonly T[]): T[] {
  return [...liste].sort((a, b) => {
    if (a.datum === null && b.datum === null) return 0
    if (a.datum === null) return 1
    if (b.datum === null) return -1
    return a.datum.localeCompare(b.datum)
  })
}

// --- die Zeitleiste ----------------------------------------------------------
//
// „Was hat uns wann gesagt, dass es etwas Neues gibt?" — drei Quellen
// beantworten das, und keine allein reicht:
//
//   Agenda      was das Amt ankuendigt. Deckt 9 von 188 Datensaetzen ab.
//   Portal      Zweige von statistik.bl.ch, die wir taeglich pruefen.
//   data.bl.ch  Katalogaenderungen — die uebrigen 43 relevanten gemeindescharfen
//               Datensaetze tauchen in der Agenda nie auf, ihre Meldungen lagen
//               bisher unter „Laeufe" ohne dass irgendwo stand, woher sie kamen.

/**
 * Katalogtexte als lesbaren Satz — data.bl.ch liefert Beschreibungen als HTML.
 *
 * "Radondaten Gebäude BL — 186 Zeilen · <p>" stand so im Reiter: die Zeitleiste
 * schneidet nach 220 Zeichen ab, und was uebrig blieb, war das rohe Tag. Tags
 * fallen weg, benannte Entitaeten werden aufgeloest, Leerraum kollabiert.
 */
export function reinerText(html: string | null): string | null {
  if (html === null) return null
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text === '' ? null : text
}

/**
 * Die Adresse der Daten auf dem Portal — dieselbe Regel wie `redaktion/quelle.ts`
 * im Backend, das den Quellenlink der Artikel besitzt. Hier nur der Datenteil:
 * die Zeitleiste verlinkt den Datensatz, nicht den Amtsartikel.
 */
export function datensatzLink(
  quelleTyp: string | null | undefined,
  externeId: string | null | undefined,
  portalUrl?: string | null
): string | null {
  const id = (externeId ?? '').trim()
  if (id === '') return null

  // Ohne mitgereichtes Portal bleibt Baselland die Vorgabe — dieselbe Regel
  // wie im Bundle, damit eine leere Konfiguration keinen Link kostet.
  const portal = (portalUrl ?? '').trim().replace(/\/+$/, '')

  if (quelleTyp === 'ods')
    return `${portal === '' ? 'https://data.bl.ch' : portal}/explore/dataset/${encodeURIComponent(id)}/`
  if (quelleTyp === 'statbl')
    return `${portal === '' ? 'https://statistik.bl.ch/web_portal' : portal}/${encodeURIComponent(id)}`
  return null
}

export type ZeitleistenHerkunft =
  | 'agenda'
  | 'portal'
  | 'datensatz'
  | 'suedanflug'
  | 'abstimmung'
  | 'abstimmungstermin'

const MONATSNAMEN = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember'
] as const

/** "Juli 2026". */
export function monatsname(jahr: number, monat: number): string {
  return `${MONATSNAMEN[monat - 1] ?? monat} ${jahr}`
}

/**
 * Der letzte Tag des Monats als ISO-Datum.
 *
 * Nur als Notnagel: ein Monatsblatt ohne eigenen Stand soll am Ende seines
 * Monats stehen und nicht datumslos unter die Ankuendigungen rutschen, wo es
 * niemand sucht.
 */
export function monatsende(jahr: number, monat: number): string {
  const tag = new Date(Date.UTC(jahr, monat, 0)).getUTCDate()
  return `${jahr}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`
}

/** "Suedanflug-Quote Juli 2026: 43,7 Prozent" — der Titel der Zeile. */
export function suedanflugTitel(quote: { jahr: number; monat: number; quote: number | null }): string {
  const zahl = quote.quote === null ? 'ohne Quote' : `${String(quote.quote).replace('.', ',')} Prozent`
  return `Südanflug-Quote ${monatsname(quote.jahr, quote.monat)}: ${zahl}`
}

/**
 * Die Meldungen je Monatsblatt.
 *
 * Ein Blatt traegt eine Meldung je betroffener Gemeinde, also mehrere — anders
 * als beim Wochenblatt-Kandidaten, wo es genau eine ist.
 */
export function meldungenNachSuedanflug<T extends { suedanflugquote: { id: string } | null }>(
  meldungen: readonly T[]
): Map<string, T[]> {
  const nach = new Map<string, T[]>()
  for (const meldung of meldungen) {
    if (meldung.suedanflugquote === null) continue
    const bisher = nach.get(meldung.suedanflugquote.id)
    if (bisher === undefined) nach.set(meldung.suedanflugquote.id, [meldung])
    else bisher.push(meldung)
  }
  return nach
}

/** Eine Gemeinde auf einer Abstimmungszeile — und ob über sie geschrieben werden darf. */
export interface AbstimmungsGemeinde {
  bfs: string
  name: string
  /** Jede Zeile dieser Gemeinde an diesem Tag ist ausgezählt. Das Tor vor jedem Artikel. */
  ausgezaehlt: boolean
}

/** "Abstimmung vom 27.09.2026: «Fairer Kompromiss …»" — der Titel der Zeile. */
export function abstimmungsTitel(vorlage: { datum: string; titel: string | null }): string {
  const titel = (vorlage.titel ?? '').trim()
  return `Abstimmung vom ${formatiereDatum(vorlage.datum)}${titel === '' ? '' : `: ${titel}`}`
}

/** "40 von 86 Gemeinden ausgezählt" — was auf der Zeile steht, bevor etwas entsteht. */
export function abstimmungsStand(vorlage: {
  gemeinden_ausgezaehlt: number | null
  gemeinden_total: number | null
  ausgezaehlt: boolean
}): string {
  const fertig = vorlage.gemeinden_ausgezaehlt ?? 0
  const alle = vorlage.gemeinden_total ?? 0
  if (vorlage.ausgezaehlt) return `Alle ${alle} Gemeinden ausgezählt.`
  return `${fertig} von ${alle} Gemeinden ausgezählt — über eine Gemeinde, die noch zählt, wird nichts geschrieben.`
}

type Abstimmungsvorlage = NonNullable<ZeitleistenQuellen['abstimmungen']>[number]

export interface Abstimmungstag {
  datum: string
  /** Nach `vote_id` — die erste trägt die Meldungen des Tages (wie im Backend). */
  vorlagen: Abstimmungsvorlage[]
  gemeinden: AbstimmungsGemeinde[]
  gemeindenAusgezaehlt: number
  gemeindenTotal: number
  ausgezaehlt: boolean
}

/**
 * Die Vorlagen je Abstimmungssonntag — seit dem 27. September 2026 schreibt
 * die Redaktion EINE zusammenfassende Meldung je Gemeinde und Tag. Eine
 * Gemeinde ist ausgezählt, wenn sie es in JEDER Vorlage des Tages ist, in der
 * sie steht; das ist dieselbe Regel wie `gemeindeStand` im Backend.
 */
export function abstimmungstage(vorlagen: readonly Abstimmungsvorlage[]): Abstimmungstag[] {
  const nachTag = new Map<string, Abstimmungsvorlage[]>()
  for (const v of vorlagen) {
    const bisher = nachTag.get(v.datum)
    if (bisher === undefined) nachTag.set(v.datum, [v])
    else bisher.push(v)
  }
  return [...nachTag.entries()].map(([datum, liste]) => {
    const sortiert = [...liste].sort((a, b) => a.vote_id.localeCompare(b.vote_id))
    const gemeinden = new Map<string, AbstimmungsGemeinde>()
    for (const v of sortiert) {
      for (const g of v.gemeindezahlen ?? []) {
        const bisher = gemeinden.get(g.bfs)
        gemeinden.set(g.bfs, {
          bfs: g.bfs,
          name: g.gemeinde,
          ausgezaehlt: (bisher?.ausgezaehlt ?? true) && g.ausgezaehlt
        })
      }
    }
    return {
      datum,
      vorlagen: sortiert,
      gemeinden: [...gemeinden.values()],
      // Der Tag ist so weit wie seine langsamste Vorlage.
      gemeindenAusgezaehlt: Math.min(...sortiert.map((v) => v.gemeinden_ausgezaehlt ?? 0)),
      gemeindenTotal: Math.max(...sortiert.map((v) => v.gemeinden_total ?? 0)),
      ausgezaehlt: sortiert.every((v) => v.ausgezaehlt)
    }
  })
}

/** "Abstimmungssonntag vom 27.09.2026 · 5 Vorlagen" — der Titel der Tageszeile. */
export function abstimmungstagTitel(tag: Pick<Abstimmungstag, 'datum' | 'vorlagen'>): string {
  const n = tag.vorlagen.length
  return `Abstimmungssonntag vom ${formatiereDatum(tag.datum)} · ${n} ${n === 1 ? 'Vorlage' : 'Vorlagen'}`
}

/** Die Seite der Bundeskanzlei mit der ganzen Tabelle. */
export const ABSTIMMUNGSTERMINE_SEITE = 'https://www.bk.admin.ch/de/blanko-abstimmungstermine'

/** Wie weit die Zeitleiste voraus zeigt: ein Jahr, also die vier Termine, mit denen die Redaktion plant. */
export const ABSTIMMUNGSTERMINE_VORAUS_TAGE = 7

/** Titel und Hinweis eines kommenden Abstimmungstags — was die Liste des Bundes sagt, und was nicht. */
export function abstimmungsterminText(t: { datum: string; art: string; vorlagen: number | null }): {
  titel: string
  hinweis: string
} {
  const tag = formatiereDatum(t.datum)
  const kantonal = 'Kantonale Vorlagen nennt diese Liste nicht.'
  if (t.art === 'nationalratswahlen')
    return { titel: `Nationalratswahlen vom ${tag}`, hinweis: 'Wahltag des Bundes, kein Abstimmungstermin.' }
  if (t.art === 'blanko')
    return {
      titel: `Abstimmungssonntag vom ${tag} · Blanko-Termin`,
      hinweis: `Reserviert. Ob abgestimmt wird, legt der Bundesrat spätestens vier Monate vorher fest. ${kantonal}`
    }
  const n = t.vorlagen
  return {
    titel: `Abstimmungssonntag vom ${tag}${n === null ? '' : ` · ${n} eidgenössische ${n === 1 ? 'Vorlage' : 'Vorlagen'}`}`,
    hinweis: `Der Bundesrat hat die eidgenössischen Vorlagen festgelegt. ${kantonal}`
  }
}

/**
 * Die Meldungen je Vorlage.
 *
 * Eine Vorlage trägt eine Meldung je bespielter Gemeinde, also mehrere — wie
 * das Monatsblatt des EuroAirport und anders als der Wochenblatt-Kandidat.
 */
export function meldungenNachAbstimmung<T extends { abstimmung: { id: string } | null }>(
  meldungen: readonly T[]
): Map<string, T[]> {
  const nach = new Map<string, T[]>()
  for (const meldung of meldungen) {
    if (meldung.abstimmung === null) continue
    const bisher = nach.get(meldung.abstimmung.id)
    if (bisher === undefined) nach.set(meldung.abstimmung.id, [meldung])
    else bisher.push(meldung)
  }
  return nach
}

export interface ZeitleistenEintrag {
  id: string
  herkunft: ZeitleistenHerkunft
  /** ISO-Datum, oder null fuer einen angekuendigten Eintrag ohne Termin. */
  datum: string | null
  titel: string
  /** Was daraus folgt — der geprüfte Grund, wenn nichts folgt. */
  hinweis: string | null
  /** Der Datensatz dahinter, sofern es einen gibt. */
  datensatzId: string | null
  /** Bereits ein Lauf dazu? Dann fuehrt die Zeile dorthin. */
  laufId: string | null
  /**
   * Der Tag, an dem die Redaktion diesen Eintrag abgelegt hat («Vergiss es»
   * fuer alles ohne Datensatz: ein Suedanflug-Monat, ein Portal-Zweig, ein
   * Agenda-Eintrag). Gilt nur bis zum Datum des Eintrags — siehe `istAbgelegt`.
   */
  abgelegtAm?: string | null
  /** Nur bei Portalzeilen: der Pfad des Zweigs. */
  pfad: string | null
  /** Wo die Daten liegen — sichtbar, bevor irgendeine Meldung existiert. */
  link: string | null
  /** Nur bei undatierten Agenda-Eintraegen: ihr Quartal. */
  quartal: string | null
  /** Was der Katalog sagt: Beschreibung, Rhythmus, Zeilenzahl. */
  beschreibung: string | null
  rhythmus: string | null
  zeilen: number | null
  /** Nur bei Suedanflug-Zeilen: das Monatsblatt dahinter. */
  quoteId: string | null
  /**
   * Nur bei Suedanflug-Zeilen: hat dieser Monat eine Schwelle gerissen?
   *
   * Ein Vorschlag, keine Meldung — die Zeile wird hervorgehoben, geschrieben
   * wird erst auf Knopfdruck einer Redaktorin.
   */
  vorschlag: boolean
  /** Nur bei Suedanflug-Zeilen: was das Blatt an sich selbst bemaengelt. */
  befunde: string[]
  /** Nur bei Abstimmungszeilen: die Vorlage dahinter. */
  abstimmungId: string | null
  /** Nur bei Abstimmungszeilen: die bespielten Gemeinden mit ihrem Auszählstand. */
  abstimmungsgemeinden: AbstimmungsGemeinde[]
  /**
   * Nur bei Abstimmungszeilen: jede Vorlage des Tages. Die Meldung einer
   * Gemeinde hängt an der ersten (`abstimmungId`), eine ältere je Vorlage an
   * ihrer eigenen — gesucht wird über alle.
   */
  abstimmungIds: string[]
}

/**
 * Abgelegt ist ein Eintrag nur fuer den Stand, den die Redaktion gesehen hat:
 * rueckt sein Datum danach vor — ein revidierter Monat, eine neue Aenderung im
 * Zweig, neue Zahlen zum Agenda-Thema —, steht er wieder da. So ist «Vergiss
 * es» hier nie dauerhaft; dauerhaft ist nur das Aussortieren eines Datensatzes.
 */
export function istAbgelegt(eintrag: Pick<ZeitleistenEintrag, 'datum' | 'abgelegtAm'>): boolean {
  const abgelegt = eintrag.abgelegtAm ?? null
  if (abgelegt === null) return false
  return eintrag.datum === null || eintrag.datum.slice(0, 10) <= abgelegt.slice(0, 10)
}

export interface ZeitleistenQuellen {
  ankuendigungen: readonly {
    id: string
    titel: string
    datum: string | null
    abgelegt_am?: string | null
    quartal: string | null
    link?: string | null
    zuordnung_hinweis: string | null
    datensatz: {
      id: string
      hat_gemeinde: boolean
      externe_id?: string | null
      quelle?: { typ: string; basis_url?: string | null } | null
    } | null
  }[]
  bereiche: readonly {
    id: string
    pfad: string
    titel: string
    stand: string | null
    abgelegt_am?: string | null
    beobachten: boolean
  }[]
  datensaetze: readonly {
    id: string
    externe_id?: string | null
    quelle?: { typ: string; basis_url?: string | null } | null
    titel: string
    status: string
    hat_gemeinde: boolean
    portal_modified: string | null
    /** When the numbers moved. Preferred over `portal_modified`. */
    daten_stand?: string | null
    rhythmus?: string | null
    zeilen?: number | null
    beschreibung?: string | null
    bewertung: string | null
    /** Das Agenda-Thema, zu dem dieser Datensatz gehoert — sofern eines da ist. */
    ankuendigung?: { id: string } | null
  }[]
  laeufe: readonly { id: string; datensatz: { id: string } | null }[]
  /**
   * Die Monatsblaetter des EuroAirport — der vierte Zufluss dieser Liste.
   *
   * Optional, weil die Quelle inaktiv sein kann: dann kommt hier nichts an,
   * und die Liste sieht aus wie zuvor.
   */
  suedanflug?: readonly {
    id: string
    jahr: number
    monat: number
    quote: number | null
    anfluege: number | null
    suedlandungen: number | null
    aktualisiert_am: string | null
    provisorisch: boolean
    vorschlag: boolean
    vorschlag_begruendung: string | null
    befunde?: string[] | null
    quelle_url: string | null
    abgelegt_am?: string | null
  }[]
  /**
   * Die Abstimmungsresultate — der fünfte Zufluss dieser Liste.
   *
   * Optional wie die Südanflug-Quote: an einem Tag ohne Abstimmung kommt hier
   * nichts an, und die Liste sieht aus wie zuvor.
   */
  abstimmungen?: readonly {
    id: string
    vote_id: string
    datum: string
    titel: string | null
    ebene: string | null
    gemeindezahlen?: { bfs: string; gemeinde: string; ausgezaehlt: boolean }[] | null
    gemeinden_total: number | null
    gemeinden_ausgezaehlt: number | null
    ausgezaehlt: boolean
    stichfrage_gilt: boolean
    stichfrage_grund: string | null
    quelle_url: string | null
  }[]
  /**
   * Die kommenden Abstimmungstage des Bundes — damit sie dastehen, bevor sie
   * kommen, wie die Ankündigungen der Agenda. Optional wie die Abstimmungen.
   */
  abstimmungstermine?: readonly {
    id: string
    datum: string
    art: string
    vorlagen: number | null
  }[]
  /** Der heutige Tag (JJJJ-MM-TT) — für Tests setzbar. */
  heute?: string
}

export interface ZeitleistenErgebnis {
  /** Nach Datum, neueste zuerst. */
  datiert: ZeitleistenEintrag[]
  /** Angekuendigt, aber noch ohne Termin — nach Quartal gruppiert. */
  ohneDatum: ZeitleistenEintrag[]
  /** Wie viele datierte Zeilen der Deckel abgeschnitten hat. */
  weitere: number
}

/**
 * Mischt die drei Quellen zu einer Liste.
 *
 * Ein Datensatz, der zu einem Agenda-Thema gehoert, erscheint nur dort — sonst
 * stuende dieselbe Statistik mehrfach untereinander, einmal mit dem Titel des
 * Amts und ein- bis dreimal mit denen des Portals. Die Agenda hat Vorrang, weil
 * sie das Thema benennt, das die Redaktion meint.
 *
 * Und sie rueckt mit ihren Daten nach oben: ein Eintrag traegt das Datum seiner
 * Ankuendigung, solange nichts da ist, und das des juengsten zugehoerigen
 * Datensatzes, sobald die Zahlen eintreffen. Sonst stuende die Ankuendigung vom
 * 7. Juli weit unten, waehrend die Zahlen vom 13. August oben stehen — dieselbe
 * Sache, zweimal, in falscher Reihenfolge.
 */
export function zeitleiste(quellen: ZeitleistenQuellen, hoechstens = 40): ZeitleistenErgebnis {
  const laufZu = new Map<string, string>()
  for (const lauf of quellen.laeufe) {
    if (lauf.datensatz !== null && !laufZu.has(lauf.datensatz.id)) {
      laufZu.set(lauf.datensatz.id, lauf.id)
    }
  }

  // Beide Richtungen: der primaere Datensatz haengt an der Ankuendigung, die
  // weiteren zeigen selbst auf sie.
  const ausAgenda = new Set<string>()
  for (const a of quellen.ankuendigungen) {
    if (a.datensatz !== null) ausAgenda.add(a.datensatz.id)
  }
  const themenStand = new Map<string, string>()
  for (const d of quellen.datensaetze) {
    const thema = d.ankuendigung?.id
    if (thema === undefined) continue
    ausAgenda.add(d.id)
    const stand = d.daten_stand ?? d.portal_modified
    if (stand === null || stand === undefined) continue
    const bisher = themenStand.get(thema)
    if (bisher === undefined || stand > bisher) themenStand.set(thema, stand)
  }

  const eintraege: ZeitleistenEintrag[] = []

  for (const a of quellen.ankuendigungen) {
    const zahlenStand = themenStand.get(a.id) ?? null
    const datum =
      a.datum === null ? zahlenStand : zahlenStand !== null && zahlenStand > a.datum ? zahlenStand : a.datum

    eintraege.push({
      id: `agenda-${a.id}`,
      herkunft: 'agenda',
      datum,
      abgelegtAm: a.abgelegt_am ?? null,
      titel: a.titel,
      hinweis: a.zuordnung_hinweis,
      datensatzId: a.datensatz?.id ?? null,
      laufId: a.datensatz === null ? null : (laufZu.get(a.datensatz.id) ?? null),
      pfad: null,
      // Der Artikel des Amts, wenn die Agenda einen nennt, sonst die Daten —
      // dieselbe Rangfolge wie der Quellenlink der Artikel.
      link:
        a.link ??
        datensatzLink(a.datensatz?.quelle?.typ, a.datensatz?.externe_id, a.datensatz?.quelle?.basis_url) ??
        null,
      quartal: a.quartal,
      beschreibung: null,
      rhythmus: null,
      zeilen: null,
      quoteId: null,
      vorschlag: false,
      befunde: [],
      abstimmungId: null,
      abstimmungsgemeinden: [],
      abstimmungIds: []
    })
  }

  for (const b of quellen.bereiche) {
    if (!b.beobachten) continue

    eintraege.push({
      id: `portal-${b.id}`,
      herkunft: 'portal',
      datum: b.stand,
      abgelegtAm: b.abgelegt_am ?? null,
      // Der Name zuerst, der Pfad als Beleg dahinter — „5_1 — Preise …" las
      // sich wie eine Nummer mit Anhang.
      titel: b.titel === '' ? `Zweig ${b.pfad}` : `${b.titel} (${b.pfad})`,
      hinweis: null,
      datensatzId: null,
      laufId: null,
      pfad: b.pfad,
      link: `https://statistik.bl.ch/web_portal/${b.pfad}`,
      quartal: null,
      beschreibung: null,
      rhythmus: null,
      zeilen: null,
      quoteId: null,
      vorschlag: false,
      befunde: [],
      abstimmungId: null,
      abstimmungsgemeinden: [],
      abstimmungIds: []
    })
  }

  for (const d of quellen.datensaetze) {
    if (ausAgenda.has(d.id)) continue
    if (!d.hat_gemeinde) continue

    eintraege.push({
      id: `datensatz-${d.id}`,
      herkunft: 'datensatz',
      // `daten_stand` zuerst: `portal_modified` springt auch, wenn nur die
      // Beschreibung korrigiert wurde, und davon war die Liste voll.
      datum: d.daten_stand ?? d.portal_modified,
      titel: d.titel,
      hinweis: d.bewertung,
      datensatzId: d.id,
      laufId: laufZu.get(d.id) ?? null,
      pfad: null,
      link: datensatzLink(d.quelle?.typ, d.externe_id, d.quelle?.basis_url),
      quartal: null,
      beschreibung: reinerText(d.beschreibung ?? null),
      rhythmus: d.rhythmus ?? null,
      zeilen: d.zeilen ?? null,
      quoteId: null,
      vorschlag: false,
      befunde: [],
      abstimmungId: null,
      abstimmungsgemeinden: [],
      abstimmungIds: []
    })
  }

  // Die Suedanflug-Quote, der vierte Zufluss.
  //
  // Sie steht in derselben Liste wie alles andere und bekommt keinen zehnten
  // Reiter: es ist eine Statistik unter anderen, nur von einem anderen Amt.
  // Datiert wird sie nach dem Stand, den das Blatt selbst nennt — das ist der
  // Tag, an dem sie eine Nachricht wurde. Fehlt er, steht sie am Monatsende.
  for (const q of quellen.suedanflug ?? []) {
    eintraege.push({
      id: `suedanflug-${q.id}`,
      herkunft: 'suedanflug',
      datum: q.aktualisiert_am ?? monatsende(q.jahr, q.monat),
      abgelegtAm: q.abgelegt_am ?? null,
      titel: suedanflugTitel(q),
      hinweis: q.vorschlag_begruendung,
      datensatzId: null,
      laufId: null,
      pfad: null,
      link: q.quelle_url,
      quartal: null,
      beschreibung: null,
      rhythmus: null,
      zeilen: null,
      quoteId: q.id,
      vorschlag: q.vorschlag,
      befunde: q.befunde ?? [],
      abstimmungId: null,
      abstimmungsgemeinden: [],
      abstimmungIds: []
    })
  }

  // Die Abstimmungsresultate, der fünfte Zufluss.
  //
  // Datiert auf den Abstimmungssonntag selbst — der Tag, an dem sie eine
  // Nachricht sind. Der Hinweis auf der Zeile sagt, wie weit ausgezählt ist:
  // ein Lauf, der nichts schreibt, weil noch gezählt wird, ist kein Fehler.
  // Die kommenden Abstimmungstage des Bundes, ein Jahr voraus. Ein Tag, für
  // den schon Resultate da sind, steht dort als Abstimmungszeile und nicht
  // ein zweites Mal als Termin.
  const heute = quellen.heute ?? new Date().toISOString().slice(0, 10)
  const bis = new Date(Date.parse(heute) + ABSTIMMUNGSTERMINE_VORAUS_TAGE * 86_400_000)
    .toISOString()
    .slice(0, 10)
  const mitResultaten = new Set((quellen.abstimmungen ?? []).map((a) => a.datum))
  for (const t of quellen.abstimmungstermine ?? []) {
    if (t.datum < heute || t.datum > bis || mitResultaten.has(t.datum)) continue
    const text = abstimmungsterminText(t)
    eintraege.push({
      id: `abstimmungstermin-${t.datum}`,
      herkunft: 'abstimmungstermin',
      datum: t.datum,
      titel: text.titel,
      hinweis: text.hinweis,
      datensatzId: null,
      laufId: null,
      pfad: null,
      link: ABSTIMMUNGSTERMINE_SEITE,
      quartal: null,
      beschreibung: null,
      rhythmus: null,
      zeilen: null,
      quoteId: null,
      vorschlag: false,
      befunde: [],
      abstimmungId: null,
      abstimmungsgemeinden: [],
      abstimmungIds: []
    })
  }

  for (const tag of abstimmungstage(quellen.abstimmungen ?? [])) {
    const erste = tag.vorlagen[0]
    if (erste === undefined) continue
    eintraege.push({
      id: `abstimmung-${tag.datum}`,
      herkunft: 'abstimmung',
      datum: tag.datum,
      titel: abstimmungstagTitel(tag),
      hinweis: abstimmungsStand({
        gemeinden_ausgezaehlt: tag.gemeindenAusgezaehlt,
        gemeinden_total: tag.gemeindenTotal,
        ausgezaehlt: tag.ausgezaehlt
      }),
      datensatzId: null,
      laufId: null,
      pfad: null,
      // Die Seite des ganzen Tages beim Kanton, nicht die der ersten Vorlage.
      link: erste.quelle_url === null ? null : erste.quelle_url.replace(/\/issues\/[^/]+\/?$/, ''),
      quartal: null,
      beschreibung: tag.vorlagen
        .map((v) => (v.titel ?? '').trim())
        .filter((t) => t !== '')
        .join(' · '),
      rhythmus: null,
      zeilen: null,
      quoteId: null,
      vorschlag: false,
      befunde: [],
      abstimmungId: erste.id,
      abstimmungsgemeinden: tag.gemeinden,
      abstimmungIds: tag.vorlagen.map((v) => v.id)
    })
  }

  const datiert = eintraege
    .filter((e) => e.datum !== null)
    .sort((a, b) => (b.datum ?? '').localeCompare(a.datum ?? ''))

  // Undatiert sind nur Agenda-Eintraege: angekuendigt, aber noch ohne Termin.
  // Sobald das Amt ein Datum nennt, wandern sie von selbst nach oben.
  const ohneDatum = eintraege.filter((e) => e.datum === null && e.herkunft === 'agenda')

  return {
    datiert: datiert.slice(0, Math.max(hoechstens, 0)),
    ohneDatum,
    weitere: Math.max(datiert.length - Math.max(hoechstens, 0), 0)
  }
}

// ---------------------------------------------------------------------------
// Meldungen, zweimal anders sortiert.
//
// Dieselbe Menge traegt jetzt zwei Ansichten: die Zeitleiste zeigt sie unter
// ihrem Datensatz-Lauf, der Gemeinde-Blog mischt Statistik und Sport
// chronologisch. Beides sind reine Funktionen, damit die Reihenfolge pruefbar
// ist, ohne eine Komponente zu rendern.

/** Buendelt Meldungen nach ihrem Lauf. Sportberichte haben keinen und fallen raus. */
export function meldungenNachLauf<T extends { lauf: { id: string } | null }>(
  meldungen: readonly T[]
): Map<string, T[]> {
  const nach = new Map<string, T[]>()
  for (const meldung of meldungen) {
    if (meldung.lauf === null) continue
    const bisher = nach.get(meldung.lauf.id)
    if (bisher === undefined) nach.set(meldung.lauf.id, [meldung])
    else bisher.push(meldung)
  }
  return nach
}

/**
 * Der URL-Name einer Gemeinde: `?gemeinde=muenchenstein`.
 *
 * Ein Slug statt der UUID, weil die Adresse von Hand tippbar und zwischen
 * Installationen stabil sein soll — die UUID ist beides nicht. Umlaute werden
 * ausgeschrieben (ue statt u), wie es Schweizer Ortsnamen in URLs halten.
 */
export function gemeindeSlug(name: string): string {
  return name
    .toLocaleLowerCase('de-CH')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/** What the extension reports about a hand-started scrape run. */
export interface QuellenLaufStatus {
  laeuft: boolean
  gestartet_um: string | null
  beendet_um: string | null
  quellen: Record<string, unknown> | null
  sport: Record<string, unknown> | null
  fehler: string | null
}

function anzahl(wert: unknown): number {
  return typeof wert === 'number' && Number.isFinite(wert) ? wert : 0
}

/**
 * One sentence about the run, from whatever the counters say.
 *
 * Null while nothing ever ran — the button explains itself, a status line
 * about nothing would only add noise.
 */
export function quellenLaufText(status: QuellenLaufStatus): string | null {
  if (status.laeuft) {
    return 'Der Lauf ist unterwegs — das dauert einige Minuten, die Ansicht aktualisiert sich von selbst.'
  }
  if (status.beendet_um === null) return null

  const teile: string[] = []
  if (status.quellen !== null) {
    const q = status.quellen
    teile.push(
      `Datenquellen: ${anzahl(q.neu)} neu, ${anzahl(q.geaendert)} geändert, ${anzahl(q.bewertet)} bewertet`
    )
    const fehler = Array.isArray(q.fehler) ? q.fehler.length : 0
    if (fehler > 0) teile.push(`${fehler} Quelle(n) mit Fehler`)
  }
  if (status.sport !== null) {
    const s = status.sport
    teile.push(`Sport: ${anzahl(s.neu)} neu, ${anzahl(s.aktualisiert)} aktualisiert`)
  }

  if (teile.length === 0) return 'Der letzte Lauf hat nichts zurückgemeldet.'

  const uhrzeit = new Date(status.beendet_um).toLocaleTimeString('de-CH', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Zurich'
  })
  return `Letzter Lauf um ${uhrzeit} Uhr — ${teile.join(' · ')}.`
}

/**
 * Der Link auf eine Seite einer Wochenblatt-Ausgabe — dasselbe Muster, mit dem
 * das Backend die Quelle-Zeile baut: `#page=N` fuer PDF-Viewer, ein
 * Pfadsegment fuer den issuu-Reader (der Fragmente ignoriert).
 */
export function seitenLink(pdfUrl: string, seite: number | null): string {
  if (seite === null) return pdfUrl
  try {
    if (/(^|\.)issuu\.com$/i.test(new URL(pdfUrl).host)) {
      return `${pdfUrl.replace(/\/$/, '')}/${seite}`
    }
  } catch {
    // Keine parsbare URL — das Fragment ist der harmlose Normalfall.
  }
  return `${pdfUrl}#page=${seite}`
}

/**
 * Ob ein Wochenblatt-Kandidat noch auf dem Tisch der Redaktorin liegt.
 *
 * Der Tisch zeigt Arbeit, nicht Geschichte: offen heisst unbearbeitet, eine
 * übernommene Meldung bleibt sichtbar, solange sie im Redigierprozess steckt.
 * Publiziert oder verworfen ist erledigt — weg vom Tisch, genau wie abgelehnte
 * und weitergereichte Kandidaten. Die Zeilen selbst bleiben in der Datenbank:
 * sie sind das Gedächtnis des Inventars.
 */
export function bleibtAufDemTisch(entscheid: string, meldungStatus: string | null): boolean {
  // Seit «Alle Meldungen formulieren» traegt auch ein OFFENER Kandidat einen
  // Entwurf. Wird der publiziert, ist die Arbeit getan, wie bei «uebernommen».
  if (entscheid === 'offen') return meldungStatus !== 'publiziert'
  if (entscheid !== 'uebernommen') return false
  if (meldungStatus === null) return false
  return meldungStatus !== 'publiziert' && meldungStatus !== 'verworfen'
}

// --- Welche Spiele die Redaktion ueberhaupt fuehrt --------------------------
//
// Spiegelt `redaktion/mannschaft.ts` im Backend, das die Regel besitzt. Dort
// entscheidet sie seit dem Wechsel, was ueberhaupt gespeichert wird — Frauen-
// teams und untere Ligen standen monatelang im Reiter, ohne dass je eine
// Meldung daraus wurde. Die Kopie hier deckt die Luecke bis zum naechsten Lauf
// und die Vereine, die inzwischen abgeschaltet wurden und darum nicht mehr
// aufgeraeumt werden. Dieselbe Doppelung wie bei `seitenLink`, und derselbe
// Auftrag: aendert sich die eine Seite, aendert sich die andere.

// Nach den Worten des Verbands, nie nach einem Kuerzel: «2. Liga (FAEW)» ist
// die regionale 2. Liga der Maenner (gemessen 12.10.2026), Frauenligen heissen
// «Frauen 3. Liga».
const FRAUEN_WETTBEWERB = /\b(frauen|damen|ff-\d)\b/i

const LIGA_RANGFOLGE: readonly RegExp[] = [
  /nationalliga\s*a|\bnla\b/i,
  /nationalliga\s*b|\bnlb\b/i,
  /1\.\s*liga\s*(promotion|classic)/i,
  /1\.\s*liga/i,
  /2\.\s*liga\s*interregional/i,
  /2\.\s*liga/i,
  /3\.\s*liga/i,
  /4\.\s*liga/i,
  /5\.\s*liga/i
]

function ligaRang(wettbewerb: string): number | null {
  const index = LIGA_RANGFOLGE.findIndex((muster) => muster.test(wettbewerb))
  return index === -1 ? null : index
}

function istCup(wettbewerb: string): boolean {
  return /\bcup\b/i.test(wettbewerb)
}

function normalisiereName(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[`'’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

/** Was die Quelle an den Vereinsnamen haengt: '' blank, «a», «a (4.)», «(2. (faew))»; null, wo keine Seite der Verein ist. */
function mannschaftsZusatz(spiel: { heim: string; gast: string }, vereinsname: string): string | null {
  const v = normalisiereName(vereinsname)
  for (const seite of [spiel.heim, spiel.gast]) {
    const m = normalisiereName(seite)
    if (m === v) return ''
    if (m.startsWith(`${v} `) || m.startsWith(`${v}(`)) return m.slice(v.length).trim()
  }
  return null
}

/** 0 fuer den blanken Namen, 1 fuer «a» oder «1», 2 fuer «b» oder «2» … */
function teamNummer(zusatz: string | null): number {
  if (zusatz === null) return 0
  const token = /^([a-z]|\d)(?=\s|\(|$)/.exec(zusatz)
  if (token === null || token[1] === undefined) return 0
  const t = token[1]
  return /\d/.test(t) ? Number.parseInt(t, 10) : t.charCodeAt(0) - 96
}

/** Die Liga, mit der die Cup-Auslosung ein Team annotiert: «(3.)», «(2. (FAEW))», «a (4.)». */
function annotierterRang(zusatz: string | null): number | null {
  if (zusatz === null) return null
  const treffer = /\((\d)\.\s*(?:\(([^)]*)\)|([a-z]+))?\s*\)/i.exec(zusatz)
  if (treffer === null || treffer[1] === undefined) return null
  const beiname = treffer[2] ?? treffer[3] ?? ''
  const liga = /inter/i.test(beiname)
    ? `${treffer[1]}. Liga interregional`
    : `${treffer[1]}. Liga${beiname === '' ? '' : ` (${beiname})`}`
  return ligaRang(liga)
}

/**
 * Die Spiele, die auf den Tisch gehoeren — und aus denen eine Meldung
 * entstehen kann.
 *
 * Nur die erste Mannschaft je Verein — ein Dorfverein stellt vier, und drei
 * Meldungen ueber denselben Verein an einem Samstag sind kein Bericht. Die
 * hoechste Liga des Vereins; unter zwei Teams derselben Liga der kleinste
 * Buchstabe (FC Muenchenstein a vor b); im Cup zaehlt die Annotation des
 * Teams, weil der Cup keinen Liganamen traegt. Eine Damenmannschaft bleibt,
 * wo sie die eigene Mannschaft des Vereins ist (Sm'Aesch Pfeffingen spielt
 * Nationalliga A der Damen).
 */
export function berichtenswerteSpiele<
  T extends {
    wettbewerb: string
    heim: string
    gast: string
    verein: { id: string; name: string; liga?: string | null } | null
  }
>(spiele: readonly T[]): Set<T> {
  const jeVerein = new Map<string, T[]>()
  for (const spiel of spiele) {
    if (spiel.verein === null) continue
    const bisher = jeVerein.get(spiel.verein.id)
    if (bisher === undefined) jeVerein.set(spiel.verein.id, [spiel])
    else bisher.push(spiel)
  }

  const behalten = new Set<T>()
  for (const [, liste] of jeVerein) {
    const verein = liste[0]?.verein
    if (verein == null) continue
    const liga = verein.liga ?? null
    const frauenverein = liga != null && FRAUEN_WETTBEWERB.test(liga)
    const infrage = frauenverein ? liste : liste.filter((s) => !FRAUEN_WETTBEWERB.test(s.wettbewerb))
    if (infrage.length === 0) continue

    const bewertet = infrage.map((spiel) => {
      const zusatz = mannschaftsZusatz(spiel, verein.name)
      const rang = ligaRang(spiel.wettbewerb) ?? (istCup(spiel.wettbewerb) ? annotierterRang(zusatz) : null)
      return { spiel, rang, nummer: teamNummer(zusatz) }
    })

    const raenge = bewertet.map((b) => b.rang).filter((r): r is number => r !== null)
    if (raenge.length === 0) {
      for (const s of infrage) behalten.add(s)
      continue
    }

    const bester = Math.min(...raenge)
    const erste = Math.min(...bewertet.filter((b) => b.rang === bester).map((b) => b.nummer))
    for (const b of bewertet) {
      if (
        (b.rang === bester && b.nummer === erste) ||
        (b.rang === null && istCup(b.spiel.wettbewerb) && (b.nummer === erste || b.nummer === 0))
      ) {
        behalten.add(b.spiel)
      }
    }
  }

  return behalten
}

// --- Was zu einer Gemeinde gehoert ------------------------------------------
//
// Der Gemeinden-Reiter ist das Cockpit je Gemeinde: Statistik, Sport,
// Wochenblatt, Entsorgung an einem Ort. Die Zuordnungen liegen verstreut in
// vier Abfragen, die die Ansicht ohnehin schon laedt — hier werden sie zu je
// einer Map je Gemeinde, damit die Karte nichts mehr suchen muss.

/** Die Statistik-Adapter. Amtsblatt, Sport und die uebrigen sind nicht kantonal. */
const STATISTIK_TYPEN = new Set(['ods', 'statbl'])

export interface StatistikPortal {
  id: string
  name: string
  typ: string
  /** `quellen.konfiguration` — hier steht, welche Bezirke das Portal fuehrt. */
  konfiguration?: unknown
}

/**
 * Welche registrierten Statistik-Portale ueber diese Gemeinde etwas sagen
 * koennen — je Bezirk, weil die Portale kantonal sind.
 *
 * Loest `istBaselbiet` auf der Karte ab: die Aussage „kein Statistikportal
 * fuer diese Gemeinde" war bis zum 17. September 2026 eine Konstante im Code
 * („die fuenf Baselbieter Bezirke"). Sie kommt jetzt aus den Quellen-Zeilen,
 * damit ein zweites Portal (Basel-Stadt fuer Riehen und Bettingen, Bern fuer
 * ein zweites Medium) eine Registrierung ist und kein Commit.
 *
 * Leer ist eine ehrliche Antwort: ein Portal, das nicht erklaert hat, welche
 * Bezirke es fuehrt, wird der Redaktorin nicht als zustaendig angezeigt.
 */
export function statistikPortaleFuer<T extends StatistikPortal>(bezirk: string, quellen: readonly T[]): T[] {
  const gesucht = bezirk.trim().toLowerCase()
  if (gesucht === '') return []

  return quellen.filter((quelle) => {
    if (!STATISTIK_TYPEN.has(quelle.typ)) return false
    const k = quelle.konfiguration
    if (typeof k !== 'object' || k === null || Array.isArray(k)) return false
    const bezirke = (k as { bezirke?: unknown }).bezirke
    if (!Array.isArray(bezirke)) return false
    return bezirke.some((eintrag) => typeof eintrag === 'string' && eintrag.trim().toLowerCase() === gesucht)
  })
}

/** Das Blatt, das eine Gemeinde abdeckt — Haupt- wie Nebengemeinde. */
export function blattJeGemeinde<
  T extends {
    gemeinde: { id: string } | null
    abdeckungen: ReadonlyArray<{ gemeinde: { id: string } | null }>
  }
>(blaetter: readonly T[]): Map<string, T> {
  const nach = new Map<string, T>()
  for (const blatt of blaetter) {
    for (const id of [blatt.gemeinde?.id, ...blatt.abdeckungen.map((a) => a.gemeinde?.id)]) {
      if (id !== undefined && id !== null && !nach.has(id)) nach.set(id, blatt)
    }
  }
  return nach
}

/**
 * Der Abfuhrkalender eines Jahres je Gemeinde.
 *
 * Bewusst nicht `fehlendeKalender` aus lib/entsorgung: das antwortet nur im
 * Januar und beantwortet die andere Frage („wem fehlt einer?"). Hier geht es
 * ganzjaehrig um „welcher haengt an dieser Gemeinde".
 */
export function kalenderJeGemeinde<T extends { jahr: number; gemeinde: { id: string } | null }>(
  kalender: readonly T[],
  jahr: number
): Map<string, T> {
  const nach = new Map<string, T>()
  for (const eintrag of kalender) {
    const id = eintrag.gemeinde?.id
    if (eintrag.jahr === jahr && id !== undefined && !nach.has(id)) {
      nach.set(id, eintrag)
    }
  }
  return nach
}
