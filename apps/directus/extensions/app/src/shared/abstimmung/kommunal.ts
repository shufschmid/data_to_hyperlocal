import type { OdsFetch } from '../ods'

// The communal Vorlagen of a vote day — what a municipality decided for itself.
//
// Neither the canton's live publication nor dataset 11990 carries them
// (measured on the vote Sunday of 29 November 2026: six Vorlagen, all of Bund
// and canton, while Allschwil and Binningen each voted on a matter of their
// own). They flow into VoteInfo instead — the Landeskanzlei's own words to the
// municipalities: «Nutzung durch die Gemeinden BL ab November 2026 möglich» —
// and VoteInfo publishes them as open data on the host this module's
// neighbour `bund.ts` already reads: one static JSON file per vote day, every
// canton in it, no key. The catalogue lists it on opendata.swiss
// («Echtzeitdaten am Wahl- und Abstimmungstag … kommunale und regionale
// Sachgeschäfte und Wahlen»).
//
// Measured on that Sunday at 13:40: 27 canton entries, seven with content,
// 105 Vorlagen; for Baselland three (Allschwil, Binningen, Liestal), each
// `vorlageBeendet` hours before the canton's own figures were final.
//
// **A Vorlage is assigned by the BFS number it carries, never by a name and
// never by canton** — so a Riehen matter arrives the day Basel-Stadt delivers,
// through the same door as an Allschwil one.
//
// **Only a single yes/no question is read.** The file also carries
// counter-proposals, tie-break questions and elections (measured: 4, 4 and 8
// of the 105). Those are NAMED — `lesbar: false` — and never interpreted: a
// Stichfrage read as a plain yes is the kind of error no reader could catch.

/** Where the files live — a row setting (`konfiguration.abstimmungen_kommunal`), this is the measured value. */
export const KOMMUNAL_BASIS = 'https://ogd-static.voteinfo-app.ch/v4/ogd'

export function kommunalUrl(basis: string, datum: string): string {
  return `${basis}/kommunale_resultate_${datum.replace(/-/g, '_')}.json`
}

/** The files' address of a portal, where its row names one. */
export function kommunalBasisAus(konfiguration: unknown): string | null {
  if (typeof konfiguration !== 'object' || konfiguration === null) return null
  const wert = (konfiguration as Record<string, unknown>)[
    'abstimmungen_kommunal'
  ]
  return typeof wert === 'string' && /^https:\/\//.test(wert.trim())
    ? wert.trim().replace(/\/$/, '')
    : null
}

