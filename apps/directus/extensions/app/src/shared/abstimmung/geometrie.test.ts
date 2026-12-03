import { describe, expect, it } from 'vitest'
import {
  abstandSeg,
  dp,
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
  type FlaecheMitNummer,
  type Pt
} from './geometrie'
import { REGIONKARTE } from './regionkarte'

// Two squares side by side sharing the edge x = 10 (in decimetres), plus a
// third one touching the right square in a single corner only.
const links: FlaecheMitNummer = {
  bfs: 1,
  polys: [
    [
      [
        [0, 0],
        [10, 0],
        [10, 5],
        [10, 10],
        [0, 10]
      ]
    ]
  ]
}
const rechts: FlaecheMitNummer = {
  bfs: 2,
  polys: [
    [
      [
        [10, 0],
        [20, 0],
        [20, 10],
        [10, 10],
        [10, 5]
      ]
    ]
  ]
}
const ecke: FlaecheMitNummer = {
  bfs: 3,
  polys: [
    [
      [
        [20, 10],
        [30, 10],
        [30, 20],
        [20, 20]
      ]
    ]
  ]
}

describe('ringeAusGeojson und kurzname', () => {
  it('liest Polygon und MultiPolygon in Dezimetern und lässt den Schlusspunkt weg', () => {
    const ring = [
      [2600000.04, 1260000],
      [2600010, 1260000],
      [2600010, 1260010],
      [2600000.04, 1260000]
    ]
    expect(ringeAusGeojson({ type: 'Polygon', coordinates: [ring] })).toEqual([
      [
        [
          [26000000, 12600000],
          [26000100, 12600000],
          [26000100, 12600100]
        ]
      ]
    ])
    expect(
      ringeAusGeojson({ type: 'MultiPolygon', coordinates: [[ring], [ring]] })
    ).toHaveLength(2)
    expect(ringeAusGeojson(null)).toEqual([])
  })

  it('nimmt das Kantonskürzel aus dem Namen', () => {
    expect(kurzname('Aesch (BL)')).toBe('Aesch')
    expect(kurzname('Reinach (BL)')).toBe('Reinach')
    expect(kurzname('Münchenstein')).toBe('Münchenstein')
  })
})

describe('Masse', () => {
  it('misst den Abstand zur Strecke, auch jenseits ihrer Enden', () => {
    expect(abstandSeg([5, 3], [0, 0], [10, 0])).toBe(3)
    expect(abstandSeg([13, 4], [0, 0], [10, 0])).toBe(5)
    expect(abstandSeg([1, 1], [0, 0], [0, 0])).toBeCloseTo(Math.SQRT2)
  })

  it('rechnet die Fläche unabhängig vom Umlaufsinn und den Rahmen über alle Gemeinden', () => {
    expect(flaeche(links.polys[0]![0]!)).toBe(100)
    expect(flaeche([...links.polys[0]![0]!].reverse())).toBe(100)
    expect(rahmen([links, rechts, ecke])).toEqual([0, 0, 30, 20])
  })
})

describe('Nachbarschaft über gemeinsame Kanten', () => {
  const topo = topologie([links, rechts, ecke])

  it('misst die gemeinsame Grenze in Metern und erkennt den blossen Eckkontakt', () => {
    const nb = nachbarschaft([links, rechts, ecke], topo)
    expect(nb.laenge.get('1-2')).toBe(1) // 10 dm
    expect(nb.laenge.has('2-3')).toBe(false)
    expect(nb.punkt.has('2-3')).toBe(true)
  })

  it('findet keine T-Kreuzung, wo beide Seiten dieselben Ecken tragen — und eine, wo nicht', () => {
    expect(tKreuzungen([links, rechts], [links, rechts], topo)).toBe(0)
    const ohneMitte: FlaecheMitNummer = {
      bfs: 2,
      polys: [
        [
          [
            [10, 0],
            [20, 0],
            [20, 10],
            [10, 10]
          ]
        ]
      ]
    }
    const t2 = topologie([links, ohneMitte])
    // Two half-edges on the left, the whole edge on the right.
    expect(tKreuzungen([links, ohneMitte], [links, ohneMitte], t2)).toBe(3)
  })
})

