import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import {
  anzahl,
  ansichtFuer,
  briefingModell,
  briefingTitel,
  dateiname,
  einbettungsCode,
  entzerreMarken,
  flaechenFarbe,
  grafikModell,
  grafikPfad,
  hinweiseFuer,
  istImRahmen,
  istTag,
  KLASSEN,
  kurzTitel,
  laeuftNoch,
  leseGrafikAntwort,
  pngSkala,
  prozent,
  standText,
  standZeile,
  staendeZahl,
  svgMarkup,
  tagLang,
  textBreite,
  umbrechen,
  teileZeilen,
  urteil,
  weiterLaden,
  wertText,
  zeitpunktText,
  zuercherTag,
  BREITE,
  FARBEN,
  KARTE_BREITE,
  kartenStrecken,
  kartenUmriss,
  linkerRand,
  PNG_BREITE,
  type Antwort,
  type GrafikVorlage,
  type Grafikmodell,
  type SvgElement
} from './grafik'
import tag1129 from './fixtures/grafik-2026-11-29.json'
import tag0308 from './fixtures/grafik-2026-03-08.json'
import tag0614 from './fixtures/grafik-2026-06-14.json'
import tag0927 from './fixtures/grafik-2026-09-27.json'
import zwischen from './fixtures/grafik-zwischenstand.json'

// Die Fixtures sind echte Antworten des Backends (VoteInfo vom 29.11.2026,
// 14.6.2026, 8.3.2026, 27.9.2026 und ein künstlicher Zwischenstand), mit der
// Karte, wie sie seit dem 3.12.2026 erzeugt wird (17 Gemeinden, Basel als
// Orientierung).
const NOV = tag1129 as unknown as Antwort
const MAERZ = tag0308 as unknown as Antwort
const JUNI = tag0614 as unknown as Antwort
const SEPT = tag0927 as unknown as Antwort
const ZWISCHEN = zwischen as unknown as Antwort
const ALLE = [NOV, MAERZ, JUNI, SEPT, ZWISCHEN]

type Text = Extract<SvgElement, { art: 'text' }>
type Flaeche = Extract<SvgElement, { art: 'flaeche' }>
type Rechteck = Extract<SvgElement, { art: 'rect' }>

const textElemente = (m: Grafikmodell) => m.elemente.filter((e): e is Text => e.art === 'text')
const inhalt = (e: Text) => e.teile.map((t) => t.text).join('')
const texte = (m: Grafikmodell) => textElemente(m).map(inhalt)
/** The texts outside the map, in order: the map is drawn first, its labels lead the element list. */
const fliesstext = (m: Grafikmodell) =>
  textElemente(m)
    .filter((e) => e.halo === undefined)
    .map(inhalt)
const flaechen = (m: Grafikmodell) => m.elemente.filter((e): e is Flaeche => e.art === 'flaeche')
const feldVon = (m: Grafikmodell, bfs: string) => flaechen(m).find((f) => f.gemeinde?.bfs === bfs)
const rechtecke = (m: Grafikmodell) => m.elemente.filter((e): e is Rechteck => e.art === 'rect')
type Linie = Extract<SvgElement, { art: 'linie' }>
/** The leader line from the municipality on the map to its row: the only lines this thin. */
const verweislinien = (m: Grafikmodell) =>
  m.elemente.filter((e): e is Linie => e.art === 'linie' && e.staerke === 0.75)
/** The map labels: the only texts with a halo. */
const marken = (m: Grafikmodell) =>
  textElemente(m)
    .filter((e) => e.halo !== undefined)
    .map(inhalt)

function modell(a: Antwort, slug: string | null, id: string): Grafikmodell {
  const ansicht = ansichtFuer(a, slug)!
  const av = ansicht.vorlagen.find((v) => v.id === id)!
  return grafikModell(a, ansicht, av)!
}

const briefing = (a: Antwort, slug: string | null) => briefingModell(a, ansichtFuer(a, slug)!)

/** The verdict as one string. */
const urteilText = (a: Antwort, v: GrafikVorlage) => (urteil(a, v) ?? []).map((t) => t.text).join('')

/** Left and right edge of a text, by the estimate the layout breaks lines with. */
function kanten(e: Text): [number, number] {
  const b = textBreite(inhalt(e), e.groesse, e.gewicht)
  const links = e.anker === 'start' ? e.x : e.anker === 'end' ? e.x - b : e.x - b / 2
  return [links, links + b]
}

/** Where the first map of a model stands: its frame's corner and scale, its outline's top and foot. */
function karteLage(m: Grafikmodell): { x: number; y: number; s: number; oben: number; unten: number } {
  const f = flaechen(m).find((x) => x.fuellung === 'none' && x.gemeinde === undefined)!
  const t = /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(f.transform)!
  const [x, y, s] = [Number(t[1]), Number(t[2]), Number(t[3])]
  const u = kartenUmriss(NOV.karte)
  return { x, y, s, oben: y + u.oben * s, unten: y + u.unten * s }
}

/** A text's box, by the same estimate: left, right, top, bottom. */
function kiste(e: Text): { l: number; r: number; o: number; u: number } {
  const [l, r] = kanten(e)
  return { l, r, o: e.y - e.groesse * 0.75, u: e.y + e.groesse * 0.2 }
}

/** Whether the line crosses the box (Liang–Barsky clipping). */
function schneidet(
  s: { x1: number; y1: number; x2: number; y2: number },
  k: { l: number; r: number; o: number; u: number }
): boolean {
  let t0 = 0
  let t1 = 1
  const dx = s.x2 - s.x1
  const dy = s.y2 - s.y1
  for (const [p, q] of [
    [-dx, s.x1 - k.l],
    [dx, k.r - s.x1],
    [-dy, s.y1 - k.o],
    [dy, k.u - s.y1]
  ] as const) {
    if (p === 0) {
      if (q < 0) return false
      continue
    }
    const t = q / p
    if (p < 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 > t1) return false
  }
  return true
}

describe('Tag und Zeit', () => {
  it('nimmt nur echte Kalendertage der Form JJJJ-MM-TT', () => {
    expect(istTag('2026-11-29')).toBe(true)
    expect(istTag('2026-02-30')).toBe(false)
    expect(istTag('2026-11-29T00:00')).toBe(false)
    expect(istTag('29.11.2026')).toBe(false)
    expect(istTag(20261129)).toBe(false)
  })

  it('rechnet den Zürcher Kalendertag, nicht den UTC-Tag', () => {
    // 23.30 UTC am Samstag ist in Zürich schon Sonntag.
    expect(zuercherTag(new Date('2026-11-28T23:30:00Z'))).toBe('2026-11-29')
    expect(zuercherTag(new Date('2026-07-04T21:59:00Z'))).toBe('2026-07-04')
  })

  it('lädt nur neu, solange der heutige Tag nicht fertig ist', () => {
    expect(laeuftNoch({ fertig: false, tag: '2026-11-29' }, '2026-11-29')).toBe(true)
    expect(laeuftNoch({ fertig: true, tag: '2026-11-29' }, '2026-11-29')).toBe(false)
    expect(laeuftNoch({ fertig: false, tag: '2026-11-29' }, '2026-11-30')).toBe(false)
  })

  it('schreibt Tag und Stand, wie man sie liest', () => {
    expect(tagLang('2026-03-08')).toBe('8. März 2026')
    expect(standText('2026-11-29T15:25:57')).toBe('29.11.2026, 15.25 Uhr')
    expect(standText('2026-10-01T09:10:20')).toBe('01.10.2026, 9.10 Uhr')
    expect(standText(null)).toBeNull()
  })
})

