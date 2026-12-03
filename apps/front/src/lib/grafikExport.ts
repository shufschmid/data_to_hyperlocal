import { pngSkala, svgMarkup, type Grafikmodell } from './grafik'

// SVG → PNG in the browser, without a dependency: the markup becomes a Blob
// URL, the Blob an Image, the Image a canvas 1080 px wide (`PNG_BREITE`; less where the
// canvas would outgrow what browsers draw — `pngSkala`), the canvas a PNG
// download. Everything the picture needs is inside the SVG — white background,
// font family, every colour as an attribute — because an SVG drawn as an image
// loads nothing from the page. Not testable in jsdom (no canvas); the markup it
// starts from is, in grafik.test.ts.

function ladeBild(url: string): Promise<HTMLImageElement> {
  return new Promise((aufloesen, ablehnen) => {
    const bild = new Image()
    bild.onload = () => aufloesen(bild)
    bild.onerror = () => ablehnen(new Error('Das SVG liess sich nicht als Bild laden.'))
    bild.src = url
  })
}

export async function svgZuPng(markup: string, breite: number, hoehe: number, skala: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const bild = await ladeBild(url)
    const leinwand = document.createElement('canvas')
    leinwand.width = Math.round(breite * skala)
    leinwand.height = Math.round(hoehe * skala)
    const kontext = leinwand.getContext('2d')
    if (kontext === null) throw new Error('Der Browser stellt keine Zeichenfläche bereit.')
    kontext.fillStyle = '#ffffff'
    kontext.fillRect(0, 0, leinwand.width, leinwand.height)
    kontext.drawImage(bild, 0, 0, leinwand.width, leinwand.height)
    return await new Promise<Blob>((aufloesen, ablehnen) =>
      leinwand.toBlob(
        (blob) =>
          blob === null ? ablehnen(new Error('Das PNG liess sich nicht erzeugen.')) : aufloesen(blob),
        'image/png'
      )
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function ladeHerunter(blob: Blob, dateiname: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = dateiname
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Some browsers start the download after the click returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Renders and downloads one model; answers the scale it used (`PNG_BREITE` / width unless the picture was too large). */
export async function speicherePng(modell: Grafikmodell, dateiname: string): Promise<number> {
  const skala = pngSkala(modell.breite, modell.hoehe)
  const blob = await svgZuPng(svgMarkup(modell), modell.breite, modell.hoehe, skala)
  ladeHerunter(blob, dateiname)
  return skala
}

/** Browsers throttle a burst of downloads; a short pause between files keeps all of them. */
export function pause(ms: number): Promise<void> {
  return new Promise((aufloesen) => window.setTimeout(aufloesen, ms))
}
