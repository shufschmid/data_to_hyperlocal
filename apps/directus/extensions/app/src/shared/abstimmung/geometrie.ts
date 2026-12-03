// Pure geometry for the region map of the vote graphic: cut every ring into
// arcs at the junctions, simplify each shared arc ONCE (so neighbours keep
// identical borders — no gaps, no slivers), find the neighbours by shared
// edges, place a label at the pole of inaccessibility, project LV95 into an
// SVG viewBox and write path data.
//
// No imports on purpose: `scripts/regionkarte.mts` loads this file directly
// with `node --experimental-strip-types`, which cannot resolve the bundle's
// extensionless imports. Measured on swisstopo's generalised layer (30.11.2026):
// neighbours share exact vertex sequences, no T-junctions in the region.

/** A vertex in integer decimetres (LV95: x = E, y = N) or tenths of a viewBox unit. */
export type Pt = [number, number]
/** Open ring: the last point is not repeated. */
export type Ring = Pt[]

export interface FlaecheMitNummer {
  bfs: number
  /** Polygons, each `[outer, ...holes]`. */
  polys: Ring[][]
}

export type Rahmen = [number, number, number, number]

// ---------- input ----------

/** GeoJSON Polygon/MultiPolygon in metres → rings in integer decimetres, closing point dropped. */
export function ringeAusGeojson(geom: unknown): Ring[][] {
  const g = geom as { type?: unknown; coordinates?: unknown }
  if (!Array.isArray(g?.coordinates)) return []
  const polys = (
    g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  ) as number[][][][]
  return polys.map((p) =>
    p.map((ring) => {
      const r: Ring = ring.map(
        ([x, y]) => [Math.round(x! * 10), Math.round(y! * 10)] as Pt
      )
      const a = r[0]
      const b = r[r.length - 1]
      if (a && b && r.length > 1 && a[0] === b[0] && a[1] === b[1]) r.pop()
      return r
    })
  )
}

/** «Aesch (BL)» → «Aesch»: the canton suffix is for disambiguation, not for display. */
export function kurzname(name: string): string {
  return name.replace(/\s*\([A-Z]{2}\)\s*$/, '').trim()
}

// ---------- measures ----------

export function abstandSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const l = dx * dx + dy * dy
  let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** Unsigned area (shoelace). */
export function flaeche(r: readonly Pt[]): number {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    a += (r[j]![0] - r[i]![0]) * (r[j]![1] + r[i]![1])
  return Math.abs(a / 2)
}

/** Bounding box of the outer rings. */
export function rahmen(gs: Iterable<FlaecheMitNummer>): Rahmen {
  let a = Infinity
  let b = Infinity
  let c = -Infinity
  let d = -Infinity
  for (const g of gs)
    for (const p of g.polys)
      for (const [x, y] of p[0] ?? []) {
        if (x < a) a = x
        if (y < b) b = y
        if (x > c) c = x
        if (y > d) d = y
      }
  return [a, b, c, d]
}

export function erweitert(b: Rahmen, m: number): Rahmen {
  return [b[0] - m, b[1] - m, b[2] + m, b[3] + m]
}

// ---------- topology ----------

export const punktSchluessel = (p: Pt): string => p[0] + ':' + p[1]

export function kantenSchluessel(a: Pt, b: Pt): string {
  const s = punktSchluessel(a)
  const t = punktSchluessel(b)
  return s < t ? s + '|' + t : t + '|' + s
}

export interface Topologie {
  /** edge → owners */
  kanten: Map<string, Set<number>>
  /** vertex → owners */
  ecken: Map<string, Set<number>>
}

function hinzu(m: Map<string, Set<number>>, k: string, wer: number): void {
  const s = m.get(k)
  if (s) s.add(wer)
  else m.set(k, new Set([wer]))
}

export function topologie(gs: Iterable<FlaecheMitNummer>): Topologie {
  const kanten = new Map<string, Set<number>>()
  const ecken = new Map<string, Set<number>>()
  for (const g of gs)
    for (const poly of g.polys)
      for (const ring of poly)
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]!
          const b = ring[(i + 1) % ring.length]!
          hinzu(kanten, kantenSchluessel(a, b), g.bfs)
          hinzu(ecken, punktSchluessel(a), g.bfs)
        }
  return { kanten, ecken }
}

