import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Antwort, Geladen } from '@/lib/grafik'
import tag1129 from '@/lib/fixtures/grafik-2026-11-29.json'
import { bilderBericht, GrafikAusfuhr, type Ausfuhr } from './GrafikAusfuhr'

// Der Export eines Abstimmungssonntags im Arbeitsplatz: je Ansicht das
// Briefing-Bild als PNG, die Einbettungscodes, die öffentliche Seite — und die
// Briefing-Bilder aller Gemeinden auf einen Klick.

const NOV = tag1129 as unknown as Antwort

function ausfuhr(): jest.Mocked<Ausfuhr> {
  return {
    png: jest.fn().mockResolvedValue(3),
    kopieren: jest.fn().mockResolvedValue(undefined),
    pause: jest.fn().mockResolvedValue(undefined)
  }
}

function zeige(aus: Ausfuhr, geladen: Geladen = { ok: true, antwort: NOV }) {
  const laden = jest.fn().mockResolvedValue(geladen)
  const onSchliessen = jest.fn()
  const ansicht = render(
    <GrafikAusfuhr tag="2026-11-29" offen onSchliessen={onSchliessen} ausfuhr={aus} laden={laden} />
  )
  return { laden, onSchliessen, ansicht }
}

/** The live regions stay mounted; wait for the line to arrive in one. */
async function meldet(rolle: 'status' | 'alert', text: string | RegExp) {
  await waitFor(() => expect(screen.getByRole(rolle)).toHaveTextContent(text))
}

