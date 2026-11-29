import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  kommunalBasisAus,
  kommunalUrl,
  liesKommunal,
  parseKommunal
} from './kommunal'

// The real file of the vote Sunday of 29 November 2026 (state 13:40), cut down
// to Baselland, one Zurich group with a counter-proposal and a tie-break, and
// one election.
const fixture = JSON.parse(
  readFileSync(
    new URL('./fixtures/kommunal-2026-11-29.json', import.meta.url),
    'utf8'
  )
) as unknown

const UNSERE = [
  '2703',
  '2761',
  '2762',
  '2763',
  '2765',
  '2767',
  '2769',
  '2770',
  '2773',
  '2831'
]

describe('parseKommunal — die kommunalen Vorlagen eines Tages', () => {
  const liste = parseKommunal(fixture, UNSERE)

  it('findet von den bespielten Gemeinden genau Allschwil und Binningen — nicht Liestal', () => {
    expect(liste.map((v) => v.gemeinde)).toEqual(['Allschwil', 'Binningen'])
  })

  it('liest Allschwils Umzonung als abgelehnt, mit den Zahlen der Gemeinde', () => {
    expect(liste[0]).toMatchObject({
      bfs: '2762',
      titel:
        'Volksabstimmung betreffend Umzonung der Parzelle A-788 in eine Zentrumszone',
      lesbar: true,
      beendet: true,
      angenommen: false,
      ja: 2417,
      nein: 4183,
      stimmberechtigte: 13221,
      stand: '2026-11-29T12:55:00'
    })
    expect(liste[0]?.prozentJa).toBeCloseTo(36.62, 2)
    expect(liste[0]?.beteiligung).toBeCloseTo(51.85, 2)
  })

  it('liest Binningens Baumschutzreglement als angenommen', () => {
    expect(liste[1]).toMatchObject({
      bfs: '2765',
      titel: 'Baumschutzreglement der Gemeinde Binningen vom 4. Mai 2026',
      lesbar: true,
      beendet: true,
      angenommen: true,
      ja: 2513,
      nein: 2076
    })
    expect(liste[1]?.prozentJa).toBeCloseTo(54.76, 2)
  })

  it('ordnet ueber die BFS-Nummer zu, in jedem Kanton', () => {
    // Bonstetten (ZH, BFS 3) is nobody's unless somebody covers it.
    const bonstetten = parseKommunal(fixture, ['3'])
    expect(bonstetten.length).toBeGreaterThan(0)
    expect(bonstetten.every((v) => v.gemeinde === 'Bonstetten')).toBe(true)
  })

  it('deutet weder Gegenvorschlag noch Stichfrage — auch die Hauptvorlage daneben nicht', () => {
    const bonstetten = parseKommunal(fixture, ['3'])
    expect(bonstetten).toHaveLength(3)
    expect(bonstetten.every((v) => !v.lesbar)).toBe(true)
    expect(bonstetten.map((v) => v.form)).toEqual([
      'Abstimmung / Vorlage / Hauptvorlage (A)',
      'Abstimmung / Variante / Gegenvorschlag (B)',
      'Abstimmung / Stichfrage (A oder B)'
    ])
  })

  it('nennt eine Wahl, ohne sie zu lesen', () => {
    const wahl = parseKommunal(fixture, ['66'])
    expect(wahl).toHaveLength(1)
    expect(wahl[0]).toMatchObject({
      gemeinde: 'Opfikon',
      lesbar: false,
      beendet: false,
      form: 'Majorzwahl / Hauptwahl'
    })
  })

  it('kennt ohne Liste nichts — und stolpert nicht ueber eine fremde Form', () => {
    expect(parseKommunal(null, UNSERE)).toEqual([])
    expect(parseKommunal({ kantone: 'x' }, UNSERE)).toEqual([])
    expect(
      parseKommunal({ kantone: [{ vorlagen: [null, 7] }] }, UNSERE)
    ).toEqual([])
  })

  it('haelt eine Vorlage ohne ausgezaehltes Gebiet fuer nicht beendet', () => {
    const offen = parseKommunal(
      {
        kantone: [
          {
            vorlagen: [
              {
                geoLevelnummer: 2762,
                geoLevelname: 'Allschwil',
                geoLevelLevel: 3,
                vorlagenId: 1,
                hauptvorlagenId: 1,
                vorlagenTitel: [{ langKey: 'de', text: 'Eine Vorlage' }],
                vorlageBeendet: true,
                geschaeftsTypId: 1,
                geschaeftsSubTypId: 1,
                resultat: { gebietAusgezaehlt: false }
              }
            ]
          }
        ]
      },
      UNSERE
    )
    expect(offen[0]).toMatchObject({ lesbar: true, beendet: false, ja: null })
  })
})

describe('liesKommunal', () => {
  it('baut die Adresse aus dem Tag', () => {
    expect(
      kommunalUrl('https://ogd-static.voteinfo-app.ch/v4/ogd', '2026-11-29')
    ).toBe(
      'https://ogd-static.voteinfo-app.ch/v4/ogd/kommunale_resultate_2026_11_29.json'
    )
  })

  it('liest die Adresse aus der Zeile der Quelle, oder keine', () => {
    expect(
      kommunalBasisAus({
        abstimmungen_kommunal: 'https://ogd-static.voteinfo-app.ch/v4/ogd/'
      })
    ).toBe('https://ogd-static.voteinfo-app.ch/v4/ogd')
    expect(kommunalBasisAus({ abstimmungen_kommunal: 'ftp://x' })).toBeNull()
    expect(kommunalBasisAus({})).toBeNull()
    expect(kommunalBasisAus(null)).toBeNull()
  })

  it('kennt ohne Datei keinen kommunalen Urnengang — 404 und 403', async () => {
    for (const status of [404, 403]) {
      const leer = async () => new Response('', { status })
      expect(
        await liesKommunal('https://x', '2026-11-29', UNSERE, leer)
      ).toBeNull()
    }
  })

  it('wirft bei einer anderen Absage', async () => {
    const kaputt = async () => new Response('', { status: 500 })
    await expect(
      liesKommunal('https://x', '2026-11-29', UNSERE, kaputt)
    ).rejects.toThrow(/500/)
  })

  it('liest die Datei des Tages', async () => {
    const da = async () =>
      new Response(JSON.stringify(fixture), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    const liste = await liesKommunal('https://x', '2026-11-29', UNSERE, da)
    expect(liste?.map((v) => v.bfs)).toEqual(['2762', '2765'])
  })
})
