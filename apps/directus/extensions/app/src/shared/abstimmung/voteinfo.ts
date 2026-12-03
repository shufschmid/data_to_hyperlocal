import type { OdsFetch } from '../ods'
import { bundUrl } from './bund'
import { kommunalUrl, parseKommunal, type KommunaleVorlage } from './kommunal'

// The Federal Chancellery's vote-day files read WHOLE — Switzerland, the
// cantons and the municipalities — for the region graphic. `bund.ts` reads the
// federal file for one bit per Vorlage (accepted or not) and is deliberately
// left as it is; this reader serves a different consumer and keeps the
// figures.
//
// Three files on one host (`ogd-static.voteinfo-app.ch`), no key, each
// optional on its own:
//   eidg      /v1/ogd/sd-t-17-02-JJJJMMTT-eidgAbstimmung.json
//   kant      /v1/ogd/sd-t-17-02-JJJJMMTT-kantAbstimmung.json
//   kommunal  /v4/ogd/kommunale_resultate_JJJJ_MM_TT.json (read by kommunal.ts)
//
// Measured on the files of 2024–2026 (scratch report «daten.md»), and each
// of these is a rule below:
// - A missing file answers 403, never 404 (a static bucket). Both mean «no file».
// - BFS numbers are STRINGS in eidg (cantons and municipalities) and in kant
//   (municipalities), NUMBERS for kant cantons. Everything goes through
//   `kennung`.
// - eidg names cantons in full («Basel-Landschaft»), kant by abbreviation —
//   so cantons are keyed by NUMBER (11 SO, 12 BS, 13 BL), never by name.
// - Pseudo municipalities ≥ 9000 (BS 9120, the Swiss abroad) are skipped.
// - The kant file lists only cantons that HAVE Vorlagen; BS absent is a day
//   without a BS Vorlage, not an error.
// - `vorlageAngenommen` is believed only once `vorlageBeendet`.
// - A municipality that is not `gebietAusgezaehlt` carries NO figures here,
//   even where Basel-Stadt sends postal votes early: a partly counted
//   municipality is a nothing (house rule of the vote desk). Switzerland and
//   the cantons keep their interim figures — a graphic says «Zwischenresultat».
// - Percentages stay as delivered; rounding is the projection's business.

export function kantUrl(basis: string, datum: string): string {
  return `${basis}/sd-t-17-02-${datum.replace(/-/g, '')}-kantAbstimmung.json`
}

export type Vorlagenform =
  | 'vorlage'
  | 'initiative_mit_gegenentwurf'
  | 'gegenentwurf'
  | 'stichfrage'

export interface Zahlen {
  ausgezaehlt: boolean
  jaProzent: number | null
  ja: number | null
  nein: number | null
  beteiligung: number | null
}

/**
 * The two Vorlagen a tie-break decides between. Only on a `stichfrage`, and
 * only where both were found; null otherwise.
 */
export interface Paar {
  initiative: string
  gegenentwurf: string
}

export interface EidgVorlage {
  vorlagenId: string
  titel: string
  form: Vorlagenform
  reihenfolge: number
  paar: Paar | null
  beendet: boolean
  /** null while not finished */
  angenommen: boolean | null
  doppeltesMehr: boolean
  /** Whole cantons plus half cantons as 0.5. */
  staendeJa: number | null
  staendeNein: number | null
  schweiz: Zahlen
  /** Abbreviation ('BL' | 'BS' | 'SO') → figures, only the wanted cantons. */
  kantone: Record<string, Zahlen>
  /** BFS → figures, only the wanted municipalities. */
  gemeinden: Record<string, Zahlen>
}

export interface KantVorlage {
  vorlagenId: string
  kanton: string
  titel: string
  form: Vorlagenform
  reihenfolge: number
  paar: Paar | null
  beendet: boolean
  angenommen: boolean | null
  kantonZahlen: Zahlen
  gemeinden: Record<string, Zahlen>
}