describe('Zahlen', () => {
  it('Prozent mit Komma und einer Stelle', () => {
    expect(prozent(51)).toBe('51,0 %')
    expect(prozent(44.8)).toBe('44,8 %')
  })

  it('der Wert neben dem Balken sagt, wofür er steht', () => {
    expect(wertText({ jaProzent: 44.8 }, 'vorlage')).toBe('44,8 % Ja')
    expect(wertText({ jaProzent: 40.7 }, 'stichfrage')).toBe('40,7 % Initiative')
    expect(wertText({ jaProzent: null }, 'vorlage')).toBeNull()
  })

  it('Tausender mit dem Schweizer Apostroph', () => {
    expect(anzahl(2671)).toBe('2’671')
    expect(anzahl(1212496)).toBe('1’212’496')
    expect(anzahl(971)).toBe('971')
  })

  it('Stände mit Halbkantonen', () => {
    expect(staendeZahl(1.5)).toBe('1½')
    expect(staendeZahl(21.5)).toBe('21½')
    expect(staendeZahl(0.5)).toBe('½')
    expect(staendeZahl(23)).toBe('23')
  })
})

describe('Farbskala', () => {
  const f = (jaProzent: number | null, ja: number | null = null, nein: number | null = null) =>
    flaechenFarbe({ jaProzent, ja, nein })

  it('teilt in acht Klassen um 50, die Grenze gehört zur oberen Klasse', () => {
    expect(f(20)).toBe('#8c1d24')
    expect(f(34.9)).toBe('#8c1d24')
    expect(f(35)).toBe('#c8323a')
    expect(f(44.9)).toBe('#e8787b')
    expect(f(49.9)).toBe('#f5bcbd')
    expect(f(50.1)).toBe('#b9d4f2')
    expect(f(55)).toBe('#6fa6e3')
    expect(f(64.9)).toBe('#2f72c4')
    expect(f(65)).toBe('#1a4b8c')
    expect(f(99)).toBe('#1a4b8c')
    expect(KLASSEN).toHaveLength(8)
  })

  it('entscheidet bei genau 50,0 nach den Stimmen', () => {
    expect(f(50, 1001, 1000)).toBe('#b9d4f2')
    expect(f(50, 1000, 1001)).toBe('#f5bcbd')
    expect(f(50, 473, 473)).toBe('#d9d9d9')
    expect(f(50)).toBe('#d9d9d9')
  })

  it('malt eine nicht ausgezählte Fläche grau', () => {
    expect(f(null)).toBe('#b8b8b8')
  })

  it('malt einen Gleichstand grau und nennt ihn in der Legende', () => {
    // The real one (Pfeffingen, U-Abo, 473 zu 473) left the map on 3.12.2026; the same tie on Ettingen.
    const gleich: Antwort = {
      ...NOV,
      vorlagen: NOV.vorlagen.map((v) =>
        v.id !== 'kanton-BL-705791'
          ? v
          : {
              ...v,
              ergebnisse: v.ergebnisse.map((e) =>
                e.schluessel === '2768' ? { ...e, ja: 473, nein: 473, jaProzent: 50 } : e
              )
            }
      )
    }
    const m = modell(gleich, null, 'kanton-BL-705791')
    expect(feldVon(m, '2768')?.fuellung).toBe('#d9d9d9')
    expect(texte(m)).toContain('Gleichstand')
    expect(texte(briefing(gleich, 'binningen'))).toContain('Gleichstand')
    expect(texte(briefing(NOV, 'binningen'))).not.toContain('Gleichstand')
  })
})

describe('Zeilenumbruch', () => {
  it('bricht an Wortgrenzen und kürzt nichts', () => {
    const titel =
      'Volksinitiative «Ja zu fairen Bundessteuern auch für Ehepaare – Diskriminierung der Ehe endlich abschaffen!»'
    const zeilen = umbrechen(titel, 332, 15, 700)
    expect(zeilen.length).toBeGreaterThan(1)
    expect(zeilen.join(' ')).toBe(titel)
    for (const z of zeilen) expect(textBreite(z, 15, 700)).toBeLessThanOrEqual(332)
  })

  it('misst jedes Stück an der Zeile, auf der es landet — auch wenn die nächste schmaler ist', () => {
    // Beside the map the lines narrow downwards; a piece cut for the open line used to land on the next one.
    const breiten = [300, 200, 200, 200, 200, 200]
    const zeilen = umbrechen(
      'Bundesgesetz über die Energieversorgungssicherheitsmassnahmen und Netzinfrastrukturfinanzierung',
      (i) => breiten[i] ?? 200,
      15,
      700
    )
    zeilen.forEach((z, i) => expect(textBreite(z, 15, 700)).toBeLessThanOrEqual(breiten[i] ?? 200))
    expect(zeilen.join('').replace(/ /g, '')).toBe(
      'BundesgesetzüberdieEnergieversorgungssicherheitsmassnahmenundNetzinfrastrukturfinanzierung'
    )
  })

  it('hält ein Datum zusammen, mit seinem Jahr', () => {
    const titel = 'Baumschutzreglement der Gemeinde Binningen vom 4. Mai 2026'
    for (let breite = 120; breite <= 420; breite += 5) {
      const zeilen = umbrechen(titel, breite, 12.5, 700)
      expect(zeilen.some((z) => z.includes('4. Mai 2026'))).toBe(true)
    }
  })

  it('bricht ein überlanges Wort nach dem Bindestrich, sonst zwischen Zeichen — und lässt nichts weg', () => {
    const wort = '(Sammlungszentrum-Volksinitiative)»'
    expect(textBreite(wort, 21, 700)).toBeGreaterThan(336)
    const zeilen = umbrechen(`Initiative ${wort}`, 336, 21, 700)
    expect(zeilen).toEqual(['Initiative (Sammlungszentrum-', 'Volksinitiative)»'])
    for (const z of zeilen) expect(textBreite(z, 21, 700)).toBeLessThanOrEqual(336)

    const lang = umbrechen('Kurz Donaudampfschifffahrtsgesellschaft', 50, 14)
    expect(lang[0]).toBe('Kurz')
    expect(lang.slice(1).join('')).toBe('Donaudampfschifffahrtsgesellschaft')
    for (const z of lang) expect(textBreite(z, 14)).toBeLessThanOrEqual(50)
    expect(umbrechen('Hallo und/oder', 1000, 14)).toEqual(['Hallo und/oder'])
  })

  it('beginnt keine Zeile mit «·» und beendet keine damit', () => {
    const fuss = teileZeilen(
      [
        'Quelle: VoteInfo, Stand: Bund und Kanton 29.11.2026, 15.25 Uhr; Gemeinde 29.11.2026, 23.50 Uhr',
        'Karte © swisstopo'
      ],
      332,
      9.5,
      false
    )
    expect(fuss.length).toBeGreaterThan(1)
    for (const z of fuss) {
      expect(z).not.toMatch(/^·/)
      expect(z).not.toMatch(/·$/)
      expect(textBreite(z, 9.5)).toBeLessThanOrEqual(332)
    }
    expect(teileZeilen(['Zwischenstand', '1’212’496 Ja', '1’494’116 Nein'], 1000, 11)).toEqual([
      'Zwischenstand · 1’212’496 Ja · 1’494’116 Nein'
    ])
  })

  it('trennt den Tag nicht vom Monat', () => {
    const zeilen = umbrechen('Baumschutzreglement der Gemeinde Binningen vom 4. Mai 2026', 300, 15, 700)
    expect(zeilen.some((z) => z.endsWith('4.'))).toBe(false)
  })
})