/**
 * Shared border length per pair (`'<kleiner>-<groesser>'` → metres, from
 * decimetre input), plus the pairs that touch in a single point only.
 */
export function nachbarschaft(
  gs: Iterable<FlaecheMitNummer>,
  topo: Topologie
): { laenge: Map<string, number>; punkt: Set<string> } {
  const laenge = new Map<string, number>()
  for (const g of gs)
    for (const poly of g.polys)
      for (const ring of poly)
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]!
          const b = ring[(i + 1) % ring.length]!
          for (const o of topo.kanten.get(kantenSchluessel(a, b)) ?? []) {
            if (o <= g.bfs) continue
            const k = g.bfs + '-' + o
            laenge.set(
              k,
              (laenge.get(k) ?? 0) + Math.hypot(a[0] - b[0], a[1] - b[1]) / 10
            )
          }
        }
  const punkt = new Set<string>()
  for (const owners of topo.ecken.values()) {
    const l = [...owners].sort((x, y) => x - y)
    for (let i = 0; i < l.length; i++)
      for (let j = i + 1; j < l.length; j++) {
        const k = l[i] + '-' + l[j]
        if (!laenge.has(k)) punkt.add(k)
      }
  }
  return { laenge, punkt }
}

/**
 * Unshared edges whose midpoint lies on another polygon's boundary — a vertex
 * present on one side only. Each would open a sliver after simplification.
 */
export function tKreuzungen(
  region: readonly FlaecheMitNummer[],
  alle: Iterable<FlaecheMitNummer>,
  topo: Topologie
): number {
  const segs: [Pt, Pt, number][] = []
  for (const g of alle)
    for (const poly of g.polys)
      for (const ring of poly)
        for (let i = 0; i < ring.length; i++)
          segs.push([ring[i]!, ring[(i + 1) % ring.length]!, g.bfs])
  let n = 0
  for (const g of region)
    for (const poly of g.polys)
      for (const ring of poly)
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]!
          const b = ring[(i + 1) % ring.length]!
          if ((topo.kanten.get(kantenSchluessel(a, b))?.size ?? 0) > 1) continue
          const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
          if (segs.some(([p, q, o]) => o !== g.bfs && abstandSeg(m, p, q) < 5))
            n++
        }
  return n
}

// ---------- arcs ----------

export interface Bogen {
  pts: Pt[]
  owners: number[]
  einfach?: Pt[]
}

export interface Boegen {
  boegen: Map<string, Bogen>
  /** Each ring as a sequence of `[arcKey, reversed]`. */
  ringBoegen: Map<Ring, [string, boolean][]>
}

/**
 * Cuts every ring at its junctions — a vertex where the owner set of the
 * incoming and outgoing edge differs, or one owned by three or more — and
 * stores each arc once, in a canonical direction.
 */