export interface Lesung<T> {
  zustand: 'gelesen' | 'keine' | 'fehler'
  /** The file's own `timestamp`, Swiss local time without offset. */
  stand: string | null
  vorlagen: T[]
}

export interface Wunsch {
  /** Canton number → abbreviation, e.g. `new Map([['11','SO'],['12','BS'],['13','BL']])`. */
  kantone: ReadonlyMap<string, string>
  bfs: ReadonlySet<string>
}

/** Where a reader's reason for a failure goes — the log, never the caller. */
export interface Protokoll {
  warn(meldung: string): void
}

type Roh = Record<string, unknown>

function alsObjekt(wert: unknown): Roh | null {
  return typeof wert === 'object' && wert !== null ? (wert as Roh) : null
}

function liste(wert: unknown): unknown[] {
  return Array.isArray(wert) ? wert : []
}

function zahl(wert: unknown): number | null {
  return typeof wert === 'number' && Number.isFinite(wert) ? wert : null
}

function text(wert: unknown): string | null {
  return typeof wert === 'string' && wert.trim() !== '' ? wert.trim() : null
}

function kennung(wert: unknown): string | null {
  if (typeof wert === 'number' && Number.isFinite(wert)) return String(wert)
  return text(wert)
}

/** Pseudo units (the Swiss abroad, 9010…9250) are no municipality. */
function istPseudo(bfs: string): boolean {
  return Number(bfs) >= 9000
}

const SPRACHEN = ['de', 'fr', 'it', 'rm']

/** German, else French, Italian, Romansh — measured: a German title is not guaranteed in kant. */
function titelAus(v: Roh): string | null {
  const titel = liste(v['vorlagenTitel'])
    .map(alsObjekt)
    .filter((t): t is Roh => t !== null)
  for (const sprache of SPRACHEN) {
    const t = titel.find((x) => x['langKey'] === sprache)
    const wert = t ? text(t['text']) : null
    if (wert !== null) return wert
  }
  return null
}

/** Figures of an area. `gemeinde`: without the area fully counted, none at all. */
function zahlenAus(resultat: unknown, gemeinde: boolean): Zahlen {
  const r = alsObjekt(resultat)
  const ausgezaehlt = r?.['gebietAusgezaehlt'] === true
  if (gemeinde && !ausgezaehlt)
    return {
      ausgezaehlt: false,
      jaProzent: null,
      ja: null,
      nein: null,
      beteiligung: null
    }
  return {
    ausgezaehlt,
    jaProzent: zahl(r?.['jaStimmenInProzent']),
    ja: zahl(r?.['jaStimmenAbsolut']),
    nein: zahl(r?.['neinStimmenAbsolut']),
    beteiligung: zahl(r?.['stimmbeteiligungInProzent'])
  }
}

function gemeindenAus(
  roh: unknown,
  wunsch: Wunsch,
  ziel: Record<string, Zahlen>
): void {
  for (const eintrag of liste(roh)) {
    const g = alsObjekt(eintrag)
    const bfs = kennung(g?.['geoLevelnummer'])
    if (g === null || bfs === null || istPseudo(bfs) || !wunsch.bfs.has(bfs))
      continue
    ziel[bfs] = zahlenAus(g['resultat'], true)
  }
}

/** eidg `vorlagenArtId`: 4 initiative with counter-proposal, 5 counter-proposal, 6 tie-break. */
function formAusArt(art: unknown): Vorlagenform {
  if (art === 4) return 'initiative_mit_gegenentwurf'
  if (art === 5) return 'gegenentwurf'
  if (art === 6) return 'stichfrage'
  return 'vorlage'
}

function angenommenAus(v: Roh, beendet: boolean): boolean | null {
  const a = v['vorlageAngenommen']
  return beendet && typeof a === 'boolean' ? a : null
}

function staende(s: Roh | null, ganz: string, halb: string): number | null {
  const g = zahl(s?.[ganz])
  const h = zahl(s?.[halb])
  return g === null || h === null ? null : g + h / 2
}