describe('Bögen und Vereinfachung', () => {
  it('legt die gemeinsame Grenze als EINEN Bogen ab, den beide Ringe nutzen', () => {
    const topo = topologie([links, rechts])
    const b = zerlegeInBoegen([links, rechts], topo)
    const geteilt = [...b.boegen.values()].filter((x) => x.owners.length === 2)
    expect(geteilt).toHaveLength(1)
    expect(geteilt[0]!.pts).toHaveLength(3)

    vereinfacheBoegen(b.boegen, (p) => p, 0.4)
    const l = ringAusBoegen(links.polys[0]![0]!, b)
    const r = ringAusBoegen(rechts.polys[0]![0]!, b)
    // The mid vertex (10,5) lies on the line and is dropped — on both sides.
    const hat = (ring: Pt[], p: Pt) =>
      ring.some((q) => q[0] === p[0] && q[1] === p[1])
    expect(hat(l, [100, 50])).toBe(false)
    expect(hat(r, [100, 50])).toBe(false)
    expect(hat(l, [100, 0]) && hat(l, [100, 100])).toBe(true)
    expect(hat(r, [100, 0]) && hat(r, [100, 100])).toBe(true)
  })

  it('zerlegt einen Ring ohne Knoten in zwei Bögen', () => {
    const allein: FlaecheMitNummer = { bfs: 9, polys: ecke.polys }
    const b = zerlegeInBoegen([allein], topologie([allein]))
    expect(b.boegen.size).toBe(2)
    vereinfacheBoegen(b.boegen, (p) => p, 0.1)
    expect(ringAusBoegen(allein.polys[0]![0]!, b)).toHaveLength(4)
  })

  it('Douglas-Peucker hält die Enden fest und wirft nur, was innerhalb der Toleranz liegt', () => {
    const linie: Pt[] = [
      [0, 0],
      [1, 0.1],
      [2, -0.1],
      [3, 5],
      [4, 0]
    ]
    expect(dp(linie, 0.5)).toEqual([
      [0, 0],
      [2, -0.1],
      [3, 5],
      [4, 0]
    ])
    expect(dp(linie.slice(0, 2), 10)).toHaveLength(2)
  })
})

describe('Beschriftung, Projektion, Pfadtext', () => {
  it('setzt die Beschriftung eines Quadrats in seine Mitte, eines L ins Innere', () => {
    const q: Pt[][] = [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10]
      ]
    ]
    const [x, y] = polylabel(q, 0.01)
    expect(x).toBeCloseTo(5, 1)
    expect(y).toBeCloseTo(5, 1)
    const l: Pt[][] = [
      [
        [0, 0],
        [10, 0],
        [10, 2],
        [2, 2],
        [2, 10],
        [0, 10]
      ]
    ]
    const [lx, ly] = polylabel(l, 0.01)
    expect(lx < 2 || ly < 2).toBe(true)
  })

  it('projiziert nach Norden oben mit Rand, Breite fest, Höhe nach Seitenverhältnis', () => {
    const p = projektion([0, 0, 100, 50], 1000, 0)
    expect(p.hoehe).toBe(500)
    expect(p.proj([0, 50])).toEqual([0, 0])
    expect(p.proj([100, 0])).toEqual([1000, 500])
    const mitRand = projektion([0, 0, 100, 50], 1000, 0.1)
    expect(mitRand.proj([0, 50])[0]).toBeCloseTo(1000 / 12)
  })

  it('schreibt absolute Startpunkte, relative Schritte, eine Stelle', () => {
    const r: Pt[] = [
      [100, 205],
      [130, 205],
      [130, 150]
    ]
    expect(pfadText([r])).toBe('M10 20.5l3 0 0-5.5z')
    expect(linienText([r])).toBe('M10 20.5l3 0 0-5.5')
    expect(pfadText([r.slice(0, 2)])).toBe('')
  })
})

describe('Die erzeugte Regionkarte', () => {
  it('trägt die elf bespielten Gemeinden zuerst und ihre sechs Nachbarn, je nach Name', () => {
    const g = REGIONKARTE.gemeinden
    expect(g).toHaveLength(17)
    // Left off by the newsroom: Augst, Frenkendorf, Füllinsdorf, Gempen, Hochwald, Pfeffingen, Duggingen, Schönenbuch.
    for (const bfs of [
      '2822',
      '2824',
      '2825',
      '2474',
      '2475',
      '2772',
      '2785',
      '2774'
    ])
      expect(g.map((x) => x.bfs)).not.toContain(bfs)
    expect(g.filter((x) => x.orientierung).map((x) => x.name)).toEqual([
      'Basel'
    ])
    expect(g.filter((x) => x.bespielt).map((x) => x.bfs)).toEqual([
      '2761',
      '2762',
      '2763',
      '2765',
      '2767',
      '2473',
      '2769',
      '2770',
      '2831',
      '2773',
      '2703'
    ])
    expect(g.slice(0, 11).every((x) => x.bespielt)).toBe(true)
    expect(g.find((x) => x.bfs === '2761')?.name).toBe('Aesch')
    expect(g.find((x) => x.bfs === '2473')?.kanton).toBe('SO')
    expect(g.find((x) => x.bfs === '2703')?.kanton).toBe('BS')
    expect(new Set(g.map((x) => x.kanton))).toEqual(new Set(['BL', 'BS', 'SO']))
  })

  it('legt jede Beschriftung in den Rahmen und jeden Pfad geschlossen ab', () => {
    for (const x of REGIONKARTE.gemeinden) {
      expect(x.d).toMatch(/^M[\d.]+ [\d.]+l.*z$/)
      expect(x.label[0]).toBeGreaterThan(0)
      expect(x.label[0]).toBeLessThan(REGIONKARTE.breite)
      expect(x.label[1]).toBeGreaterThan(0)
      expect(x.label[1]).toBeLessThan(REGIONKARTE.hoehe)
    }
    expect(REGIONKARTE.viewBox).toBe(
      `0 0 ${REGIONKARTE.breite} ${REGIONKARTE.hoehe}`
    )
  })
})
