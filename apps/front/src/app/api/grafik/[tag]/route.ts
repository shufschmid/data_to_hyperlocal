import { istTag } from '@/lib/grafik'
import { problemOeffentlich, publicToDirectus } from '@/lib/public.server'

// The answer of the vote graphic for a day, for the export dialog in the
// workspace (`components/GrafikAusfuhr.tsx`), which draws the briefing images
// in the browser. A proxy and nothing else: the same public door the page
// `/grafik/<tag>` reads on the server (`publicToDirectus` allows exactly
// `/grafik/v1/abstimmung`), GET only, the day validated before a request goes
// out — open data of the Federal Chancellery, no session needed.
export async function GET(_request: Request, { params }: { params: Promise<{ tag: string }> }) {
  const { tag } = await params
  if (!istTag(tag)) return problemOeffentlich(400, 'Der Tag muss ein Datum der Form JJJJ-MM-TT sein.')
  return publicToDirectus(`/grafik/v1/abstimmung/${tag}`, { method: 'GET' })
}
