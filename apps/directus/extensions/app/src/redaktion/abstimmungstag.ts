import { datumDeutsch } from './amtsblatt'
import { vorgabenZeilen } from './lernen'
import {
  bundZwischenstandWarnung,
  KOMMUNAL_FEHLT_IM_TEXT,
  KOMMUNAL_NICHT_GEDEUTET,
  KOMMUNAL_NICHT_GELESEN,
  zahlWarnung
} from './warnungen'
import { ergaenzungsZeilen } from './ergaenzung'
import type { AbstimmungsFakten, Zahlenblock } from './abstimmung'
import type { KommunaleVorlage } from '../shared/abstimmung/kommunal'

// ONE article per municipality and vote Sunday — the newsroom's decision of
// 27 September 2026, replacing one per Vorlage.
//
// Four things the newsroom said, and where each one lives:
//
// 1. **One summary per Sunday and municipality.** The day's Vorlagen are
//    handed over together (`tagesFakten`), each with the municipality's own
//    result and turnout.
// 2. **Where the municipality voted differently from the canton or the Bund,
//    that is the story.** Whether it did is CODE (`weichtAb`), never the
//    model's reading of two numbers, and it is handed over as a fact.
// 3. **How the canton or the Bund voted does not belong in the article** —
//    the newsletter covers it elsewhere. So their FIGURES are never handed
//    over at all; only their outcome, and only as the yardstick of a
//    deviation. The digit check (`zahlWarnungenTag`) allows the
//    municipality's own figures and nothing else, which is what catches a
//    canton figure the model brought from memory.
// 4. **The editor names the most interesting Vorlagen in the revision.** That
//    is the ordinary chat revision on this article; a standing preference goes
//    into „Gelerntes" like every other rule.
// 5. **A municipality's OWN Vorlage belongs in the same summary** (29 November
//    2026, the day Allschwil and Binningen each voted on a matter of their
//    own and the canton's publication carried neither). It comes from
//    VoteInfo's open data (`shared/abstimmung/kommunal.ts`), is handed over as
//    the MUNICIPALITY's result — never the canton's, and with nothing to
//    compare it against — and stands up front. The newsroom's words for the
//    article that day: how the municipality voted on the national Vorlagen
//    (where it differed from canton or country is the interesting part), the
//    turnout, the cantonal Vorlagen, and how a communal vote turned out. That
//    is also the order of the text.

/** One communal Vorlage as an article may name it — the municipality's own figures, rounded like the canton's rows. */
export interface KommunalFakten {
  titel: string
  antwort: 'angenommen' | 'abgelehnt'
  ja: number
  nein: number
  prozentJa: number
  beteiligung: number | null
  stimmberechtigte: number | null
}

/**
 * What reading the day's communal file came to. Four states, told apart
 * because only one of them is silence: `aus` (no address on the source row —
 * the run names it), `keine` (no file: no communal ballot that day), `gelesen`,
 * and `fehler` (unknown whether there was one — every draft says so).
 */
export type KommunalLesung =
  | { status: 'aus' }
  | { status: 'keine' }
  | { status: 'gelesen'; vorlagen: readonly KommunaleVorlage[] }
  | { status: 'fehler'; grund: string }

/** What the communal level means for ONE municipality's summary. */
export interface KommunalUrteil {
  fakten: KommunalFakten[]
  /** Faces for the draft (`redaktion/warnungen.ts`): what could not be read or was not interpreted. */
  warnungen: string[]
  /** A Vorlage of this municipality is still being counted — nothing is written about its day. */
  zaehltNoch: boolean
}

export const OHNE_KOMMUNAL: KommunalUrteil = {
  fakten: [],
  warnungen: [],
  zaehltNoch: false
}

function aufEineStelle(wert: number): number {
  return Math.round(wert * 10) / 10
}

