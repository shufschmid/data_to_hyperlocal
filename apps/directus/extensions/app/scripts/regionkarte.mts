// Generates `src/shared/abstimmung/regionkarte.ts`, the static region map of
// the vote graphic: the covered municipalities plus every Swiss municipality
// that shares a border SEGMENT with one of them, from swisstopo's
// swissBOUNDARIES3D layer on api3.geo.admin.ch (LV95, no key), simplified
// topology-aware (each shared arc once) and projected into an SVG viewBox.
//
// Run from the bundle (Node 22.13 needs the flag):
//   npm run karte -- [--gemeinden 2761,2762,...] [--ohne 2822,...] [--orientierung 2701]
//                    [--breite 1000] [--toleranz 0.4] [--rand 0.03]
// A developer tool, never part of the bundle: the map changes when a
// municipality merges or the newsroom covers another one, and the generated
// module is committed. About 13 requests, 3 seconds.

import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setDefaultResultOrder } from 'node:dns'
import {
  erweitert,
  flaeche,
  kurzname,
  linienText,
  nachbarschaft,
  pfadText,
  polylabel,
  projektion,
  rahmen,
  ringAusBoegen,
  ringeAusGeojson,
  tKreuzungen,
  topologie,
  vereinfacheBoegen,
  zerlegeInBoegen,
  type Pt,
  type Ring
} from '../src/shared/abstimmung/geometrie.ts'

const API = 'https://api3.geo.admin.ch/rest/services/api/MapServer'
const LAYER = 'ch.swisstopo.swissboundaries3d-gemeinde-flaeche.fill'
const UA = 'regionkarte-generator/1.0'
/** The newsroom's eleven: the ten covered municipalities plus Dornach. */
const STANDARD = [
  2761, 2762, 2763, 2765, 2767, 2769, 2770, 2773, 2831, 2703, 2473
]
/**
 * Neighbours the newsroom left off the map (3 December 2026): at the edge of
 * the region they made it bigger than it had to be and harder to recognise at
 * a glance. Augst, Frenkendorf, Füllinsdorf, Gempen, Hochwald, and in a
 * second step the same day Pfeffingen, Duggingen, Schönenbuch.
 */
const OHNE = [2822, 2824, 2825, 2474, 2475, 2772, 2785, 2774]
/** Named on every map as orientation, whatever the Vorlage: Basel. */
const ORIENTIERUNG = [2701]

function arg(name: string): string | undefined {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const hier = dirname(fileURLToPath(import.meta.url))
const ZIEL = join(hier, '..', 'src', 'shared', 'abstimmung', 'regionkarte.ts')
const liste = (name: string, standard: number[]) =>
  (arg(name) ?? standard.join(','))
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)
const kernListe = liste('gemeinden', STANDARD)
const ohne = new Set(liste('ohne', OHNE))
const orientierung = new Set(liste('orientierung', ORIENTIERUNG))
const BREITE = Number(arg('breite') ?? 1000)
const TOL = Number(arg('toleranz') ?? 0.4) // Douglas-Peucker tolerance in viewBox units
const RAND = Number(arg('rand') ?? 0.03) // margin as share of the region's width

interface Gemeinde {
  bfs: number
  name: string
  kanton: string
  jahr: number
  aktuell: boolean
  polys: Ring[][]
}

// Measured 30.11.2026: the IPv6 route to the API's CDN stalls (44–54 s or a
// connect timeout) while IPv4 answers in 0.4 s.
setDefaultResultOrder('ipv4first')

async function holeJson(url: string): Promise<any> {
  for (let versuch = 1; ; versuch++) {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(30000)
      })
      if (r.ok) return await r.json()
      if (versuch >= 3 || (r.status >= 400 && r.status < 500))
        throw new Error(`${r.status} for ${url}`)
    } catch (e) {
      if (versuch >= 3 || String(e).includes(' for http')) throw e
    }
    await new Promise((res) => setTimeout(res, 1500 * versuch))
  }
}

function ausFeature(f: any): Gemeinde {
  const p = f.properties
  return {
    bfs: Number(p.gde_nr),
    name: String(p.gemname),
    kanton: String(p.kanton),
    jahr: Number(p.jahr),
    aktuell: p.is_current_jahr === true,
    polys: ringeAusGeojson(f.geometry)
  }
}

