import { describe, expect, it, vi } from 'vitest'
import { REGIONKARTE } from '../../shared/abstimmung/regionkarte'
import { baueAntwort, type Antwort, type Zustand } from './tuer'
import {
  erstelleZwischenspeicher,
  schlechterAls,
  ttlFuer,
  TTL_FEHLER,
  TTL_HEUTE_FERTIG,
  TTL_LAEUFT,
  TTL_NICHTS,
  TTL_VERGANGEN,
  zeitpunktText
} from './zwischenspeicher'

function antwort(
  tag: string,
  zustand: Zustand = 'gelesen',
  fertig = true,
  kanton: Zustand = zustand
): Antwort {
  const a = baueAntwort({
    tag,
    jetzt: '2026-11-29T14:00:00.000Z',
    medium: 'unbenannt',
    eidg: { zustand, stand: null, vorlagen: [] },
    kant: { zustand: kanton, stand: null, vorlagen: [] },
    kommunal: { zustand, stand: null, vorlagen: [] },
    region: REGIONKARTE
  })
  return { ...a, fertig }
}

/** An answer whose three files are in the given states (default: read). */
function gemischt(
  z: Partial<Record<'bund' | 'kanton' | 'kommunal', Zustand>>
): Antwort {
  const lesung = (zustand: Zustand) => ({ zustand, stand: null, vorlagen: [] })
  return baueAntwort({
    tag: '2026-11-29',
    jetzt: '2026-11-29T14:00:00.000Z',
    medium: 'unbenannt',
    eidg: lesung(z.bund ?? 'gelesen'),
    kant: lesung(z.kanton ?? 'gelesen'),
    kommunal: lesung(z.kommunal ?? 'gelesen'),
    region: REGIONKARTE
  })
}

/** Lets every pending promise and timer of this turn run. */
const ruhe = () => new Promise((r) => setTimeout(r, 0))

function uhr(start: number) {
  let t = start
  return {
    jetzt: () => t,
    weiter: (ms: number) => {
      t += ms
    }
  }
}

// 29.11.2026 14:00 UTC = 15.00 Uhr in Zurich.
const START = Date.UTC(2026, 10, 29, 14, 0, 0)

describe('ttlFuer', () => {
  it('kennt die vier Klassen und den Lesefehler', () => {
    const heute = '2026-11-29'
    expect(ttlFuer(antwort('2026-11-29', 'gelesen', false), heute)).toBe(
      TTL_LAEUFT
    )
    expect(ttlFuer(antwort('2026-11-29', 'gelesen', true), heute)).toBe(
      TTL_HEUTE_FERTIG
    )
    expect(ttlFuer(antwort('2026-09-27'), heute)).toBe(TTL_VERGANGEN)
    expect(ttlFuer(antwort('2026-09-27', 'keine'), heute)).toBe(TTL_NICHTS)
    expect(ttlFuer(antwort('2026-11-29', 'keine'), heute)).toBe(TTL_NICHTS)
    expect(
      ttlFuer(antwort('2026-09-27', 'gelesen', false, 'fehler'), heute)
    ).toBe(TTL_FEHLER)
    expect([TTL_LAEUFT, TTL_HEUTE_FERTIG, TTL_VERGANGEN, TTL_NICHTS]).toEqual([
      60_000, 600_000, 21_600_000, 600_000
    ])
  })

  it('gibt einem leeren heutigen Tag die Frist für «nichts», obwohl er nicht fertig ist', () => {
    const leer = gemischt({ bund: 'keine', kanton: 'keine', kommunal: 'keine' })
    expect(leer.fertig).toBe(false)
    expect(ttlFuer(leer, '2026-11-29')).toBe(TTL_NICHTS)
  })
})

describe('schlechterAls', () => {
  it('nur wenn die neue Antwort eine Datei verlor und keine gewann', () => {
    const alle = gemischt({})
    expect(schlechterAls(gemischt({ kanton: 'fehler' }), alle)).toBe(true)
    expect(
      schlechterAls(
        gemischt({ kanton: 'fehler' }),
        gemischt({ bund: 'fehler' })
      )
    ).toBe(false)
    expect(
      schlechterAls(
        gemischt({ kanton: 'fehler', bund: 'fehler' }),
        gemischt({ bund: 'fehler' })
      )
    ).toBe(true)
    expect(schlechterAls(alle, gemischt({ bund: 'fehler' }))).toBe(false)
  })
})

