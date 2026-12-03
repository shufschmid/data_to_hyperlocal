'use client'

import { useState } from 'react'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Link from '@mui/material/Link'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import type { AlleMeldungFelder } from '@/graphql/redaktion'
import {
  formatiereDatum,
  istAbgelegt,
  nachQuartal,
  type ZeitleistenEintrag,
  type ZeitleistenErgebnis
} from '@/lib/redaktion'
import { LaufBerichte } from './LaufBerichte'
import { MeldungKarte, type MeldungAktion, type MeldungAktionKoerper } from './MeldungKarte'
import { EigeneMeldungKnopf } from './EigeneMeldung'
import { GrafikAusfuhr } from './GrafikAusfuhr'
import type { MeldungErzeugenKoerper } from '@/lib/eigene'

// Woher unser Material kommt — in einer Liste, nach Datum.
//
// Seit dem 22. November 2026 ist diese Liste EIN FACH des Eingangskorbs
// (`Eingangskorb.tsx`, die Regel in `lib/eingang.ts`): der Tisch sortiert
// nach dem, was zu tun ist, und zeigt je Fach eine solche Liste. Die Zeile ist
// dieselbe geblieben und hat in jedem Fach dieselben Knoepfe.
//
// Drei Quellen melden sich, und vorher war jede an einem anderen Ort: die Agenda
// im einen Reiter, das Portal im zweiten, die Katalogänderungen von data.bl.ch
// nirgends. Gerade die letzten sind der Grund für diese Ansicht: nur 9 von 188
// Datensätzen stehen in der Agenda, aus den übrigen entstehen Meldungen, deren
// Herkunft bisher nirgends stand.
//
// Angekündigte Einträge ohne Termin hängen unten, nach Quartal — so hat es das
// Amt auf seiner Seite, und dort ist die Gruppierung auch etwas wert. Sobald ein
// Datum kommt, rutscht der Eintrag von selbst nach oben.

const HERKUNFT: Record<
  ZeitleistenEintrag['herkunft'],
  { label: string; farbe: 'default' | 'info' | 'success' }
> = {
  agenda: { label: 'Agenda', farbe: 'info' },
  portal: { label: 'Portal', farbe: 'default' },
  datensatz: { label: 'data.bl.ch', farbe: 'success' },
  suedanflug: { label: 'EuroAirport', farbe: 'default' },
  abstimmung: { label: 'Abstimmung', farbe: 'info' },
  abstimmungstermin: { label: 'Abstimmungstermin', farbe: 'default' }
}

