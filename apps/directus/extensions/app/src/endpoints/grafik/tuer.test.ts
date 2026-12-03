import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { KommunaleVorlage } from '../../shared/abstimmung/kommunal'
import { REGIONKARTE } from '../../shared/abstimmung/regionkarte'
import {
  parseEidg,
  parseKant,
  type EidgVorlage,
  type KantVorlage,
  type Lesung
} from '../../shared/abstimmung/voteinfo'
import {
  baueAntwort,
  bespielteBfs,
  FORMAT,
  FRUEHESTER_TAG,
  gescheitertAm,
  leseTag,
  stichfrageUrteil,
  wunschAus,
  type Antwort
} from './tuer'

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(
      new URL(`../../shared/abstimmung/fixtures/${name}`, import.meta.url),
      'utf8'
    )
  ) as unknown
}

const WUNSCH = wunschAus(REGIONKARTE)

function eidg(name: string): Lesung<EidgVorlage> {
  return { zustand: 'gelesen', ...parseEidg(fixture(name), WUNSCH) }
}
function kant(name: string): Lesung<KantVorlage> {
  return { zustand: 'gelesen', ...parseKant(fixture(name), WUNSCH) }
}
const KEINE = { zustand: 'keine' as const, stand: null, vorlagen: [] }

function kommunal(ueber: Partial<KommunaleVorlage>): KommunaleVorlage {
  return {
    bfs: '2765',
    gemeinde: 'Binningen',
    vorlagenId: '718394',
    titel: 'Baumschutzreglement der Gemeinde Binningen vom 4. Mai 2026',
    form: 'Abstimmung / Vorlage/Hauptvorlage (A)',
    lesbar: true,
    beendet: true,
    angenommen: true,
    ja: 2513,
    nein: 2076,
    prozentJa: 54.761,
    beteiligung: 47.123,
    stimmberechtigte: 9842,
    stand: '2026-11-29T12:40:00',
    ...ueber
  }
}
const ALLSCHWIL = kommunal({
  bfs: '2762',
  gemeinde: 'Allschwil',
  vorlagenId: '710923',
  titel: 'Volksabstimmung betreffend Umzonung der Parzelle A-788',
  angenommen: false,
  ja: 2417,
  nein: 4183,
  prozentJa: 36.621212121212125
})

const texte = (a: Antwort) => a.hinweise.map((h) => h.text)

function antwort(e: Partial<Parameters<typeof baueAntwort>[0]>): Antwort {
  return baueAntwort({
    tag: '2026-11-29',
    jetzt: '2026-11-29T14:30:00.000Z',
    medium: 'unbenannt',
    eidg: KEINE,
    kant: KEINE,
    kommunal: { ...KEINE },
    region: REGIONKARTE,
    ...e
  })
}

function ansicht(a: Antwort, schluessel: string) {
  const x = a.ansichten.find((v) => v.schluessel === schluessel)
  if (!x) throw new Error(`keine Ansicht ${schluessel}`)
  return x
}