interface Glied {
  id: string
  form: Vorlagenform
  reihenfolge: number
  /** The main Vorlage this one belongs to — delivered, or found by `kantFormen`. */
  haupt: string | null
}

/**
 * Which two Vorlagen each tie-break decides between. The counter-proposal is
 * the one sharing the tie-break's main Vorlage, else the one displayed
 * directly before it; the initiative is the main Vorlage of either, else the
 * one displayed directly before the counter-proposal. Measured on every trio
 * of 2024–2026 (eidg 6821–6823 by `hauptvorlagenId`; BL, BS, ZG, ZH, LU, BE
 * by display order). A tie-break without both stays unpaired — the graphic
 * then gives no verdict rather than a guessed one.
 */
function paare(glieder: Glied[]): Map<string, Paar> {
  const gefunden = new Map<string, Paar>()
  const art = (form: Vorlagenform) => glieder.filter((g) => g.form === form)
  for (const s of art('stichfrage')) {
    const gegen =
      art('gegenentwurf').find(
        (g) => s.haupt !== null && g.haupt === s.haupt
      ) ?? art('gegenentwurf').find((g) => g.reihenfolge === s.reihenfolge - 1)
    if (!gegen) continue
    const initiativen = art('initiative_mit_gegenentwurf')
    const initiative =
      initiativen.find((i) => i.id === s.haupt) ??
      initiativen.find((i) => i.id === gegen.haupt) ??
      initiativen.find((i) => i.reihenfolge === gegen.reihenfolge - 1)
    if (initiative)
      gefunden.set(s.id, { initiative: initiative.id, gegenentwurf: gegen.id })
  }
  return gefunden
}

/** The federal file, cut to the wanted cantons and municipalities. Pure. */
export function parseEidg(
  payload: unknown,
  wunsch: Wunsch
): { stand: string | null; vorlagen: EidgVorlage[] } {
  const p = alsObjekt(payload)
  const vorlagen: EidgVorlage[] = []
  const haupt = new Map<string, string | null>()
  liste(alsObjekt(p?.['schweiz'])?.['vorlagen']).forEach((eintrag, i) => {
    const v = alsObjekt(eintrag)
    const vorlagenId = kennung(v?.['vorlagenId'])
    const titel = v ? titelAus(v) : null
    if (v === null || vorlagenId === null || titel === null) return
    const beendet = v['vorlageBeendet'] === true
    const s = alsObjekt(v['staende'])
    const kantone: Record<string, Zahlen> = {}
    const gemeinden: Record<string, Zahlen> = {}
    for (const k of liste(v['kantone'])) {
      const kanton = alsObjekt(k)
      if (kanton === null) continue
      const nummer = kennung(kanton['geoLevelnummer'])
      const kuerzel = nummer === null ? undefined : wunsch.kantone.get(nummer)
      if (kuerzel !== undefined)
        kantone[kuerzel] = zahlenAus(kanton['resultat'], false)
      gemeindenAus(kanton['gemeinden'], wunsch, gemeinden)
    }
    haupt.set(vorlagenId, kennung(v['hauptvorlagenId']))
    vorlagen.push({
      vorlagenId,
      titel,
      form: formAusArt(v['vorlagenArtId']),
      reihenfolge: zahl(v['reihenfolgeAnzeige']) ?? i,
      paar: null,
      beendet,
      angenommen: angenommenAus(v, beendet),
      doppeltesMehr: v['doppeltesMehr'] === true,
      staendeJa: staende(s, 'jaStaendeGanz', 'jaStaendeHalb'),
      staendeNein: staende(s, 'neinStaendeGanz', 'neinStaendeHalb'),
      schweiz: zahlenAus(v['resultat'], false),
      kantone,
      gemeinden
    })
  })
  vorlagen.sort((a, b) => a.reihenfolge - b.reihenfolge)
  const gepaart = paare(
    vorlagen.map((v) => ({
      id: v.vorlagenId,
      form: v.form,
      reihenfolge: v.reihenfolge,
      haupt: haupt.get(v.vorlagenId) ?? null
    }))
  )
  for (const v of vorlagen) v.paar = gepaart.get(v.vorlagenId) ?? null
  return { stand: text(p?.['timestamp']), vorlagen }
}

