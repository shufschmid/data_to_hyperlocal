/**
 * @jest-environment node
 */
import { GET } from './route'
import { leseGrafikAntwort } from '@/lib/grafik'
import { publicToDirectus } from '@/lib/public.server'

// Die dünne Tür des Arbeitsplatzes zur Abstimmungsgrafik: ein gültiger Tag
// geht als GET an genau den öffentlichen Pfad des Backends, alles andere wird
// nie zu einer Anfrage — und seine Absage liest der Dialog als endgültig.

jest.mock('@/lib/public.server', () => ({
  ...jest.requireActual('@/lib/public.server'),
  publicToDirectus: jest.fn().mockResolvedValue('weitergereicht')
}))

const anfrage = new Request('http://localhost/api/grafik/2026-11-29')
const mitTag = (tag: string) => ({ params: Promise.resolve({ tag }) })

afterEach(() => jest.clearAllMocks())

describe('GET /api/grafik/[tag]', () => {
  it('reicht einen gültigen Tag als GET an den öffentlichen Pfad weiter', async () => {
    expect(await GET(anfrage, mitTag('2026-11-29'))).toBe('weitergereicht')
    expect(publicToDirectus).toHaveBeenCalledWith('/grafik/v1/abstimmung/2026-11-29', { method: 'GET' })
  })

  it('macht aus allem anderen keine Anfrage', async () => {
    for (const tag of ['2026-02-30', '../redaktion/freigabe', '2026-11-29?x=1', '29.11.2026']) {
      const antwort = (await GET(anfrage, mitTag(tag))) as Response
      expect(antwort.status).toBe(400)
      // what the export dialog makes of it: the route's own sentence, and no «Nochmals laden»
      expect(leseGrafikAntwort(antwort.status, await antwort.json())).toEqual({
        ok: false,
        meldung: 'Der Tag muss ein Datum der Form JJJJ-MM-TT sein.',
        voruebergehend: false
      })
    }
    expect(publicToDirectus).not.toHaveBeenCalled()
  })
})
