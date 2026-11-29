import { completeJson, ClaudeFormatError } from '../shared/claude'
import { defaultFetch, type OdsFetch } from '../shared/ods'
import { kommunalBasisAus, liesKommunal } from '../shared/abstimmung/kommunal'
import {
  faktenFuer,
  KommunaleVorlageOffen,
  type Abstimmungszeile
} from '../endpoints/redaktion/abstimmung'
import {
  abstimmungsAttributionsWarnung,
  linkWarnungen,
  parseAbstimmungsmeldung,
  zeitWarnungen
} from './abstimmung'
import {
  buildTagesPrompt,
  buildTagesRevision,
  bundWarnungenTag,
  datengrundlageTag,
  kommunalFuer,
  kommunalLueckenTag,
  kommunalWarnungenTag,
  mitTagesQuelle,
  OHNE_KOMMUNAL,
  stichfragenWarnungenTag,
  tagesFakten,
  TAGES_SYSTEM_PROMPT,
  zahlWarnungenTag,
  type BundErgebnis,
  type KommunalLesung,
  type KommunalUrteil,
  type TagesFakten
} from './abstimmungstag'
import {
  eigeneFelder,
  ergaenzungsHinweis,
  herkunftFelder,
  OHNE_BEITRAG,
  type RedaktionsBeitrag
} from './ergaenzung'
import type { Gemeinde } from '../types/schema'

// The one path from a vote day's stored rows to a summary Meldung — shared by
// the button (`POST /redaktion/abstimmungen/:id/meldung`) and by the Sunday
// run, which writes the drafts by itself once every covered municipality is
// counted (the newsroom's words of 27 September 2026: the newsroom fetches the
// data itself, and when it is there it generates the proposals).
//
// Like the Gemeindeseiten drafts it teaches nothing; an editor publishes,
// revises (and names the most interesting Vorlagen) or discards.

interface ItemsServiceLike {
  readByQuery(query: Record<string, unknown>): Promise<unknown[]>
  readOne(key: string, query?: Record<string, unknown>): Promise<unknown>
  createOne(payload: Record<string, unknown>): Promise<string | number>
  updateOne(
    key: string,
    payload: Record<string, unknown>
  ): Promise<string | number>
}

export interface TagesKontext {
  abstimmungen: ItemsServiceLike
  gemeinden: ItemsServiceLike
  meldungen: ItemsServiceLike
  regeln: readonly string[]
}

/** The stored fields a day summary is built from. */
export const TAGES_FELDER = [
  'id',
  'vote_id',
  'datum',
  'titel',
  'ebene',
  'teile',
  'gemeindezahlen',
  'gemeinden_total',
  'gemeinden_ausgezaehlt',
  'ausgezaehlt',
  'stichfrage_gilt',
  'stichfrage_grund',
  'vergleich',
  'quelle_url',
  'bund'
] as const

type Tageszeile = Abstimmungszeile & { bund?: BundErgebnis | null }

/** Every Vorlage of the day, sorted by `vote_id` — the first one carries the article's foreign key. */
export async function ladeTag(
  abstimmungen: ItemsServiceLike,
  datum: string
): Promise<Tageszeile[]> {
  return (await abstimmungen.readByQuery({
    filter: { datum: { _eq: datum } },
    fields: [...TAGES_FELDER],
    sort: ['vote_id'],
    limit: -1
  })) as Tageszeile[]
}

/**
 * The day's facts for one municipality. Throws the refusals of `faktenFuer`
 * — a municipality still counting ANY Vorlage has no result that day.
 */
export function tagesFaktenAus(
  zeilen: readonly Tageszeile[],
  gemeinde: Pick<Gemeinde, 'name' | 'bfs_nummer'>,
  /** The editor's additions (`redaktion/ergaenzung.ts`), or null. */
  ergaenzung: string | null = null,
  /** The municipality's own Vorlagen of the day and what is missing of them (`kommunalFuer`, or `kommunalAus` on a revision). */
  kommunal: Pick<KommunalUrteil, 'fakten' | 'warnungen'> = OHNE_KOMMUNAL
): TagesFakten {
  return {
    ...tagesFakten(
      zeilen.map((zeile) => ({
        fakten: faktenFuer({ zeile, gemeinde }),
        bund: zeile.bund ?? null
      }))
    ),
    ergaenzung,
    kommunal: kommunal.fakten,
    kommunalWarnungen: kommunal.warnungen
  }
}

/**
 * Reads the day's communal file for the given municipalities and says which
 * of the four states it came to. Never throws: a file that cannot be read
 * must not cost the day its summaries — it costs them the communal part, and
 * every draft says so.
 */
export async function leseKommunal(
  basis: string | null,
  datum: string,
  bfsNummern: readonly string[],
  doFetch: OdsFetch = defaultFetch
): Promise<KommunalLesung> {
  if (basis === null) return { status: 'aus' }
  try {
    const vorlagen = await liesKommunal(basis, datum, bfsNummern, doFetch)
    return vorlagen === null
      ? { status: 'keine' }
      : { status: 'gelesen', vorlagen }
  } catch (fehler) {
    return {
      status: 'fehler',
      grund: fehler instanceof Error ? fehler.message : 'Unbekannter Fehler'
    }
  }
}

