'use client'

import { useEffect, useRef, useState, type FocusEvent, type MouseEvent, type RefObject } from 'react'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import {
  FARBEN,
  HOEHEN_NACHRICHT,
  SCHRIFT,
  ansichtFuer,
  briefingModell,
  grafikModell,
  hinweiseFuer,
  istImRahmen,
  type Antwort,
  type Grafikmodell,
  type Kartenfeld,
  type SvgElement
} from '@/lib/grafik'

// The vote graphic of one view (the region or a covered municipality), and
// nothing else: the newsroom's words of 30 November 2026 — people know there
// is a vote and want to see how their canton and their municipality voted;
// no buttons, nothing to download, compact. With `vorlageId` it draws that
// one Vorlage (the embed of a municipality portal), without it the briefing
// image of the whole view — the very picture the workspace exports as PNG
// (`components/GrafikAusfuhr.tsx`). It draws what the layout model in
// `lib/grafik.ts` says, element by element: no rule about which Vorlage a
// municipality sees (that is `ansichten`, from the backend), no geometry of
// its own. On top of the picture only what a PNG cannot carry: a tooltip on
// hover and focus, and the backend's hints as a small grey list. Inside an
// iframe the page reports its height to the embedding page. Reloading a
// running day is not its business: that is `GrafikLaden`.

export interface AbstimmungsgrafikProps {
  antwort: Antwort
  /** `schluessel` of the view: 'region' or a municipality's slug. */
  ansicht: string
  /** Only this graphic (the embed of one Vorlage). */
  vorlageId?: string | null
  /** Whether the page sits in a frame; by default asked of the window. */
  imRahmen?: () => boolean
  /** Report the height in a frame — off where an enclosing element does it (`GrafikLaden`). */
  hoeheMelden?: boolean
}

export function Abstimmungsgrafik({
  antwort,
  ansicht: schluessel,
  vorlageId = null,
  imRahmen,
  hoeheMelden = true
}: AbstimmungsgrafikProps) {
  const [rahmen, setRahmen] = useState(false)
  const wurzel = useRef<HTMLDivElement>(null)
  const ansicht = ansichtFuer(antwort, schluessel)

  useEffect(() => {
    setRahmen(imRahmen ? imRahmen() : istImRahmen(window))
  }, [imRahmen])

  useHoehenMeldung(wurzel, hoeheMelden && rahmen, ansicht === null)

  if (ansicht === null) {
    return (
      <Box ref={wurzel}>
        <Typography color="text.secondary">Für diese Gemeinde gibt es keine Grafik.</Typography>
      </Box>
    )
  }

  const einzeln = vorlageId === null ? null : (ansicht.vorlagen.find((av) => av.id === vorlageId) ?? null)
  const modell =
    vorlageId === null
      ? briefingModell(antwort, ansicht)
      : einzeln === null
        ? null
        : grafikModell(antwort, ansicht, einzeln)
  const hinweise = hinweiseFuer(
    antwort,
    ansicht,
    vorlageId === null ? ansicht.vorlagen.map((av) => av.id) : [vorlageId],
    vorlageId !== null
  )

  return (
    <Box ref={wurzel}>
      {modell === null ? (
        <Typography color="text.secondary" sx={{ p: 2 }}>
          Diese Vorlage gehört nicht zu dieser Ansicht.
        </Typography>
      ) : (
        <GrafikSvg modell={modell} />
      )}
      {hinweise.length > 0 && (
        <Box component="ul" sx={{ m: 0, mt: 0.5, mb: 1.5, pl: 4, pr: 2, color: 'text.secondary' }}>
          {hinweise.map((h) => (
            <Typography key={h} component="li" variant="caption" sx={{ display: 'list-item' }}>
              {h}
            </Typography>
          ))}
        </Box>
      )}
    </Box>
  )
}

/**
 * In a frame: tell the embedding page how tall the CONTENT is, whenever that
 * changes — measured on our own element, never the document: the root
 * element's scrollHeight is at least the frame's own height, so a frame
 * could only ever grow. The element's bottom counts, so whatever stands
 * above it on the page is included. `neu` re-attaches when the element is
 * swapped.
 */
export function useHoehenMeldung(wurzel: RefObject<HTMLElement | null>, aktiv: boolean, neu?: unknown) {
  useEffect(() => {
    const knoten = wurzel.current
    if (!aktiv || knoten === null || typeof ResizeObserver === 'undefined') return
    const melde = () =>
      window.parent.postMessage(
        { typ: HOEHEN_NACHRICHT, hoehe: Math.ceil(knoten.getBoundingClientRect().bottom + window.scrollY) },
        '*'
      )
    const beobachter = new ResizeObserver(melde)
    beobachter.observe(knoten)
    melde()
    return () => beobachter.disconnect()
  }, [wurzel, aktiv, neu])
}

interface Spitze {
  feld: Kartenfeld
  x: number
  y: number
}

/**
 * One model as one `<svg>` at full width: every style an attribute, so the
 * DOM and the PNG agree. `interaktiv`: every map area is focusable and shows
 * its figures on hover and focus — on the briefing image several maps
 * carry the same municipality, so the highlight follows the area, not the
 * municipality.
 */
