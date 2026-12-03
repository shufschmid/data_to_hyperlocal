// The vote graphic of a Sunday — pure presentation, no rule about WHO sees
// WHAT. That rule is the newsroom's and lives in the backend
// (`endpoints/grafik/tuer.ts`, `ansichten`); this module only draws what an
// `Ansicht` names. Everything here is a function of the answer: positions,
// sizes, wrapped lines and colours of every element (the LAYOUT MODEL), which
// `components/Abstimmungsgrafik.tsx` maps to React elements and `svgMarkup`
// to the string the PNG export rasterises — one model, two renderers, so the
// picture in the briefing is the picture on the page. One layout, 432 units
// wide (a phone, 1080 px as a PNG): `grafikModell` for one embedded Vorlage,
// `briefingModell` for all Vorlagen of a view in one image.
//
// The SVG carries every style as an attribute (no CSS class, no web font): an
// SVG drawn into a canvas loads nothing, and what is not inline is missing
// from the PNG.

// ---------- the contract (copied word for word from apps/directus/extensions/app/src/endpoints/grafik/tuer.ts) ----------

export type Ebene = 'bund' | 'kanton' | 'gemeinde'
export type Zustand = 'gelesen' | 'keine' | 'fehler'
export interface Dateistand {
  zustand: Zustand
  stand: string | null
} // stand = 'YYYY-MM-DDTHH:MM:SS' Ortszeit
export interface Ergebnis {
  gebiet: 'schweiz' | 'kanton' | 'gemeinde'
  schluessel: string // 'CH' | 'BL' | '2765'
  name: string // 'Schweiz' | 'Basel-Landschaft' | 'Binningen'
  ausgezaehlt: boolean
  jaProzent: number | null // eine Stelle; null wo nicht ausgezählt (Gemeinde) oder nicht geliefert
  ja: number | null
  nein: number | null
  beteiligung: number | null // eine Stelle
}
export interface GrafikVorlage {
  id: string // 'bund-6900' | 'kanton-BL-705766' | 'gemeinde-2765-718394' — URL-tauglich, eindeutig
  ebene: Ebene
  kanton: string | null // bei 'kanton'
  bfs: string | null // bei 'gemeinde'
  titel: string
  form: 'vorlage' | 'initiative_mit_gegenentwurf' | 'gegenentwurf' | 'stichfrage'
  lesbar: boolean // false: nur mit Titel genannt (z.B. kommunaler Gegenvorschlag), keine Zahlen
  beendet: boolean
  angenommen: boolean | null // null solange nicht beendet
  staende: { ja: number; nein: number } | null // nur Bund mit doppeltem Mehr; Halbkantone als 0.5
  stichfrage: Stichfrageurteil | null // nur bei form 'stichfrage', sobald sie und ihre zwei Vorlagen beendet sind
  gescheitertAm: 'staende' | 'volk' | null // nur Bund, abgelehnt, Volks- und Ständemehr uneins
  ergebnisse: Ergebnis[] // Schweiz, dann Kantone (BL, BS, SO soweit geliefert), dann die Gemeinden der Region
  // (bespielte zuerst nach Name, dann Nachbarn nach Name) — nur Gebiete, die über
  // diese Vorlage abstimmten
}
export interface Stichfrageurteil {
  gilt: boolean // zählt nur, wenn Initiative UND Gegenvorschlag angenommen sind
  grund: 'beide_angenommen' | 'initiative_abgelehnt' | 'gegenentwurf_abgelehnt' | 'beide_abgelehnt'
}
export interface Hinweis {
  text: string // ein deutscher Satz
  ansichten: string[] | null // schluessel der Ansichten, die er betrifft; null = alle
  vorlage: string | null // id der Vorlage, die er betrifft; null = keine einzelne
  fuer: 'tag' | 'vorlage' | null // 'tag': nur die ganze Ansicht; 'vorlage': nur eine einzeln eingebettete Vorlage (?vorlage=); null = beide
}
export interface AnsichtVorlage {
  id: string
  zeilen: string[]
} // zeilen = schluessel der Balken oben
export interface Ansicht {
  schluessel: string // 'region' | Slug der Gemeinde ('binningen', 'dornach')
  titel: string // 'Region' | 'Binningen'
  bfs: string | null
  kanton: string | null
  vorlagen: AnsichtVorlage[] // in Reihenfolge Bund, Kanton, Gemeinde
}
export interface KarteGemeinde {
  bfs: string
  d: string
  label: [number, number]
  orientierung?: boolean // auf jeder Karte beschriftet (Basel); fehlt bei älteren Antworten
}
export interface Antwort {
  format: 'redaktion-abstimmungsgrafik/1'
  tag: string
  erstellt: string // ISO-Instant
  medium: string // REDAKTION_MEDIUM, sonst 'unbenannt'
  quellen: { bund: Dateistand; kanton: Dateistand; kommunal: Dateistand }
  fertig: boolean // alle Vorlagen beendet und keine Datei 'fehler'
  kantone: { kuerzel: string; name: string }[] // BL, BS, SO
  gemeinden: {
    bfs: string
    name: string
    kanton: string
    bespielt: boolean
    slug: string | null
  }[]
  vorlagen: GrafikVorlage[]
  ansichten: Ansicht[] // 'region' zuerst, dann je bespielte Gemeinde (nach Name)
  karte: {
    viewBox: string
    breite: number
    hoehe: number
    quelle: string
    gemeinden: KarteGemeinde[]
    grenzen: { kantone: string; land: string }
  }
  hinweise: Hinweis[] // was fehlt, was nicht dargestellt wird — je mit dem, was er betrifft
}

export const FORMAT = 'redaktion-abstimmungsgrafik/1'

// ---------- the day ----------

/** `JJJJ-MM-TT` and a real calendar day (JS rolls 2026-02-30 to 03-02, hence the round trip). */
export function istTag(roh: unknown): roh is string {
  if (typeof roh !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(roh)) return false
  const instant = new Date(`${roh}T00:00:00.000Z`)
  return !Number.isNaN(instant.getTime()) && instant.toISOString().slice(0, 10) === roh
}

/** Today in Zurich, `JJJJ-MM-TT` — the day a running vote Sunday is compared with. */
export function zuercherTag(jetzt: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Zurich',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(jetzt)
}

/** Reload while the day is still being counted: not finished, and it is that day. */
export function laeuftNoch(antwort: Pick<Antwort, 'fertig' | 'tag'>, heute: string): boolean {
  return !antwort.fertig && antwort.tag === heute
}

const MONATE = [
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
]

/** '2026-11-29' → '29. November 2026'. */
export function tagLang(tag: string): string {
  const [j, m, t] = tag.split('-')
  return `${Number(t)}. ${MONATE[Number(m) - 1] ?? ''} ${j}`
}

/** '2026-11-29T15:25:57' (local time, no offset) → '29.11.2026, 15.25 Uhr'. */
export function standText(stand: string | null): string | null {
  const treffer = stand === null ? null : /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(stand)
  if (!treffer) return null
  const [, j, m, t, h, min] = treffer
  return `${t}.${m}.${j}, ${Number(h)}.${min} Uhr`
}

/** The time alone when the stand is of the vote day itself, else date and time. */
function standKurz(stand: string | null, tag: string): string | null {
  const voll = standText(stand)
  if (voll === null || stand === null) return null
  return stand.slice(0, 10) === tag ? voll.slice(voll.indexOf(', ') + 2) : voll
}

// ---------- numbers ----------

/** 51 → '51,0 %'. */
export function prozent(wert: number): string {
  return `${wert.toFixed(1).replace('.', ',')} %`
}

const TAUSENDER = new Intl.NumberFormat('de-CH')

/** 2671 → '2’671' (the Swiss apostrophe). */
export function anzahl(wert: number): string {
  return TAUSENDER.format(wert)
}

/** Stände with halves: 1.5 → '1½', 0.5 → '½', 23 → '23'. */
export function staendeZahl(wert: number): string {
  const ganz = Math.floor(wert)
  const halb = wert - ganz >= 0.25
  if (!halb) return String(ganz)
  return ganz === 0 ? '½' : `${ganz}½`
}

// ---------- colours ----------

export const FARBEN = {
  ja: '#2f72c4',
  nein: '#c8323a',
  offen: '#b8b8b8',
  keine: '#eeeeee',
  gleich: '#d9d9d9',
  text: '#1d1d1b',
  nebentext: '#666666',
  linie: '#dddddd',
  weiss: '#ffffff'
} as const

/** Eight classes, diverging at 50: four Nein reds, four Ja blues. */
export const KLASSEN: readonly { bis: number; farbe: string }[] = [
  { bis: 35, farbe: '#8c1d24' },
  { bis: 40, farbe: '#c8323a' },
  { bis: 45, farbe: '#e8787b' },
  { bis: 50, farbe: '#f5bcbd' },
  { bis: 55, farbe: '#b9d4f2' },
  { bis: 60, farbe: '#6fa6e3' },
  { bis: 65, farbe: '#2f72c4' },
  { bis: Infinity, farbe: '#1a4b8c' }
]

/**
 * The fill of an area. Not counted → grey; exactly 50,0 → the absolute votes
 * decide (more Ja → first Ja class, more Nein → last Nein class, a true tie
 * neutral grey), because a rounded 50,0 can hide either outcome.
 */