describe('kurzTitel', () => {
  it('zeigt bei einer Volksinitiative nur den Namen, ohne Guillemets', () => {
    expect(kurzTitel('Volksinitiative «Für eine Einschränkung von Feuerwerk»')).toBe(
      'Für eine Einschränkung von Feuerwerk'
    )
    expect(
      kurzTitel(
        'Kantonale Initiative «Für die Einrichtung eines Sammlungszentrums im Rundhofgebäude der Messe Basel (Sammlungszentrum-Volksinitiative)»'
      )
    ).toBe(
      'Für die Einrichtung eines Sammlungszentrums im Rundhofgebäude der Messe Basel (Sammlungszentrum-Volksinitiative)'
    )
    expect(kurzTitel('Eidgenössische Volksinitiative «Digitalisierung jetzt!»')).toBe(
      'Digitalisierung jetzt!'
    )
    expect(kurzTitel('Kantonale Volksinitiative «Mehr Bäume»')).toBe('Mehr Bäume')
    expect(kurzTitel('Verfassungsinitiative «Fairer Arbeitsmarkt»')).toBe('Fairer Arbeitsmarkt')
    expect(kurzTitel('Gesetzesinitiative «Ja»')).toBe('Ja')
    // Guillemets inside the name stay as they are.
    expect(kurzTitel('Volksinitiative «Für ein «freies» Land»')).toBe('Für ein «freies» Land')
  })

  it('lässt alles andere ganz', () => {
    const ganz = [
      'Verfassungsinitiative Fairer Arbeitsmarkt',
      'Gesetzesinitiative für ein bezahlbares U-Abo',
      'Gegenentwurf zur Volksinitiative «Digitalisierung jetzt!»',
      'Gegenvorschlag Volksinitiative «Digitalisierung jetzt!»',
      'Stichfrage zur Gesetzesinitiative «Fairer Kompromiss bei der Mehrwertabgabe»',
      'Formulierte Gesetzesinitiative «Fairer Kompromiss bei der Mehrwertabgabe» vom 10. Juni 2025',
      'Kantonale Initiative für ein «Neues Stadttaubenkonzept Kanton Basel-Stadt»',
      'Neubau «KAPO-Stützpunkt» in Oensingen; Bewilligung eines Verpflichtungskredites',
      'Volksinitiative «A» und «B»',
      'Volksinitiative «»',
      'Bundesbeschluss über die Zusatzfinanzierung der AHV durch eine Erhöhung der Mehrwertsteuer'
    ]
    for (const t of ganz) expect(kurzTitel(t)).toBe(t)
  })

  it('hält gegen jeden Titel der Fixtures in Front und Backend', () => {
    const ordner = [
      join(__dirname, 'fixtures'),
      join(__dirname, '../../../directus/extensions/app/src/shared/abstimmung/fixtures')
    ]
    const titel = new Set<string>()
    const lauf = (o: unknown): void => {
      if (Array.isArray(o)) o.forEach(lauf)
      else if (o !== null && typeof o === 'object') {
        const r = o as Record<string, unknown>
        if (r.langKey === 'de' && typeof r.text === 'string') titel.add(r.text)
        for (const [k, v] of Object.entries(r)) {
          if ((k === 'titel' || k === 'title_de_ch') && typeof v === 'string') titel.add(v)
          else lauf(v)
        }
      }
    }
    for (const o of ordner) {
      for (const n of readdirSync(o).filter((n) => n.endsWith('.json'))) {
        lauf(JSON.parse(readFileSync(join(o, n), 'utf8')))
      }
    }
    expect(titel.size).toBeGreaterThan(50)
    const gekuerzt = [...titel].filter((t) => kurzTitel(t) !== t)
    for (const t of gekuerzt) {
      const k = kurzTitel(t)
      // Only ever the name in guillemets of a one- or two-word initiative prefix.
      expect(t).toMatch(/^([\p{L}-]+ )?[\p{L}-]*initiative «/iu)
      expect(t.endsWith(`«${k}»`)).toBe(true)
      expect(t).not.toMatch(/gegen|stichfrage/i)
    }
    expect(gekuerzt).toContain('Volksinitiative «Für eine Einschränkung von Feuerwerk»')
    expect(gekuerzt).toContain(
      'Kantonale Initiative «JA zur Durchsetzung von Recht und Ordnung – NEIN zum Chaotentum (Anti-Chaoten-Initiative)»'
    )
    expect(gekuerzt.length).toBeGreaterThanOrEqual(10)
  })
})

describe('ansichtFuer', () => {
  it('nimmt ohne Slug die Region, sonst die Gemeinde, sonst nichts', () => {
    expect(ansichtFuer(NOV, null)?.schluessel).toBe('region')
    expect(ansichtFuer(NOV, '')?.schluessel).toBe('region')
    expect(ansichtFuer(NOV, 'dornach')?.titel).toBe('Dornach')
    expect(ansichtFuer(NOV, 'liestal')).toBeNull()
  })
})

describe('Einzelgrafik (Einbettung) — Region', () => {
  const m = modell(NOV, null, 'bund-6900')

  it('hat Kurztitel, kurzes Urteil und eng gesetzte Balken mit «% Ja» — kein Drumherum', () => {
    const t = texte(m)
    expect(m.breite).toBe(432)
    expect(fliesstext(m)[0]).toBe('Bundesbeschluss über die')
    expect(t).toContain('Abgelehnt · Stände 1½:21½')
    for (const name of ['Schweiz', 'Basel-Landschaft', 'Basel-Stadt', 'Solothurn']) expect(t).toContain(name)
    expect(t).toContain('44,8 % Ja')
    // Gone: the kicker, the votes and turnout, the scale with figures, the list under the map.
    expect(t.join(' ')).not.toContain('Eidgenössische Vorlage ·')
    expect(t.join(' ')).not.toContain('1’212’496')
    expect(t.join(' ')).not.toContain('Beteiligung')
    expect(t).not.toContain('Ja-Anteil in %')
    expect(t).not.toContain('65')
    expect(t).not.toContain('Resultate der Gemeinden')
    // Rows close together.
    const schweiz = textElemente(m).find((e) => inhalt(e) === 'Schweiz')!
    const bl = textElemente(m).find((e) => inhalt(e) === 'Basel-Landschaft')!
    expect(bl.y - schweiz.y).toBe(19)
  })

  it('trägt den vollen Titel als Namen des Bildes', () => {
    expect(m.titel).toBe(
      'Eidgenössische Vorlage · 29. November 2026: Bundesbeschluss über die Zusatzfinanzierung der AHV durch eine Erhöhung der Mehrwertsteuer'
    )
    const feuerwerk = modell(NOV, null, 'bund-6910')
    expect(feuerwerk.titel).toContain('Volksinitiative «Für eine Einschränkung von Feuerwerk»')
    expect(fliesstext(feuerwerk)[0]).toMatch(/^Für eine Einschränkung von/)
  })

  it('malt jede der 17 Gemeinden und beschriftet nur Basel — für elf Namen ist die Karte zu klein', () => {
    const felder = flaechen(m).filter((f) => f.gemeinde !== undefined)
    expect(felder).toHaveLength(17)
    expect(feldVon(m, '2765')?.gemeinde?.beschriftung).toBe('Binningen: 51,0 % Ja')
    expect(feldVon(m, '2765')?.gemeinde?.zeilen).toEqual([
      '51,0 % Ja',
      '2’671 Ja · 2’564 Nein',
      'Beteiligung 54,6 %'
    ])
    expect(feldVon(m, '2765')?.fuellung).toBe('#b9d4f2')
    expect(marken(m)).toEqual(['Basel'])
    // no box and no line in the region's view
    expect(verweislinien(m)).toHaveLength(0)
  })

  it('steht oben rechts, ihr höchster Punkt auf Höhe der Titelbuchstaben; die Balken an ihrem Fuss, die Legende darunter', () => {
    const k = karteLage(m)
    expect(k.x).toBe(BREITE - 14 - KARTE_BREITE)
    // the topmost point of the map level with the top of the title's capitals
    const titel = textElemente(m).find((e) => inhalt(e) === 'Bundesbeschluss über die')!
    expect(k.oben).toBeCloseTo(titel.y - 15 * 0.72, 1)
    // the bars at the map's foot — here the title and the verdict reach further down, and the bars follow them
    const solothurn = textElemente(m).find((e) => inhalt(e) === 'Solothurn')!
    expect(solothurn.y - 4 + 10).toBeGreaterThanOrEqual(k.unten - 0.5)
    const ja = textElemente(m).find((e) => inhalt(e) === 'Nein' && e.farbe === FARBEN.nein)!
    expect(ja.y).toBeGreaterThan(k.unten)
  })

  it('hat eine Mini-Legende ohne leere Einträge und die Quelle', () => {
    const t = texte(m)
    expect(t).toContain('Ja')
    expect(t).toContain('Nein')
    expect(t).not.toContain('keine Abstimmung')
    expect(t).not.toContain('noch nicht ausgezählt')
    expect(t).toContain('Quelle: VoteInfo, Stand 29.11.2026, 15.25 Uhr · Karte © swisstopo')
    const skala = rechtecke(m).filter((e) => e.hoehe === 8 && e.breite === 14)
    expect(skala.map((e) => e.fuellung)).toEqual([...KLASSEN].reverse().map((k) => k.farbe))
  })

  it('hat bei einer Kantonsvorlage nur den Kanton als Balken und blasse Flächen ohne Abstimmung', () => {
    const k = modell(NOV, null, 'kanton-BL-705766')
    const t = texte(k)
    expect(t).not.toContain('Schweiz')
    expect(feldVon(k, '2703')?.fuellung).toBe('#eeeeee')
    expect(feldVon(k, '2703')?.gemeinde?.beschriftung).toBe('Riehen: keine Abstimmung')
    expect(t).toContain('keine Abstimmung')
  })
})