/**
 * The communal Vorlagen of one municipality, decided by code.
 *
 * Finished and a plain yes/no → a fact. Still counting → the municipality
 * waits, like one that is still counting a cantonal Vorlage. A shape this
 * reader does not interpret (counter-proposal, tie-break, election), or a
 * finished Vorlage without figures → the summary is written and SAYS that a
 * communal matter is missing from it. Never a silent gap.
 */
export function kommunalFuer(
  lesung: KommunalLesung,
  bfs: string
): KommunalUrteil {
  if (lesung.status === 'fehler')
    return {
      fakten: [],
      warnungen: [KOMMUNAL_NICHT_GELESEN],
      zaehltNoch: false
    }
  if (lesung.status !== 'gelesen') return OHNE_KOMMUNAL

  const fakten: KommunalFakten[] = []
  let ungedeutet = false
  let zaehltNoch = false
  for (const vorlage of lesung.vorlagen) {
    if (vorlage.bfs !== bfs) continue
    if (!vorlage.lesbar) {
      ungedeutet = true
      continue
    }
    if (!vorlage.beendet) {
      zaehltNoch = true
      continue
    }
    if (
      vorlage.angenommen === null ||
      vorlage.ja === null ||
      vorlage.nein === null ||
      vorlage.prozentJa === null
    ) {
      ungedeutet = true
      continue
    }
    fakten.push({
      titel: vorlage.titel,
      antwort: vorlage.angenommen ? 'angenommen' : 'abgelehnt',
      ja: vorlage.ja,
      nein: vorlage.nein,
      prozentJa: aufEineStelle(vorlage.prozentJa),
      beteiligung:
        vorlage.beteiligung === null
          ? null
          : aufEineStelle(vorlage.beteiligung),
      stimmberechtigte: vorlage.stimmberechtigte
    })
  }
  return {
    fakten,
    warnungen: ungedeutet ? [KOMMUNAL_NICHT_GEDEUTET] : [],
    zaehltNoch
  }
}

/**
 * The communal part as it was stored with the article — what a revision is
 * written from, so the first instruction in the chat does not drop the
 * village's own decision. Anything that is not the stored shape is left out.
 */
export function kommunalAus(datengrundlage: unknown): {
  fakten: KommunalFakten[]
  warnungen: string[]
} {
  const leer = { fakten: [], warnungen: [] }
  if (typeof datengrundlage !== 'object' || datengrundlage === null) return leer
  const roh = datengrundlage as {
    kommunal?: unknown
    kommunal_warnungen?: unknown
  }
  const fakten: KommunalFakten[] = []
  for (const eintrag of Array.isArray(roh.kommunal) ? roh.kommunal : []) {
    if (typeof eintrag !== 'object' || eintrag === null) continue
    const k = eintrag as Record<string, unknown>
    const zahl = (wert: unknown): number | null =>
      typeof wert === 'number' && Number.isFinite(wert) ? wert : null
    const ja = zahl(k['ja'])
    const nein = zahl(k['nein'])
    const prozentJa = zahl(k['prozentJa'])
    if (
      typeof k['titel'] !== 'string' ||
      (k['antwort'] !== 'angenommen' && k['antwort'] !== 'abgelehnt') ||
      ja === null ||
      nein === null ||
      prozentJa === null
    )
      continue
    fakten.push({
      titel: k['titel'],
      antwort: k['antwort'],
      ja,
      nein,
      prozentJa,
      beteiligung: zahl(k['beteiligung']),
      stimmberechtigte: zahl(k['stimmberechtigte'])
    })
  }
  return {
    fakten,
    warnungen: (Array.isArray(roh.kommunal_warnungen)
      ? roh.kommunal_warnungen
      : []
    ).filter((w): w is string => typeof w === 'string')
  }
}

export interface TagesTeil {
  artText: string
  titel: string
  gemeinde: Zahlenblock | null
  /** `angenommen`/`abgelehnt` of the canton — the yardstick, never a figure. */
  kantonAntwort: string | null
  /** Null when either side is unknown; code, not the model. */
  andersAlsKanton: boolean | null
}