// HEURISTIC, declared: the kant file's `vorlagenArtId` is 0 on every Vorlage
// (300 of 300 measured) and `hauptvorlagenId` follows three conventions over
// the years, so the FORM comes from the title — «…: Stichfrage», «…:
// Gegenvorschlag», «Gegenvorschlag des Grossen Rates …», «Stichfrage zu
// Initiative und Gegenvorschlag». The main question of a trio is the one a
// counter-proposal points to (`hauptvorlagenId`, from 2026-09-27) — and where
// the file delivers that field, it alone decides: a counter-proposal that
// points to ITSELF (ZH 27.09.2026, LU on its stand-alone Vorlagen) or to an
// id the file does not carry has no main Vorlage, and nothing is guessed.
// Only where the field is empty: the one whose title the counter-proposal
// starts with (BL), else the one displayed directly before it (BS:
// initiative n, counter-proposal n+1).
function formAusTitel(titel: string): Vorlagenform {
  if (/stichfrage/i.test(titel)) return 'stichfrage'
  if (/gegenvorschlag|gegenentwurf/i.test(titel)) return 'gegenentwurf'
  return 'vorlage'
}

interface KantRoh {
  id: string
  titel: string
  reihenfolge: number
  haupt: string | null
  v: Roh
}

/** The forms, and for each counter-proposal the main Vorlage it was found to belong to. */
function kantFormen(roh: KantRoh[]): {
  formen: Map<string, Vorlagenform>
  haupt: Map<string, string>
} {
  const formen = new Map(roh.map((r) => [r.id, formAusTitel(r.titel)]))
  const gefunden = new Map<string, string>()
  for (const g of roh) {
    if (formen.get(g.id) !== 'gegenentwurf') continue
    const haupt =
      g.haupt !== null
        ? roh.find((m) => m.id === g.haupt && m.id !== g.id)
        : (roh.find(
            (m) =>
              m.id !== g.id &&
              formen.get(m.id) === 'vorlage' &&
              g.titel.startsWith(m.titel)
          ) ??
          roh.find(
            (m) =>
              m.reihenfolge === g.reihenfolge - 1 &&
              formen.get(m.id) === 'vorlage'
          ))
    if (haupt && formen.get(haupt.id) === 'vorlage') {
      formen.set(haupt.id, 'initiative_mit_gegenentwurf')
      gefunden.set(g.id, haupt.id)
    }
  }
  return { formen, haupt: gefunden }
}

