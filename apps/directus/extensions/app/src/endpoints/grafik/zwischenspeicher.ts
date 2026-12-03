import { ohneDatei, type Antwort } from './tuer'

// The graphic's answers kept in memory, per vote day. This is what protects
// VoteInfo: the federal file alone is about 1 MB per Vorlage, sent without
// gzip and without any Cache-Control, and an embedded graphic on a vote
// Sunday is asked by every reader of the municipal portals.
//
// Memory only (no file, hard constraint 5), refreshed only when asked —
// no timer, no setInterval (scheduled work belongs to a Flow). Bounded,
// because the `:tag` is a public parameter:
// - at most HOECHSTENS days with figures, the least recently ASKED goes
//   first — never Zurich's today, the day every portal embeds;
// - days without any file («keine», most Sundays) in a memory of their own,
//   so a run of empty Sundays cannot push out a day with figures;
// - one load per day at a time (single flight), so a hundred readers arriving
//   together cost VoteInfo one round of three requests;
// - GLEICHZEITIG loads across all days at once, so a caller asking for many
//   days in turn waits instead of multiplying the downloads — and at most
//   WARTEND loads of other days waiting behind them, refused beyond that;
// - an EXPIRED answer is served at once while its reload runs in the
//   background (stale-while-revalidate): on a vote Sunday today expires every
//   minute, and its readers must never wait behind an archive walk. Today's
//   load also goes to the head of the queue, for the one case without an old
//   answer.

const SEKUNDE = 1000
const MINUTE = 60 * SEKUNDE
const STUNDE = 60 * MINUTE

/** Today and still counting: the figures move every few minutes. */
export const TTL_LAEUFT = 60 * SEKUNDE
/** Today and finished: the communal file still changes into the night (measured 22:50 GMT). */
export const TTL_HEUTE_FERTIG = 10 * MINUTE
/** A day gone by: files are rewritten rarely (re-harmonised months later). */
export const TTL_VERGANGEN = 6 * STUNDE
/** No file at all for the day — perhaps not yet, perhaps never. */
export const TTL_NICHTS = 10 * MINUTE
/** A file could not be read: try again soon. */
export const TTL_FEHLER = 60 * SEKUNDE
/** Downstream, for an expired answer served while it reloads. */
export const TTL_ABGELAUFEN = 10 * SEKUNDE

export const HOECHSTENS = 20
/** Loads running at once, over all days. */
export const GLEICHZEITIG = 2
/** Loads of days other than today waiting for a slot; one more is refused. */
export const WARTEND = 10

/** How long an answer for `tag` may be served, given Zurich's today. */
export function ttlFuer(antwort: Antwort, heute: string): number {
  const q = Object.values(antwort.quellen)
  if (ohneDatei(antwort)) return TTL_NICHTS
  if (q.some((x) => x.zustand === 'fehler')) return TTL_FEHLER
  if (antwort.tag === heute)
    return antwort.fertig ? TTL_HEUTE_FERTIG : TTL_LAEUFT
  return TTL_VERGANGEN
}