export interface TagesVorlage {
  voteId: string
  titel: string
  ebeneText: string | null
  teile: TagesTeil[]
  /** The national outcome of a federal Vorlage — final, or the interim tendency. */
  bundAntwort: 'angenommen' | 'abgelehnt' | null
  /** The warning line when `bundAntwort` is only an interim count, else null. */
  bundZwischenstand: string | null
  andersAlsBund: boolean | null
  /** The Stichfrage is only named when it decides something (`abstimmung.ts`). */
  stichfrageGrund: string | null
}

export interface TagesFakten {
  gemeinde: string
  datum: string
  datumText: string
  vorlagen: TagesVorlage[]
  beteiligung: number | null
  vergleich: { datum: string; datumText: string; beteiligung: number } | null
  /** The canton's page of the whole day — the one address the article carries. */
  quelleUrl: string
  /** What the editor added because the figures do not say it — handed as facts, never attributed to the canton (`redaktion/ergaenzung.ts`). */
  ergaenzung?: string | null
  /** The municipality's own Vorlagen of the day (`kommunalFuer`) — its result, not the canton's. */
  kommunal?: readonly KommunalFakten[]
  /** What of the communal level is missing from the article, as warning faces. */
  kommunalWarnungen?: readonly string[]
}

/** The Bund's outcome of a federal Vorlage, as the run stored it. */
export interface BundErgebnis {
  angenommen: boolean | null
  beendet: boolean
  jaProzent?: number | null
  staendeJa?: number | null
  staendeNein?: number | null
  stand?: string | null
}

/**
 * Whether the municipality decided otherwise than the yardstick. Only for a
 * yes/no question — a Stichfrage names a side, and its deviation is not what
 * the newsroom asked for.
 */
export function weichtAb(
  gemeinde: string | null,
  massstab: string | null
): boolean | null {
  const jaNein = (w: string | null) => w === 'angenommen' || w === 'abgelehnt'
  if (!jaNein(gemeinde) || !jaNein(massstab)) return null
  return gemeinde !== massstab
}

/** The canton's page of the day: the Vorlage's own address without its `/issues/…`. */
export function tagesQuelleUrl(vorlagenUrl: string): string {
  return (
    vorlagenUrl
      .replace(/\/issues\/[^/]+\/?$/, '')
      // The portal's `url_web` changed shape between two vote days (measured
      // 29 November 2026): `…/app/publication/de/2026-11-29/e1`, the Vorlage
      // straight behind the day, no `/issues/`. Unstripped, every summary of
      // that Sunday linked the AHV Vorlage as «the day». The app's own router
      // sends the bare day to its overview.
      .replace(/(\/\d{4}-\d{2}-\d{2})\/(?!issues\/?$)[^/]+\/?$/, '$1')
  )
}

/**
 * The whole day for one municipality, out of the per-Vorlage facts the old
 * article was written from — every rule of those (counted, Stichfrage,
 * complete canton figure) has already been applied there.
 */
