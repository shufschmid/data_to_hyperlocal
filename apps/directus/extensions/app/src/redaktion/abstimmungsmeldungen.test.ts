import { describe, expect, it, vi } from 'vitest'
import type { Abstimmungszeile } from '../endpoints/redaktion/abstimmung'
import {
  ladeKommunal,
  legeTagesmeldungAn,
  leseKommunal,
  schreibeTagesmeldungen,
  tagesFaktenAus,
  vorhandeneTagesmeldung
} from './abstimmungsmeldungen'
import {
  buildTagesPrompt,
  bundWarnungenTag,
  datengrundlageTag,
  kommunalAus,
  kommunalFuer,
  kommunalLueckenTag,
  kommunalWarnungenTag,
  mitTagesQuelle,
  stichfragenWarnungenTag,
  tagesQuelleUrl,
  TAGES_SYSTEM_PROMPT,
  weichtAb,
  zahlWarnungenTag,
  type BundErgebnis,
  type KommunalLesung
} from './abstimmungstag'
import { ohneQuelle } from './abstimmung'
import {
  KOMMUNAL_FEHLT_IM_TEXT,
  KOMMUNAL_NICHT_GEDEUTET,
  KOMMUNAL_NICHT_GELESEN
} from './warnungen'
import type { KommunaleVorlage } from '../shared/abstimmung/kommunal'

const { completeJson, FormatFehler } = vi.hoisted(() => {
  class FormatFehler extends Error {
    constructor(readonly raw: string) {
      super('Claude did not return parseable JSON.')
      this.name = 'ClaudeFormatError'
    }
  }
  const antwort = {
    titel: 'Binningen sagt Ja zur Mehrwertabgabe',
    lead: 'Nach dem amtlichen Ergebnis des Kantons hat Binningen am 27. September 2026 angenommen.',
    text: 'Anders als der Kanton hat Binningen die Initiative mit 58,3 Prozent Ja angenommen. Die Stimmbeteiligung lag bei 47,2 Prozent.'
  }
  return { completeJson: vi.fn(async () => antwort), FormatFehler }
})

vi.mock('../shared/claude', () => ({
  completeJson,
  ClaudeFormatError: FormatFehler
}))

const TAG = 'https://vework-public.bl.ch/app/publication/2026-09-27'

type Tageszeile = Abstimmungszeile & {
  bund?: BundErgebnis | null
}

function kantonal(ueber: Partial<Tageszeile> = {}): Tageszeile {
  return {
    id: 'a-k3',
    vote_id: '20260927_K3',
    datum: '2026-09-27',
    titel: 'Initiative «Fairer Kompromiss bei der Mehrwertabgabe»',
    ebene: 'kanton',
    teile: [
      {
        art: 'vorlage',
        titel: 'Initiative «Fairer Kompromiss bei der Mehrwertabgabe»',
        url: `${TAG}/issues/k3a`,
        kanton: {
          ja: 30000,
          nein: 40000,
          prozentJa: 42.857,
          beteiligung: 44.4,
          stimmberechtigte: 190000,
          leer: 500,
          ungueltig: 300,
          antwort: 'abgelehnt',
          gemeinden: 86
        }
      }
    ],
    gemeindezahlen: [
      {
        bfs: '2765',
        gemeinde: 'Binningen',
        ausgezaehlt: true,
        ergebnisse: [
          {
            art: 'vorlage',
            antwort: 'angenommen',
            ja: 2100,
            nein: 1500,
            prozentJa: 58.3,
            beteiligung: 47.2,
            stimmberechtigte: 8000,
            leer: 40,
            ungueltig: 30
          }
        ]
      },
      {
        bfs: '2761',
        gemeinde: 'Aesch (BL)',
        ausgezaehlt: false,
        ergebnisse: []
      }
    ],
    gemeinden_total: 86,
    gemeinden_ausgezaehlt: 85,
    ausgezaehlt: false,
    stichfrage_gilt: false,
    stichfrage_grund: 'Zu dieser Frage gibt es keinen Gegenvorschlag.',
    vergleich: null,
    quelle_url: `${TAG}/issues/k3a`,
    ...ueber
  }
}