export interface ZeitleisteProps {
  ergebnis: ZeitleistenErgebnis
  laeuft?: boolean
  /** Die Berichte je Lauf. Sie stehen jetzt unter ihrem Eintrag statt in einem eigenen Reiter. */
  berichteZuLauf?: Map<string, AlleMeldungFelder[]>
  /** Status je Lauf, fuer die Fortschrittszeile ueber den Berichten. */
  laufStatus?: Map<string, string>
  onStapelChat?: (laufId: string, anweisung: string) => Promise<void>
  onStapelAktion?: (laufId: string, aktion: 'pruefung' | 'publizieren') => Promise<void>
  onChat?: (id: string, anweisung: string) => Promise<void>
  onAktion?: (id: string, aktion: MeldungAktion, koerper?: MeldungAktionKoerper) => Promise<void>
  onAuftrag: (eintrag: ZeitleistenEintrag) => void
  /** „Vergiss es" — dauerhaft, die tägliche Prüfung holt es nicht zurück. */
  onVerwerfen: (eintrag: ZeitleistenEintrag) => void
  /**
   * „Vergiss es" für alles OHNE Datensatz — ein Südanflug-Monat, ein
   * Portal-Zweig, ein Agenda-Eintrag: nur dieser Stand wird abgelegt, der
   * nächste kommt wieder. `false` holt ihn zurück.
   */
  onAblegen?: (eintrag: ZeitleistenEintrag, ablegen: boolean) => void
  /** Was das Fach zur Zeile sagt — «3 von 10 offen», «abgelegt». */
  anmerkungen?: ReadonlyMap<string, string>
  onMehr: () => void
  /**
   * Die Gemeinden unter der Anflugschneise — redaktionelles Wissen, kein Feld
   * der Quelle. Leer heisst: die Quote steht da, aber niemand ist erfasst, und
   * die Zeile sagt das statt einen Knopf ins Leere zu zeigen.
   */
  suedanflugGemeinden?: readonly { id: string; name: string }[]
  /** Die Meldungen je Monatsblatt, eine je Gemeinde. */
  berichteZuSuedanflug?: Map<string, AlleMeldungFelder[]>
  onSuedanflugMeldung?: (
    quoteId: string,
    gemeindeId: string,
    koerper?: MeldungErzeugenKoerper
  ) => Promise<void>
  /**
   * Die bespielten Gemeinden mit ihrer Id — die Abstimmungszeile kennt nur die
   * BFS-Nummer, der Knopf braucht die Id.
   */
  gemeindenNachBfs?: ReadonlyMap<string, { id: string; name: string }>
  /** Die Meldungen je Vorlage, eine je Gemeinde. */
  berichteZuAbstimmung?: Map<string, AlleMeldungFelder[]>
  onAbstimmungsMeldung?: (
    abstimmungId: string,
    gemeindeId: string,
    koerper?: MeldungErzeugenKoerper
  ) => Promise<void>
  /** Eine Anweisung an alle Meldungen des Abstimmungstags. */
  onAbstimmungStapelChat?: (abstimmungId: string, anweisung: string) => Promise<void>
  onAbstimmungStapelAktion?: (abstimmungId: string, aktion: 'pruefung' | 'publizieren') => Promise<void>
}