describe('leseTag', () => {
  const heute = '2026-11-30'

  it('nimmt einen vergangenen Sonntag und den heutigen Sonntag', () => {
    expect(leseTag('2026-11-29', heute)).toEqual({
      ok: true,
      wert: '2026-11-29'
    })
    expect(leseTag('2026-11-29', '2026-11-29')).toEqual({
      ok: true,
      wert: '2026-11-29'
    })
  })

  it('verweigert einen Tag, den es nicht gibt', () => {
    const r = leseTag('2026-02-30', heute)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.meldung).toMatch(/JJJJ-MM-TT/)
  })

  it('verweigert einen Tag in der Zukunft', () => {
    const r = leseTag('2026-12-06', heute)
    expect(r).toEqual({
      ok: false,
      meldung:
        'Der 6.12.2026 liegt in der Zukunft; Resultate gibt es erst am Abstimmungstag.'
    })
  })

  it('verweigert einen Montag', () => {
    expect(leseTag('2026-11-30', heute)).toEqual({
      ok: false,
      meldung: 'Der 30.11.2026 ist kein Sonntag; abgestimmt wird an Sonntagen.'
    })
  })

  it('verweigert einen Sonntag vor der ersten kommunalen Datei', () => {
    expect(FRUEHESTER_TAG).toBe('2023-10-22')
    expect(leseTag('2023-10-22', heute)).toEqual({
      ok: true,
      wert: '2023-10-22'
    })
    for (const roh of ['2023-10-15', '2019-05-19', '1900-01-07', '0001-01-07'])
      expect(leseTag(roh, heute)).toEqual({
        ok: false,
        meldung: 'Grafiken gibt es für Abstimmungstage ab dem 22.10.2023.'
      })
  })

  it('verweigert alles, was kein Datum ist', () => {
    for (const roh of [
      'abc',
      '2026-1-29',
      '20261129',
      ' 2026-11-29',
      '2026-11-29T00:00',
      20261129,
      undefined,
      null,
      ['2026-11-29']
    ])
      expect(leseTag(roh, heute).ok).toBe(false)
  })
})

describe('wunschAus und bespielteBfs', () => {
  it('fragt nach allen 17 Gemeinden der Karte, den drei Kantonen über die Nummer, und kommunal nur nach den elf', () => {
    expect(WUNSCH.bfs.size).toBe(17)
    expect([...WUNSCH.kantone]).toEqual([
      ['13', 'BL'],
      ['12', 'BS'],
      ['11', 'SO']
    ])
    expect(bespielteBfs(REGIONKARTE)).toHaveLength(11)
    expect(bespielteBfs(REGIONKARTE)).toContain('2473')
  })
})

