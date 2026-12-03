import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  HOECHSTENS_BYTES,
  kantUrl,
  liesEidg,
  liesKant,
  liesKommunaleLesung,
  parseEidg,
  parseKant,
  type Wunsch
} from './voteinfo'

// Cut from the real VoteInfo files by a throwaway script: Switzerland, the
// cantons SO/BS/BL (kant: plus Lucerne, to prove a foreign canton is
// ignored) and only the 25 municipalities of the region map.
function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
  ) as unknown
}

const REGION = [
  '2473',
  '2474',
  '2475',
  '2701',
  '2702',
  '2703',
  '2761',
  '2762',
  '2763',
  '2765',
  '2766',
  '2767',
  '2768',
  '2769',
  '2770',
  '2771',
  '2772',
  '2773',
  '2774',
  '2775',
  '2785',
  '2822',
  '2824',
  '2825',
  '2831'
]
const WUNSCH: Wunsch = {
  kantone: new Map([
    ['11', 'SO'],
    ['12', 'BS'],
    ['13', 'BL']
  ]),
  bfs: new Set(REGION)
}

function antwort(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

describe('kantUrl', () => {
  it('baut die kantonale Datei neben der eidgenössischen', () => {
    expect(
      kantUrl('https://ogd-static.voteinfo-app.ch/v1/ogd', '2026-11-29')
    ).toBe(
      'https://ogd-static.voteinfo-app.ch/v1/ogd/sd-t-17-02-20261129-kantAbstimmung.json'
    )
  })
})

describe('parseEidg — 29. November 2026', () => {
  const { stand, vorlagen } = parseEidg(
    fixture('voteinfo-eidg-2026-11-29.json'),
    WUNSCH
  )
  const ahv = vorlagen.find((v) => v.vorlagenId === '6900')!

  it('liest den Stand der Datei und jede Vorlage mit Titel und Urteil', () => {
    expect(stand).toBe('2026-11-29T15:25:57')
    expect(vorlagen.map((v) => v.vorlagenId)).toEqual(['6900', '6930'])
    expect(ahv.titel).toMatch(/^Bundesbeschluss über die Zusatzfinanzierung/)
    expect(ahv).toMatchObject({
      form: 'vorlage',
      beendet: true,
      angenommen: false,
      doppeltesMehr: true,
      staendeJa: 1.5,
      staendeNein: 21.5
    })
    expect(vorlagen[1]).toMatchObject({
      doppeltesMehr: false,
      angenommen: true
    })
  })

  it('lässt die Prozente unverändert und schlüsselt die Kantone über die Nummer', () => {
    expect(ahv.schweiz).toEqual({
      ausgezaehlt: true,
      jaProzent: 44.797555025,
      ja: 1212496,
      nein: 1494116,
      beteiligung: 48.291810514
    })
    expect(Object.keys(ahv.kantone).sort()).toEqual(['BL', 'BS', 'SO'])
    expect(ahv.kantone['BL']).toMatchObject({ ja: 42294, nein: 50704 })
    expect(ahv.kantone['BS']?.jaProzent).toBe(56.685545869)
  })

  it('trägt genau die Gemeinden der Region, ohne die Auslandschweizer von Basel-Stadt', () => {
    expect(Object.keys(ahv.gemeinden).sort()).toEqual([...REGION].sort())
    expect(ahv.gemeinden['9120']).toBeUndefined()
    expect(ahv.gemeinden['2765']).toEqual({
      ausgezaehlt: true,
      jaProzent: 51.021967526,
      ja: 2671,
      nein: 2564,
      beteiligung: 54.582401951
    })
  })

  it('nimmt nur, was gewünscht ist', () => {
    const eng = parseEidg(fixture('voteinfo-eidg-2026-11-29.json'), {
      kantone: new Map([['13', 'BL']]),
      bfs: new Set(['2765'])
    })
    expect(Object.keys(eng.vorlagen[0]!.kantone)).toEqual(['BL'])
    expect(Object.keys(eng.vorlagen[0]!.gemeinden)).toEqual(['2765'])
  })
})

describe('parseEidg — die Stichfrage vom 8. März 2026', () => {
  const { vorlagen } = parseEidg(
    fixture('voteinfo-eidg-2026-03-08.json'),
    WUNSCH
  )

  it('erkennt Initiative, Gegenentwurf und Stichfrage an der Vorlagenart', () => {
    expect(vorlagen.map((v) => [v.vorlagenId, v.form])).toEqual([
      ['6821', 'initiative_mit_gegenentwurf'],
      ['6822', 'gegenentwurf'],
      ['6823', 'stichfrage']
    ])
    expect(vorlagen.map((v) => v.paar)).toEqual([
      null,
      null,
      { initiative: '6821', gegenentwurf: '6822' }
    ])
  })

  it('gibt der Stichfrage Ja für die Initiative und Nein für den Gegenentwurf', () => {
    const sf = vorlagen[2]!
    expect(sf.gemeinden['2765']).toMatchObject({ ja: 1598, nein: 3852 })
    expect(sf.gemeinden['2765']?.jaProzent).toBeCloseTo(29.32, 2)
    expect(sf.angenommen).toBe(false)
  })
})

describe('parseEidg — noch nicht ausgezählt', () => {
  const { stand, vorlagen } = parseEidg(
    fixture('voteinfo-eidg-2026-11-29-zwischenstand.json'),
    WUNSCH
  )
  const v = vorlagen[0]!

  it('glaubt vorlageAngenommen nicht, solange die Vorlage nicht beendet ist', () => {
    expect(stand).toBe('2026-11-29T13:05:00')
    expect(v.beendet).toBe(false)
    expect(v.angenommen).toBeNull()
  })

  it('lässt Schweiz und Kanton ihre Zwischenzahlen, nimmt einer offenen Gemeinde jede Zahl', () => {
    expect(v.schweiz).toMatchObject({
      ausgezaehlt: false,
      jaProzent: 44.797555025
    })
    expect(v.kantone['BL']).toMatchObject({ ausgezaehlt: false, ja: 42294 })
    // Riehen sends postal votes with figures but not counted — shown as nothing.
    expect(v.gemeinden['2703']).toEqual({
      ausgezaehlt: false,
      jaProzent: null,
      ja: null,
      nein: null,
      beteiligung: null
    })
    expect(v.gemeinden['2765']?.ausgezaehlt).toBe(false)
    expect(v.gemeinden['2761']?.ausgezaehlt).toBe(true)
  })
})

describe('parseKant', () => {
  it('29.11.2026: nur Basel-Landschaft — Basel-Stadt und Solothurn fehlen, Luzern wird übergangen', () => {
    const { stand, vorlagen } = parseKant(
      fixture('voteinfo-kant-2026-11-29.json'),
      WUNSCH
    )
    expect(stand).toBe('2026-11-29T15:25:57')
    expect(vorlagen.map((v) => [v.kanton, v.vorlagenId, v.form])).toEqual([
      ['BL', '705766', 'vorlage'],
      ['BL', '705791', 'vorlage']
    ])
    expect(vorlagen[0]).toMatchObject({
      titel: 'Verfassungsinitiative Fairer Arbeitsmarkt',
      beendet: true,
      angenommen: false,
      kantonZahlen: { ausgezaehlt: true, ja: 31669, nein: 52444 }
    })
    expect(vorlagen[0]?.gemeinden['2765']).toMatchObject({
      ja: 1607,
      nein: 3174
    })
    // Only BL municipalities vote on a BL Vorlage.
    expect(vorlagen[0]?.gemeinden['2703']).toBeUndefined()
    expect(Object.keys(vorlagen[0]!.gemeinden)).toHaveLength(19)
  })

  it('14.06.2026: die Basler Initiative mit Gegenvorschlag und Stichfrage — die Form aus Titel und Reihenfolge', () => {
    const { vorlagen } = parseKant(
      fixture('voteinfo-kant-2026-06-14.json'),
      WUNSCH
    )
    const bs = vorlagen.filter((v) => v.kanton === 'BS')
    expect(bs.map((v) => [v.vorlagenId, v.form])).toEqual([
      ['562134', 'vorlage'],
      ['562139', 'initiative_mit_gegenentwurf'],
      ['562140', 'vorlage'],
      ['562143', 'vorlage'],
      ['582013', 'gegenentwurf'],
      ['582014', 'stichfrage']
    ])
    expect(bs[0]?.gemeinden['2703']).toMatchObject({ ja: 3802, nein: 4870 })
    expect(Object.keys(bs[0]!.gemeinden).sort()).toEqual([
      '2701',
      '2702',
      '2703'
    ])
    expect(vorlagen.filter((v) => v.kanton === 'SO')).toHaveLength(2)
    expect(
      vorlagen.find((v) => v.kanton === 'SO')?.gemeinden['2473']
    ).toMatchObject({ ja: 1481, nein: 692 })
  })

  it('27.09.2026: das Baselbieter Trio mit hauptvorlagenId', () => {
    const { vorlagen } = parseKant(
      fixture('voteinfo-kant-2026-09-27.json'),
      WUNSCH
    )
    expect(
      vorlagen.filter((v) => v.kanton === 'BL').map((v) => v.form)
    ).toEqual(['initiative_mit_gegenentwurf', 'gegenentwurf', 'stichfrage'])
    expect(vorlagen.find((v) => v.vorlagenId === '603137')?.paar).toEqual({
      initiative: '603131',
      gegenentwurf: '603134'
    })
    expect(vorlagen.find((v) => v.vorlagenId === '603131')?.paar).toBeNull()
  })

  it('14.06.2026: die Basler Stichfrage, gepaart über die Reihenfolge', () => {
    const { vorlagen } = parseKant(
      fixture('voteinfo-kant-2026-06-14.json'),
      WUNSCH
    )
    expect(vorlagen.find((v) => v.vorlagenId === '582014')?.paar).toEqual({
      initiative: '562139',
      gegenentwurf: '582013'
    })
  })

  it('08.03.2026: zwei Baselbieter Trios nebeneinander, gepaart über Titel und Reihenfolge', () => {
    const v = (id: number, r: number, titel: string) => ({
      vorlagenId: id,
      reihenfolgeAnzeige: r,
      hauptvorlagenId: null,
      vorlagenTitel: [{ langKey: 'de', text: titel }],
      resultat: {},
      gemeinden: []
    })
    const { vorlagen } = parseKant(
      {
        kantone: [
          {
            geoLevelnummer: 13,
            vorlagen: [
              v(429185, 1, 'Initiative Tempo 30 auf Hauptstrassen'),
              v(
                429388,
                2,
                'Initiative Tempo 30 auf Hauptstrassen: Gegenvorschlag'
              ),
              v(429482, 3, 'Initiative Tempo 30 auf Hauptstrassen: Stichfrage'),
              v(430618, 4, 'Initiative Prämienabzug für alle'),
              v(430619, 5, 'Initiative Prämienabzug für alle: Gegenvorschlag'),
              v(430620, 6, 'Initiative Prämienabzug für alle: Stichfrage'),
              v(430636, 7, 'Solar-Initiative')
            ]
          }
        ]
      },
      WUNSCH
    )
    const paar = (id: string) => vorlagen.find((x) => x.vorlagenId === id)?.paar
    expect(paar('429482')).toEqual({
      initiative: '429185',
      gegenentwurf: '429388'
    })
    expect(paar('430620')).toEqual({
      initiative: '430618',
      gegenentwurf: '430619'
    })
    expect(paar('430636')).toBeNull()
  })

  it('27.09.2026 Zürich: ein Gegenvorschlag, der auf sich selbst zeigt, hat keine Hauptvorlage', () => {
    // As delivered: every Vorlage points to itself — that means «stand-alone»,
    // and the unrelated Vorlage displayed before it is no initiative.
    const v = (id: number, r: number, titel: string) => ({
      vorlagenId: id,
      reihenfolgeAnzeige: r,
      hauptvorlagenId: id,
      vorlagenTitel: [{ langKey: 'de', text: titel }],
      resultat: {},
      gemeinden: []
    })
    const { vorlagen } = parseKant(
      {
        kantone: [
          {
            geoLevelnummer: 13,
            vorlagen: [
              v(
                595368,
                1,
                'Lehrpersonalgesetz (LPG) (Änderung vom 3. März 2026)'
              ),
              v(
                595371,
                2,
                'Patientinnen- und Patientengesetz (Änderung vom 10. März 2026; Gegenvorschlag zur Volksinitiative «Für eine gute Pflege»)'
              )
            ]
          }
        ]
      },
      WUNSCH
    )
    expect(vorlagen.map((x) => [x.vorlagenId, x.form, x.paar])).toEqual([
      ['595368', 'vorlage', null],
      ['595371', 'gegenentwurf', null]
    ])
  })

  it('29.11.2026 Luzern: hauptvorlagenId paart das Trio, die eigenständigen zeigen auf sich', () => {
    const { vorlagen } = parseKant(fixture('voteinfo-kant-2026-11-29.json'), {
      kantone: new Map([['3', 'LU']]),
      bfs: new Set()
    })
    expect(vorlagen.map((x) => [x.vorlagenId, x.form])).toEqual([
      ['688813', 'initiative_mit_gegenentwurf'],
      ['688814', 'gegenentwurf'],
      ['688815', 'stichfrage'],
      ['688816', 'vorlage'],
      ['688817', 'vorlage']
    ])
    expect(vorlagen.find((x) => x.vorlagenId === '688815')?.paar).toEqual({
      initiative: '688813',
      gegenentwurf: '688814'
    })
  })

  it('lässt eine Stichfrage ohne auffindbares Paar ungepaart', () => {
    const { vorlagen } = parseKant(
      {
        kantone: [
          {
            geoLevelnummer: 12,
            vorlagen: [
              {
                vorlagenId: 1,
                reihenfolgeAnzeige: 1,
                vorlagenTitel: [{ langKey: 'de', text: 'Stichfrage' }],
                resultat: {},
                gemeinden: []
              }
            ]
          }
        ]
      },
      WUNSCH
    )
    expect(vorlagen[0]).toMatchObject({ form: 'stichfrage', paar: null })
  })

  it('nimmt den französischen Titel, wo der deutsche leer ist', () => {
    const { vorlagen } = parseKant(
      {
        timestamp: 'x',
        kantone: [
          {
            geoLevelnummer: 13,
            vorlagen: [
              {
                vorlagenId: 1,
                vorlagenTitel: [
                  { langKey: 'de', text: ' ' },
                  { langKey: 'fr', text: ' Loi sur  ' }
                ],
                resultat: {},
                gemeinden: []
              }
            ]
          }
        ]
      },
      WUNSCH
    )
    expect(vorlagen[0]?.titel).toBe('Loi sur')
  })
})

describe('die Leser', () => {
  const basis = 'https://ogd-static.voteinfo-app.ch/v1/ogd'

  it('liest die eidgenössische Datei unter ihrer Adresse', async () => {
    const doFetch = vi.fn(async () =>
      antwort(200, fixture('voteinfo-eidg-2026-11-29.json'))
    )
    const lesung = await liesEidg(basis, '2026-11-29', WUNSCH, doFetch)
    expect(doFetch).toHaveBeenCalledWith(
      `${basis}/sd-t-17-02-20261129-eidgAbstimmung.json`
    )
    expect(lesung.zustand).toBe('gelesen')
    expect(lesung.stand).toBe('2026-11-29T15:25:57')
    expect(lesung.vorlagen).toHaveLength(2)
  })

  it('403 und 404 heissen «keine Datei»', async () => {
    for (const status of [403, 404]) {
      const lesung = await liesKant(basis, '2026-11-30', WUNSCH, async () =>
        antwort(status)
      )
      expect(lesung).toEqual({ zustand: 'keine', stand: null, vorlagen: [] })
    }
  })

  it('ein anderer Status, ein Netzfehler, kaputtes JSON oder eine fremde Form heissen «fehler» — und nichts wird geworfen', async () => {
    const protokoll = { warn: vi.fn() }
    const faelle: (() => Promise<Response>)[] = [
      async () => antwort(500),
      async () => {
        throw new TypeError('fetch failed')
      },
      async () => new Response('<html>', { status: 200 }),
      async () => antwort(200, { kantone: 'nein' })
    ]
    for (const fall of faelle) {
      const lesung = await liesEidg(
        basis,
        '2026-11-29',
        WUNSCH,
        fall,
        protokoll
      )
      expect(lesung.zustand).toBe('fehler')
    }
    expect(protokoll.warn).toHaveBeenCalledTimes(4)
    // English, for the log, without a body.
    expect(protokoll.warn.mock.calls[0]?.[0]).toMatch(/^voteinfo: status 500/)
  })

  it('verweigert eine Datei über der Obergrenze, ohne sie zu lesen', async () => {
    const protokoll = { warn: vi.fn() }
    const json = vi.fn()
    const gross = {
      status: 200,
      ok: true,
      headers: new Headers({
        'content-length': String(HOECHSTENS_BYTES + 1)
      }),
      body: null,
      json
    } as unknown as Response
    const lesung = await liesEidg(
      basis,
      '2026-11-29',
      WUNSCH,
      async () => gross,
      protokoll
    )
    expect(lesung.zustand).toBe('fehler')
    expect(json).not.toHaveBeenCalled()
    expect(protokoll.warn.mock.calls[0]?.[0]).toMatch(/bytes refused/)
  })

  it('zählt auch einen Körper ohne Content-Length und bricht über der Obergrenze ab', async () => {
    const protokoll = { warn: vi.fn() }
    const stueck = new Uint8Array(1024 * 1024).fill(32)
    let gezogen = 0
    let abgebrochen = false
    const strom = new ReadableStream<Uint8Array>({
      pull(c) {
        gezogen++
        c.enqueue(stueck)
      },
      cancel() {
        abgebrochen = true
      }
    })
    // Chunked: no Content-Length, an endless body of spaces.
    const lesung = await liesKommunaleLesung(
      basis,
      '2026-11-29',
      [],
      async () => new Response(strom, { status: 200 }),
      protokoll
    )
    expect(lesung.zustand).toBe('fehler')
    expect(abgebrochen).toBe(true)
    expect(gezogen).toBeLessThanOrEqual(HOECHSTENS_BYTES / stueck.length + 2)
    expect(protokoll.warn.mock.calls[0]?.[0]).toMatch(
      /^voteinfo: body exceeded \d+ bytes, refused/
    )
  })

  it('nennt einen abgelaufenen Körper beim Namen, nicht «not JSON»', async () => {
    const protokoll = { warn: vi.fn() }
    const strom = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"kantone": ['))
        c.error(new DOMException('The operation timed out.', 'TimeoutError'))
      }
    })
    const lesung = await liesKant(
      basis,
      '2026-11-29',
      WUNSCH,
      async () => new Response(strom, { status: 200 }),
      protokoll
    )
    expect(lesung.zustand).toBe('fehler')
    expect(protokoll.warn.mock.calls[0]?.[0]).toMatch(
      /^voteinfo: body read aborted or timed out \(TimeoutError\)/
    )
  })

  it('liest die kommunale Datei mit dem Parser von kommunal.ts und ihrem Zeitstempel', async () => {
    const doFetch = vi.fn(async () =>
      antwort(200, fixture('kommunal-2026-11-29.json'))
    )
    const lesung = await liesKommunaleLesung(
      'https://ogd-static.voteinfo-app.ch/v4/ogd',
      '2026-11-29',
      ['2762', '2765', '2703'],
      doFetch
    )
    expect(doFetch).toHaveBeenCalledWith(
      'https://ogd-static.voteinfo-app.ch/v4/ogd/kommunale_resultate_2026_11_29.json'
    )
    expect(lesung.zustand).toBe('gelesen')
    expect(lesung.stand).toBe('2026-11-29T13:40:52')
    expect(lesung.vorlagen.map((v) => v.bfs)).toEqual(['2762', '2765'])
    const keine = await liesKommunaleLesung('b', '2026-11-29', [], async () =>
      antwort(403)
    )
    expect(keine.zustand).toBe('keine')
  })
})