export function flaechenFarbe(e: Pick<Ergebnis, 'jaProzent' | 'ja' | 'nein'>): string {
  const p = e.jaProzent
  if (p === null) return FARBEN.offen
  if (p === 50) {
    if (e.ja !== null && e.nein !== null && e.ja !== e.nein) {
      return e.ja > e.nein ? KLASSEN[4]!.farbe : KLASSEN[3]!.farbe
    }
    return FARBEN.gleich
  }
  return (KLASSEN.find((k) => p < k.bis) ?? KLASSEN[KLASSEN.length - 1]!).farbe
}

/** A dark fill carries a white label, a light one a dark label. */
function aufDunkel(farbe: string): boolean {
  return ['#8c1d24', '#c8323a', '#2f72c4', '#1a4b8c'].includes(farbe)
}

// ---------- text ----------

export const SCHRIFT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"

// Advance widths in thousandths of an em (Arial/Helvetica metrics, close to
// the system faces the stack resolves to). Only for line breaking — the
// estimate errs wide (`SICHERHEIT`), so a line breaks a little early rather
// than run past the edge.
const BREITEN: [string, number][] = [
  ["iljI.,:;'’|!", 250],
  ['  ftr()[]-/', 320],
  ['«»"', 400],
  ['ckszyvxJ', 500],
  ['abdeghnopquäöüß0123456789?$#_–', 556],
  ['FTZLXSPEKVYABÄ', 667],
  ['CDHNRUGOQÖÜw&', 740],
  ['mM%', 860],
  ['W—', 960]
]
const BREITE_JE_ZEICHEN = new Map<string, number>()
for (const [zeichen, breite] of BREITEN) for (const z of zeichen) BREITE_JE_ZEICHEN.set(z, breite)
const SICHERHEIT = 1.04

export function textBreite(text: string, groesse: number, gewicht: number = 400): number {
  let summe = 0
  for (const z of text) summe += BREITE_JE_ZEICHEN.get(z) ?? 556
  return ((summe * groesse) / 1000) * (gewicht >= 600 ? 1.07 : 1) * SICHERHEIT
}

/** A date in words — «4. Mai», «4. Mai 2026» — is held together as one. */
const DATUM_IN_WORTEN = new RegExp(`\\d{1,2}\\. (?:${MONATE.join('|')})(?: \\d{4})?`, 'g')

/**
 * A word wider than the line, in pieces that each fit: after a hyphen or a
 * slash («(Sammlungszentrum-» / «Volksinitiative)»), and where a piece is
 * still too wide, between characters. Nothing is dropped.
 */
function zerlegeWort(wort: string, passt: (s: string) => boolean): string[] {
  const teile: string[] = []
  let teil = ''
  for (const z of wort) {
    teil += z
    if (z === '-' || z === '/') {
      teile.push(teil)
      teil = ''
    }
  }
  if (teil !== '') teile.push(teil)
  return teile.flatMap((t) => {
    if (passt(t)) return [t]
    const stuecke: string[] = []
    let stueck = ''
    for (const z of t) {
      if (stueck !== '' && !passt(stueck + z)) {
        stuecke.push(stueck)
        stueck = z
      } else {
        stueck += z
      }
    }
    if (stueck !== '') stuecke.push(stueck)
    return stuecke
  })
}

/** A line width: the same for every line, or one per line (the text beside the map). */
export type Zeilenbreite = number | ((zeile: number) => number)

/**
 * Greedy word wrap. Nothing is shortened: a word longer than the line breaks
 * after a hyphen or slash, and otherwise between characters; the pieces join
 * without a space. A date stays whole («4. Mai 2026»), and a no-break space
 * binds what must not part (it is printed as a space). `maxBreite` may differ
 * per line — the lines beside the map follow its outline (`linkerRand`), so
 * every piece is measured against the line it actually lands on: what is
 * left of a word after a break is split anew for the next, maybe narrower,
 * line.
 */
export function umbrechen(
  text: string,
  maxBreite: Zeilenbreite,
  groesse: number,
  gewicht: number = 400
): string[] {
  const zeilen: string[] = []
  const breiteFuer = (i: number) => (typeof maxBreite === 'number' ? maxBreite : maxBreite(i))
  const passt = (s: string) => textBreite(s, groesse, gewicht) <= breiteFuer(zeilen.length)
  let zeile = ''
  const woerter = text
    .trim()
    .replace(DATUM_IN_WORTEN, (datum) => datum.replace(/ /g, '\u00a0'))
    .split(/[ \t\n\r]+/)
  for (const wort of woerter) {
    if (wort === '') continue
    let rest = wort
    // A whole word follows a space; a piece of a broken word follows its predecessor directly.
    let trenner = ' '
    while (rest !== '') {
      const davor = zeile === '' ? '' : zeile + trenner
      if (passt(davor + rest)) {
        zeile = davor + rest
        break
      }
      if (zeile !== '' && passt(rest)) {
        // the rest fits a line of its own: it opens the next one
        zeilen.push(zeile)
        zeile = ''
        continue
      }
      // wider than the open line: its first piece that fits there, the rest goes on
      const erstes = zerlegeWort(rest, passt)[0]!
      if (zeile !== '' && !passt(davor + erstes)) {
        zeilen.push(zeile)
        zeile = ''
        continue
      }
      zeile = davor + erstes
      rest = rest.slice(erstes.length)
      trenner = ''
      if (rest !== '') {
        zeilen.push(zeile)
        zeile = ''
      }
    }
  }
  if (zeile !== '') zeilen.push(zeile)
  return zeilen.map((z) => z.replace(/\u00a0/g, ' '))
}

// ---------- which view ----------

/** The view a slug names; no slug → the region; an unknown slug → null. */
export function ansichtFuer(antwort: Antwort, slug: string | null | undefined): Ansicht | null {
  const gesucht = slug === null || slug === undefined || slug === '' ? 'region' : slug
  return antwort.ansichten.find((a) => a.schluessel === gesucht) ?? null
}

/**
 * The backend's hints that concern what is shown: its view, and — where a
 * hint is about one Vorlage — only if that Vorlage is on screen; a hint for
 * the whole view (`fuer: 'tag'`) only there, one for a single embedded
 * Vorlage (`fuer: 'vorlage'`) only in such an embed (`einzeln`). The backend
 * says what each hint concerns; nothing here reads the sentences. A sentence
 * appears once.
 */
export function hinweiseFuer(
  antwort: Antwort,
  ansicht: Ansicht,
  sichtbar: readonly string[],
  einzeln = false
): string[] {
  const texte = antwort.hinweise
    .filter(
      (h) =>
        (h.ansichten === null || h.ansichten.includes(ansicht.schluessel)) &&
        (h.vorlage === null || sichtbar.includes(h.vorlage)) &&
        // An answer from before the field carries none: it then means both.
        ((h.fuer ?? null) === null || h.fuer === (einzeln ? 'vorlage' : 'tag'))
    )
    .map((h) => h.text)
  return [...new Set(texte)]
}

/**
 * What loading a day gave: the answer, or the German sentence to show
 * instead — `voruebergehend` where trying again may help (everything but the
 * caller's own mistake, a 400).
 */
export type Geladen = { ok: true; antwort: Antwort } | { ok: false; meldung: string; voruebergehend: boolean }

/**
 * The sentence of a refusal, in either shape that reaches the reader: the
 * backend's `{fehler: {meldung}}`, or `{errors: [{message}]}` of this app's
 * own proxies (`problemOeffentlich`) — the export dialog reads the day through
 * one, and its refusal of a malformed day is as final as the backend's.
 */
function fehlerMeldung(koerper: unknown): unknown {
  if (typeof koerper !== 'object' || koerper === null) return undefined
  if ('fehler' in koerper) return (koerper as { fehler?: { meldung?: unknown } }).fehler?.meldung
  const fehler = (koerper as { errors?: unknown }).errors
  return Array.isArray(fehler) ? (fehler[0] as { message?: unknown } | undefined)?.message : undefined
}

/** The answer of the backend, or the German sentence to show instead. */
export function leseGrafikAntwort(status: number, koerper: unknown): Geladen {
  const fehler = fehlerMeldung(koerper)
  if (status === 400 && typeof fehler === 'string')
    return { ok: false, meldung: fehler, voruebergehend: false }
  if (status !== 200) {
    return {
      ok: false,
      meldung: typeof fehler === 'string' ? fehler : 'Die Resultate konnten gerade nicht gelesen werden.',
      voruebergehend: true
    }
  }
  if (
    typeof koerper !== 'object' ||
    koerper === null ||
    (koerper as { format?: unknown }).format !== FORMAT
  ) {
    return { ok: false, meldung: 'Die Antwort hat ein unbekanntes Format.', voruebergehend: true }
  }
  return { ok: true, antwort: koerper as Antwort }
}

/**
 * Whether the page keeps reloading every minute: only on the day itself, and
 * while the last good answer is not finished OR the last load failed for a
 * reason that may pass — a failed reload must not end the reloading, or one
 * restart of Directus on a vote afternoon froze every open page for good.
 */
export function weiterLaden(
  tag: string,
  letzte: Pick<Antwort, 'fertig' | 'tag'> | null,
  geladen: Geladen,
  heute: string
): boolean {
  if (tag !== heute) return false
  if (!geladen.ok && geladen.voruebergehend) return true
  return letzte !== null && laeuftNoch(letzte, heute)
}

