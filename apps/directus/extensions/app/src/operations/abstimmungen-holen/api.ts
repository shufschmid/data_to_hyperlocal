import { defineOperationApi } from '@directus/extensions-sdk'
import { defaultFetch } from '../../shared/ods'
import {
  bundFuer,
  kommunalBasisAus,
  liesBund,
  liesAbstimmungen,
  liesGemeindezahlen,
  liesVework,
  liesVorherigesDatum,
  waehleZeilen,
  type Abstimmungszeile,
  type BundVorlage,
  type Leseergebnis
} from '../../shared/abstimmung'
import { ladeRegeln } from '../../redaktion/gedaechtnis'
import {
  leseKommunal,
  schreibeTagesmeldungen
} from '../../redaktion/abstimmungsmeldungen'
import { autoHinweis, publiziereAutomatisch } from '../../redaktion/autopublish'
import { heuteIso } from '../../redaktion/feiertage'
import {
  gemeindeStand,
  gruppiereNachVorlage,
  laufBilanz,
  vergleichAus,
  zeilenfelder
} from '../../redaktion/abstimmunglauf'
import type { Abstimmung, Gemeinde, Quelle } from '../../types/schema'

// The Sunday afternoon of a vote day, and nothing else.
//
// Every other feed here is watched daily, because a source publishes when it
// likes. A ballot does not: the day is known months in advance, the figures
// appear between noon and the early evening, and by Monday morning — when the
// catalogue watcher runs — the result has been told everywhere else. So this
// is a Flow of its own with a tight window, and outside it nothing changes.
//
// **The first check is whether there is anything at all, and it is one
// request.** A run on a Sunday without a ballot asks the portal for today's
// rows, gets an empty list and stops. That is the whole cost. Two more
// requests follow only once per vote day, for the previous ballot's turnout,
// and never again — an earlier day's figures cannot move.
//
// **The drafts are the run's, the publication is a person's.** Once every
// covered municipality is counted the run writes one summary per municipality
// (27 September 2026) and nothing leaves the house by it — a vote result is
// the worst imaginable place for an article nobody looked at.
//
// **A municipality's own Vorlage comes from a third file** (29 November 2026):
// neither the portal nor the canton's live publication carries a communal
// vote, VoteInfo's open data does (`shared/abstimmung/kommunal.ts`). It is
// asked once per run, only when the day is ready for the drafts, and what it
// came to is said in the hints — including that it could not be read.

interface Optionen {
  /** How many Vorlagen one run may write. A vote day carries a handful. */
  hoechstens?: number | null
  /** Overrides today — for a run made up after the fact. */
  datum?: string | null
}

interface Ergebnis {
  datum: string
  /** Sources walked — one per active portal that names a votes dataset. */
  quellen: number
  /** Active portals without a dataset in their configuration. Named, not logged. */
  ohneDatensatz: string[]
  vorlagen: number
  /** Summary drafts written by this run. */
  meldungen: number
  gemeindenAusgezaehlt: number
  gemeindenOffen: number
  /** German sentences: counting in progress is not an error and must not read like one. */
  hinweise: string[]
  fehler: string[]
}

function fehlerText(error: unknown): string {
  return error instanceof Error ? error.message : 'Unbekannter Fehler'
}

/**
 * The canton's live publication of a vote day, where a portal has one —
 * `konfiguration.abstimmungen_live`, set by `migrations/20260927B` on
 * data.bl.ch. A row like the dataset beside it, never a constant.
 */
function liveAus(konfiguration: unknown): string | null {
  if (typeof konfiguration !== 'object' || konfiguration === null) return null
  const wert = (konfiguration as Record<string, unknown>)['abstimmungen_live']
  return typeof wert === 'string' && /^https:\/\//.test(wert.trim())
    ? wert.trim().replace(/\/$/, '')
    : null
}

/** The Bund's vote-day files, where a portal names them (`konfiguration.abstimmungen_bund`). */
function bundAus(konfiguration: unknown): string | null {
  if (typeof konfiguration !== 'object' || konfiguration === null) return null
  const wert = (konfiguration as Record<string, unknown>)['abstimmungen_bund']
  return typeof wert === 'string' && /^https:\/\//.test(wert.trim())
    ? wert.trim().replace(/\/$/, '')
    : null
}

/**
 * Whether the day is ready for the drafts: every covered municipality counted
 * in every Vorlage. The Bund is NOT waited for (the newsroom's decision of 27
 * September 2026): the comparison within the canton is the story, and a Bund
 * still counting reaches the draft as its interim tendency with a warning.
 */