export function Zeitleiste({
  ergebnis,
  laeuft = false,
  berichteZuLauf,
  laufStatus,
  onStapelChat,
  onStapelAktion,
  onChat,
  onAktion,
  onAuftrag,
  onVerwerfen,
  onAblegen,
  anmerkungen,
  onMehr,
  suedanflugGemeinden,
  berichteZuSuedanflug,
  onSuedanflugMeldung,
  gemeindenNachBfs,
  berichteZuAbstimmung,
  onAbstimmungsMeldung,
  onAbstimmungStapelChat,
  onAbstimmungStapelAktion
}: ZeitleisteProps) {
  // Einmal gebuendelt statt in jeder Zeile: `Zeile` bekommt nur, was sie
  // betrifft, und die Signatur bleibt lesbar.
  const berichte = {
    zuLauf: berichteZuLauf,
    status: laufStatus,
    onStapelChat,
    onStapelAktion,
    onChat,
    onAktion,
    suedanflugGemeinden,
    zuSuedanflug: berichteZuSuedanflug,
    onSuedanflugMeldung,
    gemeindenNachBfs,
    zuAbstimmung: berichteZuAbstimmung,
    onAbstimmungsMeldung,
    onAbstimmungStapelChat,
    onAbstimmungStapelAktion
  }
  const quartale = nachQuartal(ergebnis.ohneDatum)

  return (
    <Stack spacing={2}>
      <Paper sx={{ p: 2 }}>
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {ergebnis.datiert.map((eintrag) => (
            <Zeile
              key={eintrag.id}
              eintrag={eintrag}
              laeuft={laeuft}
              berichte={berichte}
              onAuftrag={onAuftrag}
              onVerwerfen={onVerwerfen}
              onAblegen={onAblegen}
              anmerkung={anmerkungen?.get(eintrag.id) ?? null}
            />
          ))}
        </Box>

        {ergebnis.weitere > 0 && (
          <Box sx={{ pt: 1 }}>
            <Button size="small" onClick={onMehr}>
              {ergebnis.weitere} weitere anzeigen
            </Button>
          </Box>
        )}
      </Paper>

      {quartale.length > 0 && (
        <Stack spacing={1}>
          <Typography variant="h3" component="h3" sx={{ fontSize: '1rem' }}>
            Angekündigt, noch ohne Termin
          </Typography>
          {quartale.map(({ quartal, eintraege }) => (
            <Paper key={quartal} sx={{ p: 2 }}>
              <Stack spacing={0.5}>
                <Typography variant="body2" color="text.secondary">
                  {quartal} — {eintraege.length}
                </Typography>
                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                  {eintraege.map((eintrag) => (
                    <Zeile
                      key={eintrag.id}
                      eintrag={eintrag}
                      laeuft={laeuft}
                      berichte={berichte}
                      onAuftrag={onAuftrag}
                      onVerwerfen={onVerwerfen}
                      onAblegen={onAblegen}
                      anmerkung={anmerkungen?.get(eintrag.id) ?? null}
                    />
                  ))}
                </Box>
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}
    </Stack>
  )
}

interface BerichteBuendel {
  zuLauf?: Map<string, AlleMeldungFelder[]>
  status?: Map<string, string>
  onStapelChat?: (laufId: string, anweisung: string) => Promise<void>
  onStapelAktion?: (laufId: string, aktion: 'pruefung' | 'publizieren') => Promise<void>
  onChat?: (id: string, anweisung: string) => Promise<void>
  onAktion?: (id: string, aktion: MeldungAktion, koerper?: MeldungAktionKoerper) => Promise<void>
  suedanflugGemeinden?: readonly { id: string; name: string }[]
  zuSuedanflug?: Map<string, AlleMeldungFelder[]>
  onSuedanflugMeldung?: (
    quoteId: string,
    gemeindeId: string,
    koerper?: MeldungErzeugenKoerper
  ) => Promise<void>
  gemeindenNachBfs?: ReadonlyMap<string, { id: string; name: string }>
  zuAbstimmung?: Map<string, AlleMeldungFelder[]>
  onAbstimmungsMeldung?: (
    abstimmungId: string,
    gemeindeId: string,
    koerper?: MeldungErzeugenKoerper
  ) => Promise<void>
  onAbstimmungStapelChat?: (abstimmungId: string, anweisung: string) => Promise<void>
  onAbstimmungStapelAktion?: (abstimmungId: string, aktion: 'pruefung' | 'publizieren') => Promise<void>
}

interface ZeileProps {
  eintrag: ZeitleistenEintrag
  laeuft: boolean
  berichte: BerichteBuendel
  onAuftrag: (eintrag: ZeitleistenEintrag) => void
  onVerwerfen: (eintrag: ZeitleistenEintrag) => void
  onAblegen?: ((eintrag: ZeitleistenEintrag, ablegen: boolean) => void) | undefined
  anmerkung?: string | null
}

/** Was sich ohne Datensatz ablegen lässt — und was dabei wiederkommt. */
const ABLEGBAR: Partial<Record<ZeitleistenEintrag['herkunft'], string>> = {
  suedanflug:
    'Legt nur diesen Monat ab. Der nächste Monat kommt wieder — und dieser auch, wenn der Flughafen ihn revidiert.',
  portal: 'Legt nur diese Änderung ab. Die nächste Änderung im Zweig kommt wieder.',
  agenda: 'Legt nur diesen Eintrag ab. Kommen neue Zahlen zum Thema, steht er wieder da.'
}

function Zeile({
  eintrag,
  laeuft,
  berichte,
  onAuftrag,
  onVerwerfen,
  onAblegen,
  anmerkung = null
}: ZeileProps) {
  const herkunft = HERKUNFT[eintrag.herkunft]
  const abgelegt = istAbgelegt(eintrag)
  const ablegbar =
    onAblegen !== undefined &&
    eintrag.datensatzId === null &&
    eintrag.datum !== null &&
    ABLEGBAR[eintrag.herkunft] !== undefined

  return (
    <Box
      component="li"
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '5.5rem 1fr', sm: '7rem 6rem 1fr' },
        alignItems: 'baseline',
        columnGap: 2,
        rowGap: 0.5,
        py: 0.75,
        borderTop: 1,
        borderColor: 'divider',
        '&:first-of-type': { borderTop: 0 }
      }}
    >
      <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {eintrag.datum === null ? '—' : formatiereDatum(eintrag.datum)}
      </Typography>

      <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
        <Chip size="small" variant="outlined" color={herkunft.farbe} label={herkunft.label} />
      </Box>

      <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
        {/* Der Titel fuehrt zu den Daten, sobald wir ihre Adresse kennen —
            nicht erst, wenn eine Meldung existiert. Ein Portal-Zweig verlinkt
            seine Seite, ein Datensatz das Portal, ein Agenda-Eintrag den
            Artikel des Amts. */}
        {eintrag.link === null ? (
          <Typography variant="body2">{eintrag.titel}</Typography>
        ) : (
          <Link
            href={eintrag.link}
            target="_blank"
            rel="noopener noreferrer"
            variant="body2"
            underline="hover"
          >
            {eintrag.titel}
          </Link>
        )}

        {anmerkung !== null && <Chip size="small" variant="outlined" label={anmerkung} />}

        <Box sx={{ flexGrow: 1 }} />

        <Aktion eintrag={eintrag} laeuft={laeuft} onAuftrag={onAuftrag} />

        {ablegbar && !abgelegt && (
          <Tooltip title={ABLEGBAR[eintrag.herkunft] ?? ''}>
            <span>
              <Button
                size="small"
                color="inherit"
                disabled={laeuft}
                onClick={() => onAblegen?.(eintrag, true)}
              >
                Vergiss es
              </Button>
            </span>
          </Tooltip>
        )}
        {ablegbar && abgelegt && (
          <Button size="small" color="inherit" disabled={laeuft} onClick={() => onAblegen?.(eintrag, false)}>
            Zurückholen
          </Button>
        )}

        {eintrag.datensatzId !== null && (
          <Tooltip title="Dauerhaft aussortieren. Auch neue Zahlen holen ihn nicht zurück.">
            <span>
              <Button size="small" color="inherit" disabled={laeuft} onClick={() => onVerwerfen(eintrag)}>
                Vergiss es
              </Button>
            </span>
          </Tooltip>
        )}
      </Stack>

      {eintrag.laufId !== null && berichte.zuLauf !== undefined && (
        <Box sx={{ gridColumn: '1 / -1', minWidth: 0 }}>
          <LaufBerichte
            meldungen={berichte.zuLauf.get(eintrag.laufId) ?? []}
            laufStatus={berichte.status?.get(eintrag.laufId) ?? null}
            laeuft={laeuft}
            onStapelChat={async (anweisung) => {
              await berichte.onStapelChat?.(eintrag.laufId as string, anweisung)
            }}
            onStapelAktion={async (aktion) => {
              await berichte.onStapelAktion?.(eintrag.laufId as string, aktion)
            }}
            onChat={async (id, anweisung) => {
              await berichte.onChat?.(id, anweisung)
            }}
            onAktion={async (id, was) => {
              await berichte.onAktion?.(id, was)
            }}
          />
        </Box>
      )}

      {eintrag.herkunft === 'suedanflug' && (
        <Box sx={{ gridColumn: '1 / -1', minWidth: 0 }}>
          <Suedanflug
            eintrag={eintrag}
            laeuft={laeuft}
            gemeinden={berichte.suedanflugGemeinden ?? []}
            meldungen={eintrag.quoteId === null ? [] : (berichte.zuSuedanflug?.get(eintrag.quoteId) ?? [])}
            onMeldung={berichte.onSuedanflugMeldung}
            onChat={berichte.onChat}
            onAktion={berichte.onAktion}
          />
        </Box>
      )}

      {eintrag.herkunft === 'abstimmung' && (
        <Box sx={{ gridColumn: '1 / -1', minWidth: 0 }}>
          <Abstimmung
            eintrag={eintrag}
            laeuft={laeuft}
            gemeindenNachBfs={berichte.gemeindenNachBfs}
            meldungen={eintrag.abstimmungIds.flatMap((id) => berichte.zuAbstimmung?.get(id) ?? [])}
            onMeldung={berichte.onAbstimmungsMeldung}
            onStapelChat={berichte.onAbstimmungStapelChat}
            onStapelAktion={berichte.onAbstimmungStapelAktion}
            onChat={berichte.onChat}
            onAktion={berichte.onAktion}
          />
        </Box>
      )}

      {/* Was der Katalog über den Datensatz sagt — damit sich das „vergiss es"
          auf etwas stützt und nicht auf den Titel allein. */}
      {eintrag.herkunft === 'datensatz' && (
        <Box sx={{ gridColumn: { xs: '1 / -1', sm: '3' } }}>
          <Typography variant="body2" color="text.secondary">
            {[
              eintrag.rhythmus === null ? null : rhythmusText(eintrag.rhythmus),
              eintrag.zeilen === null ? null : `${eintrag.zeilen.toLocaleString('de-CH')} Zeilen`,
              eintrag.beschreibung
            ]
              .filter((t): t is string => t !== null && t !== '')
              .join(' · ')
              .slice(0, 220)}
          </Typography>
        </Box>
      )}
    </Box>
  )
}

interface SuedanflugProps {
  eintrag: ZeitleistenEintrag
  laeuft: boolean
  gemeinden: readonly { id: string; name: string }[]
  meldungen: readonly AlleMeldungFelder[]
  onMeldung?: (quoteId: string, gemeindeId: string, koerper?: MeldungErzeugenKoerper) => Promise<void>
  onChat?: (id: string, anweisung: string) => Promise<void>
  onAktion?: (id: string, aktion: MeldungAktion, koerper?: MeldungAktionKoerper) => Promise<void>
}

/**
 * Was unter einer Monatszeile steht.
 *
 * Ein Knopf je betroffener Gemeinde, und sobald eine Meldung existiert, ihre
 * Karte an derselben Stelle — das Muster der Presseschau. Die Gemeinden kommen
 * aus `gemeinden.suedanflug` und nicht aus der Quelle: der Flughafen erhebt
 * eine Quote fuer sich, nicht je Gemeinde. Ist keine erfasst, sagt die Zeile
 * das, statt einen Knopf ins Leere zu zeigen.
 */
function Suedanflug({ eintrag, laeuft, gemeinden, meldungen, onMeldung, onChat, onAktion }: SuedanflugProps) {
  // Zugeklappt, wie die Berichte eines Laufs: 46 Monate mit je zwei offenen
  // Knöpfen machten die Liste unlesbar (gemessen am 22. November 2026).
  const [offen, setOffen] = useState(false)
  const quoteId = eintrag.quoteId
  if (quoteId === null) return null

  const geschrieben = gemeinden.filter((g) => meldungen.some((m) => m.gemeinde?.id === g.id)).length
  const kopf =
    gemeinden.length === 0
      ? 'Keine Südanflug-Gemeinde erfasst'
      : geschrieben === 0
        ? `Meldung erzeugen — ${gemeinden.length === 1 ? '1 Gemeinde' : `${gemeinden.length} Gemeinden`}`
        : `${geschrieben === 1 ? '1 Meldung' : `${geschrieben} Meldungen`}${
            geschrieben < gemeinden.length ? ` · ${gemeinden.length - geschrieben} noch ohne` : ''
          }`

  return (
    <Stack spacing={1} sx={{ pt: 0.5 }}>
      <Box>
        <Button
          size="small"
          variant={eintrag.vorschlag && geschrieben === 0 ? 'contained' : 'text'}
          aria-expanded={offen}
          onClick={() => setOffen(!offen)}
          sx={eintrag.vorschlag && geschrieben === 0 ? {} : { px: 0 }}
        >
          {offen ? '▾' : '▸'} {kopf}
        </Button>
      </Box>
      {offen && (
        <SuedanflugInhalt {...{ eintrag, laeuft, gemeinden, meldungen, onMeldung, onChat, onAktion }} />
      )}
    </Stack>
  )
}

function SuedanflugInhalt({
  eintrag,
  laeuft,
  gemeinden,
  meldungen,
  onMeldung,
  onChat,
  onAktion
}: SuedanflugProps) {
  const quoteId = eintrag.quoteId
  if (quoteId === null) return null

  return (
    <Stack spacing={1}>
      {eintrag.befunde.length > 0 && (
        <Typography variant="body2" color="warning.main">
          {eintrag.befunde.join(' · ')}
        </Typography>
      )}

      {gemeinden.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          Keine Gemeinde ist als Südanflug-Gemeinde erfasst. Trage sie in der Gemeinden-Karte ein.
        </Typography>
      ) : (
        <Stack spacing={1}>
          {gemeinden.map((gemeinde) => {
            const meldung = meldungen.find((m) => m.gemeinde?.id === gemeinde.id)
            if (meldung !== undefined) {
              return (
                <MeldungKarte
                  key={gemeinde.id}
                  meldung={meldung}
                  laeuft={laeuft}
                  kompakt
                  onChat={async (id, anweisung) => {
                    await onChat?.(id, anweisung)
                  }}
                  onAktion={async (id, was, koerper) => {
                    await onAktion?.(id, was, koerper)
                  }}
                />
              )
            }
            return (
              <Stack key={gemeinde.id} direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
                <Button
                  size="small"
                  variant={eintrag.vorschlag ? 'contained' : 'outlined'}
                  disabled={laeuft}
                  onClick={() => void onMeldung?.(quoteId, gemeinde.id)}
                >
                  Meldung erzeugen · {gemeinde.name}
                </Button>
                <EigeneMeldungKnopf
                  titel={`Südanflug-Quote · ${gemeinde.name}`}
                  disabled={laeuft}
                  onAbschicken={(koerper) => onMeldung?.(quoteId, gemeinde.id, koerper)}
                />
              </Stack>
            )
          })}
        </Stack>
      )}
    </Stack>
  )
}