/** An ISO instant as Zurich wall-clock: '29.11.2026, 15.25 Uhr'. */
export function zeitpunktText(iso: string): string | null {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  const teile = new Intl.DateTimeFormat('de-CH', {
    timeZone: 'Europe/Zurich',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(ms))
  const t = (typ: string) => teile.find((x) => x.type === typ)?.value ?? ''
  return `${t('day')}.${t('month')}.${t('year')}, ${Number(t('hour'))}.${t('minute')} Uhr`
}

// ---------- file names, embed ----------

function dateiTeil(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** `abstimmung-2026-11-29-binningen.png`, with a Vorlage `…-binningen-bund-6900.png`. */
export function dateiname(tag: string, ansicht: string, vorlageId?: string): string {
  const teile = ['abstimmung', tag, dateiTeil(ansicht)]
  if (vorlageId !== undefined) teile.push(dateiTeil(vorlageId))
  return `${teile.join('-')}.png`
}

/** The page address of one view, optionally of one graphic. */
export function grafikPfad(tag: string, gemeinde: string | null, vorlageId?: string | null): string {
  const abfrage = new URLSearchParams()
  if (gemeinde !== null && gemeinde !== 'region') abfrage.set('gemeinde', gemeinde)
  if (vorlageId) abfrage.set('vorlage', vorlageId)
  const q = abfrage.toString()
  return `/grafik/${tag}${q === '' ? '' : `?${q}`}`
}

function attribut(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export const HOEHEN_NACHRICHT = 'redaktion-grafik-hoehe'

/**
 * Inside a frame? Decides only whether the page reports its height
 * (`useHoehenMeldung`). A browser that refuses to answer counts as a frame.
 */
export function istImRahmen(w: { self: unknown; top: unknown }): boolean {
  try {
    return w.self !== w.top
  } catch {
    return true
  }
}

/**
 * The snippet for a municipality portal: an iframe at full width without a
 * border, and a few lines that take the height the page reports
 * (`redaktion-grafik-hoehe`) — only from our origin, only for the frame that
 * sent it, so several graphics on one page each get their own height.
 */
export function einbettungsCode(e: {
  origin: string
  tag: string
  gemeinde: string | null
  vorlageId: string | null
  titel: string
}): string {
  const src = `${e.origin}${grafikPfad(e.tag, e.gemeinde, e.vorlageId)}`
  const iframe =
    `<iframe src="${attribut(src)}" title="${attribut(e.titel)}" width="100%" height="640"` +
    ` style="width:100%;border:0;display:block" loading="lazy" data-redaktion-grafik></iframe>`
  const skript =
    '<script>window.addEventListener("message",function(e){' +
    `if(e.origin!==${JSON.stringify(e.origin)}||!e.data||e.data.typ!=="${HOEHEN_NACHRICHT}")return;` +
    'var f=document.querySelectorAll("iframe[data-redaktion-grafik]");' +
    'for(var i=0;i<f.length;i++)if(f[i].contentWindow===e.source)f[i].style.height=Math.ceil(e.data.hoehe)+"px"' +
    '})</script>'
  return `${iframe}\n${skript}`
}

// ---------- PNG size ----------

/**
 * The scale of a PNG: 1080 px wide (`PNG_BREITE`, a phone screen at full
 * resolution — 2.5 times the 432 units), unless the canvas would outgrow
 * what browsers draw (32'767 px an edge in Chrome, about 16.7 million pixels
 * in Safari on a phone). The export says so when it shrinks.
 */
export function pngSkala(breite: number, hoehe: number, wunsch = PNG_BREITE / breite): number {
  const kante = 32000 / Math.max(breite, hoehe)
  const flaeche = Math.sqrt(16_000_000 / (breite * hoehe))
  return Math.min(wunsch, kante, flaeche)
}

// ---------- the layout model ----------

export interface Textteil {
  text: string
  farbe?: string
  gewicht?: 400 | 600 | 700
}

export interface Kartenfeld {
  bfs: string
  name: string
  /** The accessible name: 'Binningen: 51,0 % Ja'. */
  beschriftung: string
  /** The tooltip, line by line. */
  zeilen: string[]
}

export type SvgElement =
  | {
      art: 'rect'
      x: number
      y: number
      breite: number
      hoehe: number
      fuellung: string
      deckkraft?: number
      /** A hairline outline, for a swatch as pale as the background. */
      kontur?: string
    }
  | {
      art: 'linie'
      x1: number
      y1: number
      x2: number
      y2: number
      farbe: string
      staerke: number
      strich?: string
    }
  | {
      art: 'text'
      x: number
      y: number
      teile: Textteil[]
      groesse: number
      gewicht: 400 | 600 | 700
      farbe: string
      anker: 'start' | 'middle' | 'end'
      /** A halo in this colour behind the letters (map labels across borders). */
      halo?: string
    }
  | {
      art: 'flaeche'
      d: string
      transform: string
      fuellung: string
      kontur: string
      konturStaerke: number
      strich?: string
      gemeinde?: Kartenfeld
    }

export interface Grafikmodell {
  id: string
  breite: number
  hoehe: number
  /** For the svg's accessible name and the iframe title. */
  titel: string
  elemente: SvgElement[]
}

/**
 * ONE layout, 432 units wide. The page draws it at full width up to 576 px,
 * the PNG for the briefing 1080 px wide (`PNG_BREITE`), the width of a phone
 * screen at full resolution. The newsroom's words (30 November 2026): less is
 * more — how did my canton vote, how did my municipality, compact, for the
 * briefing an image as wide as a phone. Two models draw it, both out of the
 * same block per Vorlage (`vorlagenBlock`):
 *
 * - `grafikModell`: ONE Vorlage, the embed of a municipality portal (A):
 *   the block, a one-line legend, source.
 * - `briefingModell`: every Vorlage of a view in one image (C), grouped by
 *   level, one legend and one source at the end.
 *
 * A block (3 December 2026, the newsroom's words that day): the map at the
 * top right; to its left the short title and the verdict at the top, wrapped
 * along the map's own outline (`linkerRand`), and the bars at its foot, the
 * last row level with the map's lower edge. In a municipality's view its row
 * stands in a thin box, and a straight thin line runs from the box's right
 * side to the municipality on the map (`verweis`) — instead of outlining the
 * area, which nobody found at a glance. The image was made 20 percent wider
 * (360 units before) so text and bars have room beside the map.
 */
export const BREITE = 432
const RAND = 14
const INNEN = BREITE - 2 * RAND
const RECHTS = BREITE - RAND
/** The PNG's width in pixels: a phone screen at full resolution. */
export const PNG_BREITE = 1080
/**
 * The width of the map of each Vorlage, in the briefing image and alone: 130
 * units — 204 in the first draft of 3 December 2026, then twice 20 percent
 * smaller the same day, so the bars find room on its left and less space
 * stays white (the newsroom's words).
 */
export const KARTE_BREITE = 130
/** Between the text and the map's outline. */
const KARTE_LUECKE = 8
/** The box around the municipality's row and the line from it to the map: stroke, and the box's margin around the row. */
const VERWEIS = 0.75
const KASTEN_RAND = 5
/** Map labels. */
const MARKE = 9.5
/** The source line. */
const FUSS = 9.5

const r = (x: number) => Math.round(x * 100) / 100

function text(
  x: number,
  y: number,
  inhalt: string | Textteil[],
  groesse: number,
  gewicht: 400 | 600 | 700 = 400,
  farbe: string = FARBEN.text,
  anker: 'start' | 'middle' | 'end' = 'start',
  halo?: string
): SvgElement {
  return {
    art: 'text',
    x: r(x),
    y: r(y),
    teile: typeof inhalt === 'string' ? [{ text: inhalt }] : inhalt,
    groesse,
    gewicht,
    farbe,
    anker,
    ...(halo === undefined ? {} : { halo })
  }
}

function zeilenText(
  zeilen: string[],
  x: number,
  y: number,
  groesse: number,
  abstand: number,
  gewicht: 400 | 600 | 700,
  farbe: string
): { elemente: SvgElement[]; y: number } {
  const elemente = zeilen.map((z, i) => text(x, y + i * abstand, z, groesse, gewicht, farbe))
  return { elemente, y: y + (zeilen.length - 1) * abstand }
}

// ---------- the short title ----------

// One or two words, the last ending in «initiative» («Volksinitiative»,
// «Kantonale Initiative», «Eidgenössische Volksinitiative»), then ONE name in
// guillemets and nothing after it.
const INITIATIVE_TITEL = /^((?:[\p{L}-]+\s+)?[\p{L}-]*initiative)\s+«(.+)»$/iu

/**
 * The title a graphic prints: for a popular initiative its NAME alone, without
 * the guillemets — «Volksinitiative «Für eine Einschränkung von Feuerwerk»» is
 * «Für eine Einschränkung von Feuerwerk» (the newsroom's decision of 30
 * November 2026). Everything else stays whole: a counter-proposal, a
 * tie-break, a title with words after the name, a name without guillemets.
 * One general rule, never a list of titles; the full title stays the svg's
 * accessible name.
 */
export function kurzTitel(titel: string): string {
  const ganz = titel.trim()
  const treffer = INITIATIVE_TITEL.exec(ganz)
  if (treffer === null) return ganz
  const praefix = treffer[1] ?? ''
  const name = (treffer[2] ?? '').trim()
  if (/(^|[\s-])gegen/i.test(praefix) || /stichfrage/i.test(ganz) || name === '') return ganz
  // ONE pair of guillemets around the name: «A» und «B» is not a name.
  let tiefe = 0
  for (const z of name) {
    if (z === '«') tiefe++
    else if (z === '»' && --tiefe < 0) return ganz
  }
  return tiefe === 0 ? name : ganz
}

// ---------- words ----------

/** The words the two sides go by. */
function seiten(form: GrafikVorlage['form']): { ja: string; nein: string } {
  return form === 'stichfrage' ? { ja: 'Initiative', nein: 'Gegenvorschlag' } : { ja: 'Ja', nein: 'Nein' }
}

/** The figure beside a bar, as `balkenZeile` draws it: '44,8 % Ja', on a tie-break '40,7 % Initiative'. */
export function wertText(e: Pick<Ergebnis, 'jaProzent'>, form: GrafikVorlage['form']): string | null {
  if (e.jaProzent === null) return null
  return `${prozent(e.jaProzent)} ${seiten(form).ja}`
}

/** The share as the tooltip says it: '51,0 % Ja', '40,7 % für die Initiative'. */
function anteilLang(e: Ergebnis, form: GrafikVorlage['form']): string {
  if (e.jaProzent === null) return ''
  return `${prozent(e.jaProzent)} ${form === 'stichfrage' ? 'für die Initiative' : 'Ja'}`
}

function stimmenText(e: Ergebnis, form: GrafikVorlage['form']): string | null {
  const s = seiten(form)
  const teile: string[] = []
  if (e.ja !== null) teile.push(`${anzahl(e.ja)} ${s.ja}`)
  if (e.nein !== null) teile.push(`${anzahl(e.nein)} ${s.nein}`)
  return teile.length === 0 ? null : teile.join(' · ')
}

/** The level and the day — the start of the svg's accessible name. */
function kicker(antwort: Antwort, v: GrafikVorlage): string {
  const tag = tagLang(antwort.tag)
  if (v.ebene === 'bund') return `Eidgenössische Vorlage · ${tag}`
  if (v.ebene === 'kanton') {
    const name = antwort.kantone.find((k) => k.kuerzel === v.kanton)?.name ?? v.kanton ?? ''
    return `Kanton ${name} · ${tag}`
  }
  const name = antwort.gemeinden.find((g) => g.bfs === v.bfs)?.name ?? v.bfs ?? ''
  return `Gemeinde ${name} · ${tag}`
}

/** The section head of the briefing image: 'Eidgenössische Vorlagen', 'Kanton Basel-Landschaft', 'Gemeinde Binningen'. */
function ebenenKopf(antwort: Antwort, v: GrafikVorlage): string {
  if (v.ebene === 'bund') return 'Eidgenössische Vorlagen'
  if (v.ebene === 'kanton')
    return `Kanton ${antwort.kantone.find((k) => k.kuerzel === v.kanton)?.name ?? v.kanton ?? ''}`
  return `Gemeinde ${antwort.gemeinden.find((g) => g.bfs === v.bfs)?.name ?? v.bfs ?? ''}`
}

function quelleFuer(antwort: Antwort, ebene: Ebene): Dateistand {
  return ebene === 'bund'
    ? antwort.quellen.bund
    : ebene === 'kanton'
      ? antwort.quellen.kanton
      : antwort.quellen.kommunal
}

/** Why a tie-break that was counted says nothing — the backend's verdict, in words. */
const OHNE_BEDEUTUNG: Record<Exclude<Stichfrageurteil['grund'], 'beide_angenommen'>, string> = {
  initiative_abgelehnt: 'die Initiative wurde abgelehnt',
  gegenentwurf_abgelehnt: 'der Gegenvorschlag wurde abgelehnt',
  beide_abgelehnt: 'Initiative und Gegenvorschlag wurden abgelehnt'
}

/** 'Stände 1½:21½'. */
function staendeText(s: { ja: number; nein: number }): string {
  return `Stände ${staendeZahl(s.ja)}:${staendeZahl(s.nein)}`
}

/**
 * The verdict line, or null where there is none to give. Every judgement in
 * it is the backend's (`angenommen`, `stichfrage`, `gescheitertAm`); this
 * only puts it into words and colours — short: «Abgelehnt · Stände 1½:21½».
 * The first part carries its colour, the rest is drawn in the line's grey.
 */
export function urteil(antwort: Antwort, v: GrafikVorlage): Textteil[] | null {
  if (!v.lesbar) return null
  if (!v.beendet) {
    const stand = standKurz(quelleFuer(antwort, v.ebene).stand, antwort.tag)
    return [
      {
        text: stand === null ? 'Zwischenresultat' : `Zwischenresultat · Stand ${stand}`,
        farbe: FARBEN.nebentext,
        gewicht: 700
      }
    ]
  }
  if (v.angenommen === null) return null
  const farbe = v.angenommen ? FARBEN.ja : FARBEN.nein
  if (v.form === 'stichfrage') {
    const s = v.stichfrage
    // It decides nothing unless both Vorlagen were accepted: grey, and why.
    if (s !== null && !s.gilt && s.grund !== 'beide_angenommen') {
      return [{ text: `Ohne Bedeutung: ${OHNE_BEDEUTUNG[s.grund]}`, farbe: FARBEN.nebentext, gewicht: 700 }]
    }
    // Pair unknown: say which side got more, without a coloured «bevorzugt».
    if (s === null) {
      return [
        {
          text: `Mehr Stimmen für ${v.angenommen ? 'die Initiative' : 'den Gegenvorschlag'}`,
          farbe: FARBEN.nebentext,
          gewicht: 700
        }
      ]
    }
    const teile: Textteil[] = [
      { text: v.angenommen ? 'Initiative bevorzugt' : 'Gegenvorschlag bevorzugt', farbe, gewicht: 700 }
    ]
    if (v.staende !== null) teile.push({ text: ` · ${staendeText(v.staende)}` })
    return teile
  }
  const teile: Textteil[] = [{ text: v.angenommen ? 'Angenommen' : 'Abgelehnt', farbe, gewicht: 700 }]
  if (v.staende !== null) {
    const zahl = staendeText(v.staende)
    if (v.gescheitertAm === 'staende') teile.push({ text: ` · am Ständemehr gescheitert (${zahl})` })
    else if (v.gescheitertAm === 'volk') teile.push({ text: ` · am Volksmehr gescheitert (${zahl})` })
    else teile.push({ text: ` · ${zahl}` })
  }
  return teile
}

/** 'Stand 29.11.2026, 15.25 Uhr', or per level where the files differ. */
export function standZeile(antwort: Antwort, ebenen: Ebene[]): string {
  const namen: Record<Ebene, string> = { bund: 'Bund', kanton: 'Kanton', gemeinde: 'Gemeinde' }
  const gruppen = new Map<string, Ebene[]>()
  for (const ebene of ['bund', 'kanton', 'gemeinde'] as const) {
    if (!ebenen.includes(ebene)) continue
    const t = standText(quelleFuer(antwort, ebene).stand)
    if (t === null) continue
    gruppen.set(t, [...(gruppen.get(t) ?? []), ebene])
  }
  if (gruppen.size === 0) return ''
  if (gruppen.size === 1) return `Stand ${[...gruppen.keys()][0]}`
  const teile = [...gruppen].map(([t, es]) => `${es.map((e) => namen[e]).join(' und ')} ${t}`)
  return `Stand: ${teile.join('; ')}`
}

/**
 * Parts joined by « · » and wrapped. The separator is bound to the part
 * AFTER it, so a line never ends on «·», and a wrapped line drops the
 * separator it starts with. `binden`: each part is held together by no-break
 * spaces, so a figure never parts from its word.
 */
export function teileZeilen(teile: string[], maxBreite: number, groesse: number, binden = true): string[] {
  const text = teile.map((t) => (binden ? t.replace(/ /g, ' ') : t)).join(' · ')
  return umbrechen(text, maxBreite, groesse).map((z, i) => (i === 0 ? z : z.replace(/^· /, '')))
}

/**
 * The source line, wrapped: 'Quelle: VoteInfo, Stand …', the map's credit, the
 * medium. Each level's Stand is held together by no-break spaces, so a line
 * breaks between the levels («…16.53 Uhr;» / «Kanton 12.08.2026, 16.22 Uhr»),
 * never between a date and its time.
 */
function fuss(
  antwort: Antwort,
  ebenen: Ebene[],
  karte: boolean,
  y: number
): { elemente: SvgElement[]; y: number } {
  const stand = standZeile(antwort, ebenen)
    .split('; ')
    .map((ebene) => ebene.replace(/ /g, ' '))
    .join('; ')
  const teile = [`Quelle: VoteInfo${stand === '' ? '' : `, ${stand}`}`]
  if (karte) teile.push('Karte © swisstopo')
  if (antwort.medium !== '' && antwort.medium !== 'unbenannt') teile.push(antwort.medium)
  return zeilenText(teileZeilen(teile, INNEN, FUSS, false), RAND, y, FUSS, 12.5, 400, FARBEN.nebentext)
}

/** Wraps a line made of coloured parts, keeping each part's colour; `maxBreite` as in `umbrechen`. */
function umbrecheTeile(teile: Textteil[], maxBreiteJe: Zeilenbreite, groesse: number): Textteil[][] {
  const breiteFuer = (i: number) => (typeof maxBreiteJe === 'number' ? maxBreiteJe : maxBreiteJe(i))
  const woerter: Textteil[] = []
  for (const t of teile) {
    const stuecke = t.text.split(/(\s+)/).filter((x) => x !== '')
    for (const st of stuecke) woerter.push({ ...t, text: st })
  }
  const zeilen: Textteil[][] = []
  let zeile: Textteil[] = []
  let breite = 0
  for (const w of woerter) {
    const b = textBreite(w.text, groesse, w.gewicht ?? 400)
    if (zeile.length > 0 && breite + b > breiteFuer(zeilen.length) && w.text.trim() !== '') {
      while (zeile.length > 0 && zeile[zeile.length - 1]!.text.trim() === '') zeile.pop()
      zeilen.push(zeile)
      zeile = []
      breite = 0
    }
    if (zeile.length === 0 && w.text.trim() === '') continue
    zeile.push(w)
    breite += b
  }
  if (zeile.length > 0) zeilen.push(zeile)
  // merge neighbours of the same style, so a line is a few tspans, not one per word
  return zeilen.map((z) =>
    z.reduce<Textteil[]>((acc, t) => {
      const letzt = acc[acc.length - 1]
      if (letzt && letzt.farbe === t.farbe && letzt.gewicht === t.gewicht) letzt.text += t.text
      else acc.push({ ...t })
      return acc
    }, [])
  )
}

/** The sentence for a Vorlage the graphic cannot draw. */
const NICHT_DARGESTELLT =
  'Diese Vorlage wird nicht dargestellt – dargestellt werden nur einfache Ja-Nein-Vorlagen.'

// ---------- the bars ----------

/** Where the parts of a bar row stand. */
interface Spalten {
  /** The name's left edge. */
  x0: number
  /** The bar's left edge and width. */
  bx: number
  bb: number
  /** Where the figures end: «44,8 %» right-aligned here, its word («Ja», «Initiative») after it. */
  zahlRechts: number
  /** The right edge nothing passes. */
  rechts: number
  groesse: number
}

interface Balkenzeile {
  e: Ergebnis
  form: GrafikVorlage['form']
  fokus: boolean
  /**
   * How far this row's figure may run, where that is further than the
   * column's `rechts`: in the briefing image a row of a block without a map
   * (a tie-break, a municipality's own Vorlage) has the whole width.
   */
  frei?: number
}

/**
 * The columns of a set of bar rows: the names as wide as the widest, then the
 * bar, then the figures — the numbers right-aligned on one edge, each word
 * after its number. The edge stands where every row's word still fits before
 * its own limit (`frei`, else `rechts`): so nothing runs past it, the numbers
 * stand under each other, and every bar of the set starts and ends at the
 * same place. A tie-break's «Initiative», beside no map, therefore costs the
 * other bars nothing (measured on 8 March 2026: about 35 units of every bar).
 * The estimate errs wide (`SICHERHEIT`, the bold factor): that is the gap
 * before the figure, so only a little more is added.
 */
function spaltenFuer(zeilen: Balkenzeile[], x0: number, rechts: number, groesse: number): Spalten {
  let namen = 0
  let zahl = 0
  let zahlRechts = rechts
  for (const z of zeilen) {
    namen = Math.max(namen, textBreite(z.e.name, groesse, z.fokus ? 700 : 400))
    if (z.e.jaProzent === null) continue
    zahl = Math.max(zahl, textBreite(prozent(z.e.jaProzent), groesse, 700))
    const grenze = Math.max(rechts, z.frei ?? rechts)
    zahlRechts = Math.min(zahlRechts, grenze - textBreite(` ${seiten(z.form).ja}`, groesse, 700))
  }
  const bx = x0 + namen + 8
  const bb = Math.max(24, (zahl === 0 ? rechts : zahlRechts - zahl - 5) - bx)
  return { x0, bx: r(bx), bb: r(bb), zahlRechts, rechts, groesse }
}

function zeilenVon(ansicht: Ansicht, av: AnsichtVorlage, v: GrafikVorlage): Balkenzeile[] {
  return av.zeilen
    .map((schluessel) => v.ergebnisse.find((e) => e.schluessel === schluessel))
    .filter((e): e is Ergebnis => e !== undefined)
    .map((e) => ({ e, form: v.form, fokus: ansicht.bfs !== null && e.schluessel === ansicht.bfs }))
}

/**
 * One bar row around the centre line `y`: name | bar, Ja from the left, with
 * the tick at 50 | the figure. Not counted: a grey bar saying so across bar
 * and figure, no figure. An interim figure (not yet counted to the end) pale.
 */
function balkenZeile(z: Balkenzeile, y: number, s: Spalten, hoehe: number): SvgElement[] {
  const { e, form, fokus } = z
  const el: SvgElement[] = [text(s.x0, y + 4, e.name, s.groesse, fokus ? 700 : 400)]
  if (e.jaProzent === null) {
    const breite = r(s.rechts - s.bx)
    const g = s.groesse - 1.5
    const hoch = g + 4
    const lang = 'noch nicht ausgezählt'
    el.push({ art: 'rect', x: s.bx, y: r(y - hoch / 2), breite, hoehe: hoch, fuellung: FARBEN.offen })
    el.push(text(s.bx + 5, y + g * 0.35, textBreite(lang, g) + 10 <= breite ? lang : 'offen', g))
    return el
  }
  const deckkraft = e.ausgezaehlt ? {} : { deckkraft: 0.55 }
  const ja = r((s.bb * Math.max(0, Math.min(100, e.jaProzent))) / 100)
  const oben = r(y - hoehe / 2)
  const halb = r(s.bx + s.bb / 2)
  el.push({ art: 'rect', x: s.bx, y: oben, breite: ja, hoehe, fuellung: FARBEN.ja, ...deckkraft })
  el.push({
    art: 'rect',
    x: r(s.bx + ja),
    y: oben,
    breite: r(s.bb - ja),
    hoehe,
    fuellung: FARBEN.nein,
    ...deckkraft
  })
  el.push({
    art: 'linie',
    x1: halb,
    y1: r(oben - 2),
    x2: halb,
    y2: r(oben + hoehe + 2),
    farbe: FARBEN.text,
    staerke: 1
  })
  el.push(
    text(
      s.zahlRechts - textBreite(prozent(e.jaProzent), s.groesse, 700),
      y + 4,
      wertText(e, form) ?? '',
      s.groesse,
      fokus ? 700 : 600
    )
  )
  return el
}

// ---------- the map ----------

/** Which special fills a map used, so the legend names them. */
interface Legendenextras {
  offen: boolean
  /** A municipality that voted but is missing from the file. */
  fehlt: boolean
  keine: boolean
  gleich: boolean
}

const KEINE_EXTRAS: Legendenextras = { offen: false, fehlt: false, keine: false, gleich: false }

export interface Marke {
  x: number
  y: number
  name: string
  gewicht: 400 | 600 | 700
  farbe: string
  halo: string
}

/**
 * Map labels sit at their municipality's label point; where two would touch
 * (Bottmingen and Münchenstein lie side by side), both move apart along the
 * line, just enough for a gap. No leader lines, no shortened names.
 */
export function entzerreMarken(marken: Marke[], groesse: number): Marke[] {
  const out = marken.map((m) => ({ ...m }))
  const breite = (m: Marke) => textBreite(m.name, groesse, m.gewicht)
  for (let runde = 0; runde < 4; runde++) {
    let bewegt = false
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]!
        const b = out[j]!
        if (Math.abs(a.y - b.y) >= groesse * 1.25) continue
        const noetig = (breite(a) + breite(b)) / 2 + 6
        const abstand = Math.abs(a.x - b.x)
        if (abstand >= noetig) continue
        const schub = (noetig - abstand) / 2
        const richtung = a.x <= b.x ? -1 : 1
        a.x = r(a.x + richtung * schub)
        b.x = r(b.x - richtung * schub)
        bewegt = true
      }
    }
    if (!bewegt) break
  }
  return out
}