describe('zeitpunktText', () => {
  it('schreibt den Zeitpunkt in Zürcher Zeit', () => {
    expect(zeitpunktText(START)).toBe('29.11.2026, 15.00 Uhr')
  })
})

describe('erstelleZwischenspeicher', () => {
  it('lädt einen Tag einmal und liefert ihn bis zum Ablauf aus dem Speicher', async () => {
    const u = uhr(START)
    const lade = vi.fn(async (tag: string) => antwort(tag, 'gelesen', false))
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-29'
    })
    expect((await z.hole('2026-11-29')).ttlSekunden).toBe(60)
    u.weiter(59_000)
    await z.hole('2026-11-29')
    expect(lade).toHaveBeenCalledTimes(1)
    u.weiter(1_000)
    // Expired: answered at once with a short downstream period, reloaded behind.
    expect((await z.hole('2026-11-29')).ttlSekunden).toBe(10)
    expect(lade).toHaveBeenCalledTimes(2)
    await ruhe()
    expect((await z.hole('2026-11-29')).ttlSekunden).toBe(60)
    expect(lade).toHaveBeenCalledTimes(2)
    expect(z.anzahl()).toBe(1)
  })

  it('liefert einen abgelaufenen Wert sofort, auch wenn zwei andere Tage alle Plätze halten', async () => {
    const u = uhr(START)
    const offen: (() => void)[] = []
    const lade = vi.fn(async (tag: string) => {
      if (tag !== '2026-11-29') await new Promise<void>((r) => offen.push(r))
      return antwort(tag, 'gelesen', false)
    })
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-29'
    })
    const erste = await z.hole('2026-11-29')
    u.weiter(61_000)
    const alt1 = z.hole('2026-03-08')
    const alt2 = z.hole('2026-06-14')
    const heute = await z.hole('2026-11-29')
    expect(heute.wert).toBe(erste.wert)
    expect(heute.wert.hinweise).toEqual([])
    // Exactly one reload of today, even when asked twice; it waits for a slot.
    await z.hole('2026-11-29')
    expect(lade.mock.calls.map((c) => c[0])).toEqual([
      '2026-11-29',
      '2026-03-08',
      '2026-06-14'
    ])
    offen.shift()?.()
    await alt1
    await ruhe()
    expect(lade.mock.calls.map((c) => c[0])).toEqual([
      '2026-11-29',
      '2026-03-08',
      '2026-06-14',
      '2026-11-29'
    ])
    offen.shift()?.()
    await alt2
  })

  it('stellt heute in der Warteschlange vor die anderen Tage', async () => {
    const offen: (() => void)[] = []
    const lade = vi.fn(async (tag: string) => {
      await new Promise<void>((r) => offen.push(r))
      return antwort(tag)
    })
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: () => START,
      heute: () => '2026-11-29'
    })
    const alle = [
      z.hole('2026-03-08'),
      z.hole('2026-06-14'),
      z.hole('2026-09-27'),
      z.hole('2025-11-30'),
      z.hole('2026-11-29')
    ]
    await ruhe()
    expect(lade).toHaveBeenCalledTimes(2)
    offen.shift()?.()
    await ruhe()
    expect(lade.mock.calls[2]?.[0]).toBe('2026-11-29')
    while (offen.length > 0 || lade.mock.calls.length < 5) {
      offen.shift()?.()
      await ruhe()
    }
    await Promise.all(alle)
  })

  it('verweigert einen weiteren Tag, wenn schon zu viele warten', async () => {
    const offen: (() => void)[] = []
    const lade = vi.fn(async (tag: string) => {
      await new Promise<void>((r) => offen.push(r))
      return antwort(tag)
    })
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: () => START,
      heute: () => '2026-11-30',
      wartend: 2
    })
    const tage = ['2026-03-08', '2026-06-14', '2026-09-27', '2025-11-30']
    const geholt = tage.map((t) => z.hole(t))
    await expect(z.hole('2025-09-28')).rejects.toThrow(/too many loads/)
    // Today still gets in line.
    const heute = z.hole('2026-11-30')
    while (offen.length > 0 || lade.mock.calls.length < 5) {
      offen.shift()?.()
      await ruhe()
    }
    await Promise.all([...geholt, heute])
    expect(lade.mock.calls.map((c) => c[0])).not.toContain('2025-09-28')
  })

  it('hält einen vergangenen Tag sechs Stunden', async () => {
    const u = uhr(START)
    const lade = vi.fn(async (tag: string) => antwort(tag))
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-29'
    })
    expect((await z.hole('2026-09-27')).ttlSekunden).toBe(21_600)
    u.weiter(6 * 3_600_000 - 1)
    await z.hole('2026-09-27')
    expect(lade).toHaveBeenCalledTimes(1)
  })

  it('ruft den Lader für zwei gleichzeitige Anfragen nur einmal', async () => {
    let loese: (a: Antwort) => void = () => undefined
    const lade = vi.fn(
      () =>
        new Promise<Antwort>((r) => {
          loese = r
        })
    )
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: () => START,
      heute: () => '2026-11-29'
    })
    const a = z.hole('2026-11-29')
    const b = z.hole('2026-11-29')
    loese(antwort('2026-11-29'))
    const [x, y] = await Promise.all([a, b])
    expect(lade).toHaveBeenCalledTimes(1)
    expect(x.wert).toBe(y.wert)
  })

  it('liefert bei einem Fehler den alten Wert, mit Hinweis und kurzer Frist', async () => {
    const u = uhr(START)
    const lade = vi
      .fn<(tag: string) => Promise<Antwort>>()
      .mockResolvedValueOnce(antwort('2026-11-29', 'gelesen', false))
      .mockRejectedValueOnce(new Error('weg'))
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-29'
    })
    await z.hole('2026-11-29')
    u.weiter(61_000)
    // The expired value goes out at once — the source has not failed yet.
    expect((await z.hole('2026-11-29')).wert.hinweise).toEqual([])
    await ruhe()
    const alt = await z.hole('2026-11-29')
    expect(alt.ttlSekunden).toBe(60)
    expect(alt.wert.hinweise).toContainEqual({
      text: 'Ältere Fassung vom 29.11.2026, 15.00 Uhr, die Quelle antwortet gerade nicht.',
      ansichten: null,
      vorlage: null,
      fuer: null
    })
    // Served stale from memory until the short period is over, then tried again.
    u.weiter(30_000)
    expect((await z.hole('2026-11-29')).wert.hinweise).toHaveLength(1)
    expect(lade).toHaveBeenCalledTimes(2)
  })

  it('behält den alten Wert auch, wenn die neue Antwort eine gelesene Datei verliert', async () => {
    const u = uhr(START)
    const lade = vi
      .fn<(tag: string) => Promise<Antwort>>()
      .mockResolvedValueOnce(antwort('2026-11-29', 'gelesen', false))
      .mockResolvedValueOnce(antwort('2026-11-29', 'gelesen', false, 'fehler'))
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-29'
    })
    await z.hole('2026-11-29')
    u.weiter(61_000)
    await z.hole('2026-11-29')
    await ruhe()
    const r = await z.hole('2026-11-29')
    expect(r.wert.quellen.kanton.zustand).toBe('gelesen')
    expect(r.wert.hinweise.at(-1)?.text).toMatch(/^Ältere Fassung vom/)
  })

  it('nimmt die neue Antwort, wenn die Fehler nur die Datei wechseln', async () => {
    const u = uhr(START)
    const lade = vi
      .fn<(tag: string) => Promise<Antwort>>()
      .mockResolvedValueOnce(gemischt({ bund: 'fehler' }))
      .mockResolvedValueOnce(gemischt({ kanton: 'fehler' }))
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-29'
    })
    expect((await z.hole('2026-11-29')).wert.quellen.bund.zustand).toBe(
      'fehler'
    )
    u.weiter(61_000)
    await z.hole('2026-11-29')
    await ruhe()
    const r = await z.hole('2026-11-29')
    expect(r.wert.quellen.bund.zustand).toBe('gelesen')
    expect(r.wert.quellen.kanton.zustand).toBe('fehler')
    expect(r.ttlSekunden).toBe(60)
    expect(r.wert.hinweise.map((h) => h.text)).toEqual([
      'Die kantonalen Resultate konnten nicht gelesen werden.'
    ])
  })

  it('wirft, wenn es keinen alten Wert gibt — und speichert nichts', async () => {
    const z = erstelleZwischenspeicher({
      lade: async () => {
        throw new Error('weg')
      },
      jetzt: () => START,
      heute: () => '2026-11-29'
    })
    await expect(z.hole('2026-11-29')).rejects.toThrow('weg')
    expect(z.anzahl()).toBe(0)
  })

  it('rückt einen gefragten Tag nach hinten: es fliegt der am längsten nicht gefragte', async () => {
    const u = uhr(START)
    const lade = vi.fn(async (tag: string) => antwort(tag))
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-30'
    })
    await z.hole('2026-11-29')
    for (let i = 1; i <= 20; i++) {
      u.weiter(1)
      await z.hole('2026-11-29')
      await z.hole(`2025-01-${String(i).padStart(2, '0')}`)
    }
    await z.hole('2026-11-29')
    expect(lade).toHaveBeenCalledTimes(21)
    expect(z.anzahl()).toBe(20)
  })

  it('verdrängt heute nie, auch wenn es am längsten nicht gefragt wurde', async () => {
    const u = uhr(START)
    const lade = vi.fn(async (tag: string) => antwort(tag, 'gelesen', false))
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-29'
    })
    await z.hole('2026-11-29')
    for (let i = 1; i <= 25; i++)
      await z.hole(`2025-01-${String(i).padStart(2, '0')}`)
    await z.hole('2026-11-29')
    expect(lade).toHaveBeenCalledTimes(26)
  })

  it('hält Tage ohne Datei abseits: sie verdrängen keinen Tag mit Zahlen', async () => {
    const u = uhr(START)
    const lade = vi.fn(async (tag: string) =>
      antwort(tag, tag.startsWith('2025') ? 'keine' : 'gelesen')
    )
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-30'
    })
    await z.hole('2026-09-27')
    for (let i = 1; i <= 30; i++)
      await z.hole(`2025-01-${String(i).padStart(2, '0')}`)
    await z.hole('2026-09-27')
    expect(lade).toHaveBeenCalledTimes(31)
    expect(z.anzahl()).toBe(21)
  })

  it('lädt über alle Tage höchstens zwei zugleich; die übrigen warten', async () => {
    const offen: (() => void)[] = []
    let gleichzeitig = 0
    let hoechstens = 0
    const lade = vi.fn(async (tag: string) => {
      gleichzeitig++
      hoechstens = Math.max(hoechstens, gleichzeitig)
      await new Promise<void>((r) => offen.push(r))
      gleichzeitig--
      return antwort(tag)
    })
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: () => START,
      heute: () => '2026-11-30'
    })
    const tage = ['2026-03-08', '2026-06-14', '2026-09-27', '2026-11-29']
    const alle = Promise.all(tage.map((t) => z.hole(t)))
    await Promise.resolve()
    expect(lade).toHaveBeenCalledTimes(2)
    while (lade.mock.calls.length < 4 || offen.length > 0) {
      offen.shift()?.()
      await new Promise((r) => setTimeout(r, 0))
    }
    await alle
    expect(hoechstens).toBe(2)
    expect(lade).toHaveBeenCalledTimes(4)
  })

  it('gibt den Platz auch frei, wenn das Laden scheitert', async () => {
    const lade = vi
      .fn<(tag: string) => Promise<Antwort>>()
      .mockRejectedValueOnce(new Error('weg'))
      .mockRejectedValueOnce(new Error('weg'))
      .mockImplementation(async (tag) => antwort(tag))
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: () => START,
      heute: () => '2026-11-30'
    })
    await expect(z.hole('2026-03-08')).rejects.toThrow('weg')
    await expect(z.hole('2026-06-14')).rejects.toThrow('weg')
    expect((await z.hole('2026-09-27')).wert.tag).toBe('2026-09-27')
  })

  it('behält höchstens zwanzig Tage; der älteste fliegt', async () => {
    const u = uhr(START)
    const lade = vi.fn(async (tag: string) => antwort(tag))
    const z = erstelleZwischenspeicher({
      lade,
      jetzt: u.jetzt,
      heute: () => '2026-11-29'
    })
    const tage = Array.from(
      { length: 21 },
      (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`
    )
    for (const tag of tage) {
      await z.hole(tag)
      u.weiter(1)
    }
    expect(z.anzahl()).toBe(20)
    await z.hole(tage[1]!)
    expect(lade).toHaveBeenCalledTimes(21)
    await z.hole(tage[0]!)
    expect(lade).toHaveBeenCalledTimes(22)
  })
})
