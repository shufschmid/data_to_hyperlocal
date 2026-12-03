'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Link from '@mui/material/Link'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import {
  BREITE,
  briefingModell,
  briefingTitel,
  dateiname,
  einbettungsCode,
  grafikPfad,
  kurzTitel,
  leseGrafikAntwort,
  PNG_BREITE,
  tagLang,
  type Ansicht,
  type Antwort,
  type Geladen,
  type GrafikVorlage,
  type Grafikmodell
} from '@/lib/grafik'
import { pause, speicherePng } from '@/lib/grafikExport'
import { GrafikSvg } from './Abstimmungsgrafik'

// The export of a vote Sunday's graphics, in the workspace — since 30
// November 2026 the public page `/grafik/<tag>` shows the graphic and nothing
// else. One row per view (the region, every covered municipality): its
// briefing image as PNG (1080 px wide, `PNG_BREITE`), the embed code
// of the whole view, a link to the public page, and folded under it the embed
// code of each single Vorlage for a municipality portal. Plus one button for
// every municipality's briefing image at once, and a preview of the row
// chosen — the very picture the PNG becomes. The answer is read in the browser
// through the thin proxy `app/api/grafik/[tag]`, the same public door the page
// reads on the server.

export interface Ausfuhr {
  /** Renders and downloads one PNG; answers the scale used. */
  png: (modell: Grafikmodell, name: string) => Promise<number>
  kopieren: (text: string) => Promise<void>
  pause: (ms: number) => Promise<void>
}

const STANDARD_AUSFUHR: Ausfuhr = {
  png: speicherePng,
  kopieren: (text) => navigator.clipboard.writeText(text),
  pause
}