/** One straight edge of a map area, in map units: x1, y1, x2, y2. */
export type Strecke = [number, number, number, number]
const STRECKEN = new WeakMap<Antwort['karte'], Strecke[]>()

/**
 * Every edge of the map's areas, read once per answer from the paths the
 * generator writes (`M x y`, then relative `l dx dy …`, `z`; absolute `L`
 * and relative `m` read too, so a path written by hand does not break it).
 */
export function kartenStrecken(k: Antwort['karte']): Strecke[] {
  const da = STRECKEN.get(k)
  if (da !== undefined) return da
  const out: Strecke[] = []
  for (const g of k.gemeinden) {
    const t = g.d.match(/[MmLlZz]|-?(?:\d+\.?\d*|\.\d+)/g) ?? []
    let befehl = ''
    let x = 0
    let y = 0
    let sx = 0
    let sy = 0
    for (let i = 0; i < t.length; ) {
      const tok = t[i]!
      if (/^[MmLlZz]$/.test(tok)) {
        befehl = tok
        i++
        if (befehl === 'z' || befehl === 'Z') {
          if (x !== sx || y !== sy) out.push([x, y, sx, sy])
          x = sx
          y = sy
        }
        continue
      }
      const a = Number(tok)
      const b = Number(t[i + 1])
      i += 2
      if (befehl === 'M' || befehl === 'm') {
        x = befehl === 'M' ? a : x + a
        y = befehl === 'M' ? b : y + b
        sx = x
        sy = y
        // further pairs after a moveto are linetos of the same kind
        befehl = befehl === 'M' ? 'L' : 'l'
      } else if (befehl === 'L' || befehl === 'l') {
        const nx = befehl === 'L' ? a : x + a
        const ny = befehl === 'L' ? b : y + b
        out.push([x, y, nx, ny])
        x = nx
        y = ny
      }
    }
  }
  STRECKEN.set(k, out)
  return out
}