describe('baueAntwort — 29. November 2026', () => {
  const a = antwort({
    medium: 'Testblatt',
    eidg: eidg('voteinfo-eidg-2026-11-29.json'),
    kant: kant('voteinfo-kant-2026-11-29.json'),
    kommunal: {
      zustand: 'gelesen',
      stand: '2026-11-29T23:50:00',
      vorlagen: [kommunal({}), ALLSCHWIL]
    }
  })

  it('trägt Format, Tag, Medium und die drei Dateistände', () => {
    expect(a.format).toBe(FORMAT)
    expect(a.tag).toBe('2026-11-29')
    expect(a.erstellt).toBe('2026-11-29T14:30:00.000Z')
    expect(a.medium).toBe('Testblatt')
    expect(a.quellen).toEqual({
      bund: { zustand: 'gelesen', stand: '2026-11-29T15:25:57' },
      kanton: { zustand: 'gelesen', stand: '2026-11-29T15:25:57' },
      kommunal: { zustand: 'gelesen', stand: '2026-11-29T23:50:00' }
    })
    expect(a.fertig).toBe(true)
    expect(a.hinweise).toEqual([])
    expect(a.kantone).toEqual([
      { kuerzel: 'BL', name: 'Basel-Landschaft' },
      { kuerzel: 'BS', name: 'Basel-Stadt' },
      { kuerzel: 'SO', name: 'Solothurn' }
    ])
  })

  it('ordnet die Vorlagen Bund, Kanton, Gemeinde, die Gemeinden nach Name', () => {
    expect(a.vorlagen.map((v) => v.id)).toEqual([
      'bund-6900',
      'bund-6930',
      'kanton-BL-705766',
      'kanton-BL-705791',
      'gemeinde-2762-710923',
      'gemeinde-2765-718394'
    ])
  })

  it('rundet auf eine Stelle, lässt die Stimmen wie geliefert und rechnet die Stände', () => {
    const ahv = a.vorlagen[0]!
    expect(ahv).toMatchObject({
      ebene: 'bund',
      kanton: null,
      bfs: null,
      form: 'vorlage',
      lesbar: true,
      beendet: true,
      angenommen: false,
      staende: { ja: 1.5, nein: 21.5 }
    })
    expect(ahv.ergebnisse.slice(0, 4).map((r) => r.schluessel)).toEqual([
      'CH',
      'BL',
      'BS',
      'SO'
    ])
    expect(ahv.ergebnisse[0]).toEqual({
      gebiet: 'schweiz',
      schluessel: 'CH',
      name: 'Schweiz',
      ausgezaehlt: true,
      jaProzent: 44.8,
      ja: 1212496,
      nein: 1494116,
      beteiligung: 48.3
    })
    expect(ahv.ergebnisse.find((r) => r.schluessel === '2765')).toEqual({
      gebiet: 'gemeinde',
      schluessel: '2765',
      name: 'Binningen',
      ausgezaehlt: true,
      jaProzent: 51,
      ja: 2671,
      nein: 2564,
      beteiligung: 54.6
    })
    expect(a.vorlagen[1]?.staende).toBeNull()
  })

  it('führt bei einer Bundesvorlage alle 17 Gemeinden, bespielte zuerst nach Name', () => {
    const namen = a.vorlagen[0]!.ergebnisse.filter(
      (r) => r.gebiet === 'gemeinde'
    ).map((r) => r.name)
    expect(namen).toHaveLength(17)
    expect(namen.slice(0, 11)).toEqual([
      'Aesch',
      'Allschwil',
      'Arlesheim',
      'Binningen',
      'Bottmingen',
      'Dornach',
      'Münchenstein',
      'Muttenz',
      'Pratteln',
      'Reinach',
      'Riehen'
    ])
    expect(namen[11]).toBe('Basel')
  })

  it('führt bei einer Baselbieter Vorlage nur Baselbieter Gemeinden', () => {
    const bl = a.vorlagen[2]!
    expect(bl.ergebnisse[0]).toMatchObject({
      gebiet: 'kanton',
      name: 'Basel-Landschaft'
    })
    expect(bl.ergebnisse.slice(1).every((r) => r.gebiet === 'gemeinde')).toBe(
      true
    )
    expect(bl.ergebnisse.map((r) => r.schluessel)).not.toContain('2703')
    expect(bl.ergebnisse.map((r) => r.schluessel)).not.toContain('2473')
    expect(bl.ergebnisse).toHaveLength(1 + 13)
  })

  it('Region: Bund mit CH, BL, BS, SO; Kanton mit seinem Kanton; Gemeinde mit ihrer Gemeinde', () => {
    expect(ansicht(a, 'region')).toEqual({
      schluessel: 'region',
      titel: 'Region',
      bfs: null,
      kanton: null,
      vorlagen: [
        { id: 'bund-6900', zeilen: ['CH', 'BL', 'BS', 'SO'] },
        { id: 'bund-6930', zeilen: ['CH', 'BL', 'BS', 'SO'] },
        { id: 'kanton-BL-705766', zeilen: ['BL'] },
        { id: 'kanton-BL-705791', zeilen: ['BL'] },
        { id: 'gemeinde-2762-710923', zeilen: ['2762'] },
        { id: 'gemeinde-2765-718394', zeilen: ['2765'] }
      ]
    })
    expect(a.ansichten[0]?.schluessel).toBe('region')
  })

  it('Binningen sieht Schweiz, Baselland und die eigene kommunale Vorlage — nie Basel-Stadt, nie Allschwil', () => {
    const b = ansicht(a, 'binningen')
    expect(b).toMatchObject({ titel: 'Binningen', bfs: '2765', kanton: 'BL' })
    expect(b.vorlagen).toEqual([
      { id: 'bund-6900', zeilen: ['CH', 'BL', '2765'] },
      { id: 'bund-6930', zeilen: ['CH', 'BL', '2765'] },
      { id: 'kanton-BL-705766', zeilen: ['BL', '2765'] },
      { id: 'kanton-BL-705791', zeilen: ['BL', '2765'] },
      { id: 'gemeinde-2765-718394', zeilen: ['2765'] }
    ])
    expect(b.vorlagen.flatMap((v) => v.zeilen)).not.toContain('BS')
  })

  it('Riehen sieht Schweiz und Basel-Stadt, Dornach Schweiz und Solothurn', () => {
    expect(ansicht(a, 'riehen').vorlagen).toEqual([
      { id: 'bund-6900', zeilen: ['CH', 'BS', '2703'] },
      { id: 'bund-6930', zeilen: ['CH', 'BS', '2703'] }
    ])
    expect(ansicht(a, 'dornach')).toMatchObject({
      bfs: '2473',
      kanton: 'SO',
      vorlagen: [
        { id: 'bund-6900', zeilen: ['CH', 'SO', '2473'] },
        { id: 'bund-6930', zeilen: ['CH', 'SO', '2473'] }
      ]
    })
  })

  it('hat nach der Region je bespielte Gemeinde eine Ansicht, mit dem Slug der API', () => {
    expect(a.ansichten.map((v) => v.schluessel)).toEqual([
      'region',
      'aesch',
      'allschwil',
      'arlesheim',
      'binningen',
      'bottmingen',
      'dornach',
      'muenchenstein',
      'muttenz',
      'pratteln',
      'reinach',
      'riehen'
    ])
  })

  it('führt alle 17 Gemeinden mit Kanton, Slug nur für die bespielten, und die Karte', () => {
    expect(a.gemeinden).toHaveLength(17)
    expect(a.gemeinden[0]).toEqual({
      bfs: '2761',
      name: 'Aesch',
      kanton: 'BL',
      bespielt: true,
      slug: 'aesch'
    })
    expect(a.gemeinden.find((g) => g.bfs === '2701')).toMatchObject({
      name: 'Basel',
      bespielt: false,
      slug: null
    })
    expect(a.karte.gemeinden.map((g) => g.bfs)).toEqual(
      a.gemeinden.map((g) => g.bfs)
    )
    // Basel is named on every map as orientation, and nothing else is.
    expect(
      a.karte.gemeinden.filter((g) => g.orientierung).map((g) => g.bfs)
    ).toEqual(['2701'])
    expect(a.karte).toMatchObject({
      viewBox: REGIONKARTE.viewBox,
      quelle: REGIONKARTE.quelle,
      grenzen: REGIONKARTE.grenzen
    })
  })
})