/** The answer for a day, through the workspace's own proxy; never throws. */
export async function ladeGrafik(tag: string): Promise<Geladen> {
  try {
    const antwort = await fetch(`/api/grafik/${encodeURIComponent(tag)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    })
    const koerper: unknown = await antwort.json().catch(() => null)
    return leseGrafikAntwort(antwort.status, koerper)
  } catch {
    return { ok: false, meldung: 'Die Resultate konnten gerade nicht gelesen werden.', voruebergehend: true }
  }
}

/** A line under the buttons: what an action did, or — `fehler` — what went wrong. */
export interface Status {
  text: string
  fehler: boolean
}

/**
 * What saving a set of briefing images did, in one German line. A failure
 * does not stop the rest, and the line names every view whose file is
 * missing, so the editor knows which to fetch again.
 */
export function bilderBericht(
  anzahl: number,
  gespeichert: number,
  kleiner: number,
  fehlend: readonly { titel: string; grund: string }[]
): Status {
  if (fehlend.length > 0) {
    const gruende = [...new Set(fehlend.map((f) => f.grund))].join(' ')
    if (anzahl === 1) return { text: gruende, fehler: true }
    return {
      text: `${gespeichert} von ${anzahl} Bildern gespeichert. Nicht gespeichert: ${fehlend.map((f) => f.titel).join(', ')}. ${gruende}`,
      fehler: true
    }
  }
  const satz = anzahl === 1 ? 'Ein Bild gespeichert.' : `${anzahl} Bilder gespeichert.`
  return {
    text:
      kleiner === 0
        ? satz
        : `${satz} ${kleiner === 1 ? 'Eines wurde' : `${kleiner} wurden`} schmaler als 1080 px gerechnet, weil der Browser es sonst nicht zeichnen kann.`,
    fehler: false
  }
}

export interface GrafikAusfuhrProps {
  /** The vote Sunday, `JJJJ-MM-TT`. */
  tag: string
  offen: boolean
  onSchliessen: () => void
  ausfuhr?: Ausfuhr
  laden?: (tag: string) => Promise<Geladen>
}

export function GrafikAusfuhr({ tag, offen, onSchliessen, ausfuhr, laden = ladeGrafik }: GrafikAusfuhrProps) {
  const [geladen, setGeladen] = useState<Geladen | null>(null)
  const [versuch, setVersuch] = useState(0)

  useEffect(() => {
    if (!offen) return
    let aktuell = true
    setGeladen(null)
    void laden(tag).then((g) => {
      if (aktuell) setGeladen(g)
    })
    return () => {
      aktuell = false
    }
  }, [offen, tag, laden, versuch])

  return (
    <Dialog
      open={offen}
      onClose={onSchliessen}
      maxWidth="md"
      fullWidth
      aria-labelledby="grafik-ausfuhr-titel"
    >
      <DialogTitle id="grafik-ausfuhr-titel">Grafiken vom {tagLang(tag)}</DialogTitle>
      <DialogContent dividers>
        {geladen === null ? (
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <CircularProgress size={18} />
            <Typography variant="body2">Die Resultate werden geladen …</Typography>
          </Stack>
        ) : !geladen.ok ? (
          <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
            <Typography role="alert" variant="body2">
              {geladen.meldung}
            </Typography>
            {geladen.voruebergehend && (
              <Button size="small" onClick={() => setVersuch((v) => v + 1)}>
                Nochmals laden
              </Button>
            )}
          </Stack>
        ) : (
          <Ausfuhrliste antwort={geladen.antwort} aus={ausfuhr ?? STANDARD_AUSFUHR} />
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onSchliessen}>Schliessen</Button>
      </DialogActions>
    </Dialog>
  )
}

function Ausfuhrliste({ antwort, aus }: { antwort: Antwort; aus: Ausfuhr }) {
  const [gewaehlt, setGewaehlt] = useState(antwort.ansichten[0]?.schluessel ?? 'region')
  const [aufgeklappt, setAufgeklappt] = useState<string | null>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [arbeitet, setArbeitet] = useState(false)
  const vorschau = antwort.ansichten.find((a) => a.schluessel === gewaehlt) ?? antwort.ansichten[0]
  const gemeinden = antwort.ansichten.filter((a) => a.schluessel !== 'region')

  // Closing the dialog unmounts this list; a run of downloads stops with it
  // instead of saving the rest behind the editor's back.
  const aktiv = useRef(true)
  useEffect(() => {
    aktiv.current = true
    return () => {
      aktiv.current = false
    }
  }, [])

  const ausfuehren = async (aufgabe: () => Promise<Status>) => {
    setArbeitet(true)
    setStatus(null)
    try {
      const ergebnis = await aufgabe()
      if (aktiv.current) setStatus(ergebnis)
    } catch (fehler) {
      if (aktiv.current)
        setStatus({
          text: fehler instanceof Error ? fehler.message : 'Das Bild liess sich nicht speichern.',
          fehler: true
        })
    } finally {
      if (aktiv.current) setArbeitet(false)
    }
  }

  const bilder = useCallback(
    async (ansichten: Ansicht[]): Promise<Status> => {
      let kleiner = 0
      let gespeichert = 0
      const fehlend: { titel: string; grund: string }[] = []
      for (const [i, a] of ansichten.entries()) {
        if (i > 0) await aus.pause(300)
        if (!aktiv.current) break
        try {
          if (
            (await aus.png(briefingModell(antwort, a), dateiname(antwort.tag, a.schluessel))) <
            PNG_BREITE / BREITE
          )
            kleiner++
          gespeichert++
        } catch (fehler) {
          fehlend.push({
            titel: a.titel,
            grund: fehler instanceof Error ? fehler.message : 'Das Bild liess sich nicht speichern.'
          })
        }
      }
      return bilderBericht(ansichten.length, gespeichert, kleiner, fehlend)
    },
    [antwort, aus]
  )

  const kopiere = (ansicht: Ansicht, vorlage: GrafikVorlage | null) =>
    ausfuehren(async () => {
      const text = einbettungsCode({
        origin: window.location.origin,
        tag: antwort.tag,
        gemeinde: ansicht.schluessel,
        vorlageId: vorlage?.id ?? null,
        titel:
          vorlage === null
            ? briefingTitel(antwort, ansicht)
            : `Abstimmungsgrafik: ${vorlage.titel} · ${ansicht.titel}`
      })
      setCode(text)
      try {
        await aus.kopieren(text)
        return { text: 'Einbettungscode kopiert.', fehler: false }
      } catch {
        return { text: 'Kopieren ging nicht – der Code steht unten zum Markieren.', fehler: false }
      }
    })

  return (
    <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} sx={{ alignItems: 'flex-start' }}>
      <Stack spacing={1.5} sx={{ flex: 1, minWidth: 0, width: '100%' }}>
        <Stack component="ul" spacing={0.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {antwort.ansichten.map((a) => {
            const offen = aufgeklappt === a.schluessel
            return (
              <Box
                component="li"
                key={a.schluessel}
                sx={{
                  borderRadius: 1,
                  px: 1,
                  py: 0.5,
                  bgcolor: a.schluessel === vorschau?.schluessel ? 'action.selected' : undefined
                }}
              >
                <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 1 }}>
                  <Button
                    size="small"
                    aria-pressed={a.schluessel === vorschau?.schluessel}
                    onClick={() => setGewaehlt(a.schluessel)}
                    sx={{ minWidth: 0, mr: 'auto', fontWeight: 700, textTransform: 'none' }}
                  >
                    {a.titel}
                  </Button>
                  <Button
                    size="small"
                    disabled={arbeitet}
                    aria-label={`${a.titel}: PNG`}
                    onClick={() => void ausfuehren(() => bilder([a]))}
                  >
                    PNG
                  </Button>
                  <Button
                    size="small"
                    disabled={arbeitet}
                    aria-label={`${a.titel}: Einbettungscode`}
                    onClick={() => void kopiere(a, null)}
                  >
                    Einbettungscode
                  </Button>
                  <Link
                    href={grafikPfad(antwort.tag, a.schluessel)}
                    target="_blank"
                    rel="noopener"
                    variant="body2"
                    aria-label={`${a.titel}: Ansehen`}
                  >
                    Ansehen
                  </Link>
                  <Button
                    size="small"
                    aria-expanded={offen}
                    aria-label={`${a.titel}: Vorlagen (${a.vorlagen.length})`}
                    onClick={() => setAufgeklappt(offen ? null : a.schluessel)}
                  >
                    {`Vorlagen (${a.vorlagen.length})`}
                  </Button>
                </Stack>
                {offen && (
                  <Stack component="ul" spacing={0.25} sx={{ m: 0, mt: 0.5, pl: 2, listStyle: 'none' }}>
                    {a.vorlagen.map((av) => {
                      const v = antwort.vorlagen.find((x) => x.id === av.id)
                      if (v === undefined) return null
                      const kurz = kurzTitel(v.titel)
                      return (
                        <Stack
                          component="li"
                          key={av.id}
                          direction="row"
                          spacing={1}
                          sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                        >
                          <Typography variant="body2" sx={{ minWidth: 0 }}>
                            {kurz}
                          </Typography>
                          <Button
                            size="small"
                            disabled={arbeitet}
                            aria-label={`${kurz} (${a.titel}): Einbettungscode`}
                            onClick={() => void kopiere(a, v)}
                            sx={{ flexShrink: 0 }}
                          >
                            Einbettungscode
                          </Button>
                        </Stack>
                      )
                    })}
                  </Stack>
                )}
              </Box>
            )
          })}
        </Stack>

        {gemeinden.length > 0 && (
          <Box>
            <Button
              variant="contained"
              disabled={arbeitet}
              onClick={() => void ausfuehren(() => bilder(gemeinden))}
            >
              {`Alle Briefing-Bilder (${gemeinden.length} PNG)`}
            </Button>
          </Box>
        )}

        {/* Both live regions stay mounted, so a screen reader hears each new line; a failure is an alert. */}
        <Typography role="status" variant="body2">
          {status !== null && !status.fehler ? status.text : ''}
        </Typography>
        <Typography role="alert" variant="body2" color="error">
          {status !== null && status.fehler ? status.text : ''}
        </Typography>
        {code !== null && (
          <TextField
            label="Einbettungscode"
            value={code}
            multiline
            minRows={3}
            fullWidth
            slotProps={{ htmlInput: { readOnly: true, style: { fontFamily: 'monospace', fontSize: 12 } } }}
          />
        )}
      </Stack>

      {vorschau !== undefined && (
        <Box sx={{ width: '100%', maxWidth: BREITE, flexShrink: 0 }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
            Vorschau: {vorschau.titel}
          </Typography>
          <Box sx={{ border: 1, borderColor: 'divider', bgcolor: '#ffffff' }}>
            <GrafikSvg modell={briefingModell(antwort, vorschau)} interaktiv={false} />
          </Box>
        </Box>
      )}
    </Stack>
  )
}