describe('Einzelgrafik — Gemeinde', () => {
  it('zeigt Schweiz, den eigenen Kanton und die Gemeinde — diese umrahmt, mit geradem Strich zur Karte', () => {
    const m = modell(NOV, 'binningen', 'bund-6900')
    const t = texte(m)
    expect(t).toContain('Schweiz')
    expect(t).toContain('Basel-Landschaft')
    expect(t).not.toContain('Basel-Stadt')
    expect(t).toContain('51,0 % Ja')
    // the backend's order: Switzerland, the canton, the municipality
    const namen = textElemente(m)
      .filter((e) => e.halo === undefined && ['Schweiz', 'Basel-Landschaft', 'Binningen'].includes(inhalt(e)))
      .map(inhalt)
    expect(namen).toEqual(['Schweiz', 'Basel-Landschaft', 'Binningen'])
    // only Basel is named on the map; the municipality is neither labelled nor outlined
    expect(marken(m)).toEqual(['Basel'])
    expect(flaechen(m).filter((f) => f.fuellung === 'none')).toHaveLength(1)
    // the map at the top right
    const k = karteLage(m)
    expect(k.x).toBe(BREITE - 14 - KARTE_BREITE)
    // the box: four thin lines around the whole row, name to figure
    const linien = verweislinien(m)
    expect(linien).toHaveLength(5)
    const zeile = textElemente(m).find((e) => inhalt(e) === 'Binningen' && e.halo === undefined)!
    const mitte = zeile.y - 4
    const kasten = linien.slice(0, 4)
    const xs = kasten.flatMap((l) => [l.x1, l.x2])
    const ys = kasten.flatMap((l) => [l.y1, l.y2])
    const [links, rechts, oben, unten] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    for (const e of textElemente(m).filter((x) => x.halo === undefined && Math.abs(x.y - zeile.y) < 1)) {
      expect(kanten(e)[0]).toBeGreaterThan(links)
      expect(kanten(e)[1]).toBeLessThan(rechts)
    }
    expect(oben).toBeLessThan(mitte - 8)
    expect(unten).toBeGreaterThan(mitte + 4)
    // the line: straight, from the middle of the box's right side to Binningen on the map, a dot at its end
    const strich = linien[4]!
    expect([strich.x1, strich.y1]).toEqual([rechts, mitte])
    const skala = KARTE_BREITE / NOV.karte.breite
    const binningen = NOV.karte.gemeinden.find((g) => g.bfs === '2765')!
    expect(strich.x2).toBeCloseTo(BREITE - 14 - KARTE_BREITE + binningen.label[0] * skala, 1)
    expect(strich.y2).toBeCloseTo(k.y + binningen.label[1] * skala, 1)
    expect(rechtecke(m).some((e) => e.breite === 3 && Math.abs(e.x + 1.5 - strich.x2) < 0.01)).toBe(true)
    // the box left of the map, not above its foot
    expect(unten).toBeGreaterThanOrEqual(k.unten - 0.5)
    expect(rechts).toBeLessThan(BREITE - 14 - KARTE_BREITE + 30)
    // the municipality's row in bold
    expect(textElemente(m).find((e) => inhalt(e) === '51,0 % Ja')?.gewicht).toBe(700)
  })

  it('Riehen sieht Basel-Stadt, Dornach Solothurn', () => {
    expect(texte(modell(NOV, 'riehen', 'bund-6910'))).toContain('Basel-Stadt')
    expect(texte(modell(NOV, 'dornach', 'bund-6910'))).toContain('Solothurn')
    expect(texte(modell(NOV, 'dornach', 'bund-6910'))).not.toContain('Basel-Landschaft')
  })

  it('zeichnet bei einer kommunalen Vorlage keine Karte und keine Legende', () => {
    const m = modell(NOV, 'binningen', 'gemeinde-2765-718394')
    expect(flaechen(m)).toHaveLength(0)
    const t = texte(m)
    expect(t).toContain('Angenommen')
    expect(t).toContain('54,8 % Ja')
    expect(t).not.toContain('Nein')
    expect(t.join(' ')).toContain('Quelle: VoteInfo, Stand 29.11.2026, 23.50 Uhr')
    expect(t.join(' ')).not.toContain('swisstopo')
  })

  it('nennt eine nicht lesbare kommunale Vorlage nur mit Titel', () => {
    const a: Antwort = {
      ...NOV,
      vorlagen: NOV.vorlagen.map((v) =>
        v.id === 'gemeinde-2765-718394' ? { ...v, lesbar: false, form: 'gegenentwurf', ergebnisse: [] } : v
      )
    }
    const m = modell(a, 'binningen', 'gemeinde-2765-718394')
    const t = texte(m)
    expect(t.join(' ')).toContain('Baumschutzreglement der Gemeinde Binningen vom 4. Mai 2026')
    expect(t.join(' ')).toContain('wird nicht dargestellt')
    expect(t).not.toContain('Angenommen')
    expect(flaechen(m)).toHaveLength(0)
    const b = briefingModell(a, ansichtFuer(a, 'binningen')!)
    expect(texte(b).join(' ')).toContain('wird nicht dargestellt')
  })
})

