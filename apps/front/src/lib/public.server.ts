import 'server-only'
import { NextResponse } from 'next/server'
import { directusUrl } from './directus.server'
import { istTag, leseGrafikAntwort, type Geladen } from './grafik'

// The paths into Directus that carry no session — kept few, kept narrow.
//
// `proxyToDirectus` refuses without cookies, and rightly so — but the person
// counter-checking an article has no account. So there is a second, deliberately
// unauthenticated route, kept apart from the first and kept narrow.
//
// The narrowness is the entire safety argument. An unauthenticated proxy that
// forwarded an arbitrary path would be an open door to every collection
// Directus exposes to the public role, reachable from our own origin. Only the
// prefixes below can be reached, and they are the two approval routes, which
// authenticate by token themselves.

// `/redaktion/editor-zugang` belongs here for the same reason: the person
// coming out of the We.Publish editor is not signed in yet — that is the whole
// point of the door — and the endpoint authenticates the editor's own token
// itself (audience, signature via `userinfo`, an existing active Directus user).
//
// `/grafik/v1/abstimmung` is the third: the vote graphic, read by the server
// component of `/grafik/<tag>` (`holeAbstimmungsgrafik` below) and by the
// workspace's export dialog through `app/api/grafik/[tag]`. The endpoint
// is public by design — open data of the Federal Chancellery and a static
// map, no collection read, no write — and the date is validated before a
// request goes out.
const ERLAUBTE_PFADE = ['/redaktion/freigabe', '/redaktion/editor-zugang', '/grafik/v1/abstimmung']

function istErlaubt(pfad: string): boolean {
  // `startsWith` alone would let "/redaktion/freigabe-etwas-anderes" through,
  // so the boundary has to be explicit.
  return ERLAUBTE_PFADE.some((erlaubt) => pfad === erlaubt || pfad.startsWith(`${erlaubt}/`))
}

export interface PublicRequest {
  method: 'GET' | 'POST'
  /** A string, not a stream — same reason as in proxy.server.ts. */
  body?: string
}

export async function publicToDirectus(path: string, request: PublicRequest): Promise<NextResponse> {
  const [pfad] = path.split('?')

  if (pfad === undefined || !istErlaubt(pfad)) {
    // A bug on our side, not the caller's — but it must never become a request.
    return problemOeffentlich(404, 'Nicht gefunden.')
  }

  const upstream = await fetch(`${directusUrl()}${path}`, {
    method: request.method,
    headers: { 'Content-Type': 'application/json' },
    ...(request.body === undefined ? {} : { body: request.body }),
    cache: 'no-store'
  })

  return new NextResponse(await upstream.text(), {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
      'Cache-Control': 'no-store',
      // The token is in this URL. Keep it out of anything downstream.
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  })
}

/**
 * The vote graphic's answer for a day, for the server component of
 * `/grafik/<tag>`. Never throws: a missing `DIRECTUS_URL`, a dead socket or a
 * refusal becomes the German sentence the page shows (`leseGrafikAntwort`).
 */
export async function holeAbstimmungsgrafik(tag: string): Promise<Geladen> {
  const pfad = `/grafik/v1/abstimmung/${tag}`
  if (!istTag(tag) || !istErlaubt(pfad))
    return { ok: false, meldung: 'Diesen Tag gibt es nicht.', voruebergehend: false }
  try {
    const antwort = await fetch(`${directusUrl()}${pfad}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    })
    const koerper: unknown = await antwort.json().catch(() => null)
    return leseGrafikAntwort(antwort.status, koerper)
  } catch {
    return { ok: false, meldung: 'Die Resultate konnten gerade nicht gelesen werden.', voruebergehend: true }
  }
}

export function problemOeffentlich(status: number, message: string): NextResponse {
  return NextResponse.json(
    { errors: [{ message }] },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow'
      }
    }
  )
}