/**
 * The same, for a caller that has no source row in hand (the button): the
 * address is the first one an active portal names
 * (`quellen.konfiguration.abstimmungen_kommunal`).
 */
export async function ladeKommunal(
  quellen: Pick<ItemsServiceLike, 'readByQuery'>,
  datum: string,
  bfsNummern: readonly string[],
  doFetch: OdsFetch = defaultFetch
): Promise<KommunalLesung> {
  const zeilen = (await quellen.readByQuery({
    filter: { aktiv: { _eq: true }, typ: { _eq: 'ods' } },
    fields: ['konfiguration'],
    limit: 50
  })) as Array<{ konfiguration: unknown }>
  const basis =
    zeilen
      .map((zeile) => kommunalBasisAus(zeile.konfiguration))
      .find((wert): wert is string => wert !== null) ?? null
  return leseKommunal(basis, datum, bfsNummern, doFetch)
}

export interface Tagesentwurf {
  bericht: { titel: string; lead: string; text: string }
  warnungen: string[]
}

/**
 * The budget of one summary. The cap carries the model's thinking as well as
 * the answer, and 1800 was sized for the four Vorlagen of 27 September 2026:
 * on 29 November — six Vorlagen, the text ordered by level — one call in
 * seven stopped at it (measured in a dry run against that day's real rows),
 * which costs a municipality its draft for a run. The newsroom lowers it per
 * purpose in «Kosten» where the card shows room.
 */
const TAGESMELDUNG_MAX_TOKENS = 4000

async function schreibe(prompt: string): Promise<unknown> {
  try {
    return await completeJson<unknown>({
      zweck: 'abstimmungen:tagesmeldung',
      system: TAGES_SYSTEM_PROMPT,
      prompt,
      maxTokens: TAGESMELDUNG_MAX_TOKENS
    })
  } catch (fehler) {
    // One second attempt at unparseable JSON, the Gemeindeseiten lesson: the
    // run writes these unattended. A purpose of its own, so «Kosten» shows
    // how often it fires.
    if (!(fehler instanceof ClaudeFormatError)) throw fehler
    return completeJson<unknown>({
      zweck: 'abstimmungen:tagesmeldung:json-wiederholung',
      system: TAGES_SYSTEM_PROMPT,
      prompt,
      maxTokens: TAGESMELDUNG_MAX_TOKENS
    })
  }
}

/** One summary, written and measured against what it was handed. */
export async function schreibeTagesmeldung(
  fakten: TagesFakten,
  prompt: string
): Promise<Tagesentwurf> {
  let bericht = parseAbstimmungsmeldung(await schreibe(prompt))
  let attribution = abstimmungsAttributionsWarnung(
    `${bericht.lead} ${bericht.text}`
  )
  if (attribution !== null) {
    bericht = parseAbstimmungsmeldung(
      await schreibe(
        buildTagesRevision(
          fakten,
          bericht,
          'Nenne den Kanton Basel-Landschaft im Fliesstext als Quelle des Ergebnisses, etwa "nach dem amtlichen Ergebnis des Kantons".'
        )
      )
    )
    attribution = abstimmungsAttributionsWarnung(
      `${bericht.lead} ${bericht.text}`
    )
  }
  const alles = `${bericht.titel} ${bericht.lead} ${bericht.text}`
  return {
    bericht,
    warnungen: [
      ...zeitWarnungen(alles),
      ...zahlWarnungenTag(alles, fakten),
      ...linkWarnungen(alles),
      ...stichfragenWarnungenTag(alles, fakten),
      ...bundWarnungenTag(fakten),
      ...kommunalWarnungenTag(alles, fakten),
      ...kommunalLueckenTag(fakten),
      ...(attribution === null ? [] : [attribution]),
      ...ergaenzungsHinweis(fakten)
    ]
  }
}

export function tagesMeldungsfelder(
  entwurf: Tagesentwurf,
  fakten: TagesFakten
): Record<string, unknown> {
  return {
    titel: entwurf.bericht.titel,
    lead: entwurf.bericht.lead,
    text: mitTagesQuelle(entwurf.bericht.text, fakten),
    zeit_warnungen: entwurf.warnungen.length > 0 ? entwurf.warnungen : null,
    verarbeitung: 'idle',
    anweisung: null,
    fehler: null
  }
}

/** The article of this municipality for this day, if one exists (any Vorlage of the day, not discarded). */
export async function vorhandeneTagesmeldung(
  meldungen: ItemsServiceLike,
  zeilen: readonly { id: string }[],
  gemeindeId: string
): Promise<string | null> {
  if (zeilen.length === 0) return null
  const treffer = (await meldungen.readByQuery({
    filter: {
      abstimmung: { _in: zeilen.map((z) => z.id) },
      gemeinde: { _eq: gemeindeId },
      status: { _neq: 'verworfen' }
    },
    fields: ['id'],
    limit: 1
  })) as { id: string }[]
  return treffer[0]?.id ?? null
}