describe('Stichfrage', () => {
  const m = modell(MAERZ, 'binningen', 'bund-6823')

  it('spricht von Initiative und Gegenvorschlag statt Ja und Nein', () => {
    const t = texte(m)
    expect(t).toContain('29,3 % Initiative')
    expect(t).toContain('Initiative')
    expect(t).toContain('Gegenvorschlag')
    expect(t.join(' ')).not.toContain('Die Stichfrage zählt nur')
  })

  it('sagt, dass sie nichts entscheidet, wenn das Backend sie nicht gelten lässt — grau, ohne «bevorzugt»', () => {
    // 8.3.2026: die Bargeldinitiative fiel durch, die Stichfrage zählt nicht.
    const v = MAERZ.vorlagen.find((x) => x.id === 'bund-6823')!
    expect(v.stichfrage).toEqual({ gilt: false, grund: 'initiative_abgelehnt' })
    expect(urteil(MAERZ, v)).toEqual([
      { text: 'Ohne Bedeutung: die Initiative wurde abgelehnt', farbe: FARBEN.nebentext, gewicht: 700 }
    ])
    expect(texte(m).join(' ')).not.toContain('bevorzugt')
    expect(urteilText(MAERZ, { ...v, stichfrage: { gilt: false, grund: 'beide_abgelehnt' } })).toBe(
      'Ohne Bedeutung: Initiative und Gegenvorschlag wurden abgelehnt'
    )
  })

  it('nennt die bevorzugte Vorlage farbig nur, wenn beide angenommen sind', () => {
    const v = MAERZ.vorlagen.find((x) => x.id === 'bund-6823')!
    const gilt = { ...v, stichfrage: { gilt: true, grund: 'beide_angenommen' as const } }
    expect(urteil(MAERZ, gilt)?.[0]).toEqual({
      text: 'Gegenvorschlag bevorzugt',
      farbe: FARBEN.nein,
      gewicht: 700
    })
    expect(urteilText(MAERZ, gilt)).toBe('Gegenvorschlag bevorzugt · Stände 2:21')
    expect(urteil(MAERZ, { ...v, stichfrage: null })).toEqual([
      { text: 'Mehr Stimmen für den Gegenvorschlag', farbe: FARBEN.nebentext, gewicht: 700 }
    ])
  })

  it('beschriftet die Flächen mit dem Anteil für die Initiative', () => {
    expect(feldVon(m, '2765')?.gemeinde?.beschriftung).toBe('Binningen: 29,3 % für die Initiative')
  })

  it('steht im Briefing ohne eigene Karte, mit seinen Wörtern', () => {
    for (const [a, slug, id] of [
      [MAERZ, 'binningen', 'bund-6823'],
      [MAERZ, null, 'bund-6823'],
      [SEPT, 'binningen', null]
    ] as const) {
      const ansicht = ansichtFuer(a, slug)!
      const stichfragen = ansicht.vorlagen.filter(
        (av) => a.vorlagen.find((v) => v.id === av.id)?.form === 'stichfrage'
      )
      expect(stichfragen.length).toBeGreaterThan(0)
      if (id !== null) expect(stichfragen.map((av) => av.id)).toContain(id)
      const mit = briefingModell(a, ansicht)
      const ohne = briefingModell(a, {
        ...ansicht,
        vorlagen: ansicht.vorlagen.filter((av) => !stichfragen.includes(av))
      })
      // one map per Vorlage with one, none for the tie-break; its words stay, the legend needs no sentence
      const karten = (m: Grafikmodell) =>
        flaechen(m).filter((f) => f.fuellung === 'none' && f.gemeinde === undefined).length
      expect(karten(mit)).toBe(karten(ohne))
      expect(texte(mit).some((t) => / % Initiative$/.test(t))).toBe(true)
      expect(texte(mit).join(' ')).not.toContain('Stichfrage: blau')
    }
  })

  it('behält in der Einzelgrafik ihre Karte und die Seiten in der Legende', () => {
    expect(flaechen(m).filter((f) => f.gemeinde !== undefined).length).toBeGreaterThan(0)
    expect(texte(m)).toEqual(expect.arrayContaining(['Initiative', 'Gegenvorschlag']))
  })
})

describe('Urteil bei doppeltem Mehr', () => {
  const v = NOV.vorlagen.find((x) => x.id === 'bund-6900')!

  it('nimmt den Grund des Scheiterns vom Backend, kurz gesagt', () => {
    expect(urteilText(NOV, v)).toBe('Abgelehnt · Stände 1½:21½')
    expect(urteilText(NOV, { ...v, gescheitertAm: 'staende' })).toBe(
      'Abgelehnt · am Ständemehr gescheitert (Stände 1½:21½)'
    )
    expect(urteilText(NOV, { ...v, gescheitertAm: 'volk' })).toBe(
      'Abgelehnt · am Volksmehr gescheitert (Stände 1½:21½)'
    )
  })
})

describe('Kantonsvorlage Basel-Stadt in Riehen', () => {
  it('zeigt Basel-Stadt und Riehen, die Baselbieter Gemeinden ohne Abstimmung', () => {
    const m = modell(SEPT, 'riehen', 'kanton-BS-615682')
    const t = texte(m)
    expect(t).toContain('35,7 % Ja')
    expect(t).toContain('45,9 % Ja')
    expect(feldVon(m, '2765')?.fuellung).toBe('#eeeeee')
    expect(feldVon(m, '2703')?.fuellung).toBe('#f5bcbd')
    expect(t.join(' ')).toContain('Stand 01.10.2026, 9.10 Uhr')
  })
})

describe('Zwischenstand', () => {
  it('sagt Zwischenresultat mit Uhrzeit statt eines Urteils', () => {
    const v = ZWISCHEN.vorlagen.find((x) => x.id === 'bund-6900')!
    expect(urteil(ZWISCHEN, v)).toEqual([
      { text: 'Zwischenresultat · Stand 14.30 Uhr', farbe: '#666666', gewicht: 700 }
    ])
  })

  it('zeigt eine nicht ausgezählte Gemeinde als grauen Balken ohne Wert, grau auf der Karte und in der Legende', () => {
    const m = modell(ZWISCHEN, 'allschwil', 'bund-6900')
    const t = texte(m)
    const zeile = textElemente(m).find((e) => inhalt(e) === 'Allschwil' && e.halo === undefined)!
    const neben = textElemente(m).filter((e) => Math.abs(e.y - zeile.y) < 3 && e !== zeile)
    expect(neben.map(inhalt)).toEqual(['noch nicht ausgezählt'])
    const platzhalter = rechtecke(m).find(
      (e) => e.fuellung === FARBEN.offen && e.y < zeile.y && e.breite > 100
    )
    expect(platzhalter).toBeDefined()
    expect(feldVon(m, '2762')?.fuellung).toBe('#b8b8b8')
    expect(feldVon(m, '2762')?.gemeinde?.beschriftung).toBe('Allschwil: noch nicht ausgezählt')
    // Die Schweiz trägt ihre Zwischenzahlen, blass.
    expect(t).toContain('44,8 % Ja')
    expect(rechtecke(m).filter((e) => e.deckkraft === 0.55).length).toBeGreaterThan(0)
    // Die Legende nennt das Grau.
    expect(t.filter((x) => x === 'noch nicht ausgezählt')).toHaveLength(2)
  })
})

