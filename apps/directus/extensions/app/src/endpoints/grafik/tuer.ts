import { gemeindeSlug } from '../api/projektion'
import { heuteIso } from '../../redaktion/feiertage'
import type { KommunaleVorlage } from '../../shared/abstimmung/kommunal'
import type { Regionkarte } from '../../shared/abstimmung/regionkarte'
import type {
  EidgVorlage,
  KantVorlage,
  Lesung,
  Vorlagenform,
  Wunsch,
  Zahlen
} from '../../shared/abstimmung/voteinfo'

// The vote graphic's answer — pure rules, no I/O. The wiring in `index.ts`
// reads the three VoteInfo files and hands them here; this module decides
// what the graphic shows, and above all WHO SEES WHAT (`ansichten`), which is
// the newsroom's rule and therefore server-side: a Baselland municipality
// sees Switzerland, Baselland and its own communal Vorlagen — never
// Basel-Stadt; Riehen sees Switzerland and Basel-Stadt; Dornach Switzerland
// and Solothurn. The frontend draws what `ansichten` names and decides nothing.

export const FORMAT = 'redaktion-abstimmungsgrafik/1'

/** The cantons of the region, in the graphic's order; keyed by number in the files. */
export const KANTONE: readonly {
  kuerzel: string
  nummer: string
  name: string
}[] = [
  { kuerzel: 'BL', nummer: '13', name: 'Basel-Landschaft' },
  { kuerzel: 'BS', nummer: '12', name: 'Basel-Stadt' },
  { kuerzel: 'SO', nummer: '11', name: 'Solothurn' }
]

// ---------- the contract (copied word for word to apps/front/src/lib/grafik.ts) ----------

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
  form:
    | 'vorlage'
    | 'initiative_mit_gegenentwurf'
    | 'gegenentwurf'
    | 'stichfrage'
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
  grund:
    | 'beide_angenommen'
    | 'initiative_abgelehnt'
    | 'gegenentwurf_abgelehnt'
    | 'beide_abgelehnt'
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
  /** Named on every map as orientation (Basel), whatever the Vorlage. */
  orientierung: boolean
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

// ---------- the day ----------

/**
 * The first day the graphic reads: VoteInfo's communal file (v4) starts with
 * the vote day of 22 October 2023 (measured: 200 from there, 403 for every
 * day before), so from here on all three levels can exist. Earlier days
 * would only widen what a public caller can make the house download — the
 * memory holds 20 days, and fewer valid keys is what keeps a rotation of
 * old Sundays from emptying it.
 */
export const FRUEHESTER_TAG = '2023-10-22'

/**
 * The `:tag` of the route: a real calendar day (round trip, as `leseSeit`),
 * not after today (Zurich's calendar day, handed in), not before
 * `FRUEHESTER_TAG`, and a SUNDAY — votes are held on Sundays, and refusing
 * every other day keeps a caller from sending VoteInfo a request for any
 * date it likes.
 */
export function leseTag(
  roh: unknown,
  heute: string
): { ok: true; wert: string } | { ok: false; meldung: string } {
  const schlecht = {
    ok: false as const,
    meldung: 'Der Tag muss ein Datum der Form JJJJ-MM-TT sein, etwa 2026-11-29.'
  }
  if (typeof roh !== 'string') return schlecht
  const treffer = /^(\d{4})-(\d{2})-(\d{2})$/.exec(roh)
  if (!treffer) return schlecht
  const instant = new Date(`${roh}T00:00:00.000Z`)
  if (Number.isNaN(instant.getTime())) return schlecht
  // Round trip: JS accepts 2026-02-30 and rolls it to 03-02.
  if (instant.toISOString().slice(0, 10) !== roh) return schlecht
  if (roh > heute)
    return {
      ok: false,
      meldung: `Der ${datumKurz(roh)} liegt in der Zukunft; Resultate gibt es erst am Abstimmungstag.`
    }
  if (roh < FRUEHESTER_TAG)
    return {
      ok: false,
      meldung: `Grafiken gibt es für Abstimmungstage ab dem ${datumKurz(FRUEHESTER_TAG)}.`
    }
  if (instant.getUTCDay() !== 0)
    return {
      ok: false,
      meldung: `Der ${datumKurz(roh)} ist kein Sonntag; abgestimmt wird an Sonntagen.`
    }
  return { ok: true, wert: roh }
}