export function tagesFakten(
  vorlagen: ReadonlyArray<{
    fakten: AbstimmungsFakten
    bund: BundErgebnis | null
  }>
): TagesFakten {
  const erste = vorlagen[0]?.fakten
  if (erste === undefined) throw new Error('Ein Abstimmungstag ohne Vorlage.')

  const liste: TagesVorlage[] = vorlagen.map(({ fakten, bund }) => {
    const teile: TagesTeil[] = fakten.teile.map((teil) => ({
      artText: teil.artText,
      titel: teil.titel,
      gemeinde: teil.gemeinde,
      kantonAntwort: teil.kanton?.antwort ?? null,
      andersAlsKanton:
        teil.art === 'stichfrage'
          ? null
          : weichtAb(
              teil.gemeinde?.antwort ?? null,
              teil.kanton?.antwort ?? null
            )
    }))
    const bundAntwort =
      fakten.ebene === 'bund' && bund !== null && bund.angenommen !== null
        ? bund.angenommen
          ? ('angenommen' as const)
          : ('abgelehnt' as const)
        : null
    const hauptteil = teile[0]
    return {
      voteId: fakten.voteId,
      titel: fakten.titel,
      ebeneText: fakten.ebeneText,
      teile,
      bundAntwort,
      bundZwischenstand:
        bundAntwort !== null && bund !== null && !bund.beendet
          ? bundZwischenstandWarnung({
              titel: fakten.titel,
              antwort: bundAntwort,
              jaProzent: bund.jaProzent ?? null,
              staendeJa: bund.staendeJa ?? null,
              staendeNein: bund.staendeNein ?? null,
              stand: bund.stand ?? null
            })
          : null,
      andersAlsBund:
        bundAntwort === null
          ? null
          : weichtAb(hauptteil?.gemeinde?.antwort ?? null, bundAntwort),
      // Only where there IS a counter-proposal: a note about a Stichfrage
      // that does not exist is noise in the prompt.
      stichfrageGrund:
        fakten.stichfrage.gilt || fakten.teile.length < 2
          ? null
          : fakten.stichfrage.grund || null
    }
  })

  const beteiligung =
    vorlagen
      .map((v) => v.fakten.teile[0]?.gemeinde?.beteiligung ?? null)
      .find((b) => b !== null) ?? null

  return {
    gemeinde: erste.gemeinde,
    datum: erste.datum,
    datumText: erste.datumText,
    vorlagen: liste,
    beteiligung,
    vergleich:
      vorlagen.map((v) => v.fakten.vergleich).find((v) => v !== null) ?? null,
    quelleUrl: tagesQuelleUrl(erste.quelleUrl)
  }
}

export const TAGES_SYSTEM_PROMPT = `Du schreibst fuer eine lokale Redaktion in der Region Basel EINE zusammenfassende Meldung darueber, wie eine einzelne Gemeinde an einem Abstimmungssonntag abgestimmt hat — ueber alle Vorlagen des Tages.

Worum es geht: der Kanton veroeffentlicht je Vorlage und Gemeinde das amtliche
Ergebnis. Die Meldung sagt, wie DIESE Gemeinde gestimmt hat.

Was die Nachricht ist:
- Titel und Lead tragen das Auffaelligste. Das ist, wo die Angaben eine nennen,
  der Ausgang der KOMMUNALEN Vorlage — der eigene Entscheid der Gemeinde — und
  es ist, wo die Gemeinde ANDERS entschieden hat als der Kanton oder die ganze
  Schweiz. Gibt es beides, nennt der Lead beides. Ob sie anders entschieden
  hat, steht in den Angaben ("anders als der Kanton"); lies es nie selbst aus
  Zahlen heraus.
- Gibt es weder eine kommunale Vorlage noch eine Abweichung, tragen Titel und
  Lead das Ergebnis selbst — was die Gemeinde angenommen und was sie abgelehnt
  hat —, nicht die Feststellung, sie habe wie Kanton oder Schweiz gestimmt.
- Der Text geht die Ebenen der Reihe nach durch, je ein kurzer Absatz: zuerst
  die eidgenössischen Vorlagen, dann die kantonalen, dann — wo die Angaben
  eine nennen — die kommunale. Jede Vorlage mit dem Ja-Anteil der Gemeinde;
  eine Abweichung vom Kanton oder von der Schweiz sagst du bei der Vorlage, die
  sie betrifft.
- Wo die Gemeinde WIE der Kanton oder WIE die Schweiz entschieden hat, sagst du
  das NICHT — erwaehnt wird nur die Abweichung.
- Die Stimmbeteiligung nennst du einmal, nach den eidgenössischen Vorlagen.

Regeln, ohne Ausnahme:
- Wie der Kanton oder die Schweiz abgestimmt haben, gehoert NICHT in die
  Meldung — das steht an anderer Stelle im Newsletter. Du nennst es nur als
  Vergleich einer Abweichung ("anders als der Kanton hat Binningen ...
  angenommen"), nie mit einer Zahl und nie als eigenen Satz.
- Schreibe NUR, was in den Angaben steht. Rechne nichts aus.
- Nenne den Kanton Basel-Landschaft als Quelle der Ergebnisse der
  eidgenössischen und kantonalen Vorlagen ("nach dem amtlichen Ergebnis des
  Kantons").
- Das Ergebnis einer kommunalen Vorlage ist das der GEMEINDE: schreibe es der
  Gemeinde zu ("nach dem Ergebnis der Gemeinde"), nie dem Kanton. Zu ihr gibt
  es keinen Vergleich mit Kanton oder Schweiz.
- Die Stichfrage erwaehnst du nur, wo die Angaben sagen, dass sie etwas
  entscheidet.
- Nenne den Abstimmungstag einmal, absolut und mit Jahr ("am 27. September
  2026"). Schreibe NIEMALS "heute", "gestern", "am Sonntag" oder "morgen".
- Schreibe Umlaute aus (ä, ö, ü) — auch wo diese Anweisung "ae", "oe" oder
  "ue" schreibt: "eidgenössisch", "Erhöhung", nie "eidgenoessisch".
- Keine Adresse, kein Link — die Quellenzeile setzt die Redaktion darunter.
- Keine Parteien, keine Parolen, keine Deutung des Abstimmungskampfs.
- Sachlich, ohne Ausrufezeichen. Schweizer Rechtschreibung: "ss" statt "ß".

Umfang: Titel (maximal 70 Zeichen), Lead (ein Satz), Text (je Ebene ein kurzer
Absatz — also zwei bis drei und mit einer kommunalen Vorlage einer mehr —,
durch Leerzeilen getrennt).

Antworte ausschliesslich mit JSON:
{"titel": "...", "lead": "...", "text": "..."}`