export function GrafikSvg({ modell, interaktiv = true }: { modell: Grafikmodell; interaktiv?: boolean }) {
  const huelle = useRef<HTMLDivElement>(null)
  const [spitze, setSpitze] = useState<Spitze | null>(null)
  const [aktiv, setAktiv] = useState<number | null>(null)

  const zeige = (index: number, feld: Kartenfeld, clientX: number, clientY: number) => {
    const rahmen = huelle.current?.getBoundingClientRect()
    if (!rahmen) return
    setSpitze({ feld, x: clientX - rahmen.left, y: clientY - rahmen.top })
    setAktiv(index)
  }
  const verberge = () => {
    setSpitze(null)
    setAktiv(null)
  }
  const kandidat = aktiv === null ? undefined : modell.elemente[aktiv]
  const aktivesFeld = kandidat?.art === 'flaeche' ? kandidat : undefined

  return (
    <Box ref={huelle} sx={{ position: 'relative' }}>
      <svg
        viewBox={`0 0 ${modell.breite} ${modell.hoehe}`}
        width="100%"
        role="group"
        aria-label={modell.titel}
        fontFamily={SCHRIFT}
        style={{ display: 'block', height: 'auto' }}
      >
        <rect x={0} y={0} width={modell.breite} height={modell.hoehe} fill="#ffffff" />
        {modell.elemente.map((e, i) => (
          <Element key={i} e={e} interaktiv={interaktiv} index={i} zeige={zeige} verberge={verberge} />
        ))}
        {aktivesFeld && (
          <path
            d={aktivesFeld.d}
            transform={aktivesFeld.transform}
            fill="none"
            stroke={FARBEN.text}
            strokeWidth={aktivesFeld.konturStaerke * 3}
            strokeLinejoin="round"
            style={{ pointerEvents: 'none' }}
          />
        )}
      </svg>
      {interaktiv && spitze && (
        <Box
          role="tooltip"
          sx={{
            position: 'absolute',
            left: `clamp(80px, ${spitze.x}px, calc(100% - 80px))`,
            top: spitze.y,
            transform: 'translate(-50%, calc(-100% - 14px))',
            bgcolor: '#ffffff',
            color: FARBEN.text,
            boxShadow: '0 2px 10px rgba(0,0,0,0.18)',
            borderRadius: 1,
            px: 1.25,
            py: 0.75,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            fontSize: 13,
            zIndex: 2
          }}
        >
          <Box sx={{ fontWeight: 700, fontSize: 15 }}>{spitze.feld.name}</Box>
          {spitze.feld.zeilen.map((z) => (
            <Box key={z}>{z}</Box>
          ))}
        </Box>
      )}
    </Box>
  )
}

function Element({
  e,
  interaktiv,
  index,
  zeige,
  verberge
}: {
  e: SvgElement
  interaktiv: boolean
  index: number
  zeige: (index: number, feld: Kartenfeld, x: number, y: number) => void
  verberge: () => void
}) {
  if (e.art === 'rect') {
    return (
      <rect
        x={e.x}
        y={e.y}
        width={e.breite}
        height={e.hoehe}
        fill={e.fuellung}
        fillOpacity={e.deckkraft}
        stroke={e.kontur}
        strokeWidth={e.kontur === undefined ? undefined : 0.75}
      />
    )
  }
  if (e.art === 'linie') {
    return (
      <line
        x1={e.x1}
        y1={e.y1}
        x2={e.x2}
        y2={e.y2}
        stroke={e.farbe}
        strokeWidth={e.staerke}
        strokeDasharray={e.strich}
        // The leader line crosses the map: it must not take the hover from the areas beneath.
        pointerEvents="none"
      />
    )
  }
  if (e.art === 'flaeche') {
    const feld = e.gemeinde
    const fokussierbar = interaktiv && feld !== undefined
    return (
      <path
        d={e.d}
        transform={e.transform}
        fill={e.fuellung}
        stroke={e.kontur}
        strokeWidth={e.konturStaerke}
        strokeLinejoin="round"
        strokeDasharray={e.strich}
        {...(fokussierbar
          ? {
              tabIndex: 0,
              role: 'img',
              'aria-label': feld.beschriftung,
              style: { outline: 'none', cursor: 'default' },
              onMouseMove: (ev: MouseEvent) => zeige(index, feld, ev.clientX, ev.clientY),
              onMouseLeave: verberge,
              onFocus: (ev: FocusEvent<SVGPathElement>) => {
                const r = ev.currentTarget.getBoundingClientRect()
                zeige(index, feld, r.left + r.width / 2, r.top + r.height / 2)
              },
              onBlur: verberge
            }
          : {})}
      />
    )
  }
  return (
    <text
      x={e.x}
      y={e.y}
      fontSize={e.groesse}
      fontWeight={e.gewicht}
      fill={e.farbe}
      textAnchor={e.anker}
      xmlSpace="preserve"
      {...(e.halo === undefined
        ? {}
        : { stroke: e.halo, strokeWidth: 3, strokeLinejoin: 'round' as const, paintOrder: 'stroke' })}
      style={{ pointerEvents: 'none' }}
    >
      {e.teile.map((t, j) =>
        t.farbe === undefined && t.gewicht === undefined ? (
          t.text
        ) : (
          <tspan key={j} fill={t.farbe} fontWeight={t.gewicht}>
            {t.text}
          </tspan>
        )
      )}
    </text>
  )
}
