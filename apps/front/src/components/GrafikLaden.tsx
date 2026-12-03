'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import {
  ansichtFuer,
  istImRahmen,
  weiterLaden,
  zeitpunktText,
  zuercherTag,
  type Antwort,
  type Geladen
} from '@/lib/grafik'
import { Abstimmungsgrafik, useHoehenMeldung } from './Abstimmungsgrafik'

// What `/grafik/<tag>` renders for EVERY result of loading the day, at the
// same place in the tree — so it stays mounted across `router.refresh()` and
// owns what must survive a failed reload: the last good answer, the
// one-minute reload of a running day, and the height a frame is told. Before,
// a single failed reload (Directus restarting on a deploy, VoteInfo slow
// with an empty memory) replaced the graphic by a sentence, unmounted the
// component that held the timer, and every open page and embed stood still
// until someone reloaded it by hand.

export interface GrafikLadenProps {
  tag: string
  geladen: Geladen
  /** The view's slug, null for the region. */
  gemeinde: string | null
  /** Only this graphic (the embed of one Vorlage). */
  vorlage: string | null
  /** Whether the page sits in a frame; by default asked of the window. */
  imRahmen?: () => boolean
}

export function GrafikLaden({ tag, geladen, gemeinde, vorlage, imRahmen }: GrafikLadenProps) {
  const router = useRouter()
  const [letzte, setLetzte] = useState<Antwort | null>(geladen.ok ? geladen.antwort : null)
  const [rahmen, setRahmen] = useState(false)
  const wurzel = useRef<HTMLDivElement>(null)
  const neu = geladen.ok ? geladen.antwort : null
  const angezeigt = neu ?? letzte

  useEffect(() => {
    if (neu !== null) setLetzte(neu)
  }, [neu])

  useEffect(() => {
    setRahmen(imRahmen ? imRahmen() : istImRahmen(window))
  }, [imRahmen])

  // The whole element counts, status line included.
  useHoehenMeldung(wurzel, rahmen)

  const laeuft = weiterLaden(tag, angezeigt, geladen, zuercherTag(new Date()))
  useEffect(() => {
    if (!laeuft) return
    const takt = window.setInterval(() => router.refresh(), 60_000)
    return () => window.clearInterval(takt)
  }, [laeuft, router])

  let inhalt
  if (angezeigt === null) {
    inhalt = <Meldung text={geladen.ok ? '' : geladen.meldung} />
  } else {
    const ansicht = ansichtFuer(angezeigt, gemeinde)
    if (ansicht === null) inhalt = <Meldung text="Für diese Gemeinde gibt es keine Grafik." />
    else if (vorlage !== null && !ansicht.vorlagen.some((v) => v.id === vorlage))
      inhalt = <Meldung text="Diese Vorlage gehört nicht zu dieser Ansicht." />
    else
      inhalt = (
        <>
          {!geladen.ok && (
            <Typography role="status" variant="body2" color="text.secondary" sx={{ px: 2, pt: 1.5 }}>
              {`Aktualisierung gerade nicht möglich – angezeigt ist der Stand von ${
                zeitpunktText(angezeigt.erstellt) ?? 'vorhin'
              }.`}
            </Typography>
          )}
          <Abstimmungsgrafik
            antwort={angezeigt}
            ansicht={ansicht.schluessel}
            vorlageId={vorlage}
            imRahmen={imRahmen}
            hoeheMelden={false}
          />
        </>
      )
  }

  return <Box ref={wurzel}>{inhalt}</Box>
}

function Meldung({ text }: { text: string }) {
  return (
    <Box sx={{ p: 3 }}>
      <Typography color="text.secondary">{text}</Typography>
    </Box>
  )
}