/**
 * Writes and stores one day summary. The caller checked that none exists.
 * `beitrag` is what the editor adds (`redaktion/ergaenzung.ts`); the Sunday
 * run never adds anything.
 */
export async function legeTagesmeldungAn(
  kontext: TagesKontext,
  zeilen: readonly Tageszeile[],
  gemeinde: Pick<Gemeinde, 'id' | 'name' | 'bfs_nummer'>,
  beitrag: RedaktionsBeitrag = OHNE_BEITRAG,
  /** The municipality's own Vorlagen of the day (`kommunalFuer`). */
  kommunal: KommunalUrteil = OHNE_KOMMUNAL
): Promise<{ meldung: string; warnungen: string[] }> {
  const erste = zeilen[0]
  if (erste === undefined) throw new Error('Ein Abstimmungstag ohne Vorlage.')
  // The rule of the whole feed, one level down: while the municipality counts
  // a Vorlage of its own, its day has no result.
  if (kommunal.zaehltNoch) throw new KommunaleVorlageOffen()
  const fakten = tagesFaktenAus(zeilen, gemeinde, beitrag.ergaenzung, kommunal)

  if (beitrag.eigene !== null) {
    const felder = eigeneFelder(beitrag.eigene, (text) =>
      mitTagesQuelle(text, fakten)
    )
    // A text by hand is not measured against the communal figures, but what
    // the reader could not hand over is still said on it.
    const warnungen = [
      ...((felder['zeit_warnungen'] as string[] | null) ?? []),
      ...kommunalLueckenTag(fakten)
    ]
    const meldung = (await kontext.meldungen.createOne({
      abstimmung: erste.id,
      gemeinde: gemeinde.id,
      ...felder,
      zeit_warnungen: warnungen.length > 0 ? warnungen : null,
      datengrundlage: {
        ...datengrundlageTag(fakten),
        ...herkunftFelder(beitrag)
      }
    })) as string
    return { meldung, warnungen }
  }

  const entwurf = await schreibeTagesmeldung(
    fakten,
    buildTagesPrompt(fakten, kontext.regeln)
  )
  const meldung = (await kontext.meldungen.createOne({
    abstimmung: erste.id,
    gemeinde: gemeinde.id,
    status: 'entwurf',
    ...tagesMeldungsfelder(entwurf, fakten),
    datengrundlage: {
      ...datengrundlageTag(fakten),
      ...herkunftFelder(beitrag)
    }
  })) as string
  return { meldung, warnungen: entwurf.warnungen }
}

/** How many summaries one run writes — a vote day covers the newsroom's municipalities once. */
export const TAGESMELDUNGEN_JE_LAUF = 20

export interface TagesmeldungenErgebnis {
  geschrieben: string[]
  /** The summaries this run wrote — for Auto-Publish (`redaktion/autopublish.ts`). */
  ids: string[]
  vorhanden: number
  /** Municipalities still counting or without figures — named, never quietly skipped. */
  offen: string[]
  fehler: string[]
  wartend: number
}

/**
 * A draft for every covered municipality that is fully counted and has no
 * summary yet. Only called by the run once the whole day is complete.
 */
export async function schreibeTagesmeldungen(
  kontext: TagesKontext,
  datum: string,
  gemeinden: ReadonlyArray<Pick<Gemeinde, 'id' | 'name' | 'bfs_nummer'>>,
  hoechstens = TAGESMELDUNGEN_JE_LAUF,
  /** What reading the day's communal file came to (`leseKommunal`). */
  kommunal: KommunalLesung = { status: 'aus' }
): Promise<TagesmeldungenErgebnis> {
  const ergebnis: TagesmeldungenErgebnis = {
    geschrieben: [],
    ids: [],
    vorhanden: 0,
    offen: [],
    fehler: [],
    wartend: 0
  }
  const zeilen = await ladeTag(kontext.abstimmungen, datum)
  if (zeilen.length === 0) return ergebnis

  const bfsImTag = new Set(
    zeilen.flatMap((z) => (z.gemeindezahlen ?? []).map((g) => g.bfs))
  )
  const betroffen = gemeinden.filter((g) => bfsImTag.has(String(g.bfs_nummer)))
  for (const gemeinde of betroffen) {
    if (
      (await vorhandeneTagesmeldung(kontext.meldungen, zeilen, gemeinde.id)) !==
      null
    ) {
      ergebnis.vorhanden += 1
      continue
    }
    if (ergebnis.geschrieben.length >= hoechstens) {
      ergebnis.wartend += 1
      continue
    }
    try {
      const { meldung } = await legeTagesmeldungAn(
        kontext,
        zeilen,
        gemeinde,
        OHNE_BEITRAG,
        kommunalFuer(kommunal, String(gemeinde.bfs_nummer))
      )
      ergebnis.ids.push(meldung)
      ergebnis.geschrieben.push(gemeinde.name)
    } catch (fehler) {
      const status = (fehler as { status?: unknown }).status
      if (status === 422) ergebnis.offen.push(gemeinde.name)
      else
        ergebnis.fehler.push(
          `${gemeinde.name}: ${fehler instanceof Error ? fehler.message : 'Fehler'}`
        )
    }
  }
  return ergebnis
}