/**
 * The map's outline seen from the left: the leftmost x any area reaches
 * between `y0` and `y1` (map units), or null where no area lies in that band.
 * The text beside the map is wrapped along it.
 */
export function linkerRand(strecken: Strecke[], y0: number, y1: number): number | null {
  let min = Infinity
  for (const [xa, ya, xb, yb] of strecken) {
    const lo = Math.min(ya, yb)
    const hi = Math.max(ya, yb)
    if (hi < y0 || lo > y1) continue
    if (ya === yb) {
      min = Math.min(min, xa, xb)
      continue
    }
    // the part of the edge inside the band; x is linear along it, so its two ends bound it
    const t0 = (Math.max(lo, y0) - ya) / (yb - ya)
    const t1 = (Math.min(hi, y1) - ya) / (yb - ya)
    min = Math.min(min, xa + (xb - xa) * t0, xa + (xb - xa) * t1)
  }
  return min === Infinity ? null : min
}

/** The map as drawn, and what the text and the leader line need of it. */
interface Kartenbild {
  elemente: SvgElement[]
  /**
   * The labels, apart: drawn last, above the line from the box — a straight
   * line to Riehen passes Basel, and the label's halo hides it there.
   */
  marken: SvgElement[]
  extras: Legendenextras
  hoehe: number
  /** The view's municipality on the map, where the leader line ends; null in the region's view. */
  punkt: { x: number; y: number } | null
  /**
   * How far a line of text between `oben` and `unten` (image units) may run
   * to the right: up to the map's outline and its labels, less a gap — or to
   * the right edge, where the band passes above or below the map.
   */
  frei: (oben: number, unten: number) => number
}