function eidgenoessisch(ueber: Partial<Tageszeile> = {}): Tageszeile {
  const basis = kantonal()
  return {
    ...basis,
    id: 'a-e1',
    vote_id: '20260927_E1',
    titel: 'Neutralitätsinitiative',
    ebene: 'bund',
    teile: [
      {
        ...basis.teile![0]!,
        titel: 'Neutralitätsinitiative',
        url: `${TAG}/issues/e1`,
        kanton: {
          ...basis.teile![0]!.kanton!,
          antwort: 'abgelehnt'
        }
      }
    ],
    gemeindezahlen: [
      {
        bfs: '2765',
        gemeinde: 'Binningen',
        ausgezaehlt: true,
        ergebnisse: [
          {
            art: 'vorlage',
            antwort: 'abgelehnt',
            ja: 1400,
            nein: 2300,
            prozentJa: 37.8,
            beteiligung: 47.3,
            stimmberechtigte: 8000,
            leer: 20,
            ungueltig: 10
          }
        ]
      }
    ],
    bund: { angenommen: true, beendet: true },
    quelle_url: `${TAG}/issues/e1`,
    ...ueber
  }
}

const binningen = { id: 'g-1', name: 'Binningen', bfs_nummer: 2765 }
const aesch = { id: 'g-2', name: 'Aesch (BL)', bfs_nummer: 2761 }

describe('weichtAb — code, nie das Modell', () => {
  it('vergleicht nur Ja/Nein', () => {
    expect(weichtAb('angenommen', 'abgelehnt')).toBe(true)
    expect(weichtAb('angenommen', 'angenommen')).toBe(false)
    expect(weichtAb('Initiative', 'abgelehnt')).toBeNull()
    expect(weichtAb(null, 'abgelehnt')).toBeNull()
  })
})

