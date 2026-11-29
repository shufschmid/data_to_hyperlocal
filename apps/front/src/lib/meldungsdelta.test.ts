import { deltaAb, fuegeMeldungenEin } from './redaktion'

const zeile = (id: string, erstellt: string | null, bewegt?: string | null, titel = id) => ({
  id,
  titel,
  date_created: erstellt,
  date_updated: bewegt
})

describe('die Delta der Meldungen', () => {
  it('fragt ab dem jüngsten Stempel des Bestands, fünf Minuten früher', () => {
    const bestand = [
      zeile('a', '2026-11-29T08:00:00.000Z'),
      zeile('b', '2026-11-20T08:00:00.000Z', '2026-11-29T10:30:00.000Z'),
      zeile('c', null, null)
    ]
    expect(deltaAb(bestand)).toBe('2026-11-29T10:25:00.000Z')
  })

  it('verlangt den Vollbestand, wo kein Stempel lesbar ist', () => {
    expect(deltaAb([])).toBeNull()
    expect(deltaAb([zeile('a', null), zeile('b', 'kein Datum')])).toBeNull()
  })

  it('ersetzt, was es schon gibt, an seiner Stelle', () => {
    const bestand = [zeile('b', '2026-11-29T09:00:00Z'), zeile('a', '2026-11-28T09:00:00Z')]
    const neu = fuegeMeldungenEin(bestand, [
      zeile('a', '2026-11-28T09:00:00Z', '2026-11-29T10:00:00Z', 'neu')
    ])
    expect(neu.map((m) => m.id)).toEqual(['b', 'a'])
    expect(neu[1]?.titel).toBe('neu')
  })

  it('nimmt Neues auf, die neueste zuerst, ohne Erstelldatum zuletzt', () => {
    const bestand = [zeile('b', '2026-11-29T09:00:00Z'), zeile('a', '2026-11-28T09:00:00Z'), zeile('x', null)]
    const neu = fuegeMeldungenEin(bestand, [
      zeile('c', '2026-11-29T11:00:00Z'),
      zeile('d', '2026-11-28T12:00:00Z')
    ])
    expect(neu.map((m) => m.id)).toEqual(['c', 'b', 'd', 'a', 'x'])
  })

  it('lässt den Bestand bei leerer Delta, wie er ist, und füllt einen leeren', () => {
    const bestand = [zeile('a', '2026-11-28T09:00:00Z')]
    expect(fuegeMeldungenEin(bestand, [])).toEqual(bestand)
    expect(fuegeMeldungenEin([], bestand)).toEqual(bestand)
  })
})