describe('baueAntwort — kantonale Vorlagen von Basel-Stadt (14. Juni 2026)', () => {
  const a = antwort({
    tag: '2026-06-14',
    kant: kant('voteinfo-kant-2026-06-14.json')
  })

  it('zeigt Binningen keine Basler Vorlage', () => {
    const ids = ansicht(a, 'binningen').vorlagen.map((v) => v.id)
    expect(ids.length).toBe(3)
    expect(ids.every((id) => id.startsWith('kanton-BL-'))).toBe(true)
  })

  it('zeigt Riehen die Basler, Dornach die Solothurner Vorlagen, mit Kanton und Gemeinde', () => {
    const riehen = ansicht(a, 'riehen').vorlagen
    expect(riehen.map((v) => v.id)).toEqual([
      'kanton-BS-562134',
      'kanton-BS-562139',
      'kanton-BS-582013',
      'kanton-BS-582014',
      'kanton-BS-562140',
      'kanton-BS-562143'
    ])
    expect(riehen.every((v) => v.zeilen.join() === 'BS,2703')).toBe(true)
    expect(ansicht(a, 'dornach').vorlagen).toEqual([
      { id: 'kanton-SO-571115', zeilen: ['SO', '2473'] },
      { id: 'kanton-SO-571116', zeilen: ['SO', '2473'] }
    ])
  })

  it('führt bei einer Basler Vorlage Riehen vor Basel und Bettingen', () => {
    const bs = a.vorlagen.find((v) => v.id === 'kanton-BS-582014')!
    expect(bs.form).toBe('stichfrage')
    expect(bs.ergebnisse.map((r) => r.schluessel)).toEqual([
      'BS',
      '2703',
      '2701',
      '2702'
    ])
  })

  it('stellt in der Region jede Kantonsvorlage mit ihrem Kanton allein dar', () => {
    const region = ansicht(a, 'region').vorlagen
    expect(region).toHaveLength(11)
    expect(region.find((v) => v.id === 'kanton-SO-571115')?.zeilen).toEqual([
      'SO'
    ])
  })
})