export function zerlegeInBoegen(
  region: readonly FlaecheMitNummer[],
  topo: Topologie
): Boegen {
  const boegen = new Map<string, Bogen>()
  const sig = (a: Pt, b: Pt) =>
    [...(topo.kanten.get(kantenSchluessel(a, b)) ?? [])]
      .sort((x, y) => x - y)
      .join(',')
  const ringBoegen = new Map<Ring, [string, boolean][]>()
  const merke = (pts: Pt[], owners: string): [string, boolean] => {
    const vor = pts.map(punktSchluessel).join(' ')
    const rueck = [...pts].reverse().map(punktSchluessel).join(' ')
    const key = vor < rueck ? vor : rueck
    if (!boegen.has(key))
      boegen.set(key, {
        pts: vor < rueck ? pts : [...pts].reverse(),
        owners: owners.split(',').map(Number)
      })
    return [key, key !== vor]
  }
  for (const g of region)
    for (const poly of g.polys)
      for (const ring of poly) {
        const n = ring.length
        const knoten: number[] = []
        for (let i = 0; i < n; i++) {
          const prev = ring[(i - 1 + n) % n]!
          const cur = ring[i]!
          const next = ring[(i + 1) % n]!
          if (
            sig(prev, cur) !== sig(cur, next) ||
            (topo.ecken.get(punktSchluessel(cur))?.size ?? 0) >= 3
          )
            knoten.push(i)
        }
        const folge: [string, boolean][] = []
        if (knoten.length === 0) {
          // Closed loop: rotate to the smallest vertex so both sides agree,
          // split there and at the farthest point.
          let s = 0
          for (let i = 1; i < n; i++)
            if (punktSchluessel(ring[i]!) < punktSchluessel(ring[s]!)) s = i
          const rot = [...ring.slice(s), ...ring.slice(0, s)]
          let f = 1
          let best = -1
          for (let i = 1; i < n; i++) {
            const d = Math.hypot(
              rot[i]![0] - rot[0]![0],
              rot[i]![1] - rot[0]![1]
            )
            if (d > best) {
              best = d
              f = i
            }
          }
          const o = sig(rot[0]!, rot[1]!)
          folge.push(
            merke(rot.slice(0, f + 1), o),
            merke([...rot.slice(f), rot[0]!], o)
          )
        } else {
          for (let k = 0; k < knoten.length; k++) {
            const von = knoten[k]!
            const bis = knoten[(k + 1) % knoten.length]!
            const pts: Pt[] = []
            for (let i = von; ; i = (i + 1) % n) {
              pts.push(ring[i]!)
              if (i === bis && pts.length > 1) break
            }
            folge.push(merke(pts, sig(pts[0]!, pts[1]!)))
          }
        }
        ringBoegen.set(ring, folge)
      }
  return { boegen, ringBoegen }
}

// ---------- simplification ----------

/** Douglas-Peucker with both endpoints fixed. */
export function dp(pts: Pt[], tol: number): Pt[] {
  if (pts.length <= 2) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let idx = -1
    let max = tol
    for (let i = a + 1; i < b; i++) {
      const d = abstandSeg(pts[i]!, pts[a]!, pts[b]!)
      if (d > max) {
        max = d
        idx = i
      }
    }
    if (idx >= 0) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  return pts.filter((_, i) => keep[i])
}

/**
 * Projects every arc, simplifies it once and rounds it to tenths of a unit
 * (stored as integers). Returns the vertex counts before and after.
 */
export function vereinfacheBoegen(
  boegen: Map<string, Bogen>,
  proj: (p: Pt) => Pt,
  tol: number
): { vorher: number; nachher: number } {
  let vorher = 0
  let nachher = 0
  for (const b of boegen.values()) {
    const e = dp(b.pts.map(proj), tol).map(
      (p) => [Math.round(p[0] * 10), Math.round(p[1] * 10)] as Pt
    )
    const ohneDoppel = e.filter(
      (p, i) => i === 0 || p[0] !== e[i - 1]![0] || p[1] !== e[i - 1]![1]
    )
    b.einfach = ohneDoppel
    vorher += b.pts.length - 1
    nachher += ohneDoppel.length - 1
  }
  return { vorher, nachher }
}

/** A ring reassembled from its simplified arcs (open, tenths of a unit). */
export function ringAusBoegen(ring: Ring, b: Boegen): Pt[] {
  const out: Pt[] = []
  for (const [key, rev] of b.ringBoegen.get(ring) ?? []) {
    const p = b.boegen.get(key)?.einfach ?? []
    const seq = rev ? [...p].reverse() : p
    for (let i = out.length ? 1 : 0; i < seq.length; i++) out.push(seq[i]!)
  }
  out.pop() // the closing point equals the first
  return out
}

// ---------- labels ----------