/** «29.11.2026, 15.25 Uhr» in Zurich time. */
export function zeitpunktText(ms: number): string {
  const teile = new Intl.DateTimeFormat('de-CH', {
    timeZone: 'Europe/Zurich',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(ms))
  const t = (typ: string) => teile.find((x) => x.type === typ)?.value ?? ''
  return `${t('day')}.${t('month')}.${t('year')}, ${t('hour')}.${t('minute')} Uhr`
}

interface Eintrag {
  geladen: number
  ttl: number
  wert: Antwort
  /** When `wert` was really read — earlier than `geladen` once it is served stale. */
  gelesen: number
}

export interface Geholt {
  wert: Antwort
  /** Seconds the answer may be cached downstream. */
  ttlSekunden: number
}

export interface Zwischenspeicher {
  hole(tag: string): Promise<Geholt>
  anzahl(): number
}

/**
 * A newer answer is a FAILURE where it lost a file the older one had read
 * and gained none: VoteInfo not answering on a vote afternoon must not blank
 * a graphic that showed figures a minute ago. Where the failures merely moved
 * from one file to another, the newer answer is served — it says itself what
 * it lacks, and keeping the older one would throw away what was gained.
 */
export function schlechterAls(neu: Antwort, alt: Antwort): boolean {
  const schluessel = ['bund', 'kanton', 'kommunal'] as const
  const verloren = schluessel.some(
    (s) =>
      neu.quellen[s].zustand === 'fehler' &&
      alt.quellen[s].zustand === 'gelesen'
  )
  const gewonnen = schluessel.some(
    (s) =>
      neu.quellen[s].zustand === 'gelesen' &&
      alt.quellen[s].zustand !== 'gelesen'
  )
  return verloren && !gewonnen
}

/** A Map in use order: the first key is the least recently used. */
function auffrischen(map: Map<string, Eintrag>, tag: string, e: Eintrag) {
  map.delete(tag)
  map.set(tag, e)
}

/** Drops the least recently used keys beyond `hoechstens`, sparing `schonen`. */
function kuerzen(
  map: Map<string, Eintrag>,
  hoechstens: number,
  schonen: string
) {
  for (const tag of [...map.keys()]) {
    if (map.size <= hoechstens) break
    if (tag !== schonen) map.delete(tag)
  }
}

export function erstelleZwischenspeicher(o: {
  lade: (tag: string) => Promise<Antwort>
  /** epoch milliseconds */
  jetzt: () => number
  /** Zurich's calendar day, JJJJ-MM-TT */
  heute: () => string
  hoechstens?: number
  gleichzeitig?: number
  wartend?: number
}): Zwischenspeicher {
  const hoechstens = o.hoechstens ?? HOECHSTENS
  const gleichzeitig = o.gleichzeitig ?? GLEICHZEITIG
  const wartend = o.wartend ?? WARTEND
  const werte = new Map<string, Eintrag>()
  const leere = new Map<string, Eintrag>()
  const laufend = new Map<string, Promise<Geholt>>()

  // A counting semaphore: a freed slot goes straight to the next in line.
  // A free slot is taken synchronously (null), so a load that need not wait
  // starts in the same tick it was asked for. Today goes to the head of the
  // line; any other day waits behind at most `wartend` others or is refused
  // (the route answers 502), so walking the archive builds no backlog.
  let aktiv = 0
  let wartendAndere = 0
  const warteschlange: (() => void)[] = []
  const platz = (vorrang: boolean): Promise<void> | null => {
    if (aktiv < gleichzeitig) {
      aktiv++
      return null
    }
    if (vorrang) return new Promise((weiter) => warteschlange.unshift(weiter))
    if (wartendAndere >= wartend)
      throw new Error('grafik: too many loads waiting for a slot')
    wartendAndere++
    return new Promise((weiter) =>
      warteschlange.push(() => {
        wartendAndere--
        weiter()
      })
    )
  }
  const freigeben = () => {
    const naechster = warteschlange.shift()
    if (naechster) naechster()
    else aktiv--
  }

  const eintragVon = (tag: string) => werte.get(tag) ?? leere.get(tag)

  const ablegen = (tag: string, e: Eintrag) => {
    const heute = o.heute()
    werte.delete(tag)
    leere.delete(tag)
    if (ohneDatei(e.wert)) {
      auffrischen(leere, tag, e)
      kuerzen(leere, hoechstens, heute)
    } else {
      auffrischen(werte, tag, e)
      kuerzen(werte, hoechstens, heute)
    }
  }

  const veraltet = (e: Eintrag): Geholt => ({
    wert: {
      ...e.wert,
      hinweise: [
        ...e.wert.hinweise,
        {
          text: `Ältere Fassung vom ${zeitpunktText(e.gelesen)}, die Quelle antwortet gerade nicht.`,
          ansichten: null,
          vorlage: null,
          fuer: null
        }
      ]
    },
    ttlSekunden: Math.round(TTL_FEHLER / SEKUNDE)
  })

  const neuLaden = async (tag: string): Promise<Geholt> => {
    let neu: Antwort
    const warten = platz(tag === o.heute())
    if (warten !== null) await warten
    try {
      neu = await o.lade(tag)
    } catch (problem) {
      const alt = eintragVon(tag)
      if (!alt) throw problem
      ablegen(tag, { ...alt, geladen: o.jetzt(), ttl: TTL_FEHLER })
      return veraltet(alt)
    } finally {
      freigeben()
    }
    const alt = eintragVon(tag)
    if (alt && schlechterAls(neu, alt.wert)) {
      ablegen(tag, { ...alt, geladen: o.jetzt(), ttl: TTL_FEHLER })
      return veraltet(alt)
    }
    const ttl = ttlFuer(neu, o.heute())
    const zeit = o.jetzt()
    ablegen(tag, { geladen: zeit, gelesen: zeit, ttl, wert: neu })
    return { wert: neu, ttlSekunden: Math.round(ttl / SEKUNDE) }
  }

  const starte = (tag: string): Promise<Geholt> => {
    const schon = laufend.get(tag)
    if (schon) return schon
    const p = neuLaden(tag).finally(() => laufend.delete(tag))
    laufend.set(tag, p)
    return p
  }

  return {
    hole(tag) {
      const e = eintragVon(tag)
      if (!e) return starte(tag)
      // Asked again: it moves to the back of the eviction order.
      auffrischen(werte.has(tag) ? werte : leere, tag, e)
      const gueltig = o.jetzt() - e.geladen < e.ttl
      if (!gueltig) {
        // Expired: reload in the background and answer with what is there.
        // Nobody awaits this promise, so its rejection is caught here — an
        // unhandled one would reach the Directus process.
        starte(tag).catch(() => undefined)
      }
      // An answer kept after a failed reload still says so.
      if (e.gelesen !== e.geladen) return Promise.resolve(veraltet(e))
      return Promise.resolve({
        wert: e.wert,
        ttlSekunden: Math.round((gueltig ? e.ttl : TTL_ABGELAUFEN) / SEKUNDE)
      })
    },
    anzahl: () => werte.size + leere.size
  }
}