describe('baueAntwort — kommunale Vorlagen', () => {
  const gegenvorschlag = kommunal({
    vorlagenId: '999',
    titel: 'Gegenvorschlag zur Initiative Baumschutz',
    form: 'Abstimmung / Variante/Gegenvorschlag (B)',
    lesbar: false
  })
  const a = antwort({
    kommunal: {
      zustand: 'gelesen',
      stand: null,
      vorlagen: [
        gegenvorschlag,
        kommunal({ bfs: '2829', gemeinde: 'Liestal', vorlagenId: '1' })
      ]
    }
  })

  it('nennt eine nicht lesbare Vorlage mit ihrem Titel, ohne Zahlen, und sagt es', () => {
    const v = a.vorlagen.find((x) => x.id === 'gemeinde-2765-999')!
    expect(v).toMatchObject({
      ebene: 'gemeinde',
      bfs: '2765',
      form: 'gegenentwurf',
      lesbar: false,
      ergebnisse: []
    })
    expect(a.hinweise).toContainEqual({
      text: 'Gemeinde Binningen: «Gegenvorschlag zur Initiative Baumschutz» wird nicht dargestellt — dargestellt werden nur einfache Ja-Nein-Vorlagen.',
      ansichten: ['region', 'binningen'],
      vorlage: 'gemeinde-2765-999',
      fuer: null
    })
    expect(ansicht(a, 'binningen').vorlagen).toEqual([
      { id: 'gemeinde-2765-999', zeilen: ['2765'] }
    ])
    // It does not hold the day open.
    expect(a.fertig).toBe(true)
  })

  it('übergeht die Vorlage einer Gemeinde ausserhalb der bespielten', () => {
    expect(a.vorlagen.map((v) => v.id)).toEqual(['gemeinde-2765-999'])
  })

  it('zeigt eine noch nicht ausgezählte kommunale Vorlage ohne Zahlen und ohne Urteil', () => {
    const b = antwort({
      kommunal: {
        zustand: 'gelesen',
        stand: null,
        vorlagen: [kommunal({ beendet: false })]
      }
    })
    expect(b.vorlagen[0]).toMatchObject({ beendet: false, angenommen: null })
    expect(b.vorlagen[0]?.ergebnisse[0]).toMatchObject({
      ausgezaehlt: false,
      jaProzent: null,
      ja: null,
      nein: null,
      beteiligung: null
    })
    expect(b.fertig).toBe(false)
  })
})