interface AbstimmungProps {
  eintrag: ZeitleistenEintrag
  laeuft: boolean
  gemeindenNachBfs?: ReadonlyMap<string, { id: string; name: string }>
  meldungen: readonly AlleMeldungFelder[]
  onMeldung?: (abstimmungId: string, gemeindeId: string, koerper?: MeldungErzeugenKoerper) => Promise<void>
  onStapelChat?: (abstimmungId: string, anweisung: string) => Promise<void>
  onStapelAktion?: (abstimmungId: string, aktion: 'pruefung' | 'publizieren') => Promise<void>
  onChat?: (id: string, anweisung: string) => Promise<void>
  onAktion?: (id: string, aktion: MeldungAktion, koerper?: MeldungAktionKoerper) => Promise<void>
}

/**
 * Was unter einer Abstimmungszeile steht.
 *
 * Eine Zeile je Abstimmungssonntag, eine zusammenfassende Meldung je Gemeinde
 * über alle Vorlagen des Tages (seit dem 27. September 2026). Der Lauf
 * schreibt sie selbst, sobald alles ausgezählt ist; der Knopf bleibt für eine
 * Gemeinde, die er noch nicht hat.
 *
 * Ein Knopf je bespielter Gemeinde — aber nur, wo sie fertig ausgezählt ist.
 * Eine Gemeinde, die noch zählt, steht da und sagt das, statt einen Knopf zu
 * zeigen, der ohnehin 422 antworten würde: eine teilausgezählte Gemeinde ist
 * kein Zwischenstand, sondern ein Nichts. Sobald eine Meldung existiert, steht
 * ihre Karte an derselben Stelle — das Muster der Presseschau.
 */