function alsDeutsch(zahl: number): string {
  return String(zahl).replace('.', ',')
}

function gemeindeZeile(name: string, z: Zahlenblock | null): string {
  if (z === null) return `  ${name}: keine Zahlen`
  const teile: string[] = []
  if (z.antwort !== null) teile.push(z.antwort)
  if (z.prozentJa !== null) teile.push(`${alsDeutsch(z.prozentJa)} Prozent Ja`)
  if (z.ja !== null) teile.push(`${z.ja} Ja`)
  if (z.nein !== null) teile.push(`${z.nein} Nein`)
  return `  ${name}: ${teile.join(', ')}`
}

function vergleichsText(anders: boolean | null, wer: string): string | null {
  if (anders === true) return `  ANDERS als ${wer}`
  if (anders === false) return `  wie ${wer}`
  return null
}

function faktenZeilen(f: TagesFakten): string[] {
  const zeilen = [`Gemeinde: ${f.gemeinde}`, `Abstimmungstag: ${f.datumText}`]
  for (const v of f.vorlagen) {
    zeilen.push(
      '',
      `Vorlage: ${v.titel}${v.ebeneText === null ? '' : ` (${v.ebeneText})`}`
    )
    for (const teil of v.teile) {
      if (v.teile.length > 1) zeilen.push(`  ${teil.artText}: ${teil.titel}`)
      zeilen.push(gemeindeZeile(f.gemeinde, teil.gemeinde))
      const kanton = vergleichsText(teil.andersAlsKanton, 'der Kanton')
      if (kanton !== null) zeilen.push(kanton)
    }
    const bund = vergleichsText(v.andersAlsBund, 'die Schweiz')
    if (bund !== null) zeilen.push(bund)
    if (v.stichfrageGrund !== null)
      zeilen.push(
        `  Zur Stichfrage: ${v.stichfrageGrund} Die Stichfrage gehoert NICHT in den Text.`
      )
  }
  // The municipality's own Vorlagen, after Bund and canton — the order the
  // text takes — and labelled as whose result they are: a model that reads
  // five blocks of cantonal figures attributes the sixth to the canton too.
  for (const k of f.kommunal ?? []) {
    zeilen.push(
      '',
      `Kommunale Vorlage (Ergebnis der Gemeinde ${f.gemeinde}, nicht des Kantons — kein Vergleich mit Kanton oder Schweiz): ${k.titel}`,
      `  ${f.gemeinde}: ${k.antwort}, ${alsDeutsch(k.prozentJa)} Prozent Ja, ${k.ja} Ja, ${k.nein} Nein`
    )
    if (k.beteiligung !== null)
      zeilen.push(
        `  Stimmbeteiligung bei dieser Vorlage: ${alsDeutsch(k.beteiligung)} Prozent`
      )
  }
  if (f.beteiligung !== null)
    zeilen.push(
      '',
      `Stimmbeteiligung in ${f.gemeinde}: ${alsDeutsch(f.beteiligung)} Prozent`
    )
  if (f.vergleich !== null)
    zeilen.push(
      `Letzte Abstimmung davor (${f.vergleich.datumText}): Stimmbeteiligung ${alsDeutsch(f.vergleich.beteiligung)} Prozent`
    )
  zeilen.push(...ergaenzungsZeilen(f.ergaenzung))
  return zeilen
}

