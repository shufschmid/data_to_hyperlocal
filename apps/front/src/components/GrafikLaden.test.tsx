import { act, render, screen } from '@testing-library/react'
import type { Antwort, Geladen } from '@/lib/grafik'
import tag1129 from '@/lib/fixtures/grafik-2026-11-29.json'
import zwischen from '@/lib/fixtures/grafik-zwischenstand.json'
import { GrafikLaden } from './GrafikLaden'

const refresh = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

// Was `/grafik/<tag>` für jedes Ergebnis des Ladens zeigt — und dass ein
// gescheitertes Neuladen weder die Grafik noch das Neuladen beendet.

const NOV = tag1129 as unknown as Antwort
const ZWISCHEN = zwischen as unknown as Antwort
const FEHLER: Geladen = {
  ok: false,
  meldung: 'Die Resultate konnten gerade nicht gelesen werden.',
  voruebergehend: true
}

afterEach(() => {
  refresh.mockReset()
  jest.useRealTimers()
})

describe('GrafikLaden', () => {
  it('lädt einen laufenden Tag jede Minute neu', () => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-11-29T13:30:00Z'))
    render(
      <GrafikLaden
        tag="2026-11-29"
        geladen={{ ok: true, antwort: ZWISCHEN }}
        gemeinde="allschwil"
        vorlage={null}
      />
    )
    expect(screen.getAllByRole('img', { name: /^Allschwil: noch nicht ausgezählt/ }).length).toBeGreaterThan(
      0
    )
    act(() => {
      jest.advanceTimersByTime(60_000)
    })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('lädt einen fertigen Tag nicht neu', () => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-11-29T22:30:00Z'))
    render(
      <GrafikLaden tag="2026-11-29" geladen={{ ok: true, antwort: NOV }} gemeinde={null} vorlage={null} />
    )
    act(() => {
      jest.advanceTimersByTime(120_000)
    })
    expect(refresh).not.toHaveBeenCalled()
  })

  it('behält nach einem gescheiterten Neuladen die Grafik, sagt es und lädt weiter', () => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-11-29T13:30:00Z'))
    const { rerender } = render(
      <GrafikLaden
        tag="2026-11-29"
        geladen={{ ok: true, antwort: ZWISCHEN }}
        gemeinde="allschwil"
        vorlage="bund-6900"
      />
    )
    rerender(<GrafikLaden tag="2026-11-29" geladen={FEHLER} gemeinde="allschwil" vorlage="bund-6900" />)
    expect(screen.getByRole('group', { name: /Eidgenössische Vorlage/ })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Aktualisierung gerade nicht möglich – angezeigt ist der Stand von 30.11.2026, 10.00 Uhr.'
    )
    act(() => {
      jest.advanceTimersByTime(60_000)
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    // The next good answer takes over, and the status line goes.
    rerender(
      <GrafikLaden
        tag="2026-11-29"
        geladen={{ ok: true, antwort: ZWISCHEN }}
        gemeinde="allschwil"
        vorlage="bund-6900"
      />
    )
    expect(screen.queryByText(/Aktualisierung gerade nicht möglich/)).not.toBeInTheDocument()
  })

  it('lädt auch ohne frühere Antwort weiter, wenn das Laden scheiterte — nicht nach einem eigenen Fehler', () => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-11-29T13:30:00Z'))
    const { unmount } = render(
      <GrafikLaden tag="2026-11-29" geladen={FEHLER} gemeinde={null} vorlage={null} />
    )
    expect(screen.getByText('Die Resultate konnten gerade nicht gelesen werden.')).toBeInTheDocument()
    act(() => {
      jest.advanceTimersByTime(60_000)
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    unmount()
    refresh.mockReset()
    render(
      <GrafikLaden
        tag="2026-11-29"
        geladen={{ ok: false, meldung: 'Der 29.11.2026 ist kein Sonntag.', voruebergehend: false }}
        gemeinde={null}
        vorlage={null}
      />
    )
    act(() => {
      jest.advanceTimersByTime(120_000)
    })
    expect(refresh).not.toHaveBeenCalled()
  })

  it('meldet im iframe die Höhe auch für die Fehlermeldung', async () => {
    const beobachtet = jest.fn()
    const vorher = global.ResizeObserver
    global.ResizeObserver = class {
      observe = beobachtet
      disconnect = jest.fn()
      unobserve = jest.fn()
    } as unknown as typeof ResizeObserver
    const post = jest.spyOn(window.parent, 'postMessage').mockImplementation(() => undefined)
    try {
      render(
        <GrafikLaden tag="2026-11-29" geladen={FEHLER} gemeinde={null} vorlage={null} imRahmen={() => true} />
      )
      await act(async () => {})
      expect(post).toHaveBeenCalledWith({ typ: 'redaktion-grafik-hoehe', hoehe: expect.any(Number) }, '*')
      expect(beobachtet).toHaveBeenCalledWith(expect.any(HTMLDivElement))
    } finally {
      post.mockRestore()
      global.ResizeObserver = vorher
    }
  })

  it('sagt es bei einer unbekannten Gemeinde oder einer fremden Vorlage', () => {
    const { unmount } = render(
      <GrafikLaden tag="2026-11-29" geladen={{ ok: true, antwort: NOV }} gemeinde="liestal" vorlage={null} />
    )
    expect(screen.getByText('Für diese Gemeinde gibt es keine Grafik.')).toBeInTheDocument()
    unmount()
    render(
      <GrafikLaden
        tag="2026-11-29"
        geladen={{ ok: true, antwort: NOV }}
        gemeinde="riehen"
        vorlage="kanton-BL-705766"
      />
    )
    expect(screen.getByText('Diese Vorlage gehört nicht zu dieser Ansicht.')).toBeInTheDocument()
  })
})