describe('baueAntwort — Zwischenstand', () => {
  const a = antwort({
    eidg: eidg('voteinfo-eidg-2026-11-29-zwischenstand.json')
  })
  const v = a.vorlagen[0]!

  it('glaubt kein Urteil vor dem Ende und hält den Tag offen', () => {
    expect(v).toMatchObject({ beendet: false, angenommen: null })
    expect(a.fertig).toBe(false)
  })

  it('lässt Schweiz und Kanton ihre Zwischenzahlen, einer offenen Gemeinde keine', () => {
    expect(v.ergebnisse[0]).toMatchObject({
      ausgezaehlt: false,
      jaProzent: 44.8
    })
    expect(v.ergebnisse.find((r) => r.schluessel === 'BL')).toMatchObject({
      ausgezaehlt: false,
      jaProzent: 45.5
    })
    for (const bfs of ['2703', '2765'])
      expect(v.ergebnisse.find((r) => r.schluessel === bfs)).toMatchObject({
        ausgezaehlt: false,
        jaProzent: null,
        ja: null,
        nein: null,
        beteiligung: null
      })
    expect(a.hinweise).toContainEqual({
      text: 'Noch nicht ausgezählt: 2 von 17 Gemeinden der Region.',
      ansichten: ['region'],
      vorlage: null,
      fuer: 'tag'
    })
  })

  it('zählt für eine einzeln eingebettete Vorlage nur deren Gemeinden', () => {
    const lesung = kant('voteinfo-kant-2026-11-29.json')
    const bl = lesung.vorlagen[0]!
    const offen = ['2761', '2762', '2763', '2765', '2767', '2769', '2770']
    for (const bfs of offen)
      bl.gemeinden[bfs] = { ...bl.gemeinden[bfs]!, ausgezaehlt: false }
    const b = antwort({
      eidg: eidg('voteinfo-eidg-2026-11-29-zwischenstand.json'),
      kant: lesung,
      kommunal: { zustand: 'gelesen', stand: null, vorlagen: [ALLSCHWIL] }
    })
    const fuerVorlage = (id: string) =>
      b.hinweise.filter((h) => h.vorlage === id && h.fuer === 'vorlage')
    expect(fuerVorlage(`kanton-BL-${bl.vorlagenId}`)).toEqual([
      {
        text: 'Noch nicht ausgezählt: 7 von 13 Gemeinden.',
        ansichten: ['region'],
        vorlage: `kanton-BL-${bl.vorlagenId}`,
        fuer: 'vorlage'
      }
    ])
    // The other BL Vorlage is counted, and a communal one has one bar only.
    expect(fuerVorlage('kanton-BL-705791')).toEqual([])
    expect(fuerVorlage('gemeinde-2762-710923')).toEqual([])
    expect(fuerVorlage(b.vorlagen[0]!.id).map((h) => h.text)).toEqual([
      'Noch nicht ausgezählt: 2 von 17 Gemeinden.'
    ])
    // The whole region view still gets the one sentence over the day: the
    // seven of Baselland plus Riehen, open in the federal file.
    expect(
      b.hinweise.filter((h) => h.fuer === 'tag').map((h) => h.text)
    ).toEqual(['Noch nicht ausgezählt: 8 von 17 Gemeinden der Region.'])
  })
})