async function holeGemeinde(bfs: number): Promise<Gemeinde> {
  const j = await holeJson(
    `${API}/${LAYER}/${bfs}?geometryFormat=geojson&sr=2056&returnGeometry=true`
  )
  const g = ausFeature(j.feature)
  if (!g.aktuell) throw new Error(`BFS ${bfs}: feature is not the current year`)
  return g
}

// Without `timeInstant` the layer answers every historical year since 1850.
async function identifiziere(
  b: [number, number, number, number],
  jahr: number
): Promise<any[]> {
  const alle: any[] = []
  const limit = 200
  for (let offset = 0; ; offset += limit) {
    const url =
      `${API}/identify?layers=all:${LAYER}&geometryType=esriGeometryEnvelope` +
      `&geometry=${b.map((v) => (v / 10).toFixed(1)).join(',')}&tolerance=0&returnGeometry=true` +
      `&geometryFormat=geojson&sr=2056&lang=de&timeInstant=${jahr}&limit=${limit}&offset=${offset}`
    const j = await holeJson(url)
    alle.push(...j.results)
    if (j.results.length < limit) return alle
  }
}

/** Several features of one BFS number (not expected in the current year) are merged. */
function nachBfs(features: any[], jahr: number): Map<number, Gemeinde> {
  const m = new Map<number, Gemeinde>()
  for (const f of features) {
    const g = ausFeature(f)
    if (g.jahr !== jahr) continue
    const alt = m.get(g.bfs)
    if (alt) alt.polys.push(...g.polys)
    else m.set(g.bfs, g)
  }
  return m
}

const runde = (v: number) => Math.round(v * 10) / 10

