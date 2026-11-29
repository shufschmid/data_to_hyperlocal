import type { Knex } from 'knex'

/**
 * Seed: where the communal Vorlagen of a vote day are read, on the data.bl.ch
 * row.
 *
 * Neither the portal's dataset nor the canton's live publication carries a
 * municipality's own Vorlage (measured on the vote Sunday of 29 November
 * 2026: Allschwil and Binningen each voted on one, the canton listed six
 * Vorlagen of Bund and canton and nothing else). The municipalities deliver
 * them to VoteInfo, and VoteInfo publishes them as open data on the host the
 * Bund's result is already read from (`ogd-static.voteinfo-app.ch`, one static
 * JSON per vote day under `/v4/ogd/`, every canton in it, no key). Which file
 * set belongs to a portal is a row setting like the two beside it:
 * `konfiguration.abstimmungen_kommunal`.
 *
 * Insert-only, like `20260927C`.
 */

const PORTAL = 'https://data.bl.ch'
const KOMMUNAL = 'https://ogd-static.voteinfo-app.ch/v4/ogd'

interface Quellenzeile {
  id: string
  konfiguration: unknown
}

function alsObjekt(wert: unknown): Record<string, unknown> {
  if (typeof wert === 'string') {
    try {
      const gelesen: unknown = JSON.parse(wert)
      return typeof gelesen === 'object' && gelesen !== null
        ? (gelesen as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  return typeof wert === 'object' && wert !== null
    ? (wert as Record<string, unknown>)
    : {}
}

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('quellen'))) return

  const zeilen = (await knex('quellen')
    .where({ typ: 'ods' })
    .whereLike('basis_url', `${PORTAL}%`)
    .select('id', 'konfiguration')) as Quellenzeile[]

  for (const zeile of zeilen) {
    const konfiguration = alsObjekt(zeile.konfiguration)
    if ('abstimmungen_kommunal' in konfiguration) continue
    // Only a portal that reads votes at all gets the communal level beside it.
    if (typeof konfiguration['abstimmungen'] !== 'string') continue

    await knex('quellen')
      .where({ id: zeile.id })
      .update({
        konfiguration: JSON.stringify({
          ...konfiguration,
          abstimmungen_kommunal: KOMMUNAL
        })
      })
    console.log(
      `Abstimmungen: kommunale Vorlagen ${KOMMUNAL} an ${PORTAL} eingetragen.`
    )
  }
}

export async function down(knex: Knex): Promise<void> {
  // Reversible where the value is still verbatim what `up` wrote; the summary
  // then simply carries the Vorlagen of Bund and canton alone, and the run
  // says that no address for communal ones is entered.
  if (!(await knex.schema.hasTable('quellen'))) return
  const zeilen = (await knex('quellen')
    .where({ typ: 'ods' })
    .whereLike('basis_url', `${PORTAL}%`)
    .select('id', 'konfiguration')) as Quellenzeile[]
  for (const zeile of zeilen) {
    const konfiguration = alsObjekt(zeile.konfiguration)
    if (konfiguration['abstimmungen_kommunal'] !== KOMMUNAL) continue
    delete konfiguration['abstimmungen_kommunal']
    await knex('quellen')
      .where({ id: zeile.id })
      .update({ konfiguration: JSON.stringify(konfiguration) })
  }
}