/** Pole of inaccessibility (after mapbox/polylabel): always inside the polygon. */
export function polylabel(poly: Pt[][], precision: number): Pt {
  const outer = poly[0] ?? []
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of outer) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  const dist = (x: number, y: number) => {
    let inside = false
    let min = Infinity
    for (const r of poly)
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const a = r[i]!
        const b = r[j]!
        if (
          a[1] > y !== b[1] > y &&
          x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]
        )
          inside = !inside
        min = Math.min(min, abstandSeg([x, y], a, b))
      }
    return (inside ? 1 : -1) * min
  }
  interface Zelle {
    x: number
    y: number
    h: number
    d: number
    max: number
  }
  const zelle = (x: number, y: number, h: number): Zelle => {
    const d = dist(x, y)
    return { x, y, h, d, max: d + h * Math.SQRT2 }
  }
  const size = Math.min(maxX - minX, maxY - minY)
  if (!(size > 0)) return [minX, minY]
  let h = size / 2
  const q: Zelle[] = []
  for (let x = minX; x < maxX; x += size)
    for (let y = minY; y < maxY; y += size) q.push(zelle(x + h, y + h, h))
  // The centroid as the first guess.
  let cx = 0
  let cy = 0
  let area = 0
  for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
    const a = outer[i]!
    const b = outer[j]!
    const f = a[0] * b[1] - b[0] * a[1]
    cx += (a[0] + b[0]) * f
    cy += (a[1] + b[1]) * f
    area += f * 3
  }
  let best = area ? zelle(cx / area, cy / area, 0) : zelle(minX, minY, 0)
  while (q.length) {
    q.sort((a, b) => a.max - b.max)
    const c = q.pop()!
    if (c.d > best.d) best = c
    if (c.max - best.d <= precision) continue
    h = c.h / 2
    q.push(
      zelle(c.x - h, c.y - h, h),
      zelle(c.x + h, c.y - h, h),
      zelle(c.x - h, c.y + h, h),
      zelle(c.x + h, c.y + h, h)
    )
  }
  return [best.x, best.y]
}

// ---------- projection ----------

export interface Projektion {
  /** viewBox units per input unit */
  massstab: number
  minX: number
  maxY: number
  breite: number
  hoehe: number
  proj: (p: Pt) => Pt
}

/**
 * LV95 decimetres → viewBox units: north up, `breite` wide, a margin of
 * `rand` × the region's width on every side. Height follows the aspect.
 */
export function projektion(
  b: Rahmen,
  breite: number,
  rand: number
): Projektion {
  const [x0, y0, x1, y1] = b
  const r = (x1 - x0) * rand
  const minX = x0 - r
  const maxY = y1 + r
  const massstab = breite / (x1 - x0 + 2 * r)
  const hoehe = Math.round((y1 - y0 + 2 * r) * massstab * 10) / 10
  return {
    massstab,
    minX,
    maxY,
    breite,
    hoehe,
    proj: (p) => [(p[0] - minX) * massstab, (maxY - p[1]) * massstab]
  }
}

// ---------- path text ----------

/** Tenths (integer) → «12.3», «12» for whole numbers. */
export function zahlText(zehntel: number): string {
  const s = (zehntel / 10).toFixed(1)
  const t = s.endsWith('.0') ? s.slice(0, -2) : s
  return t === '-0' ? '0' : t
}

function zug(p: readonly Pt[]): string {
  const d = 'M' + zahlText(p[0]![0]) + ' ' + zahlText(p[0]![1]) + 'l'
  const teile: string[] = []
  for (let i = 1; i < p.length; i++) {
    const dx = zahlText(p[i]![0] - p[i - 1]![0])
    const dy = zahlText(p[i]![1] - p[i - 1]![1])
    teile.push(dx + (dy.startsWith('-') ? '' : ' ') + dy)
  }
  return d + teile.join(' ').replace(/ -/g, '-')
}

/** Closed rings (tenths) → SVG path data: absolute M, relative l, closed with z. */
export function pfadText(ringe: readonly (readonly Pt[])[]): string {
  return ringe
    .filter((r) => r.length >= 3)
    .map((r) => zug(r) + 'z')
    .join('')
}

/** Open polylines (tenths) → SVG path data, not closed. */
export function linienText(linien: readonly (readonly Pt[])[]): string {
  return linien
    .filter((l) => l.length >= 2)
    .map(zug)
    .join('')
}