/**
 * The map of the region at `x`/`y`, `breite` units wide: every municipality in
 * the colour of its share, the canton borders. Labels: the orientation places
 * alone (`orientierung`: Basel) — at 130 units the eleven covered
 * municipalities no longer fit on it, and their names are on the areas'
 * tooltips. The view's own municipality is neither labelled nor outlined —
 * `punkt` is its place on the map, where the line from its row ends
 * (`verweis`). Every area carries its tooltip and
 * accessible name; `zusatz` names the Vorlage there, where several maps
 * share one image.
 */
function karte(
  antwort: Antwort,
  ansicht: Ansicht,
  v: GrafikVorlage,
  x: number,
  y: number,
  breite: number,
  zusatz?: string
): Kartenbild {
  const k = antwort.karte
  const skala = breite / k.breite
  const transform = `translate(${r(x)} ${r(y)}) scale(${r(skala * 10000) / 10000})`
  const st = (px: number) => r(px / skala)
  const el: SvgElement[] = []
  const marken: Marke[] = []
  const extras: Legendenextras = { ...KEINE_EXTRAS }
  const namen = new Map(antwort.gemeinden.map((g) => [g.bfs, g]))
  // Who votes on this Vorlage at all: every municipality on a federal one,
  // the canton's own on a cantonal one. One of them without a row was not
  // delivered — it did vote, and must not be drawn as «keine Abstimmung».
  const stimmtAb = (kanton: string | undefined) =>
    v.ebene === 'bund' || (v.ebene === 'kanton' && kanton === v.kanton)
  const nach = zusatz === undefined ? '' : ` (${zusatz})`
  let punkt: { x: number; y: number } | null = null

  for (const g of k.gemeinden) {
    const info = namen.get(g.bfs)
    const name = info?.name ?? g.bfs
    const e = v.ergebnisse.find((x) => x.gebiet === 'gemeinde' && x.schluessel === g.bfs)
    let fuellung: string
    const zeilen: string[] = []
    if (e === undefined && stimmtAb(info?.kanton)) {
      fuellung = FARBEN.offen
      extras.fehlt = true
      zeilen.push('nicht geliefert')
    } else if (e === undefined) {
      fuellung = FARBEN.keine
      extras.keine = true
      zeilen.push('keine Abstimmung')
    } else if (e.jaProzent === null) {
      fuellung = FARBEN.offen
      extras.offen = true
      zeilen.push('noch nicht ausgezählt')
    } else {
      fuellung = flaechenFarbe(e)
      if (fuellung === FARBEN.gleich) extras.gleich = true
      zeilen.push(anteilLang(e, v.form))
      if (!e.ausgezaehlt) zeilen.push('Zwischenstand')
      const stimmen = stimmenText(e, v.form)
      if (stimmen !== null) zeilen.push(stimmen)
      if (e.beteiligung !== null) zeilen.push(`Beteiligung ${prozent(e.beteiligung)}`)
    }
    el.push({
      art: 'flaeche',
      d: g.d,
      transform,
      fuellung,
      kontur: FARBEN.weiss,
      konturStaerke: st(0.6),
      gemeinde: { bfs: g.bfs, name, beschriftung: `${name}: ${zeilen[0] ?? ''}${nach}`, zeilen }
    })
    if (ansicht.bfs === g.bfs) punkt = { x: r(x + g.label[0] * skala), y: r(y + g.label[1] * skala) }
    if (g.orientierung === true) {
      marken.push({
        x: x + g.label[0] * skala,
        y: y + g.label[1] * skala + 3.5,
        name,
        gewicht: 400,
        farbe:
          fuellung === FARBEN.keine ? FARBEN.nebentext : aufDunkel(fuellung) ? FARBEN.weiss : FARBEN.text,
        halo: fuellung
      })
    }
  }
  el.push({
    art: 'flaeche',
    d: k.grenzen.kantone,
    transform,
    fuellung: 'none',
    kontur: FARBEN.text,
    konturStaerke: st(0.8)
  })
  const kisten: { links: number; oben: number; unten: number }[] = []
  const beschriftung: SvgElement[] = []
  for (const mk of entzerreMarken(marken, MARKE)) {
    beschriftung.push(text(mk.x, mk.y, mk.name, MARKE, mk.gewicht, mk.farbe, 'middle', mk.halo))
    kisten.push({
      links: mk.x - textBreite(mk.name, MARKE, mk.gewicht) / 2 - 2,
      oben: mk.y - MARKE * 0.85,
      unten: mk.y + MARKE * 0.3
    })
  }
  const strecken = kartenStrecken(k)
  const frei = (oben: number, unten: number): number => {
    let links = Infinity
    const rand = linkerRand(strecken, (oben - y) / skala, (unten - y) / skala)
    if (rand !== null) links = x + rand * skala
    for (const kiste of kisten)
      if (kiste.unten >= oben && kiste.oben <= unten) links = Math.min(links, kiste.links)
    return links === Infinity ? RECHTS : links - KARTE_LUECKE
  }
  return { elemente: el, marken: beschriftung, extras, hoehe: r(k.hoehe * skala), punkt, frei }
}

/**
 * The municipality's row in a thin box, and a straight thin line from the
 * middle of the box's right side to a small dot at the municipality's place
 * on the map (3 December 2026, the newsroom's sketch: «das ganze
 * Pratteln-Resultat in eine Box, von rechts der Box zur Gemeinde, direkte
 * Verbindung»). The rows stand left of the map and end before it, so the
 * line runs to the right and crosses no other row. `halb`: half the box's
 * height; `rechts`: its right side.
 */
function verweis(
  punkt: { x: number; y: number },
  zeileY: number,
  halb: number,
  rechts: number
): SvgElement[] {
  const linie = (x1: number, y1: number, x2: number, y2: number): SvgElement => ({
    art: 'linie',
    x1: r(x1),
    y1: r(y1),
    x2: r(x2),
    y2: r(y2),
    farbe: FARBEN.text,
    staerke: VERWEIS
  })
  const links = RAND - KASTEN_RAND
  const oben = zeileY - halb
  const unten = zeileY + halb
  return [
    linie(links, oben, rechts, oben),
    linie(rechts, oben, rechts, unten),
    linie(rechts, unten, links, unten),
    linie(links, unten, links, oben),
    linie(rechts, zeileY, punkt.x, punkt.y),
    { art: 'rect', x: r(punkt.x - 1.5), y: r(punkt.y - 1.5), breite: 3, hoehe: 3, fuellung: FARBEN.text }
  ]
}

/** The sizes of a block: the single graphic (A) is set a little larger than the briefing image (C). */
interface Blockstil {
  /** The title's first baseline, below the block's start; its size and line distance. */
  titelOben: number
  titelGroesse: number
  titelAbstand: number
  /** The verdict: size, first baseline below the title's last, then line distance. */
  urteilGroesse: number
  urteilErste: number
  urteilAbstand: number
  /** The rows: size, first centre below the text and the map, distance, bar height, space below the last. */
  zeileGroesse: number
  zeilenOben: number
  zeilenAbstand: number
  balken: number
  zeilenUnten: number
  /** Half the height of the box around the municipality's row. */
  kasten: number
}

const STIL_EINZELN: Blockstil = {
  titelOben: RAND + 12,
  titelGroesse: 15,
  titelAbstand: 19,
  urteilGroesse: 12,
  urteilErste: 18,
  urteilAbstand: 15,
  zeileGroesse: 12,
  zeilenOben: 22,
  zeilenAbstand: 19,
  balken: 9,
  zeilenUnten: 7,
  kasten: 10
}

const STIL_BRIEFING: Blockstil = {
  titelOben: 15,
  titelGroesse: 12.5,
  titelAbstand: 15.5,
  urteilGroesse: 11,
  urteilErste: 15,
  urteilAbstand: 13.5,
  zeileGroesse: 11,
  zeilenOben: 18,
  zeilenAbstand: 16,
  balken: 9,
  zeilenUnten: 8,
  kasten: 9
}