describe('Briefing-Bild', () => {
  const ansicht = ansichtFuer(NOV, 'binningen')!
  const m = briefingModell(NOV, ansicht)

  it('hat den Namen der Ansicht, den Tag und die Vorlagen nach Ebene', () => {
    const t = texte(m)
    expect(m.breite).toBe(432)
    expect(m.titel).toBe('Abstimmungen vom 29. November 2026 · Binningen')
    expect(m.titel).toBe(briefingTitel(NOV, ansicht))
    expect(t[0]).toBe('Binningen')
    expect(t[1]).toBe('Abstimmungen vom 29. November 2026')
    const koepfe = t.filter((x) => x === x.toUpperCase() && /[A-Z]{4}/.test(x))
    expect(koepfe).toEqual(['EIDGENÖSSISCHE VORLAGEN', 'KANTON BASEL-LANDSCHAFT', 'GEMEINDE BINNINGEN'])
    expect(t.filter((x) => x.startsWith('Quelle:'))).toHaveLength(1)
    expect(t.join(' ')).toContain('Bund und Kanton 29.11.2026, 15.25 Uhr; Gemeinde 29.11.2026, 23.50 Uhr')
    expect(t.filter((x) => x === '51,0 % Ja')).toHaveLength(1)
    // beside the map the title has the room of one line
    expect(t).toContain('Für eine Einschränkung von Feuerwerk')
  })

  it('setzt jede Karte — ausser bei der kommunalen Vorlage — oben rechts, nur Basel beschriftet, Kasten und Strich je Karte', () => {
    const kantonsgrenzen = flaechen(m).filter((f) => f.fuellung === 'none' && f.gemeinde === undefined)
    // six maps: four federal, two cantonal; canton borders, no outline
    expect(kantonsgrenzen).toHaveLength(6)
    expect(flaechen(m).filter((f) => f.gemeinde !== undefined)).toHaveLength(6 * 17)
    expect(marken(m)).toEqual(Array(6).fill('Basel'))
    for (const f of kantonsgrenzen)
      expect(f.transform).toMatch(new RegExp(`^translate\\(${BREITE - 14 - KARTE_BREITE} `))
    // per map a box of four strokes and one straight line, from a bold Binningen row to the map
    const linien = verweislinien(m)
    expect(linien).toHaveLength(6 * 5)
    const zeilen = textElemente(m)
      .filter((e) => inhalt(e) === 'Binningen' && e.halo === undefined && e.gewicht === 700)
      .map((e) => e.y - 4)
    for (let i = 4; i < linien.length; i += 5) {
      expect(zeilen).toContain(linien[i]!.y1)
      expect(linien[i]!.x2).toBeGreaterThan(BREITE - 14 - KARTE_BREITE)
    }
    // none in the region's view; its maps stand at the top right too
    const region = briefing(NOV, null)
    expect(verweislinien(region)).toHaveLength(0)
    for (const f of flaechen(region).filter((x) => x.fuellung === 'none'))
      expect(f.transform).toMatch(new RegExp(`^translate\\(${BREITE - 14 - KARTE_BREITE} `))
    // the accessible names say which Vorlage — by its FULL title, which the picture shortens
    const namen = flaechen(m)
      .filter((f) => f.gemeinde?.bfs === '2765')
      .map((f) => f.gemeinde!.beschriftung)
    expect(namen[0]).toBe(
      'Binningen: 51,0 % Ja (Bundesbeschluss über die Zusatzfinanzierung der AHV durch eine Erhöhung der Mehrwertsteuer)'
    )
    const feuerwerk = NOV.vorlagen.find((v) => v.id === 'bund-6910')!
    expect(kurzTitel(feuerwerk.titel)).not.toBe(feuerwerk.titel)
    expect(namen.some((n) => n.endsWith(`(${feuerwerk.titel})`))).toBe(true)
    // no map at the communal Vorlage: nothing below the last section head
    const kopf = textElemente(m).find((e) => inhalt(e) === 'GEMEINDE BINNINGEN')!
    const letzteKarte = Math.max(
      ...kantonsgrenzen.map((f) => Number(/translate\([\d.]+ ([\d.]+)\)/.exec(f.transform)![1]))
    )
    expect(letzteKarte).toBeLessThan(kopf.y)
  })

  it('stellt die Balken an den Fuss der Karte und lässt den Titel dem Umriss folgen', () => {
    const lagen = flaechen(m)
      .filter((f) => f.fuellung === 'none' && f.gemeinde === undefined)
      .map((f) => /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(f.transform)!)
      .map((t) => {
        const [x, y, s] = [Number(t[1]), Number(t[2]), Number(t[3])]
        const u = kartenUmriss(NOV.karte)
        return { x, oben: y + u.oben * s, unten: y + u.unten * s }
      })
    // each box ends where its map ends — where the title is short enough, which is most of them
    const kaesten = verweislinien(m).filter((_, i) => i % 5 === 2)
    const amFuss = lagen.filter((k) => kaesten.some((l) => Math.abs(l.y1 - k.unten) < 1))
    expect(amFuss.length).toBeGreaterThanOrEqual(4)
    // a title line beside the map's top reaches past the map's frame, where the outline falls back
    const titelzeilen = textElemente(m).filter(
      (e) => e.halo === undefined && e.gewicht === 700 && e.groesse === 12.5
    )
    expect(
      titelzeilen.some((e) => lagen.some((k) => e.y > k.oben && e.y < k.unten && kanten(e)[1] > k.x))
    ).toBe(true)
  })

  it('stellt die Balken aller Vorlagen bündig', () => {
    const ja = rechtecke(m).filter((e) => e.fuellung === FARBEN.ja && e.hoehe === 9)
    const nein = rechtecke(m).filter((e) => e.fuellung === FARBEN.nein && e.hoehe === 9)
    expect(ja.length).toBe(17)
    expect(new Set(ja.map((e) => e.x)).size).toBe(1)
    expect(new Set(nein.map((e) => Math.round((e.x + e.breite) * 10)))).toEqual(
      new Set([Math.round((nein[0]!.x + nein[0]!.breite) * 10)])
    )
  })

  it('zeigt Riehen mit Basel-Stadt und ohne Gemeinde-Abschnitt', () => {
    const t = texte(briefing(SEPT, 'riehen'))
    expect(t).toContain('KANTON BASEL-STADT')
    expect(t).not.toContain('KANTON BASEL-LANDSCHAFT')
    expect(t.join(' ')).not.toContain('GEMEINDE')
  })

  it('sagt es, wenn eine Ansicht keine Vorlage hat', () => {
    const leer = briefingModell(NOV, { ...ansicht, vorlagen: [] })
    expect(texte(leer)).toContain('An diesem Tag gibt es hier keine Vorlage.')
    expect(flaechen(leer)).toHaveLength(0)
  })
})

describe('nichts läuft über den Rand', () => {
  it('in jeder Ansicht, jeder Vorlage aller fünf echten Antworten — einzeln und im Briefing', () => {
    let geprueft = 0
    for (const a of ALLE) {
      for (const ansicht of a.ansichten) {
        const modelle = [
          ...ansicht.vorlagen.map((av) => grafikModell(a, ansicht, av)!),
          briefingModell(a, ansicht)
        ]
        for (const m of modelle) {
          geprueft++
          expect(m.breite).toBe(BREITE)
          for (const e of textElemente(m)) {
            // Map labels may overhang a little at the map's edge; the rest stays inside.
            if (e.halo !== undefined) continue
            const [links, rechts] = kanten(e)
            if (links < 13.5 || rechts > BREITE - 13.5)
              throw new Error(`ragt hinaus: ${inhalt(e)} (${m.id}, ${a.tag})`)
          }
        }
        // Nothing but its own labels reaches into a map, in the briefing or alone: no text and no
        // bar crosses the map's outline at its height, nor a map label; no text and no bar crosses
        // the box or the line; the box holds its own row only.
        const b = briefingModell(a, ansicht)
        const strecken = kartenStrecken(a.karte)
        for (const m of modelle) {
          const karten = flaechen(m)
            .filter((f) => f.fuellung === 'none' && f.gemeinde === undefined)
            .map((f) => /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(f.transform)!)
            .map((t) => ({ x: Number(t[1]), y: Number(t[2]), s: Number(t[3]) }))
          const marke = textElemente(m)
            .filter((e) => e.halo !== undefined)
            .map((e) => ({ ...kiste(e), index: m.elemente.indexOf(e) }))
          const kisten = [
            ...textElemente(m)
              .filter((e) => e.halo === undefined)
              .map((e) => ({ ...kiste(e), was: inhalt(e) })),
            ...rechtecke(m)
              .filter((e) => e.hoehe === 9)
              .map((e) => ({ l: e.x, r: e.x + e.breite, o: e.y, u: e.y + e.hoehe, was: 'Balken' }))
          ]
          for (const kk of kisten) {
            for (const k of karten) {
              const rand = linkerRand(strecken, (kk.o - k.y) / k.s, (kk.u - k.y) / k.s)
              if (rand !== null && kk.r > k.x + rand * k.s + 0.5)
                throw new Error(`ragt in die Karte: ${kk.was} (${m.id}, ${a.tag})`)
            }
            for (const mk of marke)
              if (kk.r > mk.l && kk.l < mk.r && kk.u > mk.o && kk.o < mk.u)
                throw new Error(`liegt auf einer Kartenbeschriftung: ${kk.was} (${m.id}, ${a.tag})`)
          }
          const linien = verweislinien(m)
          for (let i = 0; i < linien.length; i += 5) {
            const kasten = linien.slice(i, i + 4)
            const strich = linien[i + 4]!
            const ys = kasten.flatMap((l) => [l.y1, l.y2])
            const xs = kasten.flatMap((l) => [l.x1, l.x2])
            const [o, u, l, r] = [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)]
            for (const kk of kisten) {
              // a row's box holds only that row: anything at its height and width lies wholly inside
              const beruehrt = kk.u > o && kk.o < u && kk.r > l && kk.l < r
              const drin = kk.o > o && kk.u < u && kk.l > l && kk.r < r
              if (beruehrt && !drin) throw new Error(`schneidet den Kasten: ${kk.was} (${m.id}, ${a.tag})`)
              if (schneidet(strich, kk))
                throw new Error(
                  `liegt unter dem Strich: ${kk.was} (${ansicht.schluessel}, ${m.id}, ${a.tag})`
                )
            }
            // where it passes a map label, the label lies above it: its halo hides the line there
            for (const mk of marke)
              if (schneidet(strich, mk) && mk.index < m.elemente.indexOf(strich))
                throw new Error(`Strich über Beschriftung (${m.id})`)
          }
        }
        // No bar runs into its figure.
        for (const m of [...ansicht.vorlagen.map((av) => grafikModell(a, ansicht, av)!), b]) {
          const werte = textElemente(m).filter((e) => / % (Ja|Initiative)$/.test(inhalt(e)))
          for (const w of werte) {
            const balken = rechtecke(m).filter((r) => r.hoehe === 9 && Math.abs(r.y + 4.5 - (w.y - 4)) < 1)
            for (const r of balken) expect(r.x + r.breite).toBeLessThanOrEqual(kanten(w)[0] + 0.5)
          }
        }
      }
    }
    // kanton-BS-615683 (Riehen, 27.9.2026) is among them: its name ends in a word wider than a column.
    expect(SEPT.vorlagen.some((v) => v.id === 'kanton-BS-615683')).toBe(true)
    expect(geprueft).toBeGreaterThan(300)
  })
})