export function buildTagesPrompt(
  f: TagesFakten,
  regeln: readonly string[] = []
): string {
  return [
    ...faktenZeilen(f),
    ...vorgabenZeilen(regeln),
    '',
    'Schreibe die eine Meldung ueber diesen Abstimmungstag. Verwende ausschliesslich diese Angaben.'
  ].join('\n')
}

export function buildTagesRevision(
  f: TagesFakten,
  bisher: { titel: string | null; lead: string | null; text: string | null },
  anweisung: string,
  regeln: readonly string[] = []
): string {
  return [
    ...faktenZeilen(f),
    ...vorgabenZeilen(regeln),
    '',
    'Bisherige Meldung:',
    `Titel: ${bisher.titel ?? ''}`,
    `Lead: ${bisher.lead ?? ''}`,
    bisher.text ?? '',
    '',
    'Anweisung der Redaktion:',
    anweisung,
    '',
    'Schreibe die Meldung neu. Setze die Anweisung um, aber verwende weiterhin ausschliesslich die Angaben oben.'
  ].join('\n')
}

/**
 * ONE line, as before — `ohneQuelle` takes off exactly one — and the address
 * stays at its end. Where the article carries a communal Vorlage, the
 * municipality is named first, in words and without a link: VoteInfo's file
 * is a machine door, not a page a reader can open.
 */
export function tagesQuelleZeile(f: TagesFakten): string {
  const kommunal =
    (f.kommunal ?? []).length > 0
      ? `Gemeinde ${f.gemeinde} (kommunale Vorlage, veröffentlicht über VoteInfo); `
      : ''
  return `Quelle: ${kommunal}Kanton Basel-Landschaft, amtliche Ergebnisse der Abstimmung vom ${f.datumText}, ${f.quelleUrl}`
}

export function mitTagesQuelle(text: string, f: TagesFakten): string {
  return `${text.trim()}\n\n${tagesQuelleZeile(f)}`
}

/**
 * Every digit must be the MUNICIPALITY's — its counts, shares and turnout, the
 * day, the titles and the previous ballot. A canton or national figure is not
 * handed over, so where one appears the model brought it, and it is exactly
 * what the newsroom does not want in this article.
 */