/**
 * One Vorlage as a block, from `y0` down: the map at the top right (`mitKarte`
 * — none for a municipality's own Vorlage, nor in the briefing for a
 * tie-break); to its left the short title and the verdict, each line as long
 * as the map's outline allows at its height, and the bars at the map's foot,
 * ending before its outline, the municipality's row boxed and joined to the
 * map (`verweis`). Without a map the bars follow the text. `s`: the columns of
 * the bars where several blocks share them (the briefing image). Answers the
 * bottom of what it drew.
 */
function vorlagenBlock(
  antwort: Antwort,
  ansicht: Ansicht,
  av: AnsichtVorlage,
  v: GrafikVorlage,
  y0: number,
  stil: Blockstil,
  karteHier: boolean,
  s: Spalten | null,
  zusatz?: string
): { elemente: SvgElement[]; unten: number; extras: Legendenextras | null } {
  const el: SvgElement[] = []
  // The map's topmost point level with the top of the title's first line (the newsroom's word), its
  // lowest point where the last row ends — the outline, not the frame the generator leaves around it.
  const skala = KARTE_BREITE / antwort.karte.breite
  const umriss = kartenUmriss(antwort.karte)
  const karteY = y0 + stil.titelOben - stil.titelGroesse * VERSALHOEHE - umriss.oben * skala
  const k = karteHier ? karte(antwort, ansicht, v, RECHTS - KARTE_BREITE, karteY, KARTE_BREITE, zusatz) : null
  if (k !== null) el.push(...k.elemente)
  const kartenUnten = k === null ? -Infinity : karteY + umriss.unten * skala
  // A line's width beside the map: from the left edge to the outline, over the line's own height.
  const neben = (erste: number, abstand: number, groesse: number) => (i: number) => {
    const grund = erste + i * abstand
    return (k === null ? RECHTS : k.frei(grund - groesse * 0.85, grund + groesse * 0.3)) - RAND
  }

  let y = y0 + stil.titelOben
  const titel = zeilenText(
    umbrechen(kurzTitel(v.titel), neben(y, stil.titelAbstand, stil.titelGroesse), stil.titelGroesse, 700),
    RAND,
    y,
    stil.titelGroesse,
    stil.titelAbstand,
    700,
    FARBEN.text
  )
  el.push(...titel.elemente)
  y = titel.y
  let unten = y + 4
  const u = urteil(antwort, v)
  if (u !== null) {
    const erste = y + stil.urteilErste
    for (const [i, zeile] of umbrecheTeile(
      u,
      neben(erste, stil.urteilAbstand, stil.urteilGroesse),
      stil.urteilGroesse
    ).entries()) {
      y = erste + i * stil.urteilAbstand
      el.push(text(RAND, y, zeile, stil.urteilGroesse, 400, FARBEN.nebentext))
    }
    unten = y + 4
  }

  if (!v.lesbar) {
    const satz = zeilenText(
      umbrechen(NICHT_DARGESTELLT, INNEN, stil.urteilGroesse),
      RAND,
      y + stil.urteilErste + 2,
      stil.urteilGroesse,
      stil.urteilAbstand,
      400,
      FARBEN.nebentext
    )
    el.push(...satz.elemente)
    return { elemente: el, unten: satz.y + 4, extras: null }
  }

  const zeilen = zeilenVon(ansicht, av, v)
  if (zeilen.length === 0)
    return {
      elemente: [...el, ...(k?.marken ?? [])],
      unten: Math.max(unten, kartenUnten),
      extras: k?.extras ?? null
    }
  // Beside the map, at its foot: the last row ends where the map ends, unless the text
  // above reaches further down — then the rows follow the text.
  const kasten = k !== null && k.punkt !== null && zeilen.some((z) => z.fokus)
  const lagen = zeilenLagen(zeilen, kasten, stil.zeilenAbstand)
  const spanne = lagen[lagen.length - 1]!
  let erste = unten + stil.zeilenOben
  if (k !== null) erste = Math.max(erste, kartenUnten - stil.kasten - spanne)
  const spalten =
    s ??
    spaltenFuer(
      zeilen,
      RAND,
      k === null
        ? RECHTS
        : // Where the text pushes the bars below the map, they still end where its foot begins: the
          // box then ends short of the map, and the line from it runs into the map, not back across
          // the figures above (measured on Aesch, 8.3.2026, five lines of title).
          Math.min(
            k.frei(erste - stil.kasten - 2, erste + spanne + stil.kasten + 2),
            k.frei(kartenUnten - spanne - 2 * stil.kasten - 2, kartenUnten)
          ) - (kasten ? KASTEN_RAND : 0),
      stil.zeileGroesse
    )
  for (const [i, z] of zeilen.entries()) {
    const zy = erste + lagen[i]!
    el.push(...balkenZeile(z, zy, spalten, stil.balken))
    if (kasten && z.fokus) el.push(...verweis(k.punkt!, zy, stil.kasten, spalten.rechts + KASTEN_RAND))
  }
  const letzte = zeilen[zeilen.length - 1]!
  unten = Math.max(
    kartenUnten,
    erste + spanne + (kasten && letzte.fokus ? stil.kasten + 2 : stil.zeilenUnten)
  )
  return { elemente: [...el, ...(k?.marken ?? [])], unten, extras: k === null ? null : k.extras }
}

/**
 * The centre of each row, from the first's: `abstand` apart, and a little
 * more on both sides of the boxed row, so the box keeps clear of its
 * neighbours.
 */
function zeilenLagen(zeilen: Balkenzeile[], kasten: boolean, abstand: number): number[] {
  const lagen: number[] = []
  let y = 0
  zeilen.forEach((z, i) => {
    if (i > 0) y += abstand + (kasten && (z.fokus || zeilen[i - 1]!.fokus) ? 3 : 0)
    lagen.push(y)
  })
  return lagen
}

/**
 * How far the bars of the briefing image may run: up to the map's outline
 * over the band where its rows stand — at the map's foot, `n` rows, the
 * boxed one among them — less the gap. One edge for every block of the image,
 * so the bars stand flush from the first Vorlage to the last; the briefing's
 * maps carry no label in that band (Basel stands at the top).
 */
function balkenGrenze(antwort: Antwort, stil: Blockstil, n: number): number {
  const k = antwort.karte
  const skala = KARTE_BREITE / k.breite
  const fuss = kartenUmriss(k).unten
  const band = 2 * stil.kasten + Math.max(0, n - 1) * stil.zeilenAbstand + 6 + 2
  const rand = linkerRand(kartenStrecken(k), fuss - band / skala, fuss)
  return rand === null ? RECHTS : RECHTS - KARTE_BREITE + rand * skala - KARTE_LUECKE
}

/** The height of a capital letter, as a share of the font size (the system faces, Arial's 0.716). */
const VERSALHOEHE = 0.72

/** The topmost and lowest point of the map's areas, in map units. */
export function kartenUmriss(k: Antwort['karte']): { oben: number; unten: number } {
  let oben = Infinity
  let unten = -Infinity
  for (const [, ya, , yb] of kartenStrecken(k)) {
    oben = Math.min(oben, ya, yb)
    unten = Math.max(unten, ya, yb)
  }
  return oben === Infinity ? { oben: 0, unten: k.hoehe } : { oben, unten }
}

/**
 * The legend in one short line, in the bars' direction: «Ja ▮▮▮▮|▮▮▮▮ Nein»,
 * the classes from ≥65 down to <35 — then, only where a map used them, the
 * special fills small beside it (or below, where the line is full). On a
 * tie-break the words are its sides («Initiative … Gegenvorschlag»). `oben`
 * is the top of the scale; answers the bottom of the last line.
 */
function legende(
  oben: number,
  feld: number,
  worte: { ja: string; nein: string },
  extras: Legendenextras
): { elemente: SvgElement[]; unten: number } {
  const el: SvgElement[] = []
  el.push(text(RAND, oben + 7, worte.ja, 10, 700, FARBEN.ja))
  const links = RAND + textBreite(worte.ja, 10, 700) + 4
  ;[...KLASSEN].reverse().forEach((k, i) => {
    el.push({ art: 'rect', x: r(links + i * feld), y: oben, breite: feld, hoehe: 8, fuellung: k.farbe })
  })
  const mitte = r(links + 4 * feld)
  el.push({ art: 'linie', x1: mitte, y1: oben - 2, x2: mitte, y2: oben + 10, farbe: FARBEN.text, staerke: 1 })
  const neinX = links + 8 * feld + 4
  el.push(text(neinX, oben + 7, worte.nein, 10, 700, FARBEN.nein))

  const eintraege: [string, string][] = []
  // One grey for both: a missing row is as empty as an open count, the tooltip says which.
  if (extras.offen || extras.fehlt) {
    const was = [extras.offen ? 'noch nicht ausgezählt' : null, extras.fehlt ? 'nicht geliefert' : null]
    eintraege.push([FARBEN.offen, was.filter((x) => x !== null).join(' / ')])
  }
  if (extras.keine) eintraege.push([FARBEN.keine, 'keine Abstimmung'])
  if (extras.gleich) eintraege.push([FARBEN.gleich, 'Gleichstand'])
  let x = neinX + textBreite(worte.nein, 10, 700) + 14
  let zeile = oben
  for (const [farbe, beschriftung] of eintraege) {
    const breite = 11 + textBreite(beschriftung, FUSS)
    if (x > RAND && x + breite > RECHTS) {
      x = RAND
      zeile += 14
    }
    el.push({
      art: 'rect',
      x: r(x),
      y: zeile,
      breite: 8,
      hoehe: 8,
      fuellung: farbe,
      ...(farbe === FARBEN.keine ? { kontur: '#bbbbbb' } : {})
    })
    el.push(text(x + 11, zeile + 7, beschriftung, FUSS, 400, FARBEN.nebentext))
    x += breite + 12
  }
  return { elemente: el, unten: zeile + 8 }
}

