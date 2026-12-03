import type { Metadata } from 'next'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { GrafikLaden } from '@/components/GrafikLaden'
import { istTag } from '@/lib/grafik'
import { holeAbstimmungsgrafik } from '@/lib/public.server'

// The vote graphic of a Sunday: `/grafik/2026-11-29` (the region),
// `?gemeinde=binningen` (a municipality) — all Vorlagen of the view in one
// image, the briefing picture — and `&vorlage=bund-6900` for one Vorlage alone
// (what an iframe on a municipality portal shows). Nothing but the graphic:
// no buttons, no download (the export lives in the workspace). At most 576 px
// wide and centred, so a wide portal column does not blow it up. Public on purpose — the backend
// serves only the Federal Chancellery's open data and a static map — and
// rendered on the server, so the picture is there without a round trip.
// Never prerendered: `directusUrl()` exists only at run time.
//
// Every result of loading the day goes to `GrafikLaden`, a failure too: it
// stays mounted across the minute's `router.refresh()`, keeps the last good
// answer on screen and goes on reloading. An early return here would unmount
// it — and with it the reloading — after one failed refresh.

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Abstimmungsgrafik',
  robots: { index: false, follow: false }
}

function einzeln(wert: string | string[] | undefined): string | null {
  const w = Array.isArray(wert) ? wert[0] : wert
  return w === undefined || w === '' ? null : w
}

export default async function GrafikSeite({
  params,
  searchParams
}: {
  params: Promise<{ tag: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { tag } = await params
  const abfrage = await searchParams
  const gemeinde = einzeln(abfrage.gemeinde)
  const vorlage = einzeln(abfrage.vorlage)

  // No refresh runs for an address that is no day at all.
  if (!istTag(tag)) {
    return (
      <Box sx={{ p: 3 }}>
        <Typography color="text.secondary">
          Der Tag muss ein Datum der Form JJJJ-MM-TT sein, etwa 2026-11-29.
        </Typography>
      </Box>
    )
  }

  const geladen = await holeAbstimmungsgrafik(tag)
  return (
    <Box sx={{ maxWidth: 576, mx: 'auto' }}>
      <GrafikLaden tag={tag} geladen={geladen} gemeinde={gemeinde} vorlage={vorlage} />
    </Box>
  )
}
