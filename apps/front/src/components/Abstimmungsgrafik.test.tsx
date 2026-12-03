import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { ansichtFuer, briefingModell, grafikModell, svgMarkup, type Antwort } from '@/lib/grafik'
import tag1129 from '@/lib/fixtures/grafik-2026-11-29.json'
import zwischen from '@/lib/fixtures/grafik-zwischenstand.json'
import { Abstimmungsgrafik } from './Abstimmungsgrafik'

// Die Grafik eines Abstimmungssonntags, wie das Backend sie beschreibt
// (echte Antworten, Kartenpfade verkleinert). Die Seite zeigt nur noch die
// Grafik — keine Knöpfe, nichts zum Herunterladen (der Export steht im
// Arbeitsplatz). Geprüft wird, was man sieht und bedienen kann.

const NOV = tag1129 as unknown as Antwort
const ZWISCHEN = zwischen as unknown as Antwort
const texte = (wurzel: ParentNode) => [...wurzel.querySelectorAll('text')].map((t) => t.textContent)

describe('Abstimmungsgrafik', () => {
  it('zeigt ohne Vorlage das Briefing-Bild der Ansicht — ein einziges Bild, kein Knopf', () => {
    const { container } = render(<Abstimmungsgrafik antwort={NOV} ansicht="binningen" />)

    const bild = screen.getByRole('group', { name: 'Abstimmungen vom 29. November 2026 · Binningen' })
    expect(container.querySelectorAll('svg')).toHaveLength(1)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByText(/Einbettungscode|PNG|Alle Gemeinden/)).not.toBeInTheDocument()
    expect(texte(bild)).toContain('51,0 % Ja')
    // Basel-Stadt hat in Binningens Ansicht nichts verloren.
    expect(texte(bild)).not.toContain('Basel-Stadt')
  })

  it('zeigt mit Vorlage nur diese eine Grafik', () => {
    render(<Abstimmungsgrafik antwort={NOV} ansicht="binningen" vorlageId="bund-6910" />)
    expect(
      screen.getByRole('group', {
        name: 'Eidgenössische Vorlage · 29. November 2026: Volksinitiative «Für eine Einschränkung von Feuerwerk»'
      })
    ).toBeInTheDocument()
    expect(screen.getAllByRole('group')).toHaveLength(1)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('macht jede Gemeindefläche fokussierbar und zeigt beim Fokus die Zahlen', () => {
    render(<Abstimmungsgrafik antwort={NOV} ansicht="binningen" vorlageId="bund-6900" />)

    const flaeche = screen.getByRole('img', { name: 'Binningen: 51,0 % Ja' })
    expect(flaeche).toHaveAttribute('tabindex', '0')
    expect(screen.getAllByRole('img', { name: /: / })).toHaveLength(17)

    fireEvent.focus(flaeche)
    const spitze = screen.getByRole('tooltip')
    expect(within(spitze).getByText('Binningen')).toBeInTheDocument()
    expect(within(spitze).getByText('2’671 Ja · 2’564 Nein')).toBeInTheDocument()
    fireEvent.blur(flaeche)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('hat auch auf den Mini-Karten des Briefings Tooltips — je Karte die eigene Fläche', () => {
    const { container } = render(<Abstimmungsgrafik antwort={NOV} ansicht="binningen" />)
    const flaechen = screen.getAllByRole('img', { name: /^Binningen: / })
    expect(flaechen).toHaveLength(6)
    fireEvent.focus(flaechen[1]!)
    expect(within(screen.getByRole('tooltip')).getByText('65,6 % Ja')).toBeInTheDocument()
    // The highlight follows the focused area, not the first map that carries Binningen.
    const hervor = container.querySelector('svg > path:last-of-type')!
    expect(hervor.getAttribute('fill')).toBe('none')
    expect(hervor.getAttribute('transform')).toBe(flaechen[1]!.getAttribute('transform'))
  })

  it('rendert dieselben Texte wie das SVG fürs PNG', () => {
    const ansicht = ansichtFuer(NOV, 'dornach')!
    const { container, unmount } = render(
      <Abstimmungsgrafik antwort={NOV} ansicht="dornach" vorlageId="bund-6930" />
    )
    const einzeln = grafikModell(NOV, ansicht, ansicht.vorlagen.find((v) => v.id === 'bund-6930')!)!
    const markup = (m: Parameters<typeof svgMarkup>[0]) =>
      new DOMParser().parseFromString(svgMarkup(m), 'image/svg+xml')
    expect(texte(container.querySelector('svg')!)).toEqual(texte(markup(einzeln)))
    unmount()
    const briefing = render(<Abstimmungsgrafik antwort={NOV} ansicht="dornach" />)
    expect(texte(briefing.container.querySelector('svg')!)).toEqual(
      texte(markup(briefingModell(NOV, ansicht)))
    )
  })

  it('meldet im iframe seine Höhe', async () => {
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
        <Abstimmungsgrafik antwort={NOV} ansicht="binningen" vorlageId="bund-6900" imRahmen={() => true} />
      )
      await act(async () => {})
      expect(post).toHaveBeenCalledWith({ typ: 'redaktion-grafik-hoehe', hoehe: expect.any(Number) }, '*')
      // The content is measured, not the document (whose height is never below the frame's).
      expect(beobachtet).toHaveBeenCalledWith(expect.any(HTMLDivElement))
      expect(beobachtet).not.toHaveBeenCalledWith(document.body)
    } finally {
      post.mockRestore()
      global.ResizeObserver = vorher
    }
  })

  it('zeigt die Hinweise der Region nur dort, als kleine Liste', () => {
    const { unmount } = render(<Abstimmungsgrafik antwort={ZWISCHEN} ansicht="region" />)
    expect(screen.getByRole('list')).toHaveTextContent(
      'Noch nicht ausgezählt: 8 von 17 Gemeinden der Region.'
    )
    // Each wording once, although every federal Vorlage carries its own count.
    expect(screen.getAllByText(/^Noch nicht ausgezählt/)).toHaveLength(1)
    unmount()
    render(<Abstimmungsgrafik antwort={ZWISCHEN} ansicht="allschwil" />)
    expect(screen.queryByText(/Noch nicht ausgezählt: 8/)).not.toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('zählt in der Einbettung einer Vorlage nur deren Gemeinden', () => {
    const { unmount } = render(
      <Abstimmungsgrafik antwort={ZWISCHEN} ansicht="region" vorlageId="kanton-BL-705766" />
    )
    expect(screen.getByText('Noch nicht ausgezählt: 6 von 13 Gemeinden.')).toBeInTheDocument()
    expect(screen.queryByText(/der Region/)).not.toBeInTheDocument()
    unmount()
    // Allschwil's own Vorlage is counted: no count at all.
    render(<Abstimmungsgrafik antwort={ZWISCHEN} ansicht="region" vorlageId="gemeinde-2762-710923" />)
    expect(screen.queryByText(/Noch nicht ausgezählt:/)).not.toBeInTheDocument()
  })

  it('nennt eine nicht lesbare kommunale Vorlage nur mit Titel', () => {
    const a: Antwort = {
      ...NOV,
      vorlagen: NOV.vorlagen.map((v) =>
        v.id === 'gemeinde-2765-718394' ? { ...v, lesbar: false, form: 'gegenentwurf', ergebnisse: [] } : v
      )
    }
    const { container } = render(
      <Abstimmungsgrafik antwort={a} ansicht="binningen" vorlageId="gemeinde-2765-718394" />
    )
    expect(texte(container).join(' ')).toMatch(/wird nicht dargestellt/)
  })

  it('sagt es bei einer unbekannten Ansicht oder einer fremden Vorlage', () => {
    const { unmount } = render(<Abstimmungsgrafik antwort={NOV} ansicht="liestal" />)
    expect(screen.getByText('Für diese Gemeinde gibt es keine Grafik.')).toBeInTheDocument()
    unmount()
    render(<Abstimmungsgrafik antwort={NOV} ansicht="riehen" vorlageId="kanton-BL-705766" />)
    expect(screen.getByText('Diese Vorlage gehört nicht zu dieser Ansicht.')).toBeInTheDocument()
  })
})
