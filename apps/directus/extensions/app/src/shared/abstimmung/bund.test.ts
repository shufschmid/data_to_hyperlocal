import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  bundFuer,
  bundUrl,
  liesBund,
  parseBund,
  tendenz,
  titelKern
} from './bund'

const fixture = JSON.parse(
  readFileSync(
    new URL('./fixtures/bund-2026-09-27-ohne-kantone.json', import.meta.url),
    'utf8'
  )
) as unknown

describe('parseBund — das Ergebnis des Bundes', () => {
  it('liest die Vorlagen des Tages mit dem Zwischenstand, am Nachmittag noch nicht beendet', () => {
    const liste = parseBund(fixture)
    expect(liste).toHaveLength(2)
    expect(liste[0]?.titel).toMatch(/Neutralitätsinitiative/)
    expect(liste.every((v) => !v.beendet)).toBe(true)
    // 30,9 Prozent Ja, 0 zu 18,5 Staende bisher: die Tendenz ist Nein.
    expect(liste[0]).toMatchObject({
      angenommen: false,
      staendeJa: 0,
      staendeNein: 18.5,
      stand: '2026-09-27T14:34:01'
    })
    expect(liste[0]?.jaProzent).toBeCloseTo(30.93, 2)
  })

  it('traut `vorlageAngenommen` erst, wenn die Vorlage beendet ist', () => {
    const liste = parseBund({
      schweiz: {
        vorlagen: [
          {
            vorlagenTitel: [{ langKey: 'de', text: 'A' }],
            vorlageBeendet: false,
            vorlageAngenommen: true
          },
          {
            vorlagenTitel: [{ langKey: 'de', text: 'B' }],
            vorlageBeendet: true,
            vorlageAngenommen: false
          }
        ]
      }
    })
    expect(liste.map((v) => [v.titel, v.beendet, v.angenommen])).toEqual([
      ['A', false, null],
      ['B', true, false]
    ])
  })

  it('nimmt als Tendenz Volks- und Staendemehr, bei Gleichstand keine', () => {
    expect(tendenz(55, null, null)).toBe(true)
    expect(tendenz(45, null, null)).toBe(false)
    expect(tendenz(55, 8, 12)).toBe(false)
    expect(tendenz(55, 12, 8)).toBe(true)
    expect(tendenz(50, 12, 8)).toBeNull()
    expect(tendenz(55, 10, 10)).toBeNull()
    expect(tendenz(null, null, null)).toBeNull()
  })

  it('paart ueber den Titel, nie ueber die Reihenfolge', () => {
    const liste = parseBund(fixture)
    expect(
      bundFuer(
        'Volksinitiative «Wahrung der schweizerischen Neutralität (Neutralitätsinitiative)»',
        liste
      )
    ).toBe(liste[0])
    expect(bundFuer('Eine kantonale Vorlage', liste)).toBeNull()
  })
})

describe('bundFuer — die vier Titel vom 29. November 2026', () => {
  // The Bund's titles as its file printed them that Sunday, and the canton's
  // as its live publication did. Two of four differ.
  const bund = (titel: string) => ({
    titel,
    angenommen: null,
    beendet: false,
    jaProzent: null,
    staendeJa: null,
    staendeNein: null,
    stand: null
  })
  const liste = [
    bund(
      'Bundesbeschluss über die Zusatzfinanzierung der AHV durch eine Erhöhung der Mehrwertsteuer'
    ),
    bund('Volksinitiative «Für eine Einschränkung von Feuerwerk»'),
    bund(
      'Volksinitiative «Ja zu fairen Bundessteuern auch für Ehepaare – Diskriminierung der Ehe endlich abschaffen!»'
    ),
    bund('Änderung des Bundesgesetzes über das Kriegsmaterial (KMG)')
  ]

  it('paart alle vier — auch wo der Kanton das Erlassdatum und der Bund das Kuerzel schreibt', () => {
    expect(
      bundFuer(
        'Bundesbeschluss vom 19. Juni 2026 über die Zusatzfinanzierung der AHV durch eine Erhöhung der Mehrwertsteuer',
        liste
      )
    ).toBe(liste[0])
    expect(
      bundFuer('Volksinitiative «Für eine Einschränkung von Feuerwerk»', liste)
    ).toBe(liste[1])
    expect(
      bundFuer(
        'Volksinitiative «Ja zu fairen Bundessteuern auch für Ehepaare – Diskriminierung der Ehe endlich abschaffen!»',
        liste
      )
    ).toBe(liste[2])
    expect(
      bundFuer(
        'Änderung vom 19. Dezember 2025 des Bundesgesetzes über das Kriegsmaterial',
        liste
      )
    ).toBe(liste[3])
  })

  it('liest das Kuerzel auch in der langen Form des Kantons weg', () => {
    expect(
      titelKern(
        'Änderung vom 19. Dezember 2025 des Bundesgesetzes über das Kriegsmaterial (Kriegsmaterialgesetz, KMG)'
      )
    ).toBe(
      titelKern('Änderung des Bundesgesetzes über das Kriegsmaterial (KMG)')
    )
  })

  it('raet nicht, wo zwei Vorlagen denselben Kern tragen', () => {
    const doppelt = [
      bund('Änderung vom 1. März 2026 des Asylgesetzes (AsylG)'),
      bund('Änderung vom 20. Juni 2026 des Asylgesetzes (AsylG)')
    ]
    expect(bundFuer('Änderung des Asylgesetzes', doppelt)).toBeNull()
    // The exact title still wins where it exists.
    expect(
      bundFuer('Änderung vom 20. Juni 2026 des Asylgesetzes (AsylG)', doppelt)
    ).toBe(doppelt[1])
  })

  it('paart eine kantonale Vorlage weiterhin mit nichts', () => {
    expect(
      bundFuer(
        'Formulierte Gesetzesinitiative «für ein bezahlbares U-Abo für Kinder und Jugendliche im Kanton Basel-Landschaft» vom 1. September 2025',
        liste
      )
    ).toBeNull()
  })
})

describe('liesBund', () => {
  it('baut die Adresse aus dem Tag', () => {
    expect(
      bundUrl('https://ogd-static.voteinfo-app.ch/v1/ogd', '2026-09-27')
    ).toBe(
      'https://ogd-static.voteinfo-app.ch/v1/ogd/sd-t-17-02-20260927-eidgAbstimmung.json'
    )
  })

  it('kennt ohne Datei keinen Bund', async () => {
    const leer = async () => new Response('', { status: 404 })
    expect(await liesBund('https://x', '2026-09-27', leer)).toBeNull()
  })

  it('wirft bei einer anderen Absage', async () => {
    const kaputt = async () => new Response('', { status: 500 })
    await expect(liesBund('https://x', '2026-09-27', kaputt)).rejects.toThrow(
      /500/
    )
  })
})