describe('GrafikAusfuhr', () => {
  it('lädt den Tag und zeigt eine Zeile je Ansicht mit Vorschau des Briefing-Bilds', async () => {
    const { laden } = zeige(ausfuhr())
    expect(screen.getByText('Die Resultate werden geladen …')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Region: PNG' })).toBeInTheDocument()
    expect(laden).toHaveBeenCalledWith('2026-11-29')
    expect(screen.getByRole('heading', { name: 'Grafiken vom 29. November 2026' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /: PNG$/ })).toHaveLength(12)
    expect(screen.getByRole('link', { name: 'Binningen: Ansehen' })).toHaveAttribute(
      'href',
      '/grafik/2026-11-29?gemeinde=binningen'
    )
    expect(screen.getByRole('link', { name: 'Region: Ansehen' })).toHaveAttribute('target', '_blank')
    // the preview: the region's briefing image, not interactive
    expect(
      screen.getByRole('group', { name: 'Abstimmungen vom 29. November 2026 · Region' })
    ).toBeInTheDocument()
    expect(screen.queryAllByRole('img')).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Dornach' }))
    expect(screen.getByRole('button', { name: 'Dornach' })).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.getByRole('group', { name: 'Abstimmungen vom 29. November 2026 · Dornach' })
    ).toBeInTheDocument()
  })

  it('speichert das Briefing-Bild einer Ansicht, 432 Einheiten breit', async () => {
    const aus = ausfuhr()
    zeige(aus)
    await userEvent.click(await screen.findByRole('button', { name: 'Binningen: PNG' }))
    expect(aus.png).toHaveBeenCalledTimes(1)
    const [modell, name] = aus.png.mock.calls[0]!
    expect(name).toBe('abstimmung-2026-11-29-binningen.png')
    expect(modell.titel).toBe('Abstimmungen vom 29. November 2026 · Binningen')
    expect(modell.breite).toBe(432)
    await meldet('status', 'Ein Bild gespeichert.')
  })

  it('speichert alle Briefing-Bilder der Gemeinden, mit Pause dazwischen — ohne Region', async () => {
    const aus = ausfuhr()
    zeige(aus)
    await userEvent.click(await screen.findByRole('button', { name: 'Alle Briefing-Bilder (11 PNG)' }))
    const namen = aus.png.mock.calls.map((c) => c[1])
    expect(namen).toHaveLength(11)
    expect(namen).toContain('abstimmung-2026-11-29-dornach.png')
    expect(namen).toContain('abstimmung-2026-11-29-riehen.png')
    expect(namen).not.toContain('abstimmung-2026-11-29-region.png')
    expect(aus.pause).toHaveBeenCalledTimes(10)
    await meldet('status', '11 Bilder gespeichert.')
  })

  it('macht nach einem gescheiterten Bild weiter und nennt, welche fehlen — als Fehler', async () => {
    const aus = ausfuhr()
    aus.png.mockImplementation(async (_m, name) => {
      if (name.endsWith('-muttenz.png') || name.endsWith('-pratteln.png'))
        throw new Error('Das SVG liess sich nicht als Bild laden.')
      return 3
    })
    zeige(aus)
    await userEvent.click(await screen.findByRole('button', { name: 'Alle Briefing-Bilder (11 PNG)' }))
    expect(aus.png).toHaveBeenCalledTimes(11)
    await meldet(
      'alert',
      '9 von 11 Bildern gespeichert. Nicht gespeichert: Muttenz, Pratteln. Das SVG liess sich nicht als Bild laden.'
    )
    expect(screen.getByRole('status')).toHaveTextContent('')
  })

  it('hört mit dem Speichern auf, wenn der Dialog zugeht', async () => {
    const aus = ausfuhr()
    let weiter: () => void = () => {}
    aus.pause.mockImplementation(() => new Promise<void>((los) => (weiter = los)))
    const { ansicht } = zeige(aus)
    await userEvent.click(await screen.findByRole('button', { name: 'Alle Briefing-Bilder (11 PNG)' }))
    await waitFor(() => expect(aus.pause).toHaveBeenCalledTimes(1))
    expect(aus.png).toHaveBeenCalledTimes(1)
    ansicht.unmount()
    weiter()
    await new Promise((r) => setTimeout(r, 0))
    expect(aus.png).toHaveBeenCalledTimes(1)
  })

  it('sagt es, wenn ein Bild kleiner gerechnet werden musste', async () => {
    const aus = ausfuhr()
    aus.png.mockResolvedValue(2.4)
    zeige(aus)
    await userEvent.click(await screen.findByRole('button', { name: 'Region: PNG' }))
    await meldet('status', /schmaler als 1080 px gerechnet/)
  })

  it('kopiert den Einbettungscode der Ansicht und einer einzelnen Vorlage', async () => {
    const aus = ausfuhr()
    zeige(aus)
    await userEvent.click(await screen.findByRole('button', { name: 'Binningen: Einbettungscode' }))
    const ganz = aus.kopieren.mock.calls[0]![0]
    expect(ganz).toContain(`src="${window.location.origin}/grafik/2026-11-29?gemeinde=binningen"`)
    expect(ganz).toContain('title="Abstimmungen vom 29. November 2026 · Binningen"')
    await meldet('status', 'Einbettungscode kopiert.')
    expect(screen.getByLabelText('Einbettungscode')).toHaveValue(ganz)

    // the accessible name carries the visible text, count included
    const knopf = screen.getByRole('button', { name: 'Binningen: Vorlagen (7)' })
    expect(knopf).toHaveTextContent('Vorlagen (7)')
    await userEvent.click(knopf)
    expect(knopf).toHaveAttribute('aria-expanded', 'true')
    // the short title for a popular initiative
    // (the preview's svg prints it too, now on one line)
    expect(
      screen.getByText('Für eine Einschränkung von Feuerwerk', { ignore: 'script, style, svg *' })
    ).toBeInTheDocument()
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Für eine Einschränkung von Feuerwerk (Binningen): Einbettungscode'
      })
    )
    const einzeln = aus.kopieren.mock.calls[1]![0]
    expect(einzeln).toContain(`/grafik/2026-11-29?gemeinde=binningen&amp;vorlage=bund-6910"`)
    expect(einzeln).toContain('redaktion-grafik-hoehe')
  })

  it('zeigt den Code zum Markieren, wenn die Zwischenablage nicht geht', async () => {
    const aus = ausfuhr()
    aus.kopieren.mockRejectedValue(new Error('verweigert'))
    zeige(aus)
    await userEvent.click(await screen.findByRole('button', { name: 'Region: Einbettungscode' }))
    await meldet('status', 'Kopieren ging nicht – der Code steht unten zum Markieren.')
    expect(screen.getByLabelText('Einbettungscode')).toHaveValue(aus.kopieren.mock.calls[0]![0])
  })

  it('sagt deutsch, wenn das Laden scheitert, und lädt auf Wunsch nochmals', async () => {
    const { laden } = zeige(ausfuhr(), {
      ok: false,
      meldung: 'Die Resultate konnten gerade nicht gelesen werden.',
      voruebergehend: true
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Resultate konnten gerade nicht gelesen werden.'
    )
    laden.mockResolvedValue({ ok: true, antwort: NOV })
    await userEvent.click(screen.getByRole('button', { name: 'Nochmals laden' }))
    await waitFor(() => expect(laden).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('button', { name: 'Region: PNG' })).toBeInTheDocument()
  })

  it('schliesst sich', async () => {
    const { onSchliessen } = zeige(ausfuhr())
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schliessen' }))
    expect(onSchliessen).toHaveBeenCalled()
  })
})

describe('bilderBericht', () => {
  it('zählt, was gespeichert ist, und nennt, was fehlt', () => {
    expect(bilderBericht(1, 1, 0, [])).toEqual({ text: 'Ein Bild gespeichert.', fehler: false })
    expect(bilderBericht(11, 11, 2, []).text).toBe(
      '11 Bilder gespeichert. 2 wurden schmaler als 1080 px gerechnet, weil der Browser es sonst nicht zeichnen kann.'
    )
    expect(
      bilderBericht(1, 0, 0, [{ titel: 'Region', grund: 'Das PNG liess sich nicht erzeugen.' }])
    ).toEqual({
      text: 'Das PNG liess sich nicht erzeugen.',
      fehler: true
    })
    expect(
      bilderBericht(3, 1, 0, [
        { titel: 'Aesch', grund: 'A.' },
        { titel: 'Binningen', grund: 'A.' }
      ])
    ).toEqual({ text: '1 von 3 Bildern gespeichert. Nicht gespeichert: Aesch, Binningen. A.', fehler: true })
  })
})