function Abstimmung({
  eintrag,
  laeuft,
  gemeindenNachBfs,
  meldungen,
  onMeldung,
  onStapelChat,
  onStapelAktion,
  onChat,
  onAktion
}: AbstimmungProps) {
  const [grafikOffen, setGrafikOffen] = useState(false)
  const abstimmungId = eintrag.abstimmungId
  if (abstimmungId === null) return null

  // The day's graphics — the briefing image of every view as PNG, the embed
  // codes, the public pages — in a dialog of their own, read from VoteInfo,
  // not from this row.
  const tag = eintrag.datum === null ? null : eintrag.datum.slice(0, 10)
  const grafiken =
    tag === null ? null : (
      <>
        <Button size="small" onClick={() => setGrafikOffen(true)} sx={{ px: 0, minWidth: 0 }}>
          Grafiken
        </Button>
        {grafikOffen && <GrafikAusfuhr tag={tag} offen onSchliessen={() => setGrafikOffen(false)} />}
      </>
    )

  if (eintrag.abstimmungsgemeinden.length === 0) {
    return (
      <Stack spacing={0.5} sx={{ pt: 0.5 }}>
        {grafiken}
        <Typography variant="body2" color="text.secondary">
          Keine bespielte Gemeinde steht in diesem Datensatz.
        </Typography>
      </Stack>
    )
  }

  return (
    <Stack spacing={1} sx={{ pt: 0.5 }}>
      <Box>{grafiken}</Box>
      {eintrag.beschreibung !== null && eintrag.beschreibung !== '' && (
        <Typography variant="body2" color="text.secondary">
          {eintrag.beschreibung}
        </Typography>
      )}
      {meldungen.length > 0 && (
        <LaufBerichte
          meldungen={meldungen}
          laeuft={laeuft}
          anweisungLabel="Anweisung an alle Meldungen dieses Abstimmungstags"
          onStapelChat={async (anweisung) => {
            await onStapelChat?.(abstimmungId, anweisung)
          }}
          onStapelAktion={async (aktion) => {
            await onStapelAktion?.(abstimmungId, aktion)
          }}
          onChat={async (id, anweisung) => {
            await onChat?.(id, anweisung)
          }}
          onAktion={async (id, was, koerper) => {
            await onAktion?.(id, was, koerper)
          }}
        />
      )}
      {eintrag.abstimmungsgemeinden.map((gemeinde) => {
        const erfasst = gemeindenNachBfs?.get(gemeinde.bfs)
        // Wer schon eine Meldung hat, steht oben im Block „N Berichte".
        if (meldungen.some((m) => m.gemeinde?.id === erfasst?.id)) return null

        if (!gemeinde.ausgezaehlt) {
          return (
            <Typography key={gemeinde.bfs} variant="body2" color="text.secondary">
              {gemeinde.name}: zählt noch aus — es wird nichts geschrieben.
            </Typography>
          )
        }

        if (erfasst === undefined) {
          return (
            <Typography key={gemeinde.bfs} variant="body2" color="text.secondary">
              {gemeinde.name}: ausgezählt, aber nicht als Gemeinde erfasst.
            </Typography>
          )
        }

        return (
          <Stack key={gemeinde.bfs} direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            <Button
              size="small"
              variant="contained"
              disabled={laeuft}
              onClick={() => void onMeldung?.(abstimmungId, erfasst.id)}
            >
              Meldung erzeugen · {gemeinde.name}
            </Button>
            <EigeneMeldungKnopf
              titel={`Abstimmungssonntag · ${gemeinde.name}`}
              disabled={laeuft}
              onAbschicken={(koerper) => onMeldung?.(abstimmungId, erfasst.id, koerper)}
            />
          </Stack>
        )
      })}
    </Stack>
  )
}

