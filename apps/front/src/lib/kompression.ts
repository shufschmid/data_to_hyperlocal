// Ob eine Antwort des Proxys gzip-komprimiert hinausgeht. Rein, damit es ohne
// Server pruefbar ist.
//
// Gemessen am 29.11.2026 auf dem Server: weder Directus noch der Route-Handler
// komprimierten — `/api/graphql` antwortete auf `Accept-Encoding: gzip` mit
// denselben Bytes wie ohne, und der Arbeitsplatz lud beim Aufbau rund 17 MB
// JSON unkomprimiert. Text in JSON schrumpft um den Faktor fuenf bis acht.

/** Darunter lohnt es nicht: der Kopf kostet mehr, als der Koerper spart. */
export const KOMPRESSION_AB_BYTES = 1024

/**
 * Nur wenn der Aufrufer gzip ausdruecklich annimmt (`gzip;q=0` ist eine
 * Absage) und der Koerper gross genug ist.
 */
export function sollKomprimieren(acceptEncoding: string | null, bytes: number): boolean {
  if (acceptEncoding === null || bytes < KOMPRESSION_AB_BYTES) return false
  return acceptEncoding.split(',').some((teil) => {
    const [name, ...parameter] = teil.trim().toLowerCase().split(';')
    if (name !== 'gzip' && name !== '*') return false
    const q = parameter.map((p) => p.trim()).find((p) => p.startsWith('q='))
    return q === undefined || Number(q.slice(2)) > 0
  })
}
