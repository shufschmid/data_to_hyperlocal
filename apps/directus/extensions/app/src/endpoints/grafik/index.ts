import { defineEndpoint } from '@directus/extensions-sdk'
import { optionalEnv } from '../../shared/env'
import { buildUserAgent } from '../../shared/agenda'
import type { OdsFetch } from '../../shared/ods'
import { BUND_BASIS } from '../../shared/abstimmung/bund'
import { KOMMUNAL_BASIS } from '../../shared/abstimmung/kommunal'
import { REGIONKARTE } from '../../shared/abstimmung/regionkarte'
import {
  liesEidg,
  liesKant,
  liesKommunaleLesung,
  type Protokoll
} from '../../shared/abstimmung/voteinfo'
import { heuteIso } from '../../redaktion/feiertage'
import { baueAntwort, bespielteBfs, FORMAT, leseTag, wunschAus } from './tuer'
import { erstelleZwischenspeicher } from './zwischenspeicher'

// The vote graphic's data door, mounted at `/grafik/v1/…`.
//
// DELIBERATELY PUBLIC, without a key and without a switch: it serves only
// open data of the Federal Chancellery (VoteInfo's vote-day files, published
// for everyone, no key) and a static map generated from swisstopo's open
// boundaries. It reads no collection, writes nothing, and builds its outbound
// addresses from constants plus a validated SUNDAY that is not in the future
// — never from anything else a caller sends. Not a route of `/api/v1`: that
// API promises published articles, is versioned in SCHNITTSTELLE.md and sits
// behind BLOG_API_OFFEN, which means something else.
//
// VoteInfo is not a portal of the newsroom (no `quellen` row): the bases are
// the measured constants, so this public door hangs on no database row.
// What protects VoteInfo is the memory in `zwischenspeicher.ts` (TTL, single
// flight, 20 days at most); `Cache-Control` lets a proxy in front help.
//
// Express 4 does not forward a rejected promise of an async handler — an
// uncaught one takes the whole Directus process down — so every await here
// sits in its own try/catch.

interface Antwortlich {
  status(code: number): Antwortlich
  json(body: unknown): void
  setHeader(name: string, wert: string): void
}

function fehler(
  res: Antwortlich,
  status: number,
  code: string,
  meldung: string
): void {
  res.status(status).json({ fehler: { code, meldung } })
}

export default defineEndpoint((router, { logger }) => {
  // Plain fetch, identified, with a ceiling — never the crawler's second door.
  const doFetch: OdsFetch = (url) =>
    fetch(url, {
      headers: {
        'User-Agent': buildUserAgent(
          optionalEnv('AGENDA_KONTAKT', 'it@bajour.ch')
        ),
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(20_000)
    })
  const protokoll: Protokoll = {
    warn: (meldung) => logger.warn(`grafik: ${meldung}`)
  }
  const wunsch = wunschAus(REGIONKARTE)
  const bespielte = bespielteBfs(REGIONKARTE)

  // The three readers never throw; each failure is a state of its own file.
  const lade = async (tag: string) => {
    const [eidg, kant, kommunal] = await Promise.all([
      liesEidg(BUND_BASIS, tag, wunsch, doFetch, protokoll),
      liesKant(BUND_BASIS, tag, wunsch, doFetch, protokoll),
      liesKommunaleLesung(KOMMUNAL_BASIS, tag, bespielte, doFetch, protokoll)
    ])
    return baueAntwort({
      tag,
      jetzt: new Date().toISOString(),
      medium: optionalEnv('REDAKTION_MEDIUM', 'unbenannt'),
      eidg,
      kant,
      kommunal,
      region: REGIONKARTE
    })
  }

  const speicher = erstelleZwischenspeicher({
    lade,
    jetzt: () => Date.now(),
    heute: () => heuteIso(new Date())
  })

  router.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
    next()
  })

  router.get('/v1/gesundheit', (_req, res) => {
    res.json({
      dienst: 'abstimmungsgrafik',
      format: FORMAT,
      zwischenspeicher: speicher.anzahl()
    })
  })

  router.get('/v1/abstimmung/:tag', async (req, res) => {
    // Checked BEFORE any request leaves the house.
    const tag = leseTag(req.params['tag'], heuteIso(new Date()))
    if (!tag.ok) {
      fehler(res, 400, 'ungueltige_eingabe', tag.meldung)
      return
    }
    let geholt
    try {
      geholt = await speicher.hole(tag.wert)
    } catch (problem) {
      logger.error(problem, 'grafik: Resultate nicht lesbar')
      fehler(
        res,
        502,
        'quelle_nicht_erreichbar',
        'Die Resultate konnten gerade nicht gelesen werden.'
      )
      return
    }
    // The first endpoint of this bundle to allow caching — open data, and
    // never longer than a minute downstream, the memory decides the rest.
    res.setHeader(
      'Cache-Control',
      `public, max-age=${Math.min(geholt.ttlSekunden, 60)}`
    )
    res.json(geholt.wert)
  })

  router.use((_req, res) => {
    fehler(
      res as unknown as Antwortlich,
      404,
      'nicht_gefunden',
      'Diesen Weg gibt es nicht.'
    )
  })
})