export function zahlWarnungenTag(text: string, f: TagesFakten): string[] {
  const erlaubt = new Set<string>()
  const sammle = (wert: string | number | null): void => {
    if (wert === null) return
    for (const treffer of String(wert).matchAll(/\d+/g)) {
      erlaubt.add(treffer[0])
      erlaubt.add(String(Number(treffer[0])))
    }
  }
  sammle(f.datum)
  sammle(f.datumText)
  sammle(f.beteiligung)
  for (const v of f.vorlagen) {
    sammle(v.titel)
    for (const teil of v.teile) {
      sammle(teil.titel)
      const z = teil.gemeinde
      if (z === null) continue
      sammle(z.ja)
      sammle(z.nein)
      sammle(z.prozentJa)
      sammle(z.beteiligung)
      sammle(z.stimmberechtigte)
    }
  }
  if (f.vergleich !== null) {
    sammle(f.vergleich.datum)
    sammle(f.vergleich.datumText)
    sammle(f.vergleich.beteiligung)
  }
  // The municipality's own Vorlagen are its figures like the rows above.
  for (const k of f.kommunal ?? []) {
    sammle(k.titel)
    sammle(k.ja)
    sammle(k.nein)
    sammle(k.prozentJa)
    sammle(k.beteiligung)
    sammle(k.stimmberechtigte)
  }
  // The editor's own additions are handed material too.
  sammle(f.ergaenzung ?? null)
  const gefunden = [...ohneTausendertrennung(text).matchAll(/\d+/g)].map(
    (t) => t[0]
  )
  return [...new Set(gefunden.filter((z) => !erlaubt.has(z)))].map((z) =>
    zahlWarnung(z)
  )
}

/**
 * «4'183» is one number, not a 4 and a 183. A vote count is the one figure
 * here that German writes with a separator, and read as two numbers it was
 * flagged for a digit nobody invented.
 */
export function ohneTausendertrennung(text: string): string {
  return text.replace(/(\d)['’  ](?=\d{3}(?!\d))/g, '$1')
}

/**
 * The communal Vorlage was handed over — is it in the text? Looked for by its
 * own figures (yes votes, no votes, yes share): a title is paraphrased, a
 * count is not. A prompt is a request, this is the rule.
 */
export function kommunalWarnungenTag(text: string, f: TagesFakten): string[] {
  const kommunal = f.kommunal ?? []
  if (kommunal.length === 0) return []
  const glatt = ohneTausendertrennung(text.normalize('NFC'))
  const fehlt = kommunal.some(
    (k) =>
      ![String(k.ja), String(k.nein), alsDeutsch(k.prozentJa)].some((marke) =>
        glatt.includes(marke)
      )
  )
  return fehlt ? [KOMMUNAL_FEHLT_IM_TEXT] : []
}

/** What of the communal level is missing from the article — carried on the facts, so a revision says it again. */
export function kommunalLueckenTag(f: TagesFakten): string[] {
  return [...(f.kommunalWarnungen ?? [])]
}

/**
 * One warning per federal Vorlage whose comparison rests on the Bund's
 * interim count — whatever the text says, because the journalist decides
 * whether the tendency is clear and the article never says «Zwischenresultat»
 * itself (it would rot by the evening).
 */
export function bundWarnungenTag(f: TagesFakten): string[] {
  return f.vorlagen
    .map((v) => v.bundZwischenstand)
    .filter((w): w is string => w !== null)
}

/** The Stichfrage appears although no Vorlage of the day has one that decides. */
export function stichfragenWarnungenTag(
  text: string,
  f: TagesFakten
): string[] {
  if (!/stichfrage/i.test(text.normalize('NFC'))) return []
  const entscheidet = f.vorlagen.some(
    (v) =>
      v.stichfrageGrund === null &&
      v.teile.some((t) => t.artText === 'Stichfrage')
  )
  return entscheidet
    ? []
    : [
        'Die Meldung spricht von einer Stichfrage, obwohl keine etwas entscheidet.'
      ]
}

export function datengrundlageTag(f: TagesFakten): Record<string, unknown> {
  return {
    quelle: 'abstimmungstag',
    quelle_name: 'Kanton Basel-Landschaft',
    url: f.quelleUrl,
    datum: f.datum,
    gemeinde: f.gemeinde,
    vote_ids: f.vorlagen.map((v) => v.voteId),
    vorlagen: f.vorlagen,
    beteiligung: f.beteiligung,
    vergleich: f.vergleich,
    // Frozen with the article: a revision is written from these, never from
    // a fresh read (`kommunalAus`).
    kommunal: [...(f.kommunal ?? [])],
    kommunal_warnungen: [...(f.kommunalWarnungen ?? [])]
  }
}

export { datumDeutsch }