function datumKurz(iso: string): string {
  const [j, m, t] = iso.split('-')
  return `${Number(t)}.${Number(m)}.${j}`
}

// ---------- what the readers are asked for ----------

/** Every municipality of the map, the three cantons by number. */
export function wunschAus(region: Regionkarte): Wunsch {
  return {
    kantone: new Map(KANTONE.map((k) => [k.nummer, k.kuerzel])),
    bfs: new Set(region.gemeinden.map((g) => g.bfs))
  }
}

/** The communal file is asked only for the covered municipalities. */
export function bespielteBfs(region: Regionkarte): string[] {
  return region.gemeinden.filter((g) => g.bespielt).map((g) => g.bfs)
}

// ---------- the answer ----------

/**
 * True where none of the three files exists for the day — the one predicate
 * for «nothing published», shared with the memory's TTL. Such a day is not
 * `fertig`: the files may still appear (the memory asks again after
 * TTL_NICHTS), and the page must keep reloading on a vote Sunday morning.
 */
export function ohneDatei(a: Pick<Antwort, 'quellen'>): boolean {
  return Object.values(a.quellen).every((q) => q.zustand === 'keine')
}

const rund = (x: number | null): number | null =>
  x === null ? null : Math.round(x * 10) / 10

const LEER: Zahlen = {
  ausgezaehlt: false,
  jaProzent: null,
  ja: null,
  nein: null,
  beteiligung: null
}

function ergebnis(
  gebiet: Ergebnis['gebiet'],
  schluessel: string,
  name: string,
  z: Zahlen
): Ergebnis {
  // A partly counted municipality is a nothing — even if a file sent figures.
  const zahlen = gebiet === 'gemeinde' && !z.ausgezaehlt ? LEER : z
  return {
    gebiet,
    schluessel,
    name,
    ausgezaehlt: z.ausgezaehlt,
    jaProzent: rund(zahlen.jaProzent),
    ja: zahlen.ja,
    nein: zahlen.nein,
    beteiligung: rund(zahlen.beteiligung)
  }
}

/** The file's words for a communal Vorlage that is not a lone yes/no question. */
function kommunaleForm(k: KommunaleVorlage): Vorlagenform {
  if (k.lesbar) return 'vorlage'
  if (/stichfrage/i.test(k.form)) return 'stichfrage'
  if (/variante|gegenvorschlag|gegenentwurf/i.test(k.form))
    return 'gegenentwurf'
  if (/hauptvorlage/i.test(k.form)) return 'initiative_mit_gegenentwurf'
  return 'vorlage'
}

/** Where a tie-break's two Vorlagen stand: accepted, rejected, or not yet known. */
interface Ausgang {
  beendet: boolean
  angenommen: boolean | null
}

/**
 * Whether a tie-break SAYS anything: only when both the initiative and the
 * counter-proposal were accepted (the rule of the vote desk, `stichfrageGilt`;
 * on 8 March 2026 the Tempo-30 trio carried a tie-break while both lost).
 * Null until both are finished — or where the pair was not found.
 */
export function stichfrageUrteil(
  initiative: Ausgang | undefined,
  gegenentwurf: Ausgang | undefined
): Stichfrageurteil | null {
  if (!initiative?.beendet || !gegenentwurf?.beendet) return null
  if (initiative.angenommen === null || gegenentwurf.angenommen === null)
    return null
  if (initiative.angenommen && gegenentwurf.angenommen)
    return { gilt: true, grund: 'beide_angenommen' }
  if (!initiative.angenommen && !gegenentwurf.angenommen)
    return { gilt: false, grund: 'beide_abgelehnt' }
  return {
    gilt: false,
    grund: initiative.angenommen
      ? 'gegenentwurf_abgelehnt'
      : 'initiative_abgelehnt'
  }
}