export interface KommunaleVorlage {
  /** The municipality's BFS number — the only thing a Vorlage is assigned by. */
  bfs: string
  gemeinde: string
  vorlagenId: string
  titel: string
  /** The file's own words for what this is: «Abstimmung / Vorlage / Hauptvorlage (A)». */
  form: string
  /** A vote, a main question, alone in its group — the one shape this reader interprets. */
  lesbar: boolean
  /** Finished at the source AND the whole area counted. Anything less is no result. */
  beendet: boolean
  angenommen: boolean | null
  ja: number | null
  nein: number | null
  prozentJa: number | null
  beteiligung: number | null
  stimmberechtigte: number | null
  /** When the municipality reported, as the file prints it. */
  stand: string | null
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

type Roh = Record<string, unknown>

function alsObjekt(wert: unknown): Roh | null {
  return typeof wert === 'object' && wert !== null ? (wert as Roh) : null
}

function titelAus(vorlage: Roh): string | null {
  const titel = vorlage['vorlagenTitel']
  if (!Array.isArray(titel)) return null
  for (const eintrag of titel) {
    const t = alsObjekt(eintrag)
    if (t !== null && t['langKey'] === 'de') return text(t['text'])
  }
  return null
}

/** The GEMEINDE level of the file. Districts and regions carry other numbers and are not ours. */
const EBENE_GEMEINDE = 3
/** `geschaeftsTypId` of a vote; elections carry others. */
const TYP_ABSTIMMUNG = 1
/** `geschaeftsSubTypId` of the main question; 2 is the counter-proposal, 3 the tie-break. */
const SUBTYP_HAUPTVORLAGE = 1

/**
 * Every Vorlage of the file that belongs to one of the given municipalities.
 *
 * Pure. An entry without a number, an id or a title is dropped — there is
 * nothing to say about it, and nothing it could be confused with.
 */
export function parseKommunal(
  payload: unknown,
  bfsNummern: readonly string[]
): KommunaleVorlage[] {
  const kantone = alsObjekt(payload)?.['kantone']
  if (!Array.isArray(kantone)) return []
  const unsere = new Set(bfsNummern)
  const liste: KommunaleVorlage[] = []

  for (const kanton of kantone) {
    const vorlagen = alsObjekt(kanton)?.['vorlagen']
    if (!Array.isArray(vorlagen)) continue

    // How many entries share a main question: a Hauptvorlage with a
    // counter-proposal beside it is not a plain yes/no any more.
    const jeHauptvorlage = new Map<string, number>()
    for (const eintrag of vorlagen) {
      const haupt = kennung(alsObjekt(eintrag)?.['hauptvorlagenId'])
      if (haupt !== null)
        jeHauptvorlage.set(haupt, (jeHauptvorlage.get(haupt) ?? 0) + 1)
    }

    for (const eintrag of vorlagen) {
      const v = alsObjekt(eintrag)
      if (v === null) continue
      if (v['geoLevelLevel'] !== EBENE_GEMEINDE) continue
      const bfs = kennung(v['geoLevelnummer'])
      if (bfs === null || !unsere.has(bfs)) continue
      const vorlagenId = kennung(v['vorlagenId'])
      const titel = titelAus(v)
      if (vorlagenId === null || titel === null) continue

      const haupt = kennung(v['hauptvorlagenId']) ?? vorlagenId
      const resultat = alsObjekt(v['resultat'])
      const gemeinden = Array.isArray(v['gemeinden']) ? v['gemeinden'] : []
      const eigene = gemeinden
        .map((g) => alsObjekt(g))
        .find((g) => g !== null && kennung(g['geoLevelnummer']) === bfs)
      const angenommen = v['vorlageAngenommen']

      liste.push({
        bfs,
        gemeinde: text(v['geoLevelname']) ?? bfs,
        vorlagenId,
        titel,
        form: [text(v['geschaeftsTyp']), text(v['geschaeftsSubTyp'])]
          .filter((t): t is string => t !== null)
          .join(' / '),
        lesbar:
          v['geschaeftsTypId'] === TYP_ABSTIMMUNG &&
          v['geschaeftsSubTypId'] === SUBTYP_HAUPTVORLAGE &&
          (jeHauptvorlage.get(haupt) ?? 1) === 1,
        beendet:
          v['vorlageBeendet'] === true &&
          resultat?.['gebietAusgezaehlt'] === true,
        angenommen: typeof angenommen === 'boolean' ? angenommen : null,
        ja: zahl(resultat?.['jaStimmenAbsolut']),
        nein: zahl(resultat?.['neinStimmenAbsolut']),
        prozentJa: zahl(resultat?.['jaStimmenInProzent']),
        beteiligung: zahl(resultat?.['stimmbeteiligungInProzent']),
        stimmberechtigte: zahl(resultat?.['anzahlStimmberechtigte']),
        stand: text(alsObjekt(eigene?.['resultat'])?.['timestamp'])
      })
    }
  }

  return liste
}

/**
 * The day's communal Vorlagen of the given municipalities, or null when
 * VoteInfo publishes no file for that day.
 *
 * «No file» is 404 or 403: the host is a static bucket and answers 403 for a
 * key that does not exist (measured 29.11.2026). A real refusal of the host
 * would not hide behind that — the Bund's file is read from the same host in
 * the same run and fails loudly.
 */
export async function liesKommunal(
  basis: string,
  datum: string,
  bfsNummern: readonly string[],
  doFetch: OdsFetch
): Promise<KommunaleVorlage[] | null> {
  const antwort = await doFetch(kommunalUrl(basis, datum))
  if (antwort.status === 404 || antwort.status === 403) return null
  if (!antwort.ok)
    throw new Error(`voteinfo-app.ch antwortete ${antwort.status}`)
  return parseKommunal(await antwort.json(), bfsNummern)
}