describe('baueAntwort — Dateien, die fehlen oder scheitern', () => {
  it('sagt, welche Datei nicht gelesen werden konnte, und ist dann nicht fertig', () => {
    const a = antwort({
      eidg: eidg('voteinfo-eidg-2026-11-29.json'),
      kant: { zustand: 'fehler', stand: null, vorlagen: [] }
    })
    expect(a.quellen.kanton).toEqual({ zustand: 'fehler', stand: null })
    expect(a.hinweise[0]).toEqual({
      text: 'Die kantonalen Resultate konnten nicht gelesen werden.',
      ansichten: null,
      vorlage: null,
      fuer: null
    })
    expect(a.fertig).toBe(false)
  })

  it('sagt es, wenn es für den Tag gar nichts gibt — und hält den Tag offen', () => {
    // 29.11.2026 asked on that very afternoon: the files may still come.
    const a = antwort({})
    expect(a.vorlagen).toEqual([])
    expect(texte(a)).toEqual([
      'Für diesen Tag hat die Bundeskanzlei noch keine Resultate veröffentlicht.'
    ])
    expect(a.hinweise[0]?.ansichten).toBeNull()
    expect(a.fertig).toBe(false)
    expect(a.ansichten).toHaveLength(12)
    expect(a.ansichten.every((x) => x.vorlagen.length === 0)).toBe(true)
    // A day gone by without files simply has none.
    const vorbei = antwort({ tag: '2026-10-25' })
    expect(texte(vorbei)).toEqual([
      'Für diesen Tag hat die Bundeskanzlei keine Resultate veröffentlicht.'
    ])
    expect(vorbei.fertig).toBe(false)
  })

  it('nennt Gemeinden, die in der eidgenössischen Datei fehlen', () => {
    const lesung = eidg('voteinfo-eidg-2026-11-29.json')
    delete lesung.vorlagen[0]!.gemeinden['2768']
    const a = antwort({ eidg: lesung })
    expect(a.hinweise).toEqual([
      {
        text: 'In den eidgenössischen Resultaten fehlen: Ettingen.',
        ansichten: ['region'],
        vorlage: null,
        fuer: 'tag'
      },
      {
        text: 'In den Resultaten dieser Vorlage fehlen: Ettingen.',
        ansichten: ['region'],
        vorlage: `bund-${lesung.vorlagen[0]!.vorlagenId}`,
        fuer: 'vorlage'
      }
    ])
  })

  it('sagt einer bespielten Gemeinde in ihrer eigenen Ansicht, dass sie fehlt — einzeln nur bei der Vorlage, der sie fehlt', () => {
    const lesung = eidg('voteinfo-eidg-2026-11-29.json')
    delete lesung.vorlagen[0]!.gemeinden['2765']
    const id = `bund-${lesung.vorlagen[0]!.vorlagenId}`
    const a = antwort({ eidg: lesung })
    expect(a.hinweise).toEqual([
      {
        text: 'In den eidgenössischen Resultaten fehlen: Binningen.',
        ansichten: ['region'],
        vorlage: null,
        fuer: 'tag'
      },
      {
        text: 'In den eidgenössischen Resultaten fehlt Binningen.',
        ansichten: ['binningen'],
        vorlage: null,
        fuer: 'tag'
      },
      {
        text: 'In den Resultaten dieser Vorlage fehlen: Binningen.',
        ansichten: ['region'],
        vorlage: id,
        fuer: 'vorlage'
      },
      {
        text: 'In den Resultaten dieser Vorlage fehlt Binningen.',
        ansichten: ['binningen'],
        vorlage: id,
        fuer: 'vorlage'
      }
    ])
  })

  it('nennt Gemeinden, die in der Datei ihres Kantons fehlen', () => {
    const lesung = kant('voteinfo-kant-2026-11-29.json')
    const bl = lesung.vorlagen[0]!
    delete bl.gemeinden['2765']
    delete bl.gemeinden['2768']
    const a = antwort({ kant: lesung })
    const id = `kanton-BL-${bl.vorlagenId}`
    const zu = `In den Resultaten des Kantons Basel-Landschaft zu «${bl.titel}»`
    expect(a.hinweise).toEqual([
      {
        text: `${zu} fehlen: Binningen, Ettingen.`,
        ansichten: ['region'],
        vorlage: id,
        fuer: null
      },
      {
        text: `${zu} fehlt Binningen.`,
        ansichten: ['binningen'],
        vorlage: id,
        fuer: null
      }
    ])
    // Only the canton's own municipalities: Riehen is no gap of a BL file.
    expect(texte(a).join(' ')).not.toContain('Riehen')
  })
})

describe('stichfrageUrteil', () => {
  const ja = { beendet: true, angenommen: true }
  const nein = { beendet: true, angenommen: false }
  const offen = { beendet: false, angenommen: null }

  it('lässt die Stichfrage nur zählen, wenn beide Vorlagen angenommen sind', () => {
    expect(stichfrageUrteil(ja, ja)).toEqual({
      gilt: true,
      grund: 'beide_angenommen'
    })
    expect(stichfrageUrteil(nein, ja)).toEqual({
      gilt: false,
      grund: 'initiative_abgelehnt'
    })
    expect(stichfrageUrteil(ja, nein)).toEqual({
      gilt: false,
      grund: 'gegenentwurf_abgelehnt'
    })
    expect(stichfrageUrteil(nein, nein)).toEqual({
      gilt: false,
      grund: 'beide_abgelehnt'
    })
  })

  it('urteilt nicht, solange eine Vorlage zählt oder fehlt', () => {
    expect(stichfrageUrteil(offen, ja)).toBeNull()
    expect(stichfrageUrteil(ja, undefined)).toBeNull()
  })
})