/**
 * Why a federal Vorlage under the double majority failed, where people and
 * cantons disagreed — from the UNROUNDED figures (absolute votes first, the
 * delivered percentage only without them). Null wherever there is nothing
 * to explain, and always for a tie-break, which no one «fails».
 */
export function gescheitertAm(v: EidgVorlage): 'staende' | 'volk' | null {
  if (v.form === 'stichfrage' || !v.beendet || v.angenommen !== false)
    return null
  if (!v.doppeltesMehr || v.staendeJa === null || v.staendeNein === null)
    return null
  const s = v.schweiz
  const volkJa =
    s.ja !== null && s.nein !== null
      ? s.ja > s.nein
      : s.jaProzent !== null
        ? s.jaProzent > 50
        : null
  const standJa = v.staendeJa > v.staendeNein
  if (volkJa === true && !standJa) return 'staende'
  if (volkJa === false && standJa) return 'volk'
  return null
}

interface RegionZeile {
  bfs: string
  name: string
  kanton: string
  bespielt: boolean
}

export function baueAntwort(e: {
  tag: string
  jetzt: string
  medium: string
  eidg: Lesung<EidgVorlage>
  kant: Lesung<KantVorlage>
  kommunal: {
    zustand: 'gelesen' | 'keine' | 'fehler'
    stand: string | null
    vorlagen: KommunaleVorlage[]
  }
  region: Regionkarte
}): Antwort {
  const nachName = (a: RegionZeile, b: RegionZeile) =>
    Number(b.bespielt) - Number(a.bespielt) ||
    a.name.localeCompare(b.name, 'de-CH')
  const karteGemeinden = [...e.region.gemeinden].sort(nachName)
  const region: RegionZeile[] = karteGemeinden
  const nameVon = new Map(region.map((g) => [g.bfs, g.name]))
  const bespielt = region.filter((g) => g.bespielt)
  const kantonsName = new Map(KANTONE.map((k) => [k.kuerzel, k.name]))
  const kantonsRang = new Map(KANTONE.map((k, i) => [k.kuerzel, i]))
  const hinweise: Hinweis[] = []
  const slugVon = (bfs: string): string | null => {
    const g = bespielt.find((x) => x.bfs === bfs)
    return g === undefined ? null : gemeindeSlug(g.name)
  }

  const gemeindeErgebnisse = (
    gemeinden: Record<string, Zahlen>,
    nur?: string
  ): Ergebnis[] =>
    region
      .filter(
        (g) => (nur === undefined || g.kanton === nur) && gemeinden[g.bfs]
      )
      .map((g) => ergebnis('gemeinde', g.bfs, g.name, gemeinden[g.bfs]!))

  // Bund
  const eidgNachId = new Map(e.eidg.vorlagen.map((v) => [v.vorlagenId, v]))
  const bund: GrafikVorlage[] = [...e.eidg.vorlagen]
    .sort((a, b) => a.reihenfolge - b.reihenfolge)
    .map((v) => ({
      id: `bund-${v.vorlagenId}`,
      ebene: 'bund' as const,
      kanton: null,
      bfs: null,
      titel: v.titel,
      form: v.form,
      lesbar: true,
      beendet: v.beendet,
      angenommen: v.beendet ? v.angenommen : null,
      staende:
        v.doppeltesMehr && v.staendeJa !== null && v.staendeNein !== null
          ? { ja: v.staendeJa, nein: v.staendeNein }
          : null,
      stichfrage:
        v.form === 'stichfrage' && v.beendet && v.paar !== null
          ? stichfrageUrteil(
              eidgNachId.get(v.paar.initiative),
              eidgNachId.get(v.paar.gegenentwurf)
            )
          : null,
      gescheitertAm: gescheitertAm(v),
      ergebnisse: [
        ergebnis('schweiz', 'CH', 'Schweiz', v.schweiz),
        ...KANTONE.filter((k) => v.kantone[k.kuerzel]).map((k) =>
          ergebnis('kanton', k.kuerzel, k.name, v.kantone[k.kuerzel]!)
        ),
        ...gemeindeErgebnisse(v.gemeinden)
      ]
    }))
  // Complete or declared: a municipality of the map the federal file does
  // not carry is named — to the region, and to its own view if it is one.
  // The whole view gets one sentence over all federal Vorlagen; a single
  // embedded Vorlage only what THAT Vorlage lacks.
  const namen = (gs: RegionZeile[]) => gs.map((g) => g.name).join(', ')
  const fehlend = region.filter((g) =>
    e.eidg.vorlagen.some((v) => !v.gemeinden[g.bfs])
  )
  if (fehlend.length > 0)
    hinweise.push({
      text: `In den eidgenössischen Resultaten fehlen: ${namen(fehlend)}.`,
      ansichten: ['region'],
      vorlage: null,
      fuer: 'tag'
    })
  for (const g of fehlend) {
    const slug = slugVon(g.bfs)
    if (slug !== null)
      hinweise.push({
        text: `In den eidgenössischen Resultaten fehlt ${g.name}.`,
        ansichten: [slug],
        vorlage: null,
        fuer: 'tag'
      })
  }
  for (const v of e.eidg.vorlagen) {
    const id = `bund-${v.vorlagenId}`
    const fehlt = region.filter((g) => !v.gemeinden[g.bfs])
    if (fehlt.length > 0)
      hinweise.push({
        text: `In den Resultaten dieser Vorlage fehlen: ${namen(fehlt)}.`,
        ansichten: ['region'],
        vorlage: id,
        fuer: 'vorlage'
      })
    for (const g of fehlt) {
      const slug = slugVon(g.bfs)
      if (slug !== null)
        hinweise.push({
          text: `In den Resultaten dieser Vorlage fehlt ${g.name}.`,
          ansichten: [slug],
          vorlage: id,
          fuer: 'vorlage'
        })
    }
  }

  // Kanton — only the region's cantons, in their order
  const kantNachId = new Map(
    e.kant.vorlagen.map((v) => [`${v.kanton}-${v.vorlagenId}`, v])
  )
  const kanton: GrafikVorlage[] = e.kant.vorlagen
    .filter((v) => kantonsRang.has(v.kanton))
    .sort(
      (a, b) =>
        kantonsRang.get(a.kanton)! - kantonsRang.get(b.kanton)! ||
        a.reihenfolge - b.reihenfolge
    )
    .map((v) => ({
      id: `kanton-${v.kanton}-${v.vorlagenId}`,
      ebene: 'kanton' as const,
      kanton: v.kanton,
      bfs: null,
      titel: v.titel,
      form: v.form,
      lesbar: true,
      beendet: v.beendet,
      angenommen: v.beendet ? v.angenommen : null,
      staende: null,
      stichfrage:
        v.form === 'stichfrage' && v.beendet && v.paar !== null
          ? stichfrageUrteil(
              kantNachId.get(`${v.kanton}-${v.paar.initiative}`),
              kantNachId.get(`${v.kanton}-${v.paar.gegenentwurf}`)
            )
          : null,
      gescheitertAm: null,
      ergebnisse: [
        ergebnis(
          'kanton',
          v.kanton,
          kantonsName.get(v.kanton) ?? v.kanton,
          v.kantonZahlen
        ),
        ...gemeindeErgebnisse(v.gemeinden, v.kanton)
      ]
    }))
  // The same for a canton's file: every municipality of the map in that
  // canton votes on its Vorlage, so one the file lacks is named — the
  // sentence names the Vorlage, so it holds in the whole view and alone.
  for (const v of e.kant.vorlagen) {
    if (!kantonsRang.has(v.kanton)) continue
    const fehlt = region.filter(
      (g) => g.kanton === v.kanton && !v.gemeinden[g.bfs]
    )
    if (fehlt.length === 0) continue
    const id = `kanton-${v.kanton}-${v.vorlagenId}`
    const zu = `In den Resultaten des Kantons ${kantonsName.get(v.kanton) ?? v.kanton} zu «${v.titel}»`
    hinweise.push({
      text: `${zu} fehlen: ${namen(fehlt)}.`,
      ansichten: ['region'],
      vorlage: id,
      fuer: null
    })
    for (const g of fehlt) {
      const slug = slugVon(g.bfs)
      if (slug !== null)
        hinweise.push({
          text: `${zu} fehlt ${g.name}.`,
          ansichten: [slug],
          vorlage: id,
          fuer: null
        })
    }
  }

  // Gemeinde — only the covered municipalities, in the region's order
  const gemeindeRang = new Map(bespielt.map((g, i) => [g.bfs, i]))
  const gemeinde: GrafikVorlage[] = e.kommunal.vorlagen
    .filter((k) => gemeindeRang.has(k.bfs))
    .map((k, i) => ({ k, i }))
    .sort(
      (a, b) =>
        gemeindeRang.get(a.k.bfs)! - gemeindeRang.get(b.k.bfs)! || a.i - b.i
    )
    .map(({ k }) => {
      const name = nameVon.get(k.bfs) ?? k.gemeinde
      const id = `gemeinde-${k.bfs}-${k.vorlagenId}`
      const slug = slugVon(k.bfs)
      if (!k.lesbar)
        hinweise.push({
          text: `Gemeinde ${name}: «${k.titel}» wird nicht dargestellt — dargestellt werden nur einfache Ja-Nein-Vorlagen.`,
          ansichten: slug === null ? ['region'] : ['region', slug],
          vorlage: id,
          fuer: null
        })
      return {
        id,
        ebene: 'gemeinde' as const,
        kanton: null,
        bfs: k.bfs,
        titel: k.titel,
        form: kommunaleForm(k),
        lesbar: k.lesbar,
        beendet: k.beendet,
        angenommen: k.beendet ? k.angenommen : null,
        staende: null,
        // A communal tie-break is never `lesbar`: no figures, no verdict.
        stichfrage: null,
        gescheitertAm: null,
        // Not readable: named by its title only, no figures at all.
        ergebnisse: k.lesbar
          ? [
              ergebnis('gemeinde', k.bfs, name, {
                ausgezaehlt: k.beendet,
                jaProzent: k.prozentJa,
                ja: k.ja,
                nein: k.nein,
                beteiligung: k.beteiligung
              })
            ]
          : []
      }
    })

  const vorlagen = [...bund, ...kanton, ...gemeinde]

  // What is still open
  const offen = new Set<string>()
  const abgestimmt = new Set<string>()
  for (const v of vorlagen)
    for (const r of v.ergebnisse)
      if (r.gebiet === 'gemeinde') {
        abgestimmt.add(r.schluessel)
        if (!r.ausgezaehlt) offen.add(r.schluessel)
      }
  // A municipality's own view says «noch nicht ausgezählt» on its own bar.
  // The whole region view counts over every Vorlage of the day; a single
  // embedded Vorlage counts its own municipalities — none for a communal one,
  // whose one bar already says it.
  if (offen.size > 0)
    hinweise.push({
      text: `Noch nicht ausgezählt: ${offen.size} von ${abgestimmt.size} Gemeinden der Region.`,
      ansichten: ['region'],
      vorlage: null,
      fuer: 'tag'
    })
  for (const v of vorlagen) {
    const zeilen = v.ergebnisse.filter((r) => r.gebiet === 'gemeinde')
    const nochOffen = zeilen.filter((r) => !r.ausgezaehlt).length
    if (zeilen.length > 1 && nochOffen > 0)
      hinweise.push({
        text: `Noch nicht ausgezählt: ${nochOffen} von ${zeilen.length} Gemeinden.`,
        ansichten: ['region'],
        vorlage: v.id,
        fuer: 'vorlage'
      })
  }

  const quellen = {
    bund: { zustand: e.eidg.zustand, stand: e.eidg.stand },
    kanton: { zustand: e.kant.zustand, stand: e.kant.stand },
    kommunal: { zustand: e.kommunal.zustand, stand: e.kommunal.stand }
  }
  const lesefehler = [
    [quellen.bund, 'eidgenössischen'],
    [quellen.kanton, 'kantonalen'],
    [quellen.kommunal, 'kommunalen']
  ] as const
  // The state of a source concerns every view.
  hinweise.unshift(
    ...lesefehler
      .filter(([q]) => q.zustand === 'fehler')
      .map(([, art]) => ({
        text: `Die ${art} Resultate konnten nicht gelesen werden.`,
        ansichten: null,
        vorlage: null,
        fuer: null
      }))
  )
  const leer = ohneDatei({ quellen })
  if (leer)
    hinweise.push({
      // On the day itself the files may still come; afterwards it is final.
      text:
        e.tag === heuteIso(new Date(e.jetzt))
          ? 'Für diesen Tag hat die Bundeskanzlei noch keine Resultate veröffentlicht.'
          : 'Für diesen Tag hat die Bundeskanzlei keine Resultate veröffentlicht.',
      ansichten: null,
      vorlage: null,
      fuer: null
    })

  // A Vorlage named only by its title never finishes in a way we show, so it
  // does not hold the day open. A day without any file is not finished
  // either (`ohneDatei`).
  const fertig =
    !leer &&
    vorlagen.every((v) => !v.lesbar || v.beendet) &&
    Object.values(quellen).every((q) => q.zustand !== 'fehler')

  const kantoneDerRegion = KANTONE.filter((k) =>
    region.some((g) => g.kanton === k.kuerzel)
  )

  const ansichten: Ansicht[] = [
    {
      schluessel: 'region',
      titel: 'Region',
      bfs: null,
      kanton: null,
      vorlagen: [
        ...bund.map((v) => ({
          id: v.id,
          zeilen: v.ergebnisse
            .filter((r) => r.gebiet !== 'gemeinde')
            .map((r) => r.schluessel)
        })),
        ...kanton.map((v) => ({ id: v.id, zeilen: [v.kanton!] })),
        ...gemeinde.map((v) => ({ id: v.id, zeilen: [v.bfs!] }))
      ]
    },
    ...bespielt.map((g) => {
      const hat = (v: GrafikVorlage, s: string) =>
        v.ergebnisse.some((r) => r.schluessel === s)
      const zeilen = (v: GrafikVorlage, schluessel: string[]) =>
        schluessel.filter((s) => hat(v, s))
      return {
        schluessel: gemeindeSlug(g.name),
        titel: g.name,
        bfs: g.bfs,
        kanton: g.kanton,
        vorlagen: [
          ...bund.map((v) => ({
            id: v.id,
            zeilen: zeilen(v, ['CH', g.kanton, g.bfs])
          })),
          ...kanton
            .filter((v) => v.kanton === g.kanton)
            .map((v) => ({ id: v.id, zeilen: zeilen(v, [g.kanton, g.bfs]) })),
          ...gemeinde
            .filter((v) => v.bfs === g.bfs)
            .map((v) => ({ id: v.id, zeilen: [g.bfs] }))
        ]
      }
    })
  ]

  return {
    format: FORMAT,
    tag: e.tag,
    erstellt: e.jetzt,
    medium: e.medium,
    quellen,
    fertig,
    kantone: kantoneDerRegion.map((k) => ({
      kuerzel: k.kuerzel,
      name: k.name
    })),
    gemeinden: region.map((g) => ({
      bfs: g.bfs,
      name: g.name,
      kanton: g.kanton,
      bespielt: g.bespielt,
      slug: g.bespielt ? gemeindeSlug(g.name) : null
    })),
    vorlagen,
    ansichten,
    karte: {
      viewBox: e.region.viewBox,
      breite: e.region.breite,
      hoehe: e.region.hoehe,
      quelle: e.region.quelle,
      gemeinden: karteGemeinden.map((g) => ({
        bfs: g.bfs,
        d: g.d,
        label: g.label,
        orientierung: g.orientierung === true
      })),
      grenzen: e.region.grenzen
    },
    hinweise
  }
}