describe('Hinweise je Ansicht', () => {
  it('zeigt einen Hinweis nur der Ansicht und der Vorlage, die er betrifft', () => {
    const a: Antwort = {
      ...ZWISCHEN,
      hinweise: [
        { text: 'alle', ansichten: null, vorlage: null, fuer: null },
        { text: 'nur Region', ansichten: ['region'], vorlage: null, fuer: null },
        {
          text: 'Binningen, eine Vorlage',
          ansichten: ['region', 'binningen'],
          vorlage: 'gemeinde-2765-1',
          fuer: null
        },
        { text: 'ganze Ansicht', ansichten: null, vorlage: null, fuer: 'tag' },
        { text: 'einzeln', ansichten: null, vorlage: 'bund-6900', fuer: 'vorlage' }
      ]
    }
    const region = ansichtFuer(a, null)!
    const binningen = ansichtFuer(a, 'binningen')!
    const allschwil = ansichtFuer(a, 'allschwil')!
    expect(hinweiseFuer(a, region, ['bund-6900', 'gemeinde-2765-1'])).toEqual([
      'alle',
      'nur Region',
      'Binningen, eine Vorlage',
      'ganze Ansicht'
    ])
    expect(hinweiseFuer(a, binningen, ['bund-6900'])).toEqual(['alle', 'ganze Ansicht'])
    expect(hinweiseFuer(a, binningen, ['gemeinde-2765-1'], true)).toEqual(['alle', 'Binningen, eine Vorlage'])
    expect(hinweiseFuer(a, allschwil, ['bund-6900'], true)).toEqual(['alle', 'einzeln'])
  })

  it('zählt in einer Einbettung nur die offenen Gemeinden der eingebetteten Vorlage', () => {
    const region = ansichtFuer(ZWISCHEN, null)!
    expect(hinweiseFuer(ZWISCHEN, region, ['gemeinde-2762-710923'], true)).toEqual([])
    expect(hinweiseFuer(ZWISCHEN, region, ['kanton-BL-705766'], true)).toEqual([
      'Noch nicht ausgezählt: 6 von 13 Gemeinden.'
    ])
    const alle = region.vorlagen.map((v) => v.id)
    expect(hinweiseFuer(ZWISCHEN, region, alle)).toEqual([
      'Noch nicht ausgezählt: 8 von 17 Gemeinden der Region.'
    ])
  })

  it('nimmt einen Hinweis ohne das Feld «fuer» für beide', () => {
    const a = {
      ...ZWISCHEN,
      hinweise: [{ text: 'alt', ansichten: null, vorlage: null }]
    } as unknown as Antwort
    const region = ansichtFuer(a, null)!
    expect(hinweiseFuer(a, region, [])).toEqual(['alt'])
    expect(hinweiseFuer(a, region, [], true)).toEqual(['alt'])
  })
})

describe('Gemeinde, die in der Datei fehlt', () => {
  it('malt sie bei einer Bundesvorlage grau als «nicht geliefert», nie als «keine Abstimmung»', () => {
    const a: Antwort = {
      ...NOV,
      vorlagen: NOV.vorlagen.map((v) =>
        v.id === 'bund-6900' ? { ...v, ergebnisse: v.ergebnisse.filter((e) => e.schluessel !== '2473') } : v
      )
    }
    const m = modell(a, 'dornach', 'bund-6900')
    expect(feldVon(m, '2473')?.fuellung).toBe(FARBEN.offen)
    expect(feldVon(m, '2473')?.gemeinde?.beschriftung).toBe('Dornach: nicht geliefert')
    expect(texte(m)).toContain('nicht geliefert')
    expect(texte(m)).not.toContain('keine Abstimmung')
  })

  it('bei einer Kantonsvorlage nur für die Gemeinden des Kantons', () => {
    const a: Antwort = {
      ...SEPT,
      vorlagen: SEPT.vorlagen.map((v) =>
        v.id === 'kanton-BS-615682'
          ? { ...v, ergebnisse: v.ergebnisse.filter((e) => e.schluessel !== '2703') }
          : v
      )
    }
    const m = modell(a, 'riehen', 'kanton-BS-615682')
    expect(feldVon(m, '2703')?.gemeinde?.beschriftung).toBe('Riehen: nicht geliefert')
    expect(feldVon(m, '2765')?.gemeinde?.beschriftung).toBe('Binningen: keine Abstimmung')
    expect(texte(m)).toContain('nicht geliefert')
    expect(texte(m)).toContain('keine Abstimmung')
  })
})

describe('Stand', () => {
  it('fasst gleiche Stände zusammen und trennt verschiedene', () => {
    expect(standZeile(NOV, ['bund', 'kanton'])).toBe('Stand 29.11.2026, 15.25 Uhr')
    expect(standZeile(NOV, ['bund', 'gemeinde'])).toBe(
      'Stand: Bund 29.11.2026, 15.25 Uhr; Gemeinde 29.11.2026, 23.50 Uhr'
    )
  })

  it('bricht die Quellenzeile zwischen den Ebenen, nie zwischen Datum und Uhrzeit', () => {
    let gebrochen = 0
    for (const a of ALLE) {
      for (const ansicht of a.ansichten) {
        const fuss = texte(briefingModell(a, ansicht)).filter((_, i, alle) =>
          alle.slice(0, i + 1).some((t) => t.startsWith('Quelle:'))
        )
        if (fuss.length > 1) gebrochen++
        for (const zeile of fuss) {
          expect(zeile).not.toMatch(/\d{4},$/)
          expect(zeile).not.toMatch(/^\d{1,2}\.\d{2} Uhr/)
        }
      }
    }
    // 8.3. and 14.6.2026 carry two levels with different Stände: their lines do break
    expect(gebrochen).toBeGreaterThan(0)
  })
})

describe('svgMarkup', () => {
  it('trägt alles fürs PNG in sich: Grösse, weissen Grund, Schrift, Farben als Attribute', () => {
    const m = briefing(NOV, 'binningen')
    const svg = svgMarkup(m)
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="432"')).toBe(true)
    expect(svg).toContain(`height="${m.hoehe}"`)
    expect(svg).toContain('<rect x="0" y="0" width="432"')
    expect(svg).toContain('fill="#ffffff"')
    expect(svg).toContain('font-family="system-ui')
    expect(svg).not.toContain('class=')
    expect(svg).toContain('51,0 % Ja')
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
  })

  it('maskiert Sonderzeichen', () => {
    const svg = svgMarkup({
      id: 'x',
      breite: 10,
      hoehe: 10,
      titel: 'A & B <c>',
      elemente: [
        {
          art: 'text',
          x: 0,
          y: 0,
          teile: [{ text: '«Ja» & "Nein"' }],
          groesse: 10,
          gewicht: 400,
          farbe: '#000',
          anker: 'start'
        }
      ]
    })
    expect(svg).toContain('<title>A &amp; B &lt;c&gt;</title>')
    expect(svg).toContain('«Ja» &amp; &quot;Nein&quot;')
  })
})