const RHYTHMUS: Record<string, string> = {
  annual: 'jährlich',
  quarterly: 'quartalsweise',
  monthly: 'monatlich',
  weekly: 'wöchentlich',
  daily: 'täglich',
  hourly: 'stündlich',
  continuous: 'laufend',
  irregular: 'unregelmässig',
  'as needed': 'nach Bedarf',
  quinquennial: 'alle fünf Jahre',
  bidecennial: 'alle zwanzig Jahre',
  'every fifteen minutes': 'alle 15 Minuten'
}

function rhythmusText(rhythmus: string): string {
  return RHYTHMUS[rhythmus.toLowerCase()] ?? rhythmus
}

function Aktion({ eintrag, laeuft, onAuftrag }: Pick<ZeileProps, 'eintrag' | 'laeuft' | 'onAuftrag'>) {
  // Ein Eintrag mit Lauf braucht hier keinen Knopf mehr: seine Berichte stehen
  // direkt darunter und sagen selbst, wie viele es sind. Frueher sprang von
  // hier ein „Meldungen ansehen" in einen eigenen Reiter — den Umweg gibt es
  // nicht mehr.
  if (eintrag.laufId !== null) return null

  // Eine Portalzeile ist eine Meldung über den Zweig, nicht über eine Tabelle —
  // welche sich geändert hat, steht unter „alle Zweige anzeigen".
  // Seit dem 22. November 2026 trägt sie trotzdem einen Knopf: «geändert» ohne
  // Handlung war eine Zeile, mit der niemand etwas anfangen konnte. Der Dialog
  // nimmt die Adresse der Tabelle, die gemeint ist.
  if (eintrag.herkunft === 'portal') {
    return (
      <Tooltip title="Im Zweig hat sich etwas geändert. Wähle die Tabelle, aus der Meldungen entstehen sollen.">
        <span>
          <Button size="small" variant="outlined" disabled={laeuft} onClick={() => onAuftrag(eintrag)}>
            Tabelle wählen
          </Button>
        </span>
      </Tooltip>
    )
  }

  // Die Suedanflug-Zeile traegt ihre Knoepfe darunter, einen je betroffener
  // Gemeinde. Hier oben steht nur, ob eine Schwelle gerissen wurde — das ist
  // der Vorschlag, und er ist eine Markierung, keine Meldung.
  if (eintrag.herkunft === 'suedanflug') {
    if (!eintrag.vorschlag) return null
    return (
      <Tooltip title={eintrag.hinweis ?? ''}>
        <Chip size="small" color="warning" label="Schwelle überschritten" />
      </Tooltip>
    )
  }

  // Die Abstimmungszeile traegt ihre Knoepfe darunter, einen je ausgezaehlter
  // Gemeinde. Hier oben steht nur, wie weit gezaehlt ist — das sagt der
  // Hinweis, und er ist kein Fehler.
  // Ein kommender Abstimmungstag ist eine Ankündigung, noch ohne Zahlen: er
  // sagt, was die Liste des Bundes weiss und was nicht, und bietet nichts an.
  if (eintrag.herkunft === 'abstimmung' || eintrag.herkunft === 'abstimmungstermin') {
    return (
      <Typography variant="body2" color="text.disabled">
        {eintrag.hinweis ?? ''}
      </Typography>
    )
  }

  // Angekuendigt heisst: es gibt noch nichts zu schreiben. Auch dann nicht,
  // wenn der Datensatz schon zugeordnet ist — er traegt dann die Zahlen des
  // letzten Jahrgangs, und daraus eine Meldung zu erzeugen waere eine Meldung
  // ueber alte Zahlen unter neuer Ueberschrift.
  if (eintrag.datum === null) {
    return <Chip size="small" variant="outlined" color="warning" label="noch keine Daten" />
  }

  return (
    <Tooltip title={eintrag.hinweis ?? ''}>
      <span>
        <Button size="small" variant="outlined" disabled={laeuft} onClick={() => onAuftrag(eintrag)}>
          {eintrag.datensatzId === null ? 'Datensatz wählen' : 'Meldungen erzeugen'}
        </Button>
      </span>
    </Tooltip>
  )
}