describe('baueAntwort — Stichfragen', () => {
  it('8. März 2026: die Bargeld-Stichfrage zählt nicht, die Initiative fiel durch', () => {
    const a = antwort({
      tag: '2026-03-08',
      eidg: eidg('voteinfo-eidg-2026-03-08.json')
    })
    const s = a.vorlagen.find((v) => v.id === 'bund-6823')!
    expect(s).toMatchObject({
      form: 'stichfrage',
      stichfrage: { gilt: false, grund: 'initiative_abgelehnt' },
      gescheitertAm: null
    })
    for (const v of a.vorlagen.filter((x) => x.form !== 'stichfrage'))
      expect(v.stichfrage).toBeNull()
  })

  it('27. September 2026: das Baselbieter Trio, beide Vorlagen abgelehnt', () => {
    const a = antwort({
      tag: '2026-09-27',
      kant: kant('voteinfo-kant-2026-09-27.json')
    })
    expect(
      a.vorlagen.find((v) => v.id === 'kanton-BL-603137')?.stichfrage
    ).toEqual({ gilt: false, grund: 'beide_abgelehnt' })
  })

  it('14. Juni 2026: die Basler Stichfrage, gepaart über die Reihenfolge', () => {
    const a = antwort({
      tag: '2026-06-14',
      kant: kant('voteinfo-kant-2026-06-14.json')
    })
    expect(
      a.vorlagen.find((v) => v.id === 'kanton-BS-582014')?.stichfrage
    ).toEqual({ gilt: false, grund: 'initiative_abgelehnt' })
  })
})

describe('gescheitertAm', () => {
  const basis: EidgVorlage = {
    vorlagenId: '1',
    titel: 'Volksinitiative',
    form: 'vorlage',
    reihenfolge: 1,
    paar: null,
    beendet: true,
    angenommen: false,
    doppeltesMehr: true,
    staendeJa: 10,
    staendeNein: 13,
    schweiz: {
      ausgezaehlt: true,
      jaProzent: 50.04,
      ja: 1_000_400,
      nein: 999_600,
      beteiligung: 45
    },
    kantone: {},
    gemeinden: {}
  }

  it('Volksmehr ja, Ständemehr nein: am Ständemehr — aus den ungerundeten Stimmen', () => {
    expect(gescheitertAm(basis)).toBe('staende')
    expect(
      gescheitertAm({
        ...basis,
        schweiz: { ...basis.schweiz, ja: null, nein: null }
      })
    ).toBe('staende')
  })

  it('Ständemehr ja, Volksmehr nein: am Volksmehr', () => {
    expect(
      gescheitertAm({
        ...basis,
        staendeJa: 13,
        staendeNein: 10,
        schweiz: { ...basis.schweiz, jaProzent: 49.9, ja: 1, nein: 2 }
      })
    ).toBe('volk')
  })

  it('sonst nichts: beide nein, angenommen, offen, ohne Ständemehr, Stichfrage', () => {
    const beideNein = {
      ...basis,
      schweiz: { ...basis.schweiz, ja: 1, nein: 2 }
    }
    expect(gescheitertAm(beideNein)).toBeNull()
    expect(gescheitertAm({ ...basis, angenommen: true })).toBeNull()
    expect(
      gescheitertAm({ ...basis, beendet: false, angenommen: null })
    ).toBeNull()
    expect(gescheitertAm({ ...basis, doppeltesMehr: false })).toBeNull()
    expect(gescheitertAm({ ...basis, form: 'stichfrage' })).toBeNull()
  })
})