describe('tagesFaktenAus — ein Tag, eine Gemeinde', () => {
  const fakten = tagesFaktenAus([eidgenoessisch(), kantonal()], binningen)

  it('sagt je Vorlage, wo die Gemeinde anders entschied', () => {
    const [bund, kanton] = fakten.vorlagen
    expect(bund?.bundAntwort).toBe('angenommen')
    expect(bund?.andersAlsBund).toBe(true)
    expect(bund?.teile[0]?.andersAlsKanton).toBe(false)
    expect(kanton?.bundAntwort).toBeNull()
    expect(kanton?.teile[0]?.andersAlsKanton).toBe(true)
  })

  it('nimmt die Tagesseite als Quelle', () => {
    expect(fakten.quelleUrl).toBe(TAG)
    expect(tagesQuelleUrl(`${TAG}/issues/k3a`)).toBe(TAG)
    // The form the portal printed on 29 November 2026: no `/issues/`.
    expect(
      tagesQuelleUrl(
        'https://abstimmungen.bl.ch/app/publication/de/2026-11-29/e1'
      )
    ).toBe('https://abstimmungen.bl.ch/app/publication/de/2026-11-29')
    expect(
      tagesQuelleUrl('https://abstimmungen.bl.ch/app/publication/de/2026-11-29')
    ).toBe('https://abstimmungen.bl.ch/app/publication/de/2026-11-29')
    expect(
      tagesQuelleUrl(
        'https://abstimmungen.bl.ch/app/publication/de/2026-11-29/issues'
      )
    ).toBe('https://abstimmungen.bl.ch/app/publication/de/2026-11-29/issues')
    expect(mitTagesQuelle('Text.', fakten)).toMatch(
      /Quelle: Kanton Basel-Landschaft, amtliche Ergebnisse der Abstimmung vom 27\. September 2026, https:\/\/vework-public\.bl\.ch\/app\/publication\/2026-09-27$/
    )
  })

  it('verweigert eine Gemeinde, die noch auszaehlt', () => {
    expect(() => tagesFaktenAus([kantonal()], aesch)).toThrow()
  })

  it('vergleicht mit dem Zwischenresultat des Bundes und warnt davor', () => {
    const offen = tagesFaktenAus(
      [
        eidgenoessisch({
          bund: {
            angenommen: true,
            beendet: false,
            jaProzent: 53.24,
            staendeJa: 14,
            staendeNein: 4.5,
            stand: '2026-09-27T15:03:03'
          }
        })
      ],
      binningen
    )
    expect(offen.vorlagen[0]?.bundAntwort).toBe('angenommen')
    expect(offen.vorlagen[0]?.andersAlsBund).toBe(true)
    expect(bundWarnungenTag(offen)).toEqual([
      'Zwischenresultat des Bundes (Stand 27.09.2026 15:03 Uhr): «Neutralitätsinitiative» — Schweiz vorläufig Ja mit rund 53 Prozent Ja und bisher 14 zu 4½ Ständen. Prüfen ob das Bundesresultat klar genug ist bevor der Vergleich mit der Schweiz stehen bleibt.'
    ])
    // Das Wort gehoert nicht in den Artikel: er soll am Abend noch stimmen.
    expect(buildTagesPrompt(offen)).not.toMatch(/Zwischen/)
  })

  it('schreibt den Hinweis ohne Komma — die Spalte ist CSV', () => {
    const offen = tagesFaktenAus(
      [
        eidgenoessisch({
          titel:
            'Initiative «Für eine sichere Ernährung – durch Stärkung, mehr Wasser»',
          bund: {
            angenommen: false,
            beendet: false,
            jaProzent: 27.34,
            staendeJa: 0.5,
            staendeNein: 21.5,
            stand: '2026-09-27T15:05:00'
          }
        })
      ],
      binningen
    )
    const [warnung] = bundWarnungenTag(offen)
    expect(warnung).not.toContain(',')
    expect(warnung).toContain('bisher ½ zu 21½ Ständen')
  })

  it('kennt ohne Tendenz keinen Vergleich mit der Schweiz', () => {
    const offen = tagesFaktenAus(
      [eidgenoessisch({ bund: { angenommen: null, beendet: false } })],
      binningen
    )
    expect(offen.vorlagen[0]?.bundAntwort).toBeNull()
    expect(bundWarnungenTag(offen)).toEqual([])
  })

  it('warnt nicht, sobald der Bund final ist', () => {
    const fakten = tagesFaktenAus([eidgenoessisch()], binningen)
    expect(bundWarnungenTag(fakten)).toEqual([])
  })

  it('legt die Vote-Ids in die Datengrundlage', () => {
    expect(datengrundlageTag(fakten)).toMatchObject({
      quelle: 'abstimmungstag',
      vote_ids: ['20260927_E1', '20260927_K3']
    })
  })
})

describe('buildTagesPrompt — die Zahlen von Kanton und Bund reisen nicht mit', () => {
  const fakten = tagesFaktenAus([eidgenoessisch(), kantonal()], binningen)
  const prompt = buildTagesPrompt(fakten)

  it('nennt die Abweichungen als Tatsache', () => {
    expect(prompt).toContain('ANDERS als die Schweiz')
    expect(prompt).toContain('ANDERS als der Kanton')
    expect(prompt).toContain('58,3 Prozent Ja')
  })

  it('enthaelt keine Zahl des Kantons', () => {
    expect(prompt).not.toContain('30000')
    expect(prompt).not.toContain('40000')
    expect(prompt).not.toContain('42,9')
  })

  it('meldet eine Kantonszahl im Text', () => {
    expect(
      zahlWarnungenTag('Der Kanton sagte mit 40000 Stimmen Nein.', fakten)
    ).toHaveLength(1)
    expect(
      zahlWarnungenTag('Binningen: 2100 Ja, 58,3 Prozent, 2026.', fakten)
    ).toEqual([])
  })

  it('meldet eine Stichfrage, die nichts entscheidet', () => {
    expect(
      stichfragenWarnungenTag('Bei der Stichfrage ...', fakten)
    ).toHaveLength(1)
    expect(stichfragenWarnungenTag('Ohne Stichwort.', fakten)).toEqual([])
  })
})