function vereinige(a: Legendenextras, b: Legendenextras): Legendenextras {
  return {
    offen: a.offen || b.offen,
    fehlt: a.fehlt || b.fehlt,
    keine: a.keine || b.keine,
    gleich: a.gleich || b.gleich
  }
}

// ---------- A: one Vorlage ----------

/**
 * One Vorlage, as a municipality portal embeds it: the block (`vorlagenBlock`
 * — the map except for a municipality's own Vorlage), a one-line legend under
 * a map, and the source. Null when the view names a Vorlage the answer does
 * not carry.
 */
export function grafikModell(antwort: Antwort, ansicht: Ansicht, av: AnsichtVorlage): Grafikmodell | null {
  const v = antwort.vorlagen.find((x) => x.id === av.id)
  if (!v) return null
  const mitKarte = v.lesbar && v.ebene !== 'gemeinde'
  const block = vorlagenBlock(antwort, ansicht, av, v, 0, STIL_EINZELN, mitKarte, null)
  const el = [...block.elemente]
  let unten = block.unten
  if (block.extras !== null) {
    const leg = legende(unten + 12, 14, seiten(v.form), block.extras)
    el.push(...leg.elemente)
    unten = leg.unten
  }

  const f = fuss(antwort, [v.ebene], mitKarte, unten + 18)
  el.push(...f.elemente)
  return {
    id: v.id,
    breite: BREITE,
    hoehe: r(f.y + RAND - 2),
    titel: `${kicker(antwort, v)}: ${v.titel}`,
    elemente: el
  }
}

// ---------- C: the briefing image ----------

/** The title of a view's briefing image: 'Abstimmungen vom 29. November 2026 · Binningen'. */
export function briefingTitel(antwort: Antwort, ansicht: Ansicht): string {
  return `Abstimmungen vom ${tagLang(antwort.tag)} · ${ansicht.titel}`
}

/**
 * Whether a Vorlage of the briefing image carries a map: not a
 * municipality's own (its map would show one area), not one the graphic
 * cannot draw, and not a tie-break — a third map of the same question, whose
 * colours mean Initiative and Gegenvorschlag where the one legend of the
 * image says Ja and Nein. The single graphic of a tie-break (`grafikModell`)
 * keeps its map and its own legend.
 */
function mitKarte(v: GrafikVorlage): boolean {
  return v.lesbar && v.ebene !== 'gemeinde' && v.form !== 'stichfrage'
}

/**
 * Every Vorlage of a view in ONE image as wide as a phone — the picture for
 * the briefing, and what the page shows without `?vorlage=`. The view's name
 * and the day on top; the Vorlagen grouped by level under a section head,
 * each a block (`vorlagenBlock`: its map at the top right where `mitKarte`,
 * title and verdict along its outline, the bars at its foot to its left, the
 * municipality's row boxed and joined to the map). The bars stand flush from the first Vorlage
 * to the last; one legend and one source line at the end. The maps' areas
 * name the Vorlage by its FULL title, so the initiative's whole name is still
 * read out where the picture prints only its name.
 */
export function briefingModell(antwort: Antwort, ansicht: Ansicht): Grafikmodell {
  const el: SvgElement[] = []
  let y = RAND + 14
  const kopf = zeilenText(umbrechen(ansicht.titel, INNEN, 19, 700), RAND, y, 19, 23, 700, FARBEN.text)
  el.push(...kopf.elemente)
  y = kopf.y + 17
  el.push(text(RAND, y, `Abstimmungen vom ${tagLang(antwort.tag)}`, 12, 400, FARBEN.nebentext))
  y += 10

  const eintraege = ansicht.vorlagen.flatMap((av) => {
    const v = antwort.vorlagen.find((x) => x.id === av.id)
    return v === undefined ? [] : [{ av, v }]
  })
  const mitKarten = eintraege.some(({ v }) => mitKarte(v))
  // The most rows a block beside a map carries decides how far up the map's side the bars reach.
  const meiste = Math.max(
    0,
    ...eintraege.filter(({ v }) => mitKarte(v)).map(({ av, v }) => zeilenVon(ansicht, av, v).length)
  )
  const s = spaltenFuer(
    eintraege.flatMap(({ av, v }) =>
      v.lesbar ? zeilenVon(ansicht, av, v).map((z) => (mitKarte(v) ? z : { ...z, frei: RECHTS })) : []
    ),
    RAND,
    mitKarten
      ? balkenGrenze(antwort, STIL_BRIEFING, meiste) - (ansicht.bfs !== null ? KASTEN_RAND : 0)
      : RECHTS,
    STIL_BRIEFING.zeileGroesse
  )

  let abschnitt = ''
  let extras: Legendenextras = { ...KEINE_EXTRAS }
  const ebenen: Ebene[] = []
  for (const { av, v } of eintraege) {
    if (!ebenen.includes(v.ebene)) ebenen.push(v.ebene)
    const kopfText = ebenenKopf(antwort, v)
    if (kopfText !== abschnitt) {
      abschnitt = kopfText
      y += 22
      el.push(text(RAND, y, kopfText.toUpperCase(), 10, 700, FARBEN.nebentext))
      y += 5
      el.push({ art: 'linie', x1: RAND, y1: y, x2: RECHTS, y2: y, farbe: FARBEN.text, staerke: 1 })
      y += 4
    } else {
      y += 6
      el.push({ art: 'linie', x1: RAND, y1: y, x2: RECHTS, y2: y, farbe: FARBEN.linie, staerke: 1 })
    }
    const block = vorlagenBlock(antwort, ansicht, av, v, y, STIL_BRIEFING, mitKarte(v), s, v.titel)
    el.push(...block.elemente)
    if (block.extras !== null) extras = vereinige(extras, block.extras)
    y = block.unten + 4
  }
  if (eintraege.length === 0) {
    y += 24
    el.push(text(RAND, y, 'An diesem Tag gibt es hier keine Vorlage.', 12, 400, FARBEN.nebentext))
    y += 4
  }

  let unten = y
  if (mitKarten) {
    const leg = legende(y + 7, 12, seiten('vorlage'), extras)
    el.push(...leg.elemente)
    unten = leg.unten
  }
  const f = fuss(antwort, ebenen, mitKarten, unten + 15)
  el.push(...f.elemente)
  return {
    id: `briefing-${ansicht.schluessel}`,
    breite: BREITE,
    hoehe: r(f.y + RAND - 2),
    titel: briefingTitel(antwort, ansicht),
    elemente: el
  }
}

// ---------- markup for the PNG ----------

function xml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Attributes of a text element, shared by `svgMarkup` and the React renderer. */
export function textAttribute(e: Extract<SvgElement, { art: 'text' }>): Record<string, string | number> {
  const a: Record<string, string | number> = {
    x: e.x,
    y: e.y,
    'font-size': e.groesse,
    'font-weight': e.gewicht,
    fill: e.farbe,
    'text-anchor': e.anker
  }
  if (e.halo !== undefined) {
    a.stroke = e.halo
    a['stroke-width'] = 3
    a['stroke-linejoin'] = 'round'
    a['paint-order'] = 'stroke'
  }
  return a
}

function attributeText(a: Record<string, string | number | undefined>): string {
  return Object.entries(a)
    .filter(([, w]) => w !== undefined)
    .map(([k, w]) => `${k}="${xml(String(w))}"`)
    .join(' ')
}

/**
 * The standalone SVG of a model: size, white background and font family as
 * attributes, so the file needs nothing from the page to look right.
 */
export function svgMarkup(m: Grafikmodell): string {
  const teile: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${m.breite}" height="${m.hoehe}" viewBox="0 0 ${m.breite} ${m.hoehe}" font-family="${xml(SCHRIFT)}">`,
    `<title>${xml(m.titel)}</title>`,
    `<rect x="0" y="0" width="${m.breite}" height="${m.hoehe}" fill="#ffffff"/>`
  ]
  for (const e of m.elemente) {
    if (e.art === 'rect') {
      teile.push(
        `<rect ${attributeText({
          x: e.x,
          y: e.y,
          width: e.breite,
          height: e.hoehe,
          fill: e.fuellung,
          'fill-opacity': e.deckkraft,
          stroke: e.kontur,
          'stroke-width': e.kontur === undefined ? undefined : 0.75
        })}/>`
      )
    } else if (e.art === 'linie') {
      teile.push(
        `<line ${attributeText({ x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, stroke: e.farbe, 'stroke-width': e.staerke, 'stroke-dasharray': e.strich })}/>`
      )
    } else if (e.art === 'flaeche') {
      teile.push(
        `<path ${attributeText({
          d: e.d,
          transform: e.transform,
          fill: e.fuellung,
          stroke: e.kontur,
          'stroke-width': e.konturStaerke,
          'stroke-linejoin': 'round',
          'stroke-dasharray': e.strich
        })}/>`
      )
    } else {
      const inhalt = e.teile
        .map((t) =>
          t.farbe === undefined && t.gewicht === undefined
            ? xml(t.text)
            : `<tspan ${attributeText({ fill: t.farbe, 'font-weight': t.gewicht })}>${xml(t.text)}</tspan>`
        )
        .join('')
      teile.push(`<text ${attributeText(textAttribute(e))} xml:space="preserve">${inhalt}</text>`)
    }
  }
  teile.push('</svg>')
  return teile.join('')
}