/** The cantonal file, only the wanted cantons, cut to the wanted municipalities. Pure. */
export function parseKant(
  payload: unknown,
  wunsch: Wunsch
): { stand: string | null; vorlagen: KantVorlage[] } {
  const p = alsObjekt(payload)
  const vorlagen: KantVorlage[] = []
  for (const k of liste(p?.['kantone'])) {
    const kanton = alsObjekt(k)
    const nummer = kennung(kanton?.['geoLevelnummer'])
    const kuerzel = nummer === null ? undefined : wunsch.kantone.get(nummer)
    if (kanton === null || kuerzel === undefined) continue
    const roh: KantRoh[] = []
    liste(kanton['vorlagen']).forEach((eintrag, i) => {
      const v = alsObjekt(eintrag)
      const id = kennung(v?.['vorlagenId'])
      const titel = v ? titelAus(v) : null
      if (v === null || id === null || titel === null) return
      roh.push({
        id,
        titel,
        reihenfolge: zahl(v['reihenfolgeAnzeige']) ?? i,
        haupt: kennung(v['hauptvorlagenId']),
        v
      })
    })
    const { formen, haupt } = kantFormen(roh)
    const gepaart = paare(
      roh.map((r) => ({
        id: r.id,
        form: formen.get(r.id) ?? 'vorlage',
        reihenfolge: r.reihenfolge,
        haupt: haupt.get(r.id) ?? r.haupt
      }))
    )
    for (const r of roh) {
      const beendet = r.v['vorlageBeendet'] === true
      const gemeinden: Record<string, Zahlen> = {}
      gemeindenAus(r.v['gemeinden'], wunsch, gemeinden)
      vorlagen.push({
        vorlagenId: r.id,
        kanton: kuerzel,
        titel: r.titel,
        form: formen.get(r.id) ?? 'vorlage',
        reihenfolge: r.reihenfolge,
        paar: gepaart.get(r.id) ?? null,
        beendet,
        angenommen: angenommenAus(r.v, beendet),
        kantonZahlen: zahlenAus(r.v['resultat'], false),
        gemeinden
      })
    }
  }
  return { stand: text(p?.['timestamp']), vorlagen }
}

type Datei =
  | { zustand: 'keine' }
  | { zustand: 'fehler' }
  | { zustand: 'gelesen'; payload: unknown }

/** About five times the largest file measured (6.2 MB). */
export const HOECHSTENS_BYTES = 30 * 1024 * 1024

function fehlerName(e: unknown): string {
  return e instanceof Error ? e.name : typeof e
}

/**
 * One file: 403/404 → «keine», anything else that is not a JSON body →
 * «fehler». Never throws; the reason goes to the log in English.
 */
async function holeDatei(
  url: string,
  doFetch: OdsFetch,
  protokoll?: Protokoll
): Promise<Datei> {
  let antwort: Response
  try {
    antwort = await doFetch(url)
  } catch (e) {
    protokoll?.warn(`voteinfo: request failed (${fehlerName(e)}) for ${url}`)
    return { zustand: 'fehler' }
  }
  if (antwort.status === 403 || antwort.status === 404)
    return { zustand: 'keine' }
  if (!antwort.ok) {
    protokoll?.warn(`voteinfo: status ${antwort.status} for ${url}`)
    return { zustand: 'fehler' }
  }
  // A ceiling on what is parsed inside the Directus process (largest
  // measured: the eidg file of 2026-03-08, 6.2 MB). A declared length over it
  // is refused before a byte is read; the body itself is COUNTED as it
  // arrives, so the ceiling also holds for a chunked or compressed answer
  // (fetch hands out the decoded bytes).
  const laenge = Number(antwort.headers?.get('content-length') ?? NaN)
  if (Number.isFinite(laenge) && laenge > HOECHSTENS_BYTES) {
    protokoll?.warn(`voteinfo: body of ${laenge} bytes refused for ${url}`)
    await antwort.body?.cancel().catch(() => undefined)
    return { zustand: 'fehler' }
  }
  let text: string
  try {
    const gelesen = await leseHoechstens(antwort, HOECHSTENS_BYTES)
    if (gelesen === null) {
      protokoll?.warn(
        `voteinfo: body exceeded ${HOECHSTENS_BYTES} bytes, refused for ${url}`
      )
      return { zustand: 'fehler' }
    }
    text = gelesen
  } catch (e) {
    const abgebrochen =
      e instanceof Error &&
      (e.name === 'TimeoutError' || e.name === 'AbortError')
    protokoll?.warn(
      abgebrochen
        ? `voteinfo: body read aborted or timed out (${fehlerName(e)}) for ${url}`
        : `voteinfo: body could not be read (${fehlerName(e)}) for ${url}`
    )
    return { zustand: 'fehler' }
  }
  try {
    return { zustand: 'gelesen', payload: JSON.parse(text) as unknown }
  } catch (e) {
    protokoll?.warn(`voteinfo: body is not JSON (${fehlerName(e)}) for ${url}`)
    return { zustand: 'fehler' }
  }
}