function dienste(
  zeilen: Tageszeile[],
  vorhanden: Array<{ abstimmung: string; gemeinde: string }> = []
) {
  const erstellt: Record<string, unknown>[] = []
  return {
    erstellt,
    kontext: {
      abstimmungen: {
        readByQuery: async () => zeilen,
        readOne: async () => ({}),
        createOne: async () => 'x',
        updateOne: async () => 'x'
      },
      gemeinden: {
        readByQuery: async () => [],
        readOne: async () => ({}),
        createOne: async () => 'x',
        updateOne: async () => 'x'
      },
      meldungen: {
        readByQuery: async (q: Record<string, unknown>) => {
          const filter = q['filter'] as {
            abstimmung: { _in: string[] }
            gemeinde: { _eq: string }
          }
          return vorhanden
            .filter(
              (v) =>
                filter.abstimmung._in.includes(v.abstimmung) &&
                v.gemeinde === filter.gemeinde._eq
            )
            .map(() => ({ id: 'm-alt' }))
        },
        readOne: async () => ({}),
        createOne: async (payload: Record<string, unknown>) => {
          erstellt.push(payload)
          return `m-${erstellt.length}`
        },
        updateOne: async () => 'x'
      },
      regeln: []
    }
  }
}

describe('schreibeTagesmeldungen — der Sonntagslauf', () => {
  it('schreibt je ausgezaehlte Gemeinde eine Meldung am ersten Tagesdatensatz', async () => {
    const { kontext, erstellt } = dienste([eidgenoessisch(), kantonal()])
    const ergebnis = await schreibeTagesmeldungen(kontext, '2026-09-27', [
      binningen,
      aesch
    ])

    expect(ergebnis.geschrieben).toEqual(['Binningen'])
    expect(ergebnis.offen).toEqual(['Aesch (BL)'])
    expect(erstellt).toHaveLength(1)
    expect(erstellt[0]).toMatchObject({
      abstimmung: 'a-e1',
      gemeinde: 'g-1',
      status: 'entwurf'
    })
    expect(String(erstellt[0]?.['text'])).toMatch(
      /Quelle: Kanton Basel-Landschaft/
    )
  })

  it('schreibt kein zweites Mal, egal an welcher Vorlage die erste haengt', async () => {
    const { kontext, erstellt } = dienste(
      [eidgenoessisch(), kantonal()],
      [{ abstimmung: 'a-k3', gemeinde: 'g-1' }]
    )
    const ergebnis = await schreibeTagesmeldungen(kontext, '2026-09-27', [
      binningen
    ])
    expect(ergebnis.vorhanden).toBe(1)
    expect(erstellt).toHaveLength(0)
    expect(
      await vorhandeneTagesmeldung(kontext.meldungen, [{ id: 'a-k3' }], 'g-1')
    ).toBe('m-alt')
  })

  it('nennt, was ueber den Deckel geht', async () => {
    const { kontext } = dienste([eidgenoessisch()])
    const ergebnis = await schreibeTagesmeldungen(
      kontext,
      '2026-09-27',
      [binningen, { id: 'g-3', name: 'Zweitbinningen', bfs_nummer: 2765 }],
      1
    )
    expect(ergebnis.geschrieben).toHaveLength(1)
    expect(ergebnis.wartend).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// The municipality's own Vorlage (29 November 2026)
// ---------------------------------------------------------------------------

/** Binningen's Baumschutzreglement as VoteInfo's file carried it that Sunday. */
function baumschutz(ueber: Partial<KommunaleVorlage> = {}): KommunaleVorlage {
  return {
    bfs: '2765',
    gemeinde: 'Binningen',
    vorlagenId: '718394',
    titel: 'Baumschutzreglement der Gemeinde Binningen vom 4. Mai 2026',
    form: 'Abstimmung / Vorlage / Hauptvorlage (A)',
    lesbar: true,
    beendet: true,
    angenommen: true,
    ja: 2513,
    nein: 2076,
    prozentJa: 54.761385922859006,
    beteiligung: 48.374314163787844,
    stimmberechtigte: 9842,
    stand: '2026-11-29T11:52:00',
    ...ueber
  }
}

const gelesen = (...vorlagen: KommunaleVorlage[]): KommunalLesung => ({
  status: 'gelesen',
  vorlagen
})

describe('kommunalFuer — was die kommunale Ebene fuer EINE Gemeinde heisst', () => {
  it('macht aus einer beendeten Vorlage eine Tatsache, auf eine Stelle gerundet', () => {
    expect(kommunalFuer(gelesen(baumschutz()), '2765')).toEqual({
      fakten: [
        {
          titel: 'Baumschutzreglement der Gemeinde Binningen vom 4. Mai 2026',
          antwort: 'angenommen',
          ja: 2513,
          nein: 2076,
          prozentJa: 54.8,
          beteiligung: 48.4,
          stimmberechtigte: 9842
        }
      ],
      warnungen: [],
      zaehltNoch: false
    })
  })

  it('gibt einer anderen Gemeinde nichts davon', () => {
    expect(kommunalFuer(gelesen(baumschutz()), '2761')).toEqual({
      fakten: [],
      warnungen: [],
      zaehltNoch: false
    })
  })

  it('laesst die Gemeinde warten, solange ihre Vorlage zaehlt', () => {
    const urteil = kommunalFuer(gelesen(baumschutz({ beendet: false })), '2765')
    expect(urteil.zaehltNoch).toBe(true)
    expect(urteil.fakten).toEqual([])
  })

  it('nennt, was es nicht deutet — Gegenvorschlag, Wahl, fehlende Zahlen', () => {
    for (const vorlage of [
      baumschutz({ lesbar: false }),
      baumschutz({ lesbar: false, beendet: false }),
      baumschutz({ ja: null }),
      baumschutz({ angenommen: null })
    ]) {
      expect(kommunalFuer(gelesen(vorlage), '2765')).toEqual({
        fakten: [],
        warnungen: [KOMMUNAL_NICHT_GEDEUTET],
        zaehltNoch: false
      })
    }
  })

  it('sagt auf jedem Entwurf, wenn die Datei nicht lesbar war — und schweigt, wo es keine gibt', () => {
    expect(
      kommunalFuer({ status: 'fehler', grund: '500' }, '2765').warnungen
    ).toEqual([KOMMUNAL_NICHT_GELESEN])
    expect(kommunalFuer({ status: 'keine' }, '2765').warnungen).toEqual([])
    expect(kommunalFuer({ status: 'aus' }, '2765').warnungen).toEqual([])
  })

  it('schreibt die drei Gesichter ohne Komma — die Spalte ist CSV', () => {
    for (const gesicht of [
      KOMMUNAL_NICHT_GELESEN,
      KOMMUNAL_NICHT_GEDEUTET,
      KOMMUNAL_FEHLT_IM_TEXT
    ])
      expect(gesicht).not.toContain(',')
  })
})

describe('die kommunale Vorlage in der Tageszusammenfassung', () => {
  const urteil = kommunalFuer(gelesen(baumschutz()), '2765')
  const fakten = tagesFaktenAus(
    [eidgenoessisch(), kantonal()],
    binningen,
    null,
    urteil
  )
  const prompt = buildTagesPrompt(fakten)

  it('reicht sie als Ergebnis der Gemeinde, nach Bund und Kanton', () => {
    expect(prompt).toContain(
      'Kommunale Vorlage (Ergebnis der Gemeinde Binningen, nicht des Kantons — kein Vergleich mit Kanton oder Schweiz): Baumschutzreglement der Gemeinde Binningen vom 4. Mai 2026'
    )
    expect(prompt).toContain(
      'Binningen: angenommen, 54,8 Prozent Ja, 2513 Ja, 2076 Nein'
    )
    expect(prompt).toContain(
      'Stimmbeteiligung bei dieser Vorlage: 48,4 Prozent'
    )
    expect(prompt.indexOf('Kommunale Vorlage')).toBeGreaterThan(
      prompt.indexOf('Vorlage: Initiative «Fairer Kompromiss')
    )
  })

  it('sagt dem Modell die Reihenfolge der Ebenen und wem das Ergebnis gehoert', () => {
    expect(TAGES_SYSTEM_PROMPT).toMatch(
      /zuerst\s+die eidgenössischen Vorlagen, dann die kantonalen, dann/
    )
    expect(TAGES_SYSTEM_PROMPT).toMatch(/KOMMUNALEN Vorlage/)
    expect(TAGES_SYSTEM_PROMPT).toMatch(/nie dem Kanton/)
    // The word the model copies stands with its umlaut — in the prompt and in
    // the facts («eidgenoessisch» reached a draft on 29 November 2026).
    expect(TAGES_SYSTEM_PROMPT).not.toMatch(/eidgenoessisch(?!")/)
    expect(prompt).toContain('(eidgenössische Vorlage)')
    expect(prompt).not.toContain('eidgenoessisch')
  })

  it('laesst ihre Ziffern zu — auch mit Tausendertrennung', () => {
    expect(
      zahlWarnungenTag(
        "Binningen nahm das Reglement vom 4. Mai 2026 mit 2’513 zu 2'076 Stimmen an, 54,8 Prozent Ja bei 48,4 Prozent Beteiligung und 9842 Stimmberechtigten.",
        fakten
      )
    ).toEqual([])
    // Still a rule: a count nobody handed over is reported whole.
    expect(zahlWarnungenTag("Es waren 3'000 Stimmen.", fakten)).toEqual([
      'Zahl "3000" steht nicht in den Angaben.'
    ])
  })

  it('meldet, wenn der Text sie auslaesst', () => {
    expect(
      kommunalWarnungenTag(
        'Binningen lehnte die Neutralitätsinitiative ab.',
        fakten
      )
    ).toEqual([KOMMUNAL_FEHLT_IM_TEXT])
    expect(
      kommunalWarnungenTag("Das Reglement erhielt 2'513 Ja-Stimmen.", fakten)
    ).toEqual([])
    expect(
      kommunalWarnungenTag('Das Reglement kam auf 54,8 Prozent Ja.', fakten)
    ).toEqual([])
    // Without a communal Vorlage there is nothing to miss.
    expect(
      kommunalWarnungenTag(
        'Nichts.',
        tagesFaktenAus([eidgenoessisch()], binningen)
      )
    ).toEqual([])
  })

  it('nennt die Gemeinde in der EINEN Quellenzeile vor dem Kanton, die Adresse bleibt am Schluss', () => {
    const text = mitTagesQuelle('Erster Absatz.\n\nZweiter Absatz.', fakten)
    expect(text).toMatch(
      /\n\nQuelle: Gemeinde Binningen \(kommunale Vorlage, veröffentlicht über VoteInfo\); Kanton Basel-Landschaft, amtliche Ergebnisse der Abstimmung vom 27\. September 2026, https:\/\/vework-public\.bl\.ch\/app\/publication\/2026-09-27$/
    )
    // One line, so the revision still takes exactly the source line off.
    expect(ohneQuelle(text)).toBe('Erster Absatz.\n\nZweiter Absatz.')
  })

  it('friert sie mit dem Artikel ein und liest sie fuer die Ueberarbeitung wieder heraus', () => {
    const gespeichert = datengrundlageTag({
      ...fakten,
      kommunalWarnungen: [KOMMUNAL_NICHT_GEDEUTET]
    })
    const wieder = kommunalAus(JSON.parse(JSON.stringify(gespeichert)))
    expect(wieder.fakten).toEqual(urteil.fakten)
    expect(wieder.warnungen).toEqual([KOMMUNAL_NICHT_GEDEUTET])
    const erneut = tagesFaktenAus([eidgenoessisch()], binningen, null, wieder)
    expect(buildTagesPrompt(erneut)).toContain('2513 Ja')
    expect(kommunalLueckenTag(erneut)).toEqual([KOMMUNAL_NICHT_GEDEUTET])
  })

  it('liest aus einer Datengrundlage von vor dem 29.11.2026 nichts — und nichts Kaputtes', () => {
    expect(kommunalAus({ quelle: 'abstimmungstag' })).toEqual({
      fakten: [],
      warnungen: []
    })
    expect(kommunalAus(null).fakten).toEqual([])
    expect(
      kommunalAus({ kommunal: [{ titel: 'x', antwort: 'vielleicht' }, 7] })
        .fakten
    ).toEqual([])
  })
})

describe('leseKommunal und ladeKommunal — die vier Zustaende', () => {
  const datei = {
    kantone: [
      {
        vorlagen: [
          {
            geoLevelnummer: 2765,
            geoLevelname: 'Binningen',
            geoLevelLevel: 3,
            vorlagenId: 718394,
            hauptvorlagenId: 718394,
            vorlagenTitel: [{ langKey: 'de', text: 'Baumschutzreglement' }],
            vorlageBeendet: true,
            geschaeftsTypId: 1,
            geschaeftsSubTypId: 1,
            vorlageAngenommen: true,
            resultat: {
              gebietAusgezaehlt: true,
              jaStimmenAbsolut: 2513,
              neinStimmenAbsolut: 2076,
              jaStimmenInProzent: 54.76
            }
          }
        ]
      }
    ]
  }
  const da = async () =>
    new Response(JSON.stringify(datei), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })

  it('ist ohne Adresse aus, ohne Datei leer, und nennt einen Lesefehler statt zu werfen', async () => {
    expect(await leseKommunal(null, '2026-11-29', ['2765'], da)).toEqual({
      status: 'aus'
    })
    expect(
      await leseKommunal(
        'https://x',
        '2026-11-29',
        ['2765'],
        async () => new Response('', { status: 403 })
      )
    ).toEqual({ status: 'keine' })
    expect(
      await leseKommunal(
        'https://x',
        '2026-11-29',
        ['2765'],
        async () => new Response('', { status: 502 })
      )
    ).toEqual({ status: 'fehler', grund: 'voteinfo-app.ch antwortete 502' })
    expect(
      await leseKommunal('https://x', '2026-11-29', ['2765'], async () => {
        throw new Error('Netz weg')
      })
    ).toEqual({ status: 'fehler', grund: 'Netz weg' })
  })

  it('nimmt die Adresse aus der Zeile der Quelle', async () => {
    const abrufe: string[] = []
    const lesung = await ladeKommunal(
      {
        readByQuery: async () => [
          { konfiguration: { amt: 'Statistisches Amt' } },
          {
            konfiguration: {
              abstimmungen_kommunal: 'https://ogd-static.voteinfo-app.ch/v4/ogd'
            }
          }
        ]
      },
      '2026-11-29',
      ['2765'],
      async (url) => {
        abrufe.push(String(url))
        return da()
      }
    )
    expect(abrufe).toEqual([
      'https://ogd-static.voteinfo-app.ch/v4/ogd/kommunale_resultate_2026_11_29.json'
    ])
    expect(lesung.status).toBe('gelesen')
    expect(
      await ladeKommunal(
        { readByQuery: async () => [{ konfiguration: {} }] },
        '2026-11-29',
        ['2765'],
        da
      )
    ).toEqual({ status: 'aus' })
  })
})

describe('der Schreiber mit kommunaler Vorlage', () => {
  it('schreibt sie in die Meldung der Gemeinde, in die Quellenzeile und in die Datengrundlage', async () => {
    completeJson.mockResolvedValueOnce({
      titel: 'Binningen sagt Ja zum Baumschutzreglement',
      lead: 'Nach dem Ergebnis der Gemeinde hat Binningen am 27. September 2026 das Baumschutzreglement angenommen.',
      text: 'Nach dem amtlichen Ergebnis des Kantons lehnte Binningen die Neutralitätsinitiative mit 37,8 Prozent Ja ab. Die Stimmbeteiligung lag bei 47,3 Prozent.\n\nDas Baumschutzreglement nahm die Gemeinde mit 2513 zu 2076 Stimmen an.'
    })
    const { kontext, erstellt } = dienste([eidgenoessisch()])
    const ergebnis = await schreibeTagesmeldungen(
      kontext,
      '2026-09-27',
      [binningen],
      undefined,
      gelesen(baumschutz())
    )
    expect(ergebnis.geschrieben).toEqual(['Binningen'])
    expect(String(erstellt[0]?.['text'])).toMatch(
      /Quelle: Gemeinde Binningen \(kommunale Vorlage/
    )
    expect(erstellt[0]?.['zeit_warnungen']).toBeNull()
    expect(
      (erstellt[0]?.['datengrundlage'] as { kommunal: unknown[] }).kommunal
    ).toHaveLength(1)
  })

  it('warnt, wenn der Entwurf die kommunale Vorlage auslaesst', async () => {
    const { kontext, erstellt } = dienste([kantonal()])
    await schreibeTagesmeldungen(
      kontext,
      '2026-09-27',
      [binningen],
      undefined,
      gelesen(baumschutz())
    )
    expect(erstellt[0]?.['zeit_warnungen']).toContain(KOMMUNAL_FEHLT_IM_TEXT)
  })

  it('schreibt nichts ueber eine Gemeinde, deren kommunale Vorlage noch zaehlt — und nennt sie', async () => {
    const { kontext, erstellt } = dienste([kantonal()])
    const ergebnis = await schreibeTagesmeldungen(
      kontext,
      '2026-09-27',
      [binningen],
      undefined,
      gelesen(baumschutz({ beendet: false }))
    )
    expect(erstellt).toHaveLength(0)
    expect(ergebnis.offen).toEqual(['Binningen'])
    await expect(
      legeTagesmeldungAn(
        kontext,
        [kantonal()],
        binningen,
        undefined,
        kommunalFuer(gelesen(baumschutz({ beendet: false })), '2765')
      )
    ).rejects.toMatchObject({ status: 422 })
  })

  it('schreibt trotz unlesbarer Datei — mit dem Hinweis auf dem Entwurf', async () => {
    const { kontext, erstellt } = dienste([kantonal()])
    await schreibeTagesmeldungen(
      kontext,
      '2026-09-27',
      [binningen],
      undefined,
      { status: 'fehler', grund: '502' }
    )
    expect(erstellt).toHaveLength(1)
    expect(erstellt[0]?.['zeit_warnungen']).toEqual([KOMMUNAL_NICHT_GELESEN])
    expect(String(erstellt[0]?.['text'])).toMatch(
      /Quelle: Kanton Basel-Landschaft/
    )
  })

  it('bleibt ohne kommunale Vorlage genau die Meldung von vorher', async () => {
    const { kontext, erstellt } = dienste([kantonal()])
    await schreibeTagesmeldungen(
      kontext,
      '2026-09-27',
      [binningen],
      undefined,
      gelesen()
    )
    expect(erstellt[0]?.['zeit_warnungen']).toBeNull()
    expect(String(erstellt[0]?.['text'])).toMatch(
      /\n\nQuelle: Kanton Basel-Landschaft, amtliche Ergebnisse/
    )
  })
})