async function main() {
  if (!kernListe.length) throw new Error('no covered BFS numbers')
  const kern = new Map<number, Gemeinde>()
  for (const b of kernListe) kern.set(b, await holeGemeinde(b))
  const jahre = new Set([...kern.values()].map((g) => g.jahr))
  if (jahre.size !== 1)
    throw new Error(
      'covered municipalities come from different years: ' + [...jahre]
    )
  const jahr = [...jahre][0]!

  // 1) everything that can touch a covered municipality intersects their bbox
  const kandidaten = nachBfs(
    await identifiziere(erweitert(rahmen(kern.values()), 500), jahr),
    jahr
  )
  for (const g of kern.values()) kandidaten.set(g.bfs, g)
  const nb = nachbarschaft(kandidaten.values(), topologie(kandidaten.values()))
  const nachbarn = new Set<number>()
  for (const k of nb.laenge.keys()) {
    const [a, b] = k.split('-').map(Number) as [number, number]
    if (kern.has(a) && !kern.has(b)) nachbarn.add(b)
    if (kern.has(b) && !kern.has(a)) nachbarn.add(a)
  }
  for (const b of ohne) {
    if (kern.has(b))
      throw new Error(`BFS ${b} is covered and cannot be left out`)
    nachbarn.delete(b)
  }
  const regionBfs = [...kern.keys(), ...nachbarn]

  // 2) context: everything that can touch a region municipality, so the
  //    national border (an edge with one Swiss owner) and canton arcs are right
  const kontext = nachBfs(
    await identifiziere(
      erweitert(rahmen(regionBfs.map((b) => kandidaten.get(b)!)), 500),
      jahr
    ),
    jahr
  )
  for (const b of regionBfs) kontext.set(b, kandidaten.get(b)!)
  const topo = topologie(kontext.values())
  const region = regionBfs.sort((a, b) => a - b).map((b) => kontext.get(b)!)
  const tk = tKreuzungen(region, kontext.values(), topo)
  if (tk > 0) console.error(`warning: ${tk} T-junctions — slivers possible`)

  // 3) projection, 4) arcs simplified once each
  const pr = projektion(rahmen(region), BREITE, RAND)
  const b = zerlegeInBoegen(region, topo)
  const zaehlung = vereinfacheBoegen(b.boegen, pr.proj, TOL)

  const gemeinden = region.map((g) => {
    const polys = g.polys.map((p) => p.map((r) => ringAusBoegen(r, b)))
    const gross = polys.reduce((x, y) =>
      flaeche(y[0]!) > flaeche(x[0]!) ? y : x
    )
    const lp = polylabel(
      gross.map((r) => r.map(([x, y]) => [x / 10, y / 10] as Pt)),
      0.5
    )
    return {
      bfs: String(g.bfs),
      name: kurzname(g.name),
      kanton: g.kanton,
      bespielt: kern.has(g.bfs),
      orientierung: orientierung.has(g.bfs),
      d: pfadText(polys.flat()),
      label: [runde(lp[0]), runde(lp[1])] as [number, number]
    }
  })
  gemeinden.sort(
    (x, y) =>
      Number(y.bespielt) - Number(x.bespielt) ||
      x.name.localeCompare(y.name, 'de-CH')
  )

  // 5) context lines: canton borders (owners in different cantons) and the
  //    national border (an edge owned by one Swiss municipality only)
  const kantonVon = (n: number) => kontext.get(n)?.kanton
  const kantonsLinien: Pt[][] = []
  const landLinien: Pt[][] = []
  for (const bogen of b.boegen.values()) {
    if (bogen.owners.length === 1) landLinien.push(bogen.einfach ?? [])
    else if (new Set(bogen.owners.map(kantonVon)).size > 1)
      kantonsLinien.push(bogen.einfach ?? [])
  }

  const karte = {
    quelle: `swisstopo swissBOUNDARIES3D, Stand 1.1.${jahr}`,
    lizenz: '© swisstopo',
    stand: `${jahr}-01-01`,
    viewBox: `0 0 ${pr.breite} ${pr.hoehe}`,
    breite: pr.breite,
    hoehe: pr.hoehe,
    gemeinden,
    grenzen: {
      kantone: linienText(kantonsLinien),
      land: linienText(landLinien)
    }
  }
  const heute = new Date().toLocaleDateString('sv-SE', {
    timeZone: 'Europe/Zurich'
  })
  const quelltext =
    `// GENERIERT von scripts/regionkarte.mts am ${heute}, nicht von Hand ändern.\n` +
    `// Neu erzeugen: \`npm run karte\` im Bundle (Argumente: --gemeinden <bfs,…>).\n` +
    `// Quelle: swisstopo swissBOUNDARIES3D (${API}/${LAYER}),\n` +
    `// Stand 1.1.${jahr}, LV95, vereinfacht (Douglas-Peucker je gemeinsamem Bogen, Toleranz ${TOL}).\n` +
    `// Lizenz: © Daten: swisstopo — freie Nutzung mit Quellenangabe.\n` +
    `// Gebiet: ${kernListe.join(', ')} und jede Gemeinde mit gemeinsamer Grenzstrecke` +
    (ohne.size ? `, ausser ${[...ohne].join(', ')}` : '') +
    `.\n\n` +
    `export interface RegionGemeinde {\n` +
    `  bfs: string\n  name: string\n  kanton: string\n  bespielt: boolean\n` +
    `  /** Named on every map as orientation. */\n  orientierung: boolean\n` +
    `  d: string\n  label: [number, number]\n}\n\n` +
    `export interface Regionkarte {\n` +
    `  quelle: string\n  lizenz: string\n  stand: string\n  viewBox: string\n  breite: number\n  hoehe: number\n` +
    `  gemeinden: RegionGemeinde[]\n  grenzen: { kantone: string; land: string }\n}\n\n` +
    `export const REGIONKARTE: Regionkarte = ${JSON.stringify(karte, null, 2)}\n`
  writeFileSync(ZIEL, quelltext)

  console.log(
    JSON.stringify(
      {
        ziel: ZIEL,
        jahr,
        gemeinden: gemeinden.map(
          (g) => `${g.bfs} ${g.name} ${g.kanton}${g.bespielt ? ' *' : ''}`
        ),
        nurPunktKontakt: [...nb.punkt].filter((k) =>
          k.split('-').some((x) => kern.has(Number(x)))
        ),
        tKreuzungen: tk,
        boegen: b.boegen.size,
        ecken: zaehlung,
        viewBox: karte.viewBox,
        bytes: Buffer.byteLength(quelltext)
      },
      null,
      1
    )
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