/**
 * The body as text, or null once more than `hoechstens` bytes arrived — the
 * read is then cancelled, so the rest is never downloaded.
 */
async function leseHoechstens(
  antwort: Response,
  hoechstens: number
): Promise<string | null> {
  const leser = antwort.body?.getReader()
  if (leser === undefined) return ''
  const stuecke: Uint8Array[] = []
  let summe = 0
  for (;;) {
    const { done, value } = await leser.read()
    if (done) break
    summe += value.byteLength
    if (summe > hoechstens) {
      await leser.cancel().catch(() => undefined)
      return null
    }
    stuecke.push(value)
  }
  const alles = new Uint8Array(summe)
  let stelle = 0
  for (const s of stuecke) {
    alles.set(s, stelle)
    stelle += s.byteLength
  }
  return new TextDecoder().decode(alles)
}

function ungelesen<T>(zustand: 'keine' | 'fehler'): Lesung<T> {
  return { zustand, stand: null, vorlagen: [] }
}

function hatListe(payload: unknown, pfad: string[]): boolean {
  let wert: unknown = payload
  for (const schritt of pfad) wert = alsObjekt(wert)?.[schritt]
  return Array.isArray(wert)
}

export async function liesEidg(
  basis: string,
  datum: string,
  wunsch: Wunsch,
  doFetch: OdsFetch,
  protokoll?: Protokoll
): Promise<Lesung<EidgVorlage>> {
  const url = bundUrl(basis, datum)
  const datei = await holeDatei(url, doFetch, protokoll)
  if (datei.zustand !== 'gelesen') return ungelesen(datei.zustand)
  if (!hatListe(datei.payload, ['schweiz', 'vorlagen'])) {
    protokoll?.warn(
      `voteinfo: unexpected shape (no schweiz.vorlagen) for ${url}`
    )
    return ungelesen('fehler')
  }
  return { zustand: 'gelesen', ...parseEidg(datei.payload, wunsch) }
}

export async function liesKant(
  basis: string,
  datum: string,
  wunsch: Wunsch,
  doFetch: OdsFetch,
  protokoll?: Protokoll
): Promise<Lesung<KantVorlage>> {
  const url = kantUrl(basis, datum)
  const datei = await holeDatei(url, doFetch, protokoll)
  if (datei.zustand !== 'gelesen') return ungelesen(datei.zustand)
  if (!hatListe(datei.payload, ['kantone'])) {
    protokoll?.warn(`voteinfo: unexpected shape (no kantone) for ${url}`)
    return ungelesen('fehler')
  }
  return { zustand: 'gelesen', ...parseKant(datei.payload, wunsch) }
}

/**
 * The communal file through kommunal.ts's own parser — the same rule the
 * vote desk applies (only a lone main question is `lesbar`) — with the
 * file's timestamp beside it, which `liesKommunal` does not hand out.
 */
export async function liesKommunaleLesung(
  basis: string,
  datum: string,
  bfsNummern: readonly string[],
  doFetch: OdsFetch,
  protokoll?: Protokoll
): Promise<Lesung<KommunaleVorlage>> {
  const url = kommunalUrl(basis, datum)
  const datei = await holeDatei(url, doFetch, protokoll)
  if (datei.zustand !== 'gelesen') return ungelesen(datei.zustand)
  if (!hatListe(datei.payload, ['kantone'])) {
    protokoll?.warn(`voteinfo: unexpected shape (no kantone) for ${url}`)
    return ungelesen('fehler')
  }
  try {
    return {
      zustand: 'gelesen',
      stand: text(alsObjekt(datei.payload)?.['timestamp']),
      vorlagen: parseKommunal(datei.payload, bfsNummern)
    }
  } catch (e) {
    protokoll?.warn(
      `voteinfo: communal file unreadable (${fehlerName(e)}) for ${url}`
    )
    return ungelesen('fehler')
  }
}