export function tagBereit(eingabe: {
  unsereBfs: readonly string[]
  stand: ReadonlyArray<{ bfs: string; ausgezaehlt: boolean }>
}): boolean {
  const unsere = eingabe.stand.filter((s) => eingabe.unsereBfs.includes(s.bfs))
  return unsere.length > 0 && unsere.every((s) => s.ausgezaehlt)
}

/** The dataset a portal carries its votes in — a row, never a constant. */
function datensatzAus(konfiguration: unknown): string | null {
  if (typeof konfiguration !== 'object' || konfiguration === null) return null
  const wert = (konfiguration as Record<string, unknown>)['abstimmungen']
  return typeof wert === 'string' && wert.trim() !== '' ? wert.trim() : null
}

export default defineOperationApi<Optionen>({
  id: 'abstimmungen-holen',
  handler: async (optionen, { services, getSchema, logger }) => {
    const { ItemsService } = services
    const schema = await getSchema()

    const hoechstens = Math.max(1, optionen.hoechstens ?? 20)
    const datum = optionen.datum ?? heuteIso()

    // A scheduled Flow has no user, so these services run as the system.
    const quellenService = new ItemsService('quellen', { schema })
    const gemeindenService = new ItemsService('gemeinden', { schema })
    const abstimmungenService = new ItemsService('abstimmungen', { schema })

    const ergebnis: Ergebnis = {
      datum,
      quellen: 0,
      ohneDatensatz: [],
      meldungen: 0,
      vorlagen: 0,
      gemeindenAusgezaehlt: 0,
      gemeindenOffen: 0,
      hinweise: [],
      fehler: []
    }

    const quellen = (await quellenService.readByQuery({
      filter: { aktiv: { _eq: true }, typ: { _eq: 'ods' } },
      fields: ['id', 'name', 'typ', 'basis_url', 'konfiguration'],
      limit: 50
    })) as Array<
      Pick<Quelle, 'id' | 'name' | 'typ' | 'basis_url' | 'konfiguration'>
    >

    // The newsroom's own municipalities. The other 76 of the canton are read
    // too — they are the cantonal comparison — but only these get a row of
    // their own and a button.
    const gemeinden = (await gemeindenService.readByQuery({
      filter: { aktiv: { _eq: true } },
      fields: ['id', 'name', 'bfs_nummer'],
      limit: -1
    })) as Array<Pick<Gemeinde, 'id' | 'name' | 'bfs_nummer'>>

    const unsere = gemeinden.map((gemeinde) => ({
      bfs: String(gemeinde.bfs_nummer),
      name: gemeinde.name
    }))

    for (const quelle of quellen) {
      const datensatz = datensatzAus(quelle.konfiguration)
      if (datensatz === null) {
        ergebnis.ohneDatensatz.push(quelle.name)
        continue
      }

      ergebnis.quellen += 1

      try {
        await holeQuelle(
          quelle,
          datensatz,
          liveAus(quelle.konfiguration),
          bundAus(quelle.konfiguration),
          kommunalBasisAus(quelle.konfiguration)
        )
      } catch (error) {
        // One unreachable portal must not stop the others.
        logger.error(error, `abstimmungen-holen: ${quelle.name} fehlgeschlagen`)
        ergebnis.fehler.push(`${quelle.name}: ${fehlerText(error)}`)
      }
    }

    return ergebnis

    async function holeQuelle(
      quelle: Pick<Quelle, 'id' | 'name' | 'basis_url'>,
      datensatz: string,
      live: string | null,
      bundBasis: string | null,
      kommunalBasis: string | null
    ): Promise<void> {
      // The one request of an ordinary Sunday. No rows for today means no
      // ballot today, and the run is over.
      const portal = await liesAbstimmungen(
        quelle.basis_url,
        datensatz,
        datum,
        defaultFetch
      )

      // The canton's live publication, where the portal names one: it carries
      // the figures hours — or a day — before the portal does (measured
      // 27.09.2026: final at 14:02 there, all 430 portal rows still open).
      // Asked only on a day the portal knows as a vote day, and a failure is
      // said and costs nothing: the portal's rows stand.
      let liveGelesen: Leseergebnis | null = null
      if (live !== null && portal.zeilen.length > 0) {
        try {
          liveGelesen = await liesVework(live, datum, defaultFetch)
        } catch (error) {
          ergebnis.hinweise.push(
            `${quelle.name}: die Live-Publikation des Kantons konnte nicht gelesen werden (${fehlerText(error)}) — es gelten die Zeilen des Portals.`
          )
        }
      }
      const { gelesen, quelle: tuer } = waehleZeilen(portal, liveGelesen)
      if (tuer === 'live')
        ergebnis.hinweise.push(
          `${quelle.name}: Resultate aus der Live-Publikation des Kantons (${new URL(live ?? 'https://abstimmungen.bl.ch').host}) — das Portal fuehrt sie noch nicht.`
        )

      if (gelesen.zeilen.length === 0) {
        ergebnis.hinweise.push(
          `${quelle.name}: keine Abstimmung am ${datum} — ein Abruf, nichts zu tun.`
        )
        return
      }

      const stand = gemeindeStand(gelesen.zeilen)
      const bilanz = laufBilanz(datum, stand)
      ergebnis.gemeindenAusgezaehlt += bilanz.ausgezaehlt
      ergebnis.gemeindenOffen += bilanz.offen
      ergebnis.hinweise.push(`${quelle.name}: ${bilanz.satz}`)

      const vorlagen = gruppiereNachVorlage(gelesen.zeilen)
      if (vorlagen.length > hoechstens) {
        ergebnis.hinweise.push(
          `${quelle.name}: ${hoechstens} von ${vorlagen.length} Vorlagen geschrieben (Deckel ${hoechstens}), der Rest beim naechsten Lauf.`
        )
      }

      const jetzt = new Date().toISOString()
      const vergleich = await holeVergleich(quelle, datensatz)

      // The Bund's outcome of the federal Vorlagen — only whether each was
      // accepted, the yardstick of «anders als die Schweiz». A failure is said
      // and costs the comparison, never the day.
      let bund: BundVorlage[] | null = null
      if (bundBasis !== null && vorlagen.some((v) => v.ebene === 'bund')) {
        try {
          bund = await liesBund(bundBasis, datum, defaultFetch)
        } catch (error) {
          ergebnis.hinweise.push(
            `${quelle.name}: das Ergebnis des Bundes konnte nicht gelesen werden (${fehlerText(error)}) — der Vergleich mit der Schweiz fehlt.`
          )
        }
      }
      let bundOffen = 0

      for (const vorlage of vorlagen.slice(0, hoechstens)) {
        const vorhandene = (await abstimmungenService.readByQuery({
          filter: { vote_id: { _eq: vorlage.voteId } },
          fields: ['id', 'vergleich'],
          limit: 1
        })) as Array<Pick<Abstimmung, 'id' | 'vergleich'>>

        const felder = zeilenfelder({
          vorlage,
          alleZeilen: gelesen.zeilen,
          gemeinden: unsere,
          stand: jetzt,
          hinweise: gelesen.verworfen,
          // Asked once per vote day: an earlier ballot's turnout cannot move.
          vergleich:
            vorhandene[0]?.vergleich === undefined ||
            vorhandene[0]?.vergleich === null
              ? vergleich
              : null
        })

        if (vorlage.ebene === 'bund') {
          const eigene = bund === null ? null : bundFuer(vorlage.titel, bund)
          if (eigene === null || !eigene.beendet) bundOffen += 1
          if (bund !== null && eigene === null)
            ergebnis.hinweise.push(
              `${quelle.name}: «${vorlage.titel}» steht nicht im Ergebnis des Bundes — kein Vergleich mit der Schweiz.`
            )
          felder['bund'] =
            eigene === null
              ? null
              : {
                  angenommen: eigene.angenommen,
                  beendet: eigene.beendet,
                  jaProzent: eigene.jaProzent,
                  staendeJa: eigene.staendeJa,
                  staendeNein: eigene.staendeNein,
                  stand: eigene.stand
                }
        }

        const bestehende = vorhandene[0]
        if (bestehende === undefined) {
          await abstimmungenService.createOne(felder)
        } else {
          await abstimmungenService.updateOne(bestehende.id, felder)
        }
        ergebnis.vorlagen += 1
      }

      // The drafts, once the day is there: one summary per covered
      // municipality (the newsroom's words of 27 September 2026 — the
      // newsroom fetches the data itself, and when it is there it generates
      // the proposals). Ready means every covered municipality counted; a
      // Bund still counting travels as its interim tendency with a warning.
      if (!tagBereit({ unsereBfs: unsere.map((g) => g.bfs), stand })) {
        ergebnis.hinweise.push(
          `${quelle.name}: Meldungsvorschlaege folgen, sobald alle bespielten Gemeinden ausgezaehlt sind.`
        )
        return
      }
      if (bundOffen > 0)
        ergebnis.hinweise.push(
          `${quelle.name}: ${bundOffen} eidgenoessische Vorlage(n) noch nicht final — die Meldungen vergleichen mit dem Zwischenresultat des Bundes und tragen einen Hinweis.`
        )
      // The municipalities' own Vorlagen of the day — one request, and only
      // now that there is something to write. Every state is said: a silent
      // «nothing communal» would look exactly like a file nobody could read.
      const kommunal = await leseKommunal(
        kommunalBasis,
        datum,
        unsere.map((g) => g.bfs)
      )
      if (kommunal.status === 'aus')
        ergebnis.hinweise.push(
          `${quelle.name}: keine Adresse fuer kommunale Vorlagen eingetragen (konfiguration.abstimmungen_kommunal) — sie werden nicht gelesen.`
        )
      else if (kommunal.status === 'fehler')
        ergebnis.hinweise.push(
          `${quelle.name}: die kommunalen Vorlagen konnten nicht gelesen werden (${kommunal.grund}) — die Meldungen nennen keine und tragen einen Hinweis.`
        )
      else if (kommunal.status === 'gelesen' && kommunal.vorlagen.length > 0)
        ergebnis.hinweise.push(
          `${quelle.name}: kommunale Vorlagen in ${[...new Set(kommunal.vorlagen.map((v) => v.gemeinde))].join(', ')}${kommunal.vorlagen.some((v) => v.lesbar && !v.beendet) ? ' — mindestens eine zaehlt noch und die Meldung dieser Gemeinde wartet' : ''}.`
        )

      const regeln = (
        await ladeRegeln(
          new ItemsService('redaktionswissen', { schema }),
          { bereich: 'abstimmung', stufe: 'text' },
          { warn: (m: string) => logger.warn(m) }
        )
      ).map((r) => r.regel)
      const geschrieben = await schreibeTagesmeldungen(
        {
          abstimmungen: abstimmungenService,
          gemeinden: gemeindenService,
          meldungen: new ItemsService('meldungen', { schema }),
          regeln
        },
        datum,
        gemeinden,
        undefined,
        kommunal
      )
      ergebnis.meldungen += geschrieben.geschrieben.length
      if (geschrieben.geschrieben.length > 0)
        ergebnis.hinweise.push(
          `${quelle.name}: ${geschrieben.geschrieben.length} Meldungsvorschlaege geschrieben (${geschrieben.geschrieben.join(', ')}).`
        )
      if (geschrieben.wartend > 0)
        ergebnis.hinweise.push(
          `${quelle.name}: ${geschrieben.wartend} warten auf den naechsten Lauf (Deckel).`
        )
      for (const f of geschrieben.fehler)
        ergebnis.fehler.push(`${quelle.name}: ${f}`)
      // Auto-Publish, where the newsroom switched it on for this desk. A
      // summary written against the Bund's interim result carries a warning
      // and therefore always waits for a person.
      const auto = autoHinweis(
        await publiziereAutomatisch(
          {
            meldungen: new ItemsService('meldungen', { schema }),
            einstellungen: new ItemsService('tischeinstellungen', { schema }),
            logger
          },
          'abstimmung',
          geschrieben.ids
        )
      )
      if (auto !== null) ergebnis.hinweise.push(`${quelle.name}: ${auto}`)
    }

    /**
     * The previous ballot's turnout in our municipalities — two requests, once.
     *
     * Only asked when at least one Vorlage of this day does not carry it yet,
     * and the caller decides per row whether to write it. A failure here costs
     * a comparison, never the run: the result of the day is the story.
     */
    async function holeVergleich(
      quelle: Pick<Quelle, 'name' | 'basis_url'>,
      datensatz: string
    ): Promise<ReturnType<typeof vergleichAus>> {
      try {
        const vorher = await liesVorherigesDatum(
          quelle.basis_url,
          datensatz,
          datum,
          defaultFetch
        )
        if (vorher === null) return null

        const zahlen = await liesGemeindezahlen(
          quelle.basis_url,
          datensatz,
          vorher,
          unsere.map((gemeinde) => gemeinde.bfs),
          defaultFetch
        )

        return vergleichAus(
          vorher,
          zahlen.zeilen as Abstimmungszeile[],
          unsere.map((gemeinde) => gemeinde.bfs)
        )
      } catch (error) {
        ergebnis.hinweise.push(
          `${quelle.name}: die letzte Abstimmung davor konnte nicht gelesen werden (${fehlerText(error)}). Der Vergleich fehlt, die Zahlen des Tages stehen.`
        )
        return null
      }
    }
  }
})