describe('Kartenbeschriftung', () => {
  it('rückt zwei Namen auseinander, die sich berühren würden, und lässt sie ganz', () => {
    const m = [
      { x: 100, y: 50, name: 'Bottmingen', gewicht: 600 as const, farbe: '#000', halo: '#fff' },
      { x: 150, y: 52, name: 'Münchenstein', gewicht: 600 as const, farbe: '#000', halo: '#fff' }
    ]
    const [a, b] = entzerreMarken(m, 9.5)
    expect(a!.x).toBeLessThan(100)
    expect(b!.x).toBeGreaterThan(150)
    const luecke =
      b!.x - a!.x - (textBreite('Bottmingen', 9.5, 600) + textBreite('Münchenstein', 9.5, 600)) / 2
    expect(luecke).toBeGreaterThanOrEqual(5.9)
    expect(a!.name).toBe('Bottmingen')
  })

  it('lässt Namen in verschiedenen Zeilen stehen', () => {
    const m = [
      { x: 100, y: 50, name: 'Aesch', gewicht: 600 as const, farbe: '#000', halo: '#fff' },
      { x: 110, y: 90, name: 'Reinach', gewicht: 600 as const, farbe: '#000', halo: '#fff' }
    ]
    expect(entzerreMarken(m, 9.5).map((x) => x.x)).toEqual([100, 110])
  })
})

describe('Dateinamen, Pfade, Einbettung', () => {
  it('benennt die Bilder nach Tag, Ansicht und Vorlage', () => {
    expect(dateiname('2026-11-29', 'binningen')).toBe('abstimmung-2026-11-29-binningen.png')
    expect(dateiname('2026-11-29', 'binningen', 'bund-6900')).toBe(
      'abstimmung-2026-11-29-binningen-bund-6900.png'
    )
    expect(dateiname('2026-11-29', 'region', 'kanton-BL-705766')).toBe(
      'abstimmung-2026-11-29-region-kanton-bl-705766.png'
    )
  })

  it('baut die Seitenadresse ohne Gemeinde für die Region', () => {
    expect(grafikPfad('2026-11-29', 'region')).toBe('/grafik/2026-11-29')
    expect(grafikPfad('2026-11-29', 'binningen', 'bund-6900')).toBe(
      '/grafik/2026-11-29?gemeinde=binningen&vorlage=bund-6900'
    )
  })

  it('baut ein iframe in voller Breite ohne Rand, mit Titel und Höhen-Skript', () => {
    const code = einbettungsCode({
      origin: 'https://grafik.example.ch',
      tag: '2026-11-29',
      gemeinde: 'binningen',
      vorlageId: 'bund-6900',
      titel: 'Abstimmungsgrafik: «AHV» & Co'
    })
    expect(code).toContain(
      '<iframe src="https://grafik.example.ch/grafik/2026-11-29?gemeinde=binningen&amp;vorlage=bund-6900"'
    )
    expect(code).toContain('title="Abstimmungsgrafik: «AHV» &amp; Co"')
    expect(code).toContain('width="100%"')
    expect(code).toContain('height="640"')
    expect(code).toContain('border:0')
    expect(code).toContain('redaktion-grafik-hoehe')
    expect(code).toContain('e.origin!=="https://grafik.example.ch"')
    expect(code).toContain('contentWindow===e.source')
  })
})

describe('istImRahmen', () => {
  it('erkennt das iframe und rechnet eine verweigerte Antwort als iframe', () => {
    const w = {}
    expect(istImRahmen({ self: w, top: w })).toBe(false)
    expect(istImRahmen({ self: w, top: {} })).toBe(true)
    const verweigert = {
      self: w,
      get top(): unknown {
        throw new Error('SecurityError')
      }
    }
    expect(istImRahmen(verweigert)).toBe(true)
  })
})

describe('leseGrafikAntwort', () => {
  it('nimmt eine Antwort im richtigen Format', () => {
    expect(leseGrafikAntwort(200, NOV).ok).toBe(true)
  })

  it('reicht die Meldung des Backends durch und hat sonst einen eigenen Satz', () => {
    expect(
      leseGrafikAntwort(400, {
        fehler: { code: 'ungueltige_eingabe', meldung: 'Der 30.11.2026 ist kein Sonntag.' }
      })
    ).toEqual({ ok: false, meldung: 'Der 30.11.2026 ist kein Sonntag.', voruebergehend: false })
    // the shape of this app's own proxies (`problemOeffentlich`): a refused day is final too
    expect(
      leseGrafikAntwort(400, { errors: [{ message: 'Der Tag muss ein Datum der Form JJJJ-MM-TT sein.' }] })
    ).toEqual({
      ok: false,
      meldung: 'Der Tag muss ein Datum der Form JJJJ-MM-TT sein.',
      voruebergehend: false
    })
    expect(leseGrafikAntwort(502, { errors: [{ message: 'Nicht erreichbar.' }] })).toEqual({
      ok: false,
      meldung: 'Nicht erreichbar.',
      voruebergehend: true
    })
    expect(leseGrafikAntwort(500, null)).toEqual({
      ok: false,
      meldung: 'Die Resultate konnten gerade nicht gelesen werden.',
      voruebergehend: true
    })
    expect(leseGrafikAntwort(200, { format: 'anders' })).toEqual({
      ok: false,
      meldung: 'Die Antwort hat ein unbekanntes Format.',
      voruebergehend: true
    })
  })
})

describe('weiterLaden', () => {
  const fehler = { ok: false as const, meldung: 'x', voruebergehend: true }
  const falsch = { ok: false as const, meldung: 'x', voruebergehend: false }
  it('lädt am Tag selbst weiter, solange nicht fertig — oder solange das letzte Laden scheiterte', () => {
    const offen = { fertig: false, tag: '2026-11-29' }
    const fertig = { fertig: true, tag: '2026-11-29' }
    expect(weiterLaden('2026-11-29', offen, { ok: true, antwort: ZWISCHEN }, '2026-11-29')).toBe(true)
    expect(weiterLaden('2026-11-29', fertig, { ok: true, antwort: NOV }, '2026-11-29')).toBe(false)
    expect(weiterLaden('2026-11-29', fertig, fehler, '2026-11-29')).toBe(true)
    expect(weiterLaden('2026-11-29', null, fehler, '2026-11-29')).toBe(true)
    expect(weiterLaden('2026-11-29', null, falsch, '2026-11-29')).toBe(false)
    expect(weiterLaden('2026-11-29', offen, fehler, '2026-11-30')).toBe(false)
  })

  it('schreibt einen Zeitpunkt in Zürcher Zeit', () => {
    expect(zeitpunktText('2026-11-29T14:25:00.000Z')).toBe('29.11.2026, 15.25 Uhr')
    expect(zeitpunktText('kein Datum')).toBeNull()
  })
})

describe('pngSkala', () => {
  it('rechnet 1080 px breit — 2,5-fach —, ausser das Bild würde zu gross', () => {
    expect(PNG_BREITE).toBe(1080)
    expect(pngSkala(BREITE, 2900)).toBe(2.5)
    expect(BREITE * pngSkala(BREITE, 2900)).toBe(1080)
    expect(pngSkala(BREITE, 20000)).toBeLessThan(2.5)
    expect(BREITE * 20000 * pngSkala(BREITE, 20000) ** 2).toBeLessThanOrEqual(16_000_001)
    expect(40000 * pngSkala(BREITE, 40000)).toBeLessThanOrEqual(32000)
    expect(pngSkala(BREITE, 1000, 2)).toBe(2)
  })

  it('zeichnet jedes Briefing-Bild der Fixtures 1080 px breit', () => {
    const hoehen = ALLE.flatMap((a) => a.ansichten.map((x) => briefingModell(a, x).hoehe))
    expect(Math.max(...hoehen)).toBeGreaterThan(2000)
    for (const h of hoehen) expect(BREITE * pngSkala(BREITE, h)).toBe(1080)
  })
})
