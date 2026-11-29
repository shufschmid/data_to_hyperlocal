'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react'
import Accordion from '@mui/material/Accordion'
import AccordionDetails from '@mui/material/AccordionDetails'
import AccordionSummary from '@mui/material/AccordionSummary'
import Alert from '@mui/material/Alert'
import Badge from '@mui/material/Badge'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import Stack from '@mui/material/Stack'
import Tab from '@mui/material/Tab'
import TextField from '@mui/material/TextField'
import Tabs from '@mui/material/Tabs'
import Typography from '@mui/material/Typography'
import { LIVE_FETCH_POLICY } from '@/lib/apollo'
import { sitzungsFetch } from '@/lib/marke.client'
import type { VerbrauchsBilanz } from '@/lib/verbrauch'
import {
  ANKUENDIGUNG_DATENSATZ_MUTATION,
  ANKUENDIGUNGEN_QUERY,
  DATENSAETZE_QUERY,
  DATENSATZ_VERWERFEN_MUTATION,
  DATENSATZ_WAHL_QUERY,
  GEMEINDE_AKTIV_MUTATION,
  GEMEINDEN_QUERY,
  SUEDANFLUG_QUERY,
  RADARSTANDORTE_QUERY,
  GESCHWINDIGKEITSKONTROLLEN_QUERY,
  type RadarstandorteErgebnis,
  type GeschwindigkeitskontrollenErgebnis,
  ABSTIMMUNGEN_QUERY,
  VEREINE_QUERY,
  SPIELE_QUERY,
  ALLE_MELDUNGEN_QUERY,
  MELDUNGEN_SEIT_QUERY,
  ENTSORGUNGSKALENDER_QUERY,
  ENTSORGUNGSTERMINE_QUERY,
  WOCHENBLAETTER_QUERY,
  RECHERCHEHINWEISE_QUERY,
  OFFENE_PERLEN_QUERY,
  type EntsorgungskalenderErgebnis,
  type EntsorgungstermineErgebnis,
  type WochenblaetterErgebnis,
  type RecherchehinweiseErgebnis,
  type PerlenErgebnis,
  LAEUFE_QUERY,
  PORTAL_BEOBACHTEN_MUTATION,
  ANKUENDIGUNG_ABLEGEN_MUTATION,
  PORTAL_ABLEGEN_MUTATION,
  SUEDANFLUG_ABLEGEN_MUTATION,
  type AblegenErgebnis,
  PORTAL_QUERY,
  QUELLEN_QUERY,
  WISSEN_QUERY,
  TISCHEINSTELLUNGEN_QUERY,
  type TischeinstellungenErgebnis,
  WISSEN_AKTIV_MUTATION,
  WISSEN_WIRKUNG_MUTATION,
  type WissenSchalterErgebnis,
  type AnkuendigungDatensatzErgebnis,
  type AnkuendigungenErgebnis,
  type DatensaetzeErgebnis,
  type DatensatzVerwerfenErgebnis,
  type DatensatzWahlErgebnis,
  type GemeindeAktivErgebnis,
  type GemeindenErgebnis,
  type SuedanflugErgebnis,
  type AbstimmungenErgebnis,
  type VereineErgebnis,
  type SpieleErgebnis,
  type AlleMeldungenErgebnis,
  type LaeufeErgebnis,
  type PortalBeobachtenErgebnis,
  type PortalErgebnis,
  type QuellenErgebnis,
  type WissenErgebnis,
  AMTSBLATT_QUERY,
  type AmtsblattErgebnis,
  GEMEINDEMITTEILUNGEN_QUERY,
  type GemeindemitteilungenErgebnis,
  KANTONSMITTEILUNGEN_QUERY,
  type KantonsmitteilungenErgebnis,
  SMD_BEITRAEGE_QUERY,
  type SmdBeitraegeErgebnis,
  BUSCHTELEFON_FUNDE_QUERY,
  type BuschtelefonFundeErgebnis,
  BUSCHTELEFON_QUELLEN_QUERY,
  type BuschtelefonQuellenErgebnis,
  BUSCHTELEFON_STAND_QUERY,
  type BuschtelefonStandErgebnis,
  VERANSTALTUNGEN_QUERY,
  type VeranstaltungenErgebnis,
  VERANSTALTUNGSQUELLEN_QUERY,
  type VeranstaltungsquellenErgebnis,
  SENDUNGSKANDIDATEN_QUERY,
  type SendungskandidatenErgebnis
} from '@/graphql/redaktion'
import {
  anzahlBeschaeftigt,
  bleibtAufDemTisch,
  deltaAb,
  fuegeMeldungenEin,
  istBeschaeftigt,
  meldungenNachLauf,
  meldungenNachSuedanflug,
  meldungenNachAbstimmung,
  zeitleiste,
  type ZeitleistenEintrag,
  type QuellenLaufStatus
} from '@/lib/redaktion'
import { revisionZaehlerSport, revisionZaehlerStatistik } from '@/lib/revision'
import { QuellenLauf } from './QuellenLauf'
import { Presseschau, type FormulierStatus } from './Presseschau'
import {
  BEREICHE,
  bereichsZaehler,
  bereichVon,
  zielImBereich,
  type BereichWert,
  type Werkbank,
  type Zaehler,
  type ZaehlerArt
} from '@/lib/bereiche'
import { vorschauVorbei } from '@/lib/presseschau'
import { Amtsblatt } from './Amtsblatt'
import { Gemeindeseiten } from './Gemeindeseiten'
import { Kanton } from './Kanton'
import { Smd } from './Smd'
import { Buschtelefon } from './Buschtelefon'
import { Veranstaltungen } from './Veranstaltungen'
import { SendungsDurchsicht } from './SendungsDurchsicht'
import IconButton from '@mui/material/IconButton'
import Menu from '@mui/material/Menu'
import SettingsOutlined from '@mui/icons-material/SettingsOutlined'
import MenuItem from '@mui/material/MenuItem'
import { anzahlOffen as anzahlSendungskandidaten, verarbeitungsergebnis } from '@/lib/sendungen'
import { anzahlOffen, liestUnterlagen } from '@/lib/amtsblatt'
import { anzahlOffen as anzahlMitteilungen, type GemeindeseitenLaufStatus } from '@/lib/gemeindeseiten'
import { anzahlOffen as anzahlKantonsmitteilungen, type KantonLaufStatus } from '@/lib/kanton'
import { anzahlOffen as anzahlSmdBeitraege, type SmdLaufStatus } from '@/lib/smd'
import { anzahlOffen as anzahlAnlaesse } from '@/lib/veranstaltungen'
import { anzahlArbeit as anzahlFunde, type BuschtelefonLaufStatus, type Kanal } from '@/lib/buschtelefon'
import { autoPublizieren, einstellungFuer, type AutoTisch } from '@/lib/tische'
import { AutoPubliziert } from './AutoPubliziert'
import { Eingangskorb } from './Eingangskorb'
import { eingangskorb } from '@/lib/eingang'
import { WochenblattErfassen } from './WochenblattErfassen'
import { anzahlChefredaktion } from '@/lib/archiv'
import { Chefredaktion } from './Chefredaktion'
import { Gelerntes } from './Gelerntes'
import { AuftragDialog, type AuftragZiel } from './AuftragDialog'
import { GemeindenAuswahl } from './GemeindenAuswahl'
import { Sportresultate } from './Sportresultate'
import { Entsorgung } from './Entsorgung'
import { Verkehr } from './Verkehr'
import { zaehlerVerkehr } from '@/lib/verkehr'
import { EntsorgungHinweis } from './EntsorgungHinweis'
import { ApiBlog } from './ApiBlog'
import { Wochenzahl, type WochenzahlBilanz } from './Wochenzahl'
import { AgendaErfassen } from './AgendaErfassen'
import { PortalUebersicht } from './PortalUebersicht'
import { QuellenHinweis } from './QuellenHinweis'

// The editorial workspace.
//
// The one component that fetches, kept thin so everything below it stays
// trivially testable. Reads go through Apollo; every write goes to the
// extension endpoint via a route handler, because that is where the state
// machine and the approval links live.

interface AktionErgebnis {
  /** Was der Redaktorin gesagt werden muss — null, wenn nichts zu sagen ist. */
  fehler: string | null
  /**
   * Die Sitzung ist zu Ende. Der Proxy hat die Cookies bereits verworfen, es
   * hilft also nur noch eine neue Anmeldung — und ohne dieses Signal bliebe die
   * Oberflaeche angemeldet aussehen, waehrend jede Abfrage scheitert.
   */
  sitzungBeendet: boolean
}

/**
 * Die Arbeitstische oben, und die zwei Ansichten hinter dem Zahnrad.
 *
 * `blog` ist keiner von beiden: er haengt an den zwei kleinen Links in der
 * Kopfleiste, weil er kein Arbeitstisch mit einer Aufgabe ist, sondern das
 * Ergebnis aller anderen.
 */
type Reiter =
  | 'statistik'
  | 'sport'
  | 'entsorgung'
  | 'verkehr'
  | 'wochenblaetter'
  | 'amtsblatt'
  | 'gemeindeseiten'
  | 'veranstaltungen'
  | 'kanton'
  | 'smd'
  | 'facebook'
  | 'instagram'
  | 'tiktok'
  | 'regionaljournal'
  | 'punkt6'
  | 'chefredaktion'
  | 'gemeinden'
  | 'gelerntes'
  | 'blog'

/** Was hinter dem Zahnrad liegt — Einstellungen, keine Arbeit. */
const EINSTELLUNGEN: { wert: Reiter; text: string }[] = [
  { wert: 'gemeinden', text: 'Gemeinden' },
  { wert: 'gelerntes', text: 'Gelerntes' }
]

async function aktion(pfad: string, body?: unknown): Promise<AktionErgebnis> {
  const antwort = await sitzungsFetch(`/api/redaktion/${pfad}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
  const inhalt = (await antwort.json().catch(() => null)) as {
    errors?: { message: string }[]
    data?: { hinweise?: string[]; abgelehnt?: { grund: string }[] }
  } | null

  if (!antwort.ok) {
    return {
      // Mit HTTP-Status, wenn der Server keinen Grund nennt: ein "502" heisst
      // Proxy oder Deploy dazwischen, ein "500" heisst Backend — ohne die Zahl
      // ist die Meldung nicht diagnostizierbar, und genau so eine kam vor.
      fehler: inhalt?.errors?.[0]?.message ?? `Das hat nicht geklappt (HTTP ${antwort.status}).`,
      // 401 kommt hier ausschliesslich aus dem eigenen Proxy und heisst immer
      // dasselbe: angemeldet ist niemand mehr.
      sitzungBeendet: antwort.status === 401
    }
  }

  // A 202 with nothing done is the confusing case: the request succeeded, the
  // screen does not change, and without this the button looks broken. The
  // backend already says why — it just has to reach the editor.
  const hinweise = inhalt?.data?.hinweise ?? []
  const abgelehnt = (inhalt?.data?.abgelehnt ?? []).map((a) => a.grund)
  const zusammen = [...hinweise, ...abgelehnt]

  return {
    fehler: zusammen.length > 0 ? zusammen.join(' · ') : null,
    sitzungBeendet: false
  }
}

// Der Blog ist ueber die Adresse ansteuerbar: ?gemeinde=riehen oeffnet ihn
// gefiltert. Gelesen wird einmal beim Aufbau — die Komponente rendert nur im
// Browser (AppShell prueft erst die Session), der Guard schuetzt den Test-DOM.
// Der Zaehler laeuft bis „99+“, und ein frei schwebender Badge waechst mit
// seiner Zahl nach rechts aus dem Reiter heraus: MUI setzt ihn nicht nur auf
// den `right`-Wert, sondern schiebt ihn zusaetzlich um seine halbe Breite
// (`translate(50%)`). Gemessen sind das bei „99+“ 31px statt der gesetzten 14 —
// und `MuiTab-root` kappt mit `overflow: hidden`, also war die Zahl angeschnitten.
// Jede Breite braeuchte ein anderes Polster; im Textfluss braucht sie keines.
/** Die Farbe eines Zaehlers: Arbeit blau, Falsches draussen rot, Chefredaktion orange. */
const ZAEHLER_FARBE: Record<ZaehlerArt, 'info' | 'error' | 'warning'> = {
  arbeit: 'info',
  fehler: 'error',
  chef: 'warning'
}

const ZAEHLER_IM_REITER = {
  '& .MuiBadge-badge': { position: 'static', transform: 'none', alignSelf: 'center', ml: 0.75 }
} as const

function gemeindeAusUrl(): string | null {
  if (typeof window === 'undefined') return null
  return new URLSearchParams(window.location.search).get('gemeinde')
}

function schreibeGemeindeInUrl(slug: string | null): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (slug === null) url.searchParams.delete('gemeinde')
  else url.searchParams.set('gemeinde', slug)
  window.history.replaceState(null, '', url)
}

export interface RedaktionPanelProps {
  /**
   * Die Sitzung ist zu Ende — die Huelle soll neu pruefen und das
   * Anmeldeformular zeigen. Ohne das bliebe die Ansicht angemeldet aussehen,
   * waehrend nichts mehr laedt.
   */
  onSitzungEnde?: () => void | Promise<void>
  /**
   * Der Blog kommt ueber die Kopfleiste, nicht ueber einen Reiter: er ist kein
   * Arbeitstisch mit einer Aufgabe, sondern das Ergebnis aller anderen.
   */
  blogRuf?: number
}

export function RedaktionPanel({ onSitzungEnde, blogRuf = 0 }: RedaktionPanelProps = {}) {
  const [blogGemeinde, setBlogGemeinde] = useState<string | null>(gemeindeAusUrl)
  // Mit ?gemeinde=… startet die Ansicht im Blog — das ist der Sinn des Links.
  // Namen statt Nummern: die Reihenfolge wurde zweimal umnummeriert, und jedes
  // Mal musste jede `reiter === N`-Stelle mitwandern. Ein Name bleibt gueltig,
  // wohin der Reiter auch rutscht.
  const [reiter, setReiter] = useState<Reiter>(blogGemeinde === null ? 'gemeindeseiten' : 'blog')
  // Welche Werkbank in jedem Bereich zuletzt offen war — ein Klick auf den
  // Bereich fuehrt dorthin zurueck.
  const [zuletztImBereich, setZuletztImBereich] = useState<Partial<Record<BereichWert, Werkbank>>>({})
  useEffect(() => {
    const bereich = bereichVon(reiter)
    if (bereich === null) return
    setZuletztImBereich((alt) =>
      alt[bereich.wert] === reiter ? alt : { ...alt, [bereich.wert]: reiter as Werkbank }
    )
  }, [reiter])
  const [abstimmungsTag, setAbstimmungsTag] = useState('')
  const [zahnradAnker, setZahnradAnker] = useState<HTMLElement | null>(null)

  // Von aussen aufgemacht (Kopfleiste oder ?gemeinde=…) — und wieder zu, wenn
  // die Redaktorin einen Arbeitstisch waehlt.
  useEffect(() => {
    if (blogRuf > 0) setReiter('blog')
  }, [blogRuf])
  const [kalenderWahl, setKalenderWahl] = useState<string | null>(null)
  const [fehler, setFehler] = useState<string | null>(null)
  const [sendet, setSendet] = useState(false)

  const datensaetze = useQuery<DatensaetzeErgebnis>(DATENSAETZE_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const laeufe = useQuery<LaeufeErgebnis>(LAEUFE_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const ankuendigungen = useQuery<AnkuendigungenErgebnis>(ANKUENDIGUNGEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const wissen = useQuery<WissenErgebnis>(WISSEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const tische = useQuery<TischeinstellungenErgebnis>(TISCHEINSTELLUNGEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  // Die Regler der drei benotenden Tische — der Tisch rechnet die Schwelle
  // selbst, darum liegt sie hier und nicht nur im Lauf.
  const einstellungGemeinde = einstellungFuer(tische.data?.tischeinstellungen ?? [], 'gemeinde')
  const einstellungAnlass = einstellungFuer(tische.data?.tischeinstellungen ?? [], 'veranstaltung')
  const einstellungBuschtelefon = einstellungFuer(tische.data?.tischeinstellungen ?? [], 'buschtelefon')
  const einstellungWochenblatt = einstellungFuer(tische.data?.tischeinstellungen ?? [], 'wochenblatt')
  const einstellungSmd = einstellungFuer(tische.data?.tischeinstellungen ?? [], 'smd')
  // Was der Lauf eines Tischs von sich aus publiziert hat — sichtbar und mit
  // einem Griff zurückzuziehen. Derselbe Kasten unter jedem der fünf Tische.
  const autoKasten = (tisch: AutoTisch) => (
    <AutoPubliziert
      tisch={tisch}
      meldungen={meldungenAlle}
      heute={new Date().toISOString().slice(0, 10)}
      eingeschaltet={autoPublizieren(tische.data?.tischeinstellungen ?? [], tisch)}
      laeuft={sendet}
      onZurueckziehen={async (id, kommentar) => {
        await fuehreAus(`meldungen/${id}/verwerfen`, kommentar === undefined ? undefined : { kommentar })
      }}
    />
  )
  const gemeinden = useQuery<GemeindenErgebnis>(GEMEINDEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const suedanflug = useQuery<SuedanflugErgebnis>(SUEDANFLUG_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const radarstandorte = useQuery<RadarstandorteErgebnis>(RADARSTANDORTE_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const kontrollen = useQuery<GeschwindigkeitskontrollenErgebnis>(GESCHWINDIGKEITSKONTROLLEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const abstimmungen = useQuery<AbstimmungenErgebnis>(ABSTIMMUNGEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const vereine = useQuery<VereineErgebnis>(VEREINE_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const spiele = useQuery<SpieleErgebnis>(SPIELE_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const alleMeldungen = useQuery<AlleMeldungenErgebnis>(ALLE_MELDUNGEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  // Der Vollbestand (gemessen 2'442 Meldungen, 4,7 MB) kommt EINMAL, beim Laden
  // der Seite. Danach nur noch, was sich bewegt hat: die Delta seit dem
  // juengsten Stempel im Bestand, in den Cache der grossen Abfrage eingefuegt.
  // Vorher holte jeder Klick alles neu, und der Knopf blieb so lange gesperrt.
  const apollo = useApolloClient()
  const meldungenVollLaden = alleMeldungen.refetch
  const ladeMeldungenNach = useCallback(async () => {
    const bestand = apollo.readQuery<AlleMeldungenErgebnis>({ query: ALLE_MELDUNGEN_QUERY })
    const seit = bestand === null ? null : deltaAb(bestand.meldungen)
    if (seit === null) {
      await meldungenVollLaden()
      return
    }
    const antwort = await apollo.query<AlleMeldungenErgebnis>({
      query: MELDUNGEN_SEIT_QUERY,
      variables: { seit },
      fetchPolicy: 'no-cache'
    })
    const delta = antwort.data?.meldungen ?? []
    if (delta.length === 0) return
    apollo.cache.updateQuery<AlleMeldungenErgebnis>({ query: ALLE_MELDUNGEN_QUERY }, (alt) =>
      alt === null ? alt : { ...alt, meldungen: fuegeMeldungenEin(alt.meldungen, delta) }
    )
  }, [apollo, meldungenVollLaden])
  const kalender = useQuery<EntsorgungskalenderErgebnis>(ENTSORGUNGSKALENDER_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const wochenblaetter = useQuery<WochenblaetterErgebnis>(WOCHENBLAETTER_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const recherchehinweise = useQuery<RecherchehinweiseErgebnis>(RECHERCHEHINWEISE_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const amtsblatt = useQuery<AmtsblattErgebnis>(AMTSBLATT_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const gemeindeseiten = useQuery<GemeindemitteilungenErgebnis>(GEMEINDEMITTEILUNGEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const kanton = useQuery<KantonsmitteilungenErgebnis>(KANTONSMITTEILUNGEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const smd = useQuery<SmdBeitraegeErgebnis>(SMD_BEITRAEGE_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  // Das Buschtelefon: die Funde, die Quellen (welche Gruppe heute nicht oder
  // nur halb gelesen wurde) und der Stand des Abrufs — ein Singleton.
  const buschtelefonFunde = useQuery<BuschtelefonFundeErgebnis>(BUSCHTELEFON_FUNDE_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const buschtelefonQuellen = useQuery<BuschtelefonQuellenErgebnis>(BUSCHTELEFON_QUELLEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const buschtelefonStand = useQuery<BuschtelefonStandErgebnis>(BUSCHTELEFON_STAND_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const veranstaltungen = useQuery<VeranstaltungenErgebnis>(VERANSTALTUNGEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const veranstaltungsquellen = useQuery<VeranstaltungsquellenErgebnis>(VERANSTALTUNGSQUELLEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const sendungskandidaten = useQuery<SendungskandidatenErgebnis>(SENDUNGSKANDIDATEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  // Der Perlen-Stapel der Chefredaktion: Kandidaten mit Perlen-Vorschlag,
  // deren Urteil noch aussteht — unabhängig davon, ob eine Meldung daraus
  // wurde. Sie überleben neue Ausgaben, bis die Chefin entschieden hat.
  const offenePerlen = useQuery<PerlenErgebnis>(OFFENE_PERLEN_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  // Per selected calendar, not all of them: a hundred dates times eighty-seven
  // municipalities is a table nobody looks at whole.
  const termine = useQuery<EntsorgungstermineErgebnis>(ENTSORGUNGSTERMINE_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY,
    variables: { kalender: kalenderWahl ?? '' },
    skip: kalenderWahl === null
  })
  // The PDF extraction runs detached on the server and takes minutes. While a
  // calendar reports 'liest', poll so the editor sees it finish; the termine
  // only change at the very end, so one refetch on the falling edge is enough.
  // „liest" ist das Auslesen des PDF, „schreibt" das Verfassen der
  // Erinnerungen — beides laeuft losgeloest von der Anfrage weiter und dauert
  // Minuten. Ohne Polling sah der Redaktor bis zum naechsten Neuladen nichts
  // und wusste nicht, ob er den Lauf damit abbricht.
  const wirdAusgelesen = (kalender.data?.entsorgungskalender ?? []).some(
    (eintrag) => eintrag.status === 'liest' || eintrag.status === 'schreibt'
  )
  const schreibtErinnerungen = (kalender.data?.entsorgungskalender ?? []).filter(
    (eintrag) => eintrag.status === 'schreibt'
  )
  const { startPolling, stopPolling } = kalender
  const termineNeuLaden = termine.refetch
  const warAusgelesen = useRef(false)
  useEffect(() => {
    if (warAusgelesen.current && !wirdAusgelesen) {
      void termineNeuLaden()
      // Die Erinnerungen sind das Ergebnis des Schreibens — ohne dieses
      // Nachladen stuenden sie erst beim naechsten Klick da.
      void ladeMeldungenNach()
    }
    warAusgelesen.current = wirdAusgelesen
    if (!wirdAusgelesen) return
    startPolling(10_000)
    return () => stopPolling()
  }, [wirdAusgelesen, startPolling, stopPolling, termineNeuLaden, ladeMeldungenNach])
  // Same story for the press review: fetching and inventorying an issue runs
  // detached on the server, so the tab polls while any issue reports it.
  const wirdInventarisiert = (wochenblaetter.data?.wochenblaetter ?? []).some((blatt) =>
    blatt.ausgaben.some((a) => a.status === 'liest' || a.status === 'neu')
  )
  const { startPolling: blattPollingStart, stopPolling: blattPollingStop } = wochenblaetter
  const hinweiseNeuLaden = recherchehinweise.refetch
  const warInventarisiert = useRef(false)
  useEffect(() => {
    // New research leads land at the very end of an inventory — one refetch
    // on the falling edge keeps the tab badge honest.
    if (warInventarisiert.current && !wirdInventarisiert) void hinweiseNeuLaden()
    warInventarisiert.current = wirdInventarisiert
    if (!wirdInventarisiert) return
    blattPollingStart(10_000)
    return () => blattPollingStop()
  }, [wirdInventarisiert, blattPollingStart, blattPollingStop, hinweiseNeuLaden])

  const [setzeAktiv] = useMutation<GemeindeAktivErgebnis>(GEMEINDE_AKTIV_MUTATION)
  const [schalteRegel] = useMutation<WissenSchalterErgebnis>(WISSEN_AKTIV_MUTATION)
  const [setzeWirkung] = useMutation<WissenSchalterErgebnis>(WISSEN_WIRKUNG_MUTATION)

  // Loaded with the tab, not on demand: 181 rows is one small query, and a
  // picker that has to fetch before it can offer anything feels broken.
  const datensatzWahl = useQuery<DatensatzWahlErgebnis>(DATENSATZ_WAHL_QUERY, {
    fetchPolicy: LIVE_FETCH_POLICY
  })
  const [ordneZu] = useMutation<AnkuendigungDatensatzErgebnis>(ANKUENDIGUNG_DATENSATZ_MUTATION)
  const portal = useQuery<PortalErgebnis>(PORTAL_QUERY, { fetchPolicy: LIVE_FETCH_POLICY })
  const [setzeBeobachten] = useMutation<PortalBeobachtenErgebnis>(PORTAL_BEOBACHTEN_MUTATION)
  const [verwirf] = useMutation<DatensatzVerwerfenErgebnis>(DATENSATZ_VERWERFEN_MUTATION)
  const [legeAgendaAb] = useMutation<AblegenErgebnis>(ANKUENDIGUNG_ABLEGEN_MUTATION)
  const [legePortalAb] = useMutation<AblegenErgebnis>(PORTAL_ABLEGEN_MUTATION)
  const [legeSuedanflugAb] = useMutation<AblegenErgebnis>(SUEDANFLUG_ABLEGEN_MUTATION)
  const quellen = useQuery<QuellenErgebnis>(QUELLEN_QUERY, { fetchPolicy: LIVE_FETCH_POLICY })
  const [auftragFuer, setAuftragFuer] = useState<AuftragZiel | null>(null)
  // Der Deckel der Zeitleiste; „mehr anzeigen" hebt ihn schrittweise an.

  const meldungenAlle = alleMeldungen.data?.meldungen ?? []
  // Schreiben und Ueberarbeiten laufen im Hintergrund weiter, nachdem der
  // Endpoint mit 202 geantwortet hat. Ohne dieses Polling lud die Ansicht genau
  // einmal neu — sofort, also bevor irgendetwas fertig sein konnte — und zeigte
  // danach den alten Text, bis jemand die Seite neu lud. Das sah aus wie ein
  // haengender Lauf und war keiner.
  const wirdGeschrieben = istBeschaeftigt(meldungenAlle)
  const offeneMeldungen = anzahlBeschaeftigt(meldungenAlle)
  const laeufeNeuLaden = laeufe.refetch
  const warBeschaeftigt = useRef(false)
  useEffect(() => {
    // Der Laufstatus ("bereit") dreht erst mit der letzten Meldung — ein
    // Nachladen auf der fallenden Flanke haelt die Zeitleiste ehrlich.
    if (warBeschaeftigt.current && !wirdGeschrieben) void laeufeNeuLaden()
    warBeschaeftigt.current = wirdGeschrieben
    if (!wirdGeschrieben) return
    // Die Delta, nicht der Vollbestand: der brauchte gemessen laenger als die
    // fuenf Sekunden des Takts, und die Abfragen stauten sich.
    const takt = setInterval(() => void ladeMeldungenNach().catch(() => undefined), 5_000)
    return () => clearInterval(takt)
  }, [wirdGeschrieben, ladeMeldungenNach, laeufeNeuLaden])
  const berichteZuLauf = meldungenNachLauf(meldungenAlle)
  const berichteZuSuedanflug = meldungenNachSuedanflug(meldungenAlle)
  const berichteZuAbstimmung = meldungenNachAbstimmung(meldungenAlle)
  // Die Abstimmungszeile kennt nur die BFS-Nummer; der Knopf braucht die Id
  // der erfassten Gemeinde.
  const gemeindenNachBfs = new Map(
    (gemeinden.data?.gemeinden ?? [])
      .filter((g) => g.aktiv)
      .map((g) => [String(g.bfs_nummer), { id: g.id, name: g.name }])
  )
  // Wer unter der Anflugschneise liegt, sagt die Redaktion (`gemeinden.suedanflug`)
  // und nicht die Quelle: der Flughafen erhebt eine Quote fuer sich, nicht je
  // Gemeinde.
  const suedanflugGemeinden = (gemeinden.data?.gemeinden ?? [])
    .filter((g) => g.aktiv && g.suedanflug)
    .map((g) => ({ id: g.id, name: g.name }))
  const laufStatus = new Map((laeufe.data?.laeufe ?? []).map((l) => [l.id, l.status]))

  // Der Eingangskorb von «data to hyperlocal»: dieselben Einträge wie früher
  // die Zeitleiste, nach dem sortiert, was zu tun ist (`lib/eingang.ts`).
  // Einmal gerechnet — der Zähler am Reiter und die Ansicht lesen dasselbe.
  const alleEintraege = zeitleiste(
    {
      ankuendigungen: ankuendigungen.data?.ankuendigungen ?? [],
      bereiche: portal.data?.portal_bereiche ?? [],
      datensaetze: datensaetze.data?.datensaetze ?? [],
      laeufe: laeufe.data?.laeufe ?? [],
      suedanflug: suedanflug.data?.suedanflugquoten ?? [],
      abstimmungen: abstimmungen.data?.abstimmungen ?? [],
      abstimmungstermine: abstimmungen.data?.abstimmungstermine ?? []
    },
    Number.MAX_SAFE_INTEGER
  )
  const korb = eingangskorb({
    datiert: alleEintraege.datiert,
    ohneDatum: alleEintraege.ohneDatum,
    zuLauf: berichteZuLauf,
    zuSuedanflug: berichteZuSuedanflug,
    zuAbstimmung: berichteZuAbstimmung,
    heute: new Date().toISOString().slice(0, 10)
  })
  const spielBerichte = meldungenAlle.filter((m) => m.spiel !== null)
  // Der Tisch der Redaktorin zählt, was noch Arbeit ist — dieselbe Regel wie
  // die Presseschau-Ansicht, damit Badge und Karten nie auseinanderlaufen.
  // Wie beim Kandidaten: eine uebernommene Publikation bleibt auf dem Tisch,
  // solange ihre Meldung redigiert wird — dort wird sie ja redigiert.
  const alleKandidaten = sendungskandidaten.data?.sendungskandidaten ?? []
  // Der Zaehler zaehlt nur die Vorschlaege — die Sendungen selbst sind eine
  // Durchsicht, die nie leer wird, und ihre Beitraege mitzuzaehlen machte die
  // Zahl bedeutungslos.
  const anzahlSendungOffen = (quelle: 'regionaljournal' | 'punkt6'): number =>
    anzahlSendungskandidaten(
      alleKandidaten.filter((k) => k.quelle === quelle),
      meldungenAlle
    )

  const meldungStatusJeAmtsblatt = new Map(
    meldungenAlle.flatMap((m) =>
      m.amtsblattmeldung === null ? [] : [[m.amtsblattmeldung.id, m.status] as const]
    )
  )
  const meldungStatusJeMitteilung = new Map(
    meldungenAlle.flatMap((m) =>
      m.gemeindemitteilung === null ? [] : [[m.gemeindemitteilung.id, m.status] as const]
    )
  )
  const meldungStatusJeKantonsmitteilung = new Map(
    meldungenAlle.flatMap((m) => {
      const ursprung = m.kantonsmitteilung ?? null
      return ursprung === null ? [] : [[ursprung.id, m.status] as const]
    })
  )
  const meldungStatusJeSmdBeitrag = new Map(
    meldungenAlle.flatMap((m) => {
      const ursprung = m.smd_beitrag ?? null
      return ursprung === null ? [] : [[ursprung.id, m.status] as const]
    })
  )
  // Eine lebende Meldung geht vor einer verworfenen: nach einem entfernten
  // Beitrag verwirft der Lauf den Entwurf, und ein spaeterer zaehlt.
  const meldungStatusJeFund = new Map<string, string>()
  for (const m of meldungenAlle) {
    const ursprung = m.buschtelefon_fund ?? null
    if (ursprung === null) continue
    const bisher = meldungStatusJeFund.get(ursprung.id)
    if (bisher === undefined || bisher === 'verworfen') meldungStatusJeFund.set(ursprung.id, m.status)
  }
  const meldungStatusJeAnlass = new Map(
    meldungenAlle.flatMap((m) => (m.veranstaltung === null ? [] : [[m.veranstaltung.id, m.status] as const]))
  )
  const meldungStatusJeKandidat = new Map(
    meldungenAlle.flatMap((m) => (m.kandidat === null ? [] : [[m.kandidat.id, m.status] as const]))
  )

  // Die Sendungskandidaten gehoeren hier dazu, und ihr Fehlen war sichtbar:
  // die Gemeinde-Sichtung laeuft NACH dem Verarbeiten eines Dossiers, also
  // standen die Beitraege schon da, waehrend der Vorschlag dazu erst beim
  // naechsten Laden der Seite auftauchte. Dasselbe galt fuer jeden Entscheid:
  // ein abgelehnter Kandidat verschwand erst nach einem Reload.
  const allesNeuLaden = useCallback(async () => {
    // The two municipal desks are in the list because a decision there changes
    // the row itself (entscheid), not only the Meldung — without the refetch a
    // rejected row stayed on screen until the next load.
    await Promise.all([
      laeufe.refetch(),
      ladeMeldungenNach(),
      datensaetze.refetch(),
      sendungskandidaten.refetch(),
      amtsblatt.refetch(),
      gemeindeseiten.refetch(),
      veranstaltungen.refetch(),
      kanton.refetch(),
      smd.refetch(),
      buschtelefonFunde.refetch(),
      suedanflug.refetch(),
      abstimmungen.refetch()
    ])
  }, [
    laeufe,
    ladeMeldungenNach,
    datensaetze,
    sendungskandidaten,
    amtsblatt,
    gemeindeseiten,
    veranstaltungen,
    kanton,
    smd,
    buschtelefonFunde,
    suedanflug,
    abstimmungen
  ])

  // Die Wochenzahl: einmal beim Aufbau geholt und nach jeder Aktion neu. Sie ist
  // Auskunft und kein Arbeitsmittel, darum kein Poll und kein Ladebalken --
  // schlaegt der Abruf fehl, steht die Zeile einfach nicht da.
  // Die Kosten: was die Modellaufrufe der letzten Tage kosteten, je Tisch.
  // Geholt, wenn «Gelerntes» offen ist, und auf Wunsch fuer ein anderes
  // Fenster — Auskunft, kein Poll.
  const [verbrauch, setVerbrauch] = useState<VerbrauchsBilanz | null>(null)
  const ladeVerbrauch = useCallback(async (tage: number) => {
    try {
      const antwort = await sitzungsFetch(`/api/redaktion/verbrauch?tage=${tage}`)
      if (!antwort.ok) return
      const inhalt = (await antwort.json()) as { data?: VerbrauchsBilanz }
      setVerbrauch(inhalt.data ?? null)
    } catch {
      // Eine fehlende Tabelle ist besser als eine falsche.
    }
  }, [])
  useEffect(() => {
    if (reiter === 'gelerntes') void ladeVerbrauch(7)
  }, [reiter, ladeVerbrauch])

  const [bilanz, setBilanz] = useState<WochenzahlBilanz | null>(null)
  const ladeBilanz = useCallback(async () => {
    try {
      const antwort = await sitzungsFetch('/api/redaktion/bilanz')
      if (!antwort.ok) return
      const inhalt = (await antwort.json()) as { data?: WochenzahlBilanz }
      setBilanz(inhalt.data ?? null)
    } catch {
      // Siehe oben: eine fehlende Zeile ist besser als eine falsche.
    }
  }, [])
  useEffect(() => {
    void ladeBilanz()
  }, [ladeBilanz])

  // The hand-started scrape run: state lives in the extension's process, this
  // only mirrors it. Polled while a run is under way; when it finishes, the
  // affected tabs are refetched once.
  const [quellenLaufStatus, setQuellenLaufStatus] = useState<QuellenLaufStatus | null>(null)
  const ladeQuellenLauf = useCallback(async () => {
    try {
      const antwort = await sitzungsFetch('/api/redaktion/quellen/lauf')
      if (!antwort.ok) return
      const inhalt = (await antwort.json()) as { data?: QuellenLaufStatus }
      setQuellenLaufStatus(inhalt.data ?? null)
    } catch {
      // Die Anzeige ist Komfort; ein verpasster Abruf wird beim naechsten Poll
      // nachgeholt.
    }
  }, [])
  useEffect(() => {
    void ladeQuellenLauf()
  }, [ladeQuellenLauf])
  const quellenRefetch = quellen.refetch
  const datensaetzeRefetch = datensaetze.refetch
  const ankuendigungenRefetch = ankuendigungen.refetch
  const spieleRefetch = spiele.refetch
  const warUnterwegs = useRef(false)
  useEffect(() => {
    const unterwegs = quellenLaufStatus?.laeuft === true
    if (warUnterwegs.current && !unterwegs) {
      void Promise.all([quellenRefetch(), datensaetzeRefetch(), ankuendigungenRefetch(), spieleRefetch()])
    }
    warUnterwegs.current = unterwegs
    if (!unterwegs) return
    const intervall = setInterval(() => void ladeQuellenLauf(), 10_000)
    return () => clearInterval(intervall)
  }, [
    quellenLaufStatus?.laeuft,
    ladeQuellenLauf,
    quellenRefetch,
    datensaetzeRefetch,
    ankuendigungenRefetch,
    spieleRefetch
  ])

  // «Alle Meldungen formulieren» on the Wochenblätter desk: detached in the
  // backend, polled while under way, the desk refetched once when it is over.
  const [formulierStatus, setFormulierStatus] = useState<FormulierStatus | null>(null)
  const ladeFormulierStatus = useCallback(async () => {
    try {
      const antwort = await sitzungsFetch('/api/redaktion/wochenblaetter/formulieren')
      if (!antwort.ok) return
      const inhalt = (await antwort.json()) as { data?: FormulierStatus }
      setFormulierStatus(inhalt.data ?? null)
    } catch {
      // Komfortanzeige; ein verpasster Abruf wird beim naechsten Poll nachgeholt.
    }
  }, [])
  const wochenblaetterRefetch = wochenblaetter.refetch
  const formulierAlleMeldungenRefetch = ladeMeldungenNach
  const formulierWarUnterwegs = useRef(false)
  useEffect(() => {
    const unterwegs = formulierStatus?.laeuft === true
    if (formulierWarUnterwegs.current && !unterwegs) {
      void Promise.all([wochenblaetterRefetch(), formulierAlleMeldungenRefetch()])
    }
    formulierWarUnterwegs.current = unterwegs
    if (!unterwegs) return
    const intervall = setInterval(() => void ladeFormulierStatus(), 10_000)
    return () => clearInterval(intervall)
  }, [formulierStatus?.laeuft, ladeFormulierStatus, wochenblaetterRefetch, formulierAlleMeldungenRefetch])

  // The municipal-news run, mirrored the same way: polled while under way,
  // the desk refetched once when it is over.
  const [gemeindeseitenLaufStatus, setGemeindeseitenLaufStatus] = useState<GemeindeseitenLaufStatus | null>(
    null
  )
  const ladeGemeindeseitenLauf = useCallback(async () => {
    try {
      const antwort = await sitzungsFetch('/api/redaktion/gemeindeseiten/lauf')
      if (!antwort.ok) return
      const inhalt = (await antwort.json()) as { data?: GemeindeseitenLaufStatus }
      setGemeindeseitenLaufStatus(inhalt.data ?? null)
    } catch {
      // Komfortanzeige; ein verpasster Abruf wird beim naechsten Poll nachgeholt.
    }
  }, [])
  useEffect(() => {
    void ladeGemeindeseitenLauf()
  }, [ladeGemeindeseitenLauf])
  const gemeindeseitenRefetch = gemeindeseiten.refetch
  const gemeindenRefetch = gemeinden.refetch
  const alleMeldungenRefetch = ladeMeldungenNach
  // Es ist EIN Lauf: dieselbe Operation liest die Newsseite und die Kalender
  // derselben Gemeinde. Also laedt sein Ende beide Tische neu — und die
  // Kalenderzeilen dazu, weil deren Statuszeilen dort geschrieben werden.
  const veranstaltungenRefetch = veranstaltungen.refetch
  const veranstaltungsquellenRefetch = veranstaltungsquellen.refetch
  const gemeindeseitenWarUnterwegs = useRef(false)
  useEffect(() => {
    const unterwegs = gemeindeseitenLaufStatus?.laeuft === true
    if (gemeindeseitenWarUnterwegs.current && !unterwegs) {
      void Promise.all([
        gemeindeseitenRefetch(),
        veranstaltungenRefetch(),
        veranstaltungsquellenRefetch(),
        gemeindenRefetch(),
        alleMeldungenRefetch()
      ])
    }
    gemeindeseitenWarUnterwegs.current = unterwegs
    if (!unterwegs) return
    const intervall = setInterval(() => void ladeGemeindeseitenLauf(), 10_000)
    return () => clearInterval(intervall)
  }, [
    gemeindeseitenLaufStatus?.laeuft,
    ladeGemeindeseitenLauf,
    gemeindeseitenRefetch,
    veranstaltungenRefetch,
    veranstaltungsquellenRefetch,
    gemeindenRefetch,
    alleMeldungenRefetch
  ])

  // The Kanton run, mirrored the same way: polled while under way, the desk
  // and the articles refetched once when it is over.
  const [kantonLaufStatus, setKantonLaufStatus] = useState<KantonLaufStatus | null>(null)
  const ladeKantonLauf = useCallback(async () => {
    try {
      const antwort = await sitzungsFetch('/api/redaktion/kanton/lauf')
      if (!antwort.ok) return
      const inhalt = (await antwort.json()) as { data?: KantonLaufStatus }
      setKantonLaufStatus(inhalt.data ?? null)
    } catch {
      // Komfortanzeige; ein verpasster Abruf wird beim naechsten Poll nachgeholt.
    }
  }, [])
  useEffect(() => {
    void ladeKantonLauf()
  }, [ladeKantonLauf])
  const kantonRefetch = kanton.refetch
  const kantonWarUnterwegs = useRef(false)
  useEffect(() => {
    const unterwegs = kantonLaufStatus?.laeuft === true
    if (kantonWarUnterwegs.current && !unterwegs) {
      void Promise.all([kantonRefetch(), alleMeldungenRefetch()])
    }
    kantonWarUnterwegs.current = unterwegs
    if (!unterwegs) return
    const intervall = setInterval(() => void ladeKantonLauf(), 10_000)
    return () => clearInterval(intervall)
  }, [kantonLaufStatus?.laeuft, ladeKantonLauf, kantonRefetch, alleMeldungenRefetch])

  // The Buschtelefon fetch, the same mirror. Its end reloads the finds, the
  // sources and the stand as well — the run writes all three.
  const [buschtelefonLaufStatus, setBuschtelefonLaufStatus] = useState<BuschtelefonLaufStatus | null>(null)
  const ladeBuschtelefonLauf = useCallback(async () => {
    try {
      const antwort = await sitzungsFetch('/api/redaktion/buschtelefon/lauf')
      if (!antwort.ok) return
      const inhalt = (await antwort.json()) as { data?: BuschtelefonLaufStatus }
      setBuschtelefonLaufStatus(inhalt.data ?? null)
    } catch {
      // Komfortanzeige; ein verpasster Abruf wird beim naechsten Poll nachgeholt.
    }
  }, [])
  useEffect(() => {
    void ladeBuschtelefonLauf()
  }, [ladeBuschtelefonLauf])
  const buschtelefonFundeRefetch = buschtelefonFunde.refetch
  const buschtelefonQuellenRefetch = buschtelefonQuellen.refetch
  const buschtelefonStandRefetch = buschtelefonStand.refetch
  const buschtelefonWarUnterwegs = useRef(false)
  useEffect(() => {
    const unterwegs = buschtelefonLaufStatus?.laeuft === true
    if (buschtelefonWarUnterwegs.current && !unterwegs) {
      void Promise.all([
        buschtelefonFundeRefetch(),
        buschtelefonQuellenRefetch(),
        buschtelefonStandRefetch(),
        alleMeldungenRefetch()
      ])
    }
    buschtelefonWarUnterwegs.current = unterwegs
    if (!unterwegs) return
    const intervall = setInterval(() => void ladeBuschtelefonLauf(), 10_000)
    return () => clearInterval(intervall)
  }, [
    buschtelefonLaufStatus?.laeuft,
    ladeBuschtelefonLauf,
    buschtelefonFundeRefetch,
    buschtelefonQuellenRefetch,
    buschtelefonStandRefetch,
    alleMeldungenRefetch
  ])

  // The SMD run, the same mirror: the dossiers are read and the publishers'
  // pages asked while the desk polls; one refetch when it is over.
  const [smdLaufStatus, setSmdLaufStatus] = useState<SmdLaufStatus | null>(null)
  const ladeSmdLauf = useCallback(async () => {
    try {
      const antwort = await sitzungsFetch('/api/redaktion/smd/lauf')
      if (!antwort.ok) return
      const inhalt = (await antwort.json()) as { data?: SmdLaufStatus }
      setSmdLaufStatus(inhalt.data ?? null)
    } catch {
      // Komfortanzeige; ein verpasster Abruf wird beim naechsten Poll nachgeholt.
    }
  }, [])
  useEffect(() => {
    void ladeSmdLauf()
  }, [ladeSmdLauf])
  const smdRefetch = smd.refetch
  const smdWarUnterwegs = useRef(false)
  useEffect(() => {
    const unterwegs = smdLaufStatus?.laeuft === true
    if (smdWarUnterwegs.current && !unterwegs) {
      void Promise.all([smdRefetch(), alleMeldungenRefetch()])
    }
    smdWarUnterwegs.current = unterwegs
    if (!unterwegs) return
    const intervall = setInterval(() => void ladeSmdLauf(), 10_000)
    return () => clearInterval(intervall)
  }, [smdLaufStatus?.laeuft, ladeSmdLauf, smdRefetch, alleMeldungenRefetch])

  /**
   * Fuehrt eine Aktion aus und GIBT das Problem zurueck.
   *
   * Der Rueckgabewert ist neu und hat einen gemessenen Grund: die Fehlerzeile
   * steht ganz oben an der Seite, ein „Kalender erfassen" steht weit unten in
   * der Karte einer Gemeinde. Wer dort klickte und abgewiesen wurde, sah
   * nichts — der Knopf „funktionierte nicht". Wer die Antwort braucht, wo
   * geklickt wurde, nimmt sie hier entgegen.
   */
  // `neuLaden` ist der Umfang der Aktion: die Abfragen des Tischs, den sie
  // beruehrt. Mit ihm wartet der Knopf nur auf die Meldungs-Delta und diese
  // Abfragen — ohne ihn laedt wie bisher alles neu. Gemessen am 29.11.2026:
  // jeder Klick lud zwoelf Abfragen und rund 11 MB, auch die von Tischen, an
  // denen sich nichts geaendert haben konnte.
  async function fuehreAus(
    pfad: string,
    body?: unknown,
    neuLaden?: readonly (() => Promise<unknown>)[]
  ): Promise<string | null> {
    setSendet(true)
    setFehler(null)

    try {
      const { fehler: problem, sitzungBeendet } = await aktion(pfad, body)
      if (problem !== null) setFehler(problem)
      // Neu laden hat keinen Sinn mehr, wenn niemand mehr angemeldet ist — es
      // wuerde nur drei weitere Fehlschlaege erzeugen.
      if (sitzungBeendet) {
        await onSitzungEnde?.()
        return problem
      }
      if (neuLaden === undefined) await allesNeuLaden()
      else await Promise.all([ladeMeldungenNach(), ...neuLaden.map((lade) => lade())])
      // Die Wochenzahl gehoert dazu: wer eben publiziert hat, soll es in der
      // Kopfzeile sehen und nicht erst beim naechsten Laden der Seite.
      await ladeBilanz()
      return problem
    } catch (error) {
      // Without this, a failing refetch — a broken query, a dropped connection —
      // skipped the reset below and left every button in the workspace disabled
      // for good, with nothing on screen to say why.
      const text =
        error instanceof Error
          ? `Die Ansicht konnte nicht aktualisiert werden: ${error.message}`
          : 'Die Ansicht konnte nicht aktualisiert werden.'
      setFehler(text)
      return text
    } finally {
      setSendet(false)
    }
  }

  // `gemeinden.aktiv` is plain configuration, so it goes straight to GraphQL —
  // no queue, no state machine, nothing an endpoint would add. Errors still have
  // to surface: a switch that silently springs back is worse than one that
  // refuses, because it looks like it worked.
  async function schalteGemeinden(ids: readonly string[], aktiv: boolean) {
    setSendet(true)
    setFehler(null)

    try {
      // Serial on purpose. "Alle" in the largest district is 30 writes, and
      // firing them at once buys nothing an editor would notice while making a
      // partial failure much harder to explain.
      for (const id of ids) {
        await setzeAktiv({ variables: { id, aktiv } })
      }
      await gemeinden.refetch()
    } catch (error) {
      setFehler(
        error instanceof Error
          ? `Die Gemeinde konnte nicht umgestellt werden: ${error.message}`
          : 'Die Gemeinde konnte nicht umgestellt werden.'
      )
      await gemeinden.refetch().catch(() => undefined)
    } finally {
      setSendet(false)
    }
  }

  async function ordneAn(eintragId: string, datensatzId: string | null) {
    await ordneZu({
      variables: {
        id: eintragId,
        datensatz: datensatzId === null ? null : { id: datensatzId },
        hinweis: datensatzId === null ? null : 'Von Hand zugeordnet.'
      }
    })
    await ankuendigungen.refetch()
  }

  async function schalteBereich(id: string, beobachten: boolean) {
    setSendet(true)
    setFehler(null)

    try {
      await setzeBeobachten({ variables: { id, beobachten } })
      await portal.refetch()
    } catch (error) {
      setFehler(
        error instanceof Error
          ? `Der Zweig konnte nicht umgestellt werden: ${error.message}`
          : 'Der Zweig konnte nicht umgestellt werden.'
      )
    } finally {
      setSendet(false)
    }
  }

  /**
   * „Vergiss es" für einen Eintrag OHNE Datensatz — ein Südanflug-Monat, ein
   * Portal-Zweig, ein Agenda-Eintrag. Abgelegt wird nur dieser Stand (der Tag
   * von heute steht auf der Zeile); rückt das Datum des Eintrags danach vor,
   * steht er wieder im Eingang. `ablegen: false` holt ihn zurück.
   */
  async function legeEintragAb(eintrag: ZeitleistenEintrag, ablegen: boolean) {
    setSendet(true)
    setFehler(null)
    const tag = ablegen ? new Date().toISOString().slice(0, 10) : null

    try {
      if (eintrag.herkunft === 'suedanflug' && eintrag.quoteId !== null) {
        await legeSuedanflugAb({ variables: { id: eintrag.quoteId, tag } })
        await suedanflug.refetch()
      } else if (eintrag.herkunft === 'portal') {
        await legePortalAb({ variables: { id: eintrag.id.replace('portal-', ''), tag } })
        await portal.refetch()
      } else if (eintrag.herkunft === 'agenda') {
        await legeAgendaAb({ variables: { id: eintrag.id.replace('agenda-', ''), tag } })
        await ankuendigungen.refetch()
      }
    } catch (error) {
      setFehler(
        error instanceof Error
          ? `Der Eintrag konnte nicht abgelegt werden: ${error.message}`
          : 'Der Eintrag konnte nicht abgelegt werden.'
      )
    } finally {
      setSendet(false)
    }
  }

  /**
   * „Vergiss es" — die redaktionelle Hälfte der Arbeitsteilung.
   *
   * Die Maschine sortiert aus, was mechanisch entscheidbar ist: keine
   * Gemeindeebene, tagesaktuelles Register. Was davon übrig bleibt, beurteilt
   * ein Mensch — und `ignoriert` hält, weil die tägliche Prüfung diesen Status
   * auch bei neuen Zahlen stehen lässt.
   */
  async function verwirfDatensatz(datensatzId: string, titel: string) {
    setSendet(true)
    setFehler(null)

    try {
      await verwirf({
        variables: {
          id: datensatzId,
          grund: 'Nicht relevant: von der Redaktion aussortiert.'
        }
      })
      await Promise.all([datensaetze.refetch(), datensatzWahl.refetch()])
      setFehler(`„${titel}" wird nicht mehr vorgeschlagen.`)
    } catch (error) {
      setFehler(
        error instanceof Error
          ? `Der Datensatz konnte nicht aussortiert werden: ${error.message}`
          : 'Der Datensatz konnte nicht aussortiert werden.'
      )
    } finally {
      setSendet(false)
    }
  }

  async function erfasseAnkuendigung(eintrag: {
    titel: string
    status: string
    datum: string | null
    quartal: string | null
    link: string | null
  }) {
    setSendet(true)
    setFehler(null)

    try {
      // Through the endpoint, not a mutation: it looks the agenda source up
      // itself, so the browser never has to know which id an entry belongs to —
      // and GraphQL's create input for that relation would want a whole new
      // source rather than a reference to the existing one.
      const { fehler: problem, sitzungBeendet } = await aktion('ankuendigungen', eintrag)
      if (problem !== null) setFehler(problem)
      if (sitzungBeendet) {
        await onSitzungEnde?.()
        return
      }
      await ankuendigungen.refetch()
    } catch (error) {
      setFehler(
        error instanceof Error
          ? `Der Eintrag konnte nicht erfasst werden: ${error.message}`
          : 'Der Eintrag konnte nicht erfasst werden.'
      )
    } finally {
      setSendet(false)
    }
  }

  // Die Zaehler der Werkbaenke an EINEM Ort: die zweite Zeile zeigt sie
  // einzeln, die Bereiche oben ihre Summe (`bereichsZaehler`).
  const heuteIsoTag = new Date().toISOString().slice(0, 10)
  const anzahlBuschtelefon = (kanal: Kanal) =>
    anzahlFunde(
      buschtelefonFunde.data?.buschtelefon_funde ?? [],
      kanal,
      meldungStatusJeFund,
      einstellungBuschtelefon.schwelle
    )
  const zaehler: Partial<Record<Werkbank, Zaehler>> = {
    // Rot: nicht „hier liegt Arbeit", sondern „hier steht etwas Falsches
    // draussen" — die Revisionswaechter.
    // Rot, wenn draussen etwas nicht mehr stimmt; sonst blau, was im Fach
    // «Neu» auf einen Entscheid wartet.
    statistik:
      revisionZaehlerStatistik(meldungenAlle) > 0
        ? { anzahl: revisionZaehlerStatistik(meldungenAlle), art: 'fehler' }
        : { anzahl: korb.neu.length, art: 'arbeit' },
    sport: { anzahl: revisionZaehlerSport(meldungenAlle), art: 'fehler' },
    verkehr: {
      // Neue Anlagen ohne Meldung und die neuesten Monate ohne Meldung.
      anzahl: zaehlerVerkehr(
        radarstandorte.data?.radarstandorte ?? [],
        kontrollen.data?.geschwindigkeitskontrollen ?? [],
        meldungenAlle
      ),
      art: 'arbeit'
    },
    wochenblaetter: {
      // Der Fuellstand des Tischs: Offenes und Meldungen im Redigat, ohne die
      // Vorschauen, deren Anlass vorbei ist.
      anzahl: (wochenblaetter.data?.wochenblaetter ?? [])
        .flatMap((b) => b.ausgaben)
        .flatMap((a) => a.kandidaten)
        .filter((k) => bleibtAufDemTisch(k.entscheid, meldungStatusJeKandidat.get(k.id) ?? null))
        .filter((k) => !vorschauVorbei(k, heuteIsoTag)).length,
      art: 'arbeit'
    },
    amtsblatt: {
      anzahl: anzahlOffen(amtsblatt.data?.amtsblattmeldungen ?? [], meldungStatusJeAmtsblatt),
      art: 'arbeit'
    },
    gemeindeseiten: {
      anzahl: anzahlMitteilungen(
        gemeindeseiten.data?.gemeindemitteilungen ?? [],
        meldungStatusJeMitteilung,
        einstellungGemeinde.schwelle
      ),
      art: 'arbeit'
    },
    veranstaltungen: {
      anzahl: anzahlAnlaesse(
        veranstaltungen.data?.veranstaltungen ?? [],
        meldungStatusJeAnlass,
        heuteIsoTag,
        einstellungAnlass
      ),
      art: 'arbeit'
    },
    kanton: {
      anzahl: anzahlKantonsmitteilungen(
        kanton.data?.kantonsmitteilungen ?? [],
        meldungStatusJeKantonsmitteilung
      ),
      art: 'arbeit'
    },
    smd: {
      anzahl: anzahlSmdBeitraege(
        smd.data?.smd_beitraege ?? [],
        meldungStatusJeSmdBeitrag,
        einstellungSmd.schwelle
      ),
      art: 'arbeit'
    },
    // Das Buschtelefon: ein Tisch, drei Kanaele — je Kanal die Vorschlaege
    // und was uebernommen und noch nicht fertig ist.
    facebook: { anzahl: anzahlBuschtelefon('facebook'), art: 'arbeit' },
    instagram: { anzahl: anzahlBuschtelefon('instagram'), art: 'arbeit' },
    tiktok: { anzahl: anzahlBuschtelefon('tiktok'), art: 'arbeit' },
    regionaljournal: { anzahl: anzahlSendungOffen('regionaljournal'), art: 'arbeit' },
    punkt6: { anzahl: anzahlSendungOffen('punkt6'), art: 'arbeit' },
    chefredaktion: {
      // Nur die letzten vierzehn Tage — was älter ist, liegt im Archiv des
      // Tischs und zählt nicht mehr (`lib/archiv.ts`).
      anzahl: anzahlChefredaktion(
        recherchehinweise.data?.recherchehinweise ?? [],
        offenePerlen.data?.wochenblattkandidaten ?? []
      ),
      art: 'chef'
    }
  }
  const aktiverBereich = bereichVon(reiter)
  return (
    <Stack spacing={3}>
      {schreibtErinnerungen.length > 0 && (
        <Alert severity="info" icon={<CircularProgress size={18} />}>
          {schreibtErinnerungen.length === 1
            ? `Für ${schreibtErinnerungen[0]?.gemeinde?.name ?? 'eine Gemeinde'} werden die Erinnerungen fürs Jahr geschrieben — das dauert einige Minuten. Neu laden bricht nichts ab.`
            : `Für ${schreibtErinnerungen.length} Gemeinden werden die Erinnerungen fürs Jahr geschrieben — das dauert einige Minuten. Neu laden bricht nichts ab.`}
        </Alert>
      )}

      {wirdGeschrieben && (
        <Alert severity="info" icon={<CircularProgress size={18} />}>
          {offeneMeldungen === 1
            ? 'Eine Meldung wird gerade geschrieben oder überarbeitet — die Ansicht aktualisiert sich von selbst.'
            : `${offeneMeldungen} Meldungen werden gerade geschrieben oder überarbeitet — die Ansicht aktualisiert sich von selbst.`}
        </Alert>
      )}

      {fehler !== null && (
        // Not always an error: a run that already exists arrives here too.
        <Alert severity="info" onClose={() => setFehler(null)}>
          {fehler}
        </Alert>
      )}

      {/* A failing query used to render as an empty list, which reads like "no
          articles yet" and sends you looking in the wrong place. */}
      {[
        datensaetze,
        laeufe,
        alleMeldungen,
        ankuendigungen,
        wissen,
        gemeinden,
        portal,
        quellen,
        // Without these a failing sport query rendered as "Noch keine Spiele
        // erfasst" — indistinguishable from a quiet week, and it sends you
        // looking at the connector instead of at the error.
        vereine,
        spiele
      ]
        .map((q) => q.error)
        .filter((e): e is NonNullable<typeof e> => e !== undefined)
        .slice(0, 1)
        .map((e) => (
          <Alert key="abfrage" severity="error">
            Die Daten konnten nicht geladen werden: {e.message}
          </Alert>
        ))}

      <QuellenHinweis
        quellen={quellen.data?.quellen ?? []}
        onErfassen={() => setReiter('statistik')}
        laeuft={sendet}
        onNochmals={async (lauf) => {
          // Genau der Lauf, der diese Zeile geschrieben hat — welcher das ist,
          // sagt `laufFuer` anhand des Quellentyps.
          await fuehreAus(lauf)
          if (lauf === 'quellen/lauf') await ladeQuellenLauf()
        }}
      />

      <EntsorgungHinweis
        gemeinden={gemeinden.data?.gemeinden ?? []}
        kalender={kalender.data?.entsorgungskalender ?? []}
        onErfassen={() => setReiter('entsorgung')}
      />

      <Wochenzahl bilanz={bilanz} />

      <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
        {/* Oben die fuenf Bereiche in der Reihenfolge der Redaktion, darunter
            die Werkbaenke des gewaehlten. Zehn Werkbaenke passten nicht mehr
            in eine Zeile (27.09.2026). */}
        <Tabs
          value={aktiverBereich?.wert ?? false}
          onChange={(_, v: BereichWert) => {
            const bereich = BEREICHE.find((x) => x.wert === v)
            if (bereich !== undefined) setReiter(zielImBereich(bereich, zuletztImBereich))
          }}
          variant="scrollable"
          scrollButtons="auto"
          sx={{ flexGrow: 1, minWidth: 0, '& .MuiTab-root': { minWidth: 0, px: 1.5 } }}
        >
          {BEREICHE.map((bereich) => {
            const z = bereichsZaehler(bereich, zaehler)
            return (
              <Tab
                key={bereich.wert}
                value={bereich.wert}
                label={
                  <Badge color={ZAEHLER_FARBE[z.art]} badgeContent={z.anzahl} sx={ZAEHLER_IM_REITER}>
                    {bereich.text}
                  </Badge>
                }
              />
            )
          })}
        </Tabs>

        {/* Gemeinden und Gelerntes sind Einstellungen, keine Arbeitstische —
            oben steht nur, woran jemand arbeitet. */}
        <IconButton
          aria-label="Einstellungen"
          onClick={(e) => setZahnradAnker(e.currentTarget)}
          color={EINSTELLUNGEN.some((e) => e.wert === reiter) ? 'primary' : 'default'}
        >
          <SettingsOutlined />
        </IconButton>
        <Menu anchorEl={zahnradAnker} open={zahnradAnker !== null} onClose={() => setZahnradAnker(null)}>
          {EINSTELLUNGEN.map((e) => (
            <MenuItem
              key={e.wert}
              selected={reiter === e.wert}
              onClick={() => {
                setReiter(e.wert)
                setZahnradAnker(null)
              }}
            >
              {e.text}
            </MenuItem>
          ))}
        </Menu>
      </Stack>

      {aktiverBereich !== null && aktiverBereich.werkbaenke.length > 1 && (
        <Tabs
          value={reiter}
          onChange={(_, v: Reiter) => setReiter(v)}
          variant="scrollable"
          scrollButtons="auto"
          aria-label={`Werkbänke ${aktiverBereich.text}`}
          sx={{
            minHeight: 36,
            borderBottom: 1,
            borderColor: 'divider',
            '& .MuiTab-root': { minHeight: 36, minWidth: 0, px: 1.25, py: 0.5, textTransform: 'none' }
          }}
        >
          {aktiverBereich.werkbaenke.map((werkbank) => {
            const z = zaehler[werkbank.wert]
            return (
              <Tab
                key={werkbank.wert}
                value={werkbank.wert}
                label={
                  <Badge
                    color={ZAEHLER_FARBE[z?.art ?? 'arbeit']}
                    badgeContent={z?.anzahl ?? 0}
                    sx={ZAEHLER_IM_REITER}
                  >
                    {werkbank.text}
                  </Badge>
                }
              />
            )
          })}
        </Tabs>
      )}

      {reiter === 'statistik' && (
        <Stack spacing={1}>
          <Typography variant="body2" color="text.secondary">
            Was die Quellen Neues bringen — die Publikationsagenda des Amts, die überwachten Portal-Zweige,
            data.bl.ch, die Südanflug-Quote des EuroAirport und die Abstimmungsresultate — und was daraus
            wird. Zuoberst steht, was einen Entscheid braucht: etwas daraus machen oder vergessen. Was in
            Arbeit, angekündigt, liegen geblieben oder erledigt ist, liegt darunter in eingeklappten Fächern.
          </Typography>
          {/* Nur die Abstimmungsmeldungen dieses Tischs schreibt ein Lauf von
              sich aus; steht Auto-Publish aus und ging nichts hinaus, bleibt
              der Kasten weg. */}
          {autoKasten('abstimmung')}
          {ankuendigungen.loading && <CircularProgress />}
          <Eingangskorb
            korb={korb}
            onAblegen={(eintrag, ablegen) => void legeEintragAb(eintrag, ablegen)}
            laeuft={sendet}
            berichteZuLauf={berichteZuLauf}
            laufStatus={laufStatus}
            onStapelChat={async (laufId, anweisung) => {
              await fuehreAus(`laeufe/${laufId}/chat`, { anweisung })
            }}
            onStapelAktion={async (laufId, aktion) => {
              await fuehreAus(`laeufe/${laufId}/${aktion}`)
            }}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung })
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper)
            }}
            onAuftrag={(eintrag) =>
              setAuftragFuer({
                titel: eintrag.titel,
                datensatzId: eintrag.datensatzId,
                ankuendigungId: eintrag.herkunft === 'agenda' ? eintrag.id.replace('agenda-', '') : null
              })
            }
            onVerwerfen={(eintrag) => {
              if (eintrag.datensatzId === null) return
              void verwirfDatensatz(eintrag.datensatzId, eintrag.titel)
            }}
            suedanflugGemeinden={suedanflugGemeinden}
            berichteZuSuedanflug={berichteZuSuedanflug}
            onSuedanflugMeldung={async (quoteId, gemeindeId, koerper) => {
              await fuehreAus(`suedanflug/${quoteId}/meldung`, { gemeinde: gemeindeId, ...koerper })
            }}
            gemeindenNachBfs={gemeindenNachBfs}
            berichteZuAbstimmung={berichteZuAbstimmung}
            onAbstimmungsMeldung={async (abstimmungId, gemeindeId, koerper) => {
              await fuehreAus(`abstimmungen/${abstimmungId}/meldung`, { gemeinde: gemeindeId, ...koerper })
            }}
            onAbstimmungStapelChat={async (abstimmungId, anweisung) => {
              await fuehreAus(`abstimmungen/${abstimmungId}/tag/chat`, { anweisung })
            }}
            onAbstimmungStapelAktion={async (abstimmungId, aktion) => {
              await fuehreAus(`abstimmungen/${abstimmungId}/tag/${aktion}`)
            }}
          />

          {/* Die Werkzeuge: selten gebraucht, darum unter der Arbeit und
              zugeklappt — bis zum 22. November 2026 standen das Datumsfeld und
              das Agenda-Formular über der Liste. */}
          <Accordion disableGutters>
            <AccordionSummary expandIcon={<span aria-hidden>▾</span>}>
              <Typography variant="body2">
                Werkzeuge — Agenda-Eintrag von Hand, Abstimmungsresultate holen, Portal-Zweige
              </Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={2}>
                {ankuendigungen.data?.ankuendigungen.length === 0 && (
                  <Alert severity="info">Noch keine Agenda gelesen.</Alert>
                )}
                <AgendaErfassen
                  quartale={[
                    ...new Set(
                      (ankuendigungen.data?.ankuendigungen ?? [])
                        .map((a) => a.quartal)
                        .filter((q): q is string => q !== null)
                    )
                  ].sort()}
                  laeuft={sendet}
                  onAnlegen={erfasseAnkuendigung}
                />
                {/* Der einzige Lauf, dessen Tag sich nicht wiederholt: sein
                    Flow läuft nur am Abstimmungssonntag. Das Datumsfeld ist
                    der Weg, die Kette an einem vergangenen Sonntag zu sehen
                    oder einen nachzuholen. Leer heisst heute, wie der Flow. */}
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
                  <TextField
                    size="small"
                    label="Abstimmungstag (leer = heute)"
                    placeholder="2026-09-27"
                    value={abstimmungsTag}
                    onChange={(e) => setAbstimmungsTag(e.target.value)}
                    sx={{ width: 240 }}
                  />
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={sendet}
                    onClick={async () => {
                      const tag = abstimmungsTag.trim()
                      await fuehreAus('abstimmungen/pruefen', tag === '' ? {} : { datum: tag })
                    }}
                  >
                    Abstimmungsresultate jetzt holen
                  </Button>
                </Stack>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  Alle {portal.data?.portal_bereiche.length ?? 0} Portal-Zweige
                </Typography>
                <PortalUebersicht
                  bereiche={portal.data?.portal_bereiche ?? []}
                  seiten={portal.data?.portal_seiten ?? []}
                  offen={portal.data?.offen[0]?.count.id ?? 0}
                  laeuft={sendet}
                  onBeobachten={(id, beobachten) => void schalteBereich(id, beobachten)}
                />
              </Stack>
            </AccordionDetails>
          </Accordion>

          <AuftragDialog
            ziel={auftragFuer}
            datensaetze={datensatzWahl.data?.datensaetze ?? []}
            laeuft={sendet}
            onSchliessen={() => setAuftragFuer(null)}
            onTabelle={async (url, vorgabe) => {
              const antwort = await sitzungsFetch('/api/redaktion/tabellen', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url, ...(vorgabe === '' ? {} : { vorgabe }) })
              })
              const inhalt = (await antwort.json().catch(() => null)) as {
                errors?: { message: string }[]
                data?: { datensatz: string }
              } | null

              if (!antwort.ok) {
                throw new Error(inhalt?.errors?.[0]?.message ?? 'Das hat nicht geklappt.')
              }

              // Refetched rather than assembled from the response: the picker
              // must show the same row the run will use, not a copy of it.
              const neu = await datensatzWahl.refetch()
              return neu.data?.datensaetze.find((d) => d.id === inhalt?.data?.datensatz) ?? null
            }}
            onNurZuordnen={(datensatzId) => {
              const ankuendigung = auftragFuer?.ankuendigungId ?? null
              if (ankuendigung === null) return
              void ordneAn(ankuendigung, datensatzId).catch((error: unknown) =>
                setFehler(
                  error instanceof Error
                    ? `Die Zuordnung konnte nicht gespeichert werden: ${error.message}`
                    : 'Die Zuordnung konnte nicht gespeichert werden.'
                )
              )
            }}
            onStarten={({ datensatzId, vorgabe, gemeindefeld }) => {
              const ankuendigung = auftragFuer?.ankuendigungId ?? null
              void (async () => {
                // Assignment first: if the run is refused — because one already
                // exists for this period — the correction the editor made must
                // still be there when they come back. Only an agenda row has
                // something to assign; a catalogue change is already the dataset.
                if (ankuendigung !== null) await ordneAn(ankuendigung, datensatzId)
                await fuehreAus(`datensaetze/${datensatzId}/lauf`, {
                  ...(vorgabe === '' ? {} : { vorgabe }),
                  ...(gemeindefeld === null ? {} : { gemeindefeld })
                })
                await datensatzWahl.refetch()
              })()
            }}
          />
        </Stack>
      )}

      {reiter === 'sport' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Resultate und kommende Begegnungen der erfassten Vereine — nur die erste Mannschaft je Verein,
            kein Nachwuchs und keine Testspiele. Wird täglich aus dem Match Center des Verbands nachgeführt.
          </Typography>
          <Sportresultate
            spiele={spiele.data?.spiele ?? []}
            laedt={spiele.loading}
            berichte={spielBerichte}
            laeuft={sendet}
            onMeldungenErzeugen={async () => {
              // Ueber fuehreAus, nicht an ihm vorbei: sonst bleibt der Knopf
              // stumm („Wird geschrieben …“ erschien nie) und ein Fehler
              // landete nirgends.
              await fuehreAus('spielberichte')
              await Promise.all([spiele.refetch(), ladeMeldungenNach()])
            }}
            onAllePublizieren={async () => {
              await fuehreAus('spielberichte/publizieren')
              await ladeMeldungenNach()
            }}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung })
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper)
            }}
          />
          {autoKasten('sport')}
        </Stack>
      )}

      {reiter === 'verkehr' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Was auf den Strassen gemessen wird. Die Polizei Basel-Landschaft veröffentlicht die Standorte
            ihrer Geschwindigkeitskontrollanlagen; eine neue Anlage in einer bespielten Gemeinde ist ein
            Vorschlag. Die Gemeindepolizei Reinach veröffentlicht je Monat ihre Kontrollen; die Redaktion
            rechnet die Bilanz über alle Zeilen. Beides holt der 6-Uhr-Lauf, geschrieben wird auf Knopfdruck.
          </Typography>
          <Verkehr
            standorte={radarstandorte.data?.radarstandorte ?? []}
            monate={kontrollen.data?.geschwindigkeitskontrollen ?? []}
            meldungen={meldungenAlle}
            laeuft={sendet}
            onMeldung={async (art, id, koerper) => {
              await fuehreAus(`verkehr/${art}/${id}/meldung`, koerper)
            }}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung })
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper)
            }}
          />
        </Stack>
      )}

      {reiter === 'entsorgung' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Der gedruckte Abfuhrkalender einer Gemeinde, einmal im Jahr erfasst. Daraus entstehen Erinnerungen
            an die aussergewöhnlichen Termine — Papier, Häckseldienst, Altmetall, Sonderabfälle. Die
            wöchentliche Kehrichtabfuhr bleibt bewusst aussen vor. Jede Erinnerung wird für ihren
            Newsletter-Tag geschrieben; freigegebene publiziert der Tageslauf am Vortag um 12 Uhr. Angezeigt
            werden die beiden nächsten — der Rest des Jahres liegt eine Klick weit darunter.
          </Typography>
          <Entsorgung
            gemeinden={gemeinden.data?.gemeinden ?? []}
            kalender={kalender.data?.entsorgungskalender ?? []}
            termine={termine.data?.entsorgungstermine ?? []}
            meldungen={meldungenAlle}
            gewaehlt={kalenderWahl}
            onWaehlen={setKalenderWahl}
            laeuft={sendet}
            onAnlegen={async (eingabe) => {
              await fuehreAus('entsorgung/kalender', eingabe)
              await kalender.refetch()
            }}
            onAuslesen={async (id) => {
              await fuehreAus(`entsorgung/kalender/${id}/extrahieren`)
              await Promise.all([kalender.refetch(), termine.refetch()])
            }}
            onBestaetigen={async (id, ids) => {
              await fuehreAus(
                `entsorgung/kalender/${id}/pruefen`,
                ids === undefined ? undefined : { termine: ids }
              )
              await Promise.all([kalender.refetch(), termine.refetch()])
            }}
            onMeldungen={async (id) => {
              await fuehreAus(`entsorgung/kalender/${id}/meldungen`)
              await termine.refetch()
            }}
            onFreigeben={async (id) => {
              await fuehreAus(`entsorgung/kalender/${id}/freigeben`)
            }}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung })
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper)
            }}
          />
        </Stack>
      )}

      {reiter === 'wochenblaetter' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Was die Wochenblätter exklusiv haben. Der 9-Uhr-Lauf inventarisiert jede neue Ausgabe zu
            Kandidaten, benotet sie und schreibt ab der eingestellten Stufe die kurze Meldung mit Verweis aufs
            Blatt gleich vor — abgelehnte lernen dem Inventar, was die Redaktion nicht will. Erledigtes
            verschwindet sofort vom Tisch, und mit jeder neuen Ausgabe verfallen die unentschiedenen
            Vorschläge der alten von selbst.
          </Typography>
          <Presseschau
            blaetter={wochenblaetter.data?.wochenblaetter ?? []}
            meldungen={meldungenAlle}
            laedt={wochenblaetter.loading}
            laeuft={sendet}
            schwelle={einstellungWochenblatt.schwelle}
            onPruefen={async () => {
              // The run also writes the drafts from the threshold up.
              await fuehreAus('wochenblaetter/pruefen')
              await Promise.all([wochenblaetter.refetch(), recherchehinweise.refetch(), ladeMeldungenNach()])
            }}
            onAllePublizieren={async () => {
              await fuehreAus('wochenblaetter/publizieren')
              await Promise.all([wochenblaetter.refetch(), ladeMeldungenNach()])
            }}
            onInventar={async (id) => {
              await fuehreAus(`ausgaben/${id}/inventar`)
              await Promise.all([wochenblaetter.refetch(), recherchehinweise.refetch()])
            }}
            onMeldung={async (id, koerper) => {
              await fuehreAus(`kandidaten/${id}/meldung`, koerper)
              await Promise.all([wochenblaetter.refetch(), ladeMeldungenNach()])
            }}
            onAblehnen={async (id, grund, kommentar) => {
              await fuehreAus(`kandidaten/${id}/ablehnen`, {
                grund,
                ...(kommentar === '' ? {} : { kommentar })
              })
              await wochenblaetter.refetch()
            }}
            onWeiterreichen={async (id, begruendung) => {
              await fuehreAus(`kandidaten/${id}/weiterreichen`, {
                ...(begruendung === '' ? {} : { begruendung })
              })
              await Promise.all([wochenblaetter.refetch(), recherchehinweise.refetch()])
            }}
            onGemeinde={async (id, gemeindeId) => {
              await fuehreAus(`kandidaten/${id}/gemeinde`, { gemeinde: gemeindeId })
              await wochenblaetter.refetch()
            }}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung })
            }}
            onAktion={async (id, was, koerper) => {
              // Publiziert oder verworfen heisst: weg vom Tisch. Die Karten
              // filtern über den Meldungsstatus, den fuehreAus frisch holt.
              await fuehreAus(`meldungen/${id}/${was}`, koerper)
            }}
            onTermin={async (id, eingabe) => {
              await fuehreAus(`meldungen/${id}/termin`, eingabe)
            }}
            onAlleFormulieren={async () => {
              // Ein Entwurf je offenem Vorschlag, abgeloest im Backend; der
              // Stand wird abgefragt, bis der Lauf fertig ist.
              await fuehreAus('wochenblaetter/formulieren')
              await ladeFormulierStatus()
            }}
            formulierStatus={formulierStatus}
            heute={new Date().toISOString().slice(0, 10)}
          />
        </Stack>
      )}

      {reiter === 'amtsblatt' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Was die Gemeinden amtlich publizieren — kantonal und im SHAB, über das Amtsblattportal des Bundes.
            Als einzige Quelle deckt es das ganze Gebiet ab, über die Kantonsgrenze hinweg auch Riehen. Eine
            Sichtung sortiert, was einen Blick lohnt; weggeworfen wird nichts. Zu den Vorschlägen sieht sich
            der Lauf die aufgelegten Baupläne an — bei allen anderen steht der Link da, und ein Klick holt die
            Unterlagen nach.
          </Typography>
          <Amtsblatt
            eintraege={amtsblatt.data?.amtsblattmeldungen ?? []}
            gemeinden={gemeinden.data?.gemeinden ?? []}
            meldungen={meldungenAlle}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung }, [amtsblatt.refetch])
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper, [amtsblatt.refetch])
            }}
            heute={new Date().toISOString().slice(0, 10)}
            laeuft={sendet || liestUnterlagen(amtsblatt.data?.amtsblattmeldungen ?? [])}
            onLauf={async () => {
              await fuehreAus('amtsblatt/pruefen')
            }}
            onUebernehmen={async (id, koerper) => {
              await fuehreAus(`amtsblatt/${id}/meldung`, koerper, [amtsblatt.refetch])
            }}
            onAblehnen={async (id, grund, kommentar) => {
              await fuehreAus(`amtsblatt/${id}/ablehnen`, { grund, kommentar }, [amtsblatt.refetch])
            }}
            onWeiterreichen={async (id, begruendung) => {
              await fuehreAus(`amtsblatt/${id}/weiterreichen`, { begruendung }, [
                amtsblatt.refetch,
                recherchehinweise.refetch
              ])
            }}
            onUnterlagen={async (id) => {
              await fuehreAus(`amtsblatt/${id}/unterlagen`, undefined, [amtsblatt.refetch])
            }}
            onVorgeschichte={async (id) => {
              await fuehreAus(`amtsblatt/${id}/vorgeschichte`, undefined, [amtsblatt.refetch])
            }}
          />
        </Stack>
      )}

      {reiter === 'gemeindeseiten' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Was die Gemeinden auf ihren eigenen Websites mitteilen — täglich um 13 Uhr gelesen, jede neue
            Unterseite samt verlinkten PDFs eingesammelt. Eine Sichtung sortiert, was einen Blick lohnt;
            weggeworfen wird nichts. Abfuhrtermine, die im Abfuhrkalender schon stehen, schlägt sie nicht vor
            — ein Ausfall oder eine Verschiebung schon.
          </Typography>
          <Gemeindeseiten
            schwelle={einstellungGemeinde.schwelle}
            eintraege={gemeindeseiten.data?.gemeindemitteilungen ?? []}
            lauf={gemeindeseitenLaufStatus}
            gemeinden={gemeinden.data?.gemeinden ?? []}
            meldungen={meldungenAlle}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung }, [gemeindeseiten.refetch])
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper, [gemeindeseiten.refetch])
            }}
            onTermin={async (id, eingabe) => {
              await fuehreAus(`meldungen/${id}/termin`, eingabe, [gemeindeseiten.refetch])
            }}
            heute={new Date().toISOString().slice(0, 10)}
            laeuft={sendet}
            onLauf={async () => {
              await fuehreAus('gemeindeseiten/pruefen')
              await ladeGemeindeseitenLauf()
            }}
            onUebernehmen={async (id, koerper) => {
              await fuehreAus(`gemeindeseiten/${id}/meldung`, koerper, [gemeindeseiten.refetch])
            }}
            onAblehnen={async (id, grund, kommentar) => {
              await fuehreAus(`gemeindeseiten/${id}/ablehnen`, { grund, kommentar }, [gemeindeseiten.refetch])
            }}
            onWeiterreichen={async (id, begruendung) => {
              await fuehreAus(`gemeindeseiten/${id}/weiterreichen`, { begruendung }, [
                gemeindeseiten.refetch,
                recherchehinweise.refetch
              ])
            }}
            onAllePublizieren={async () => {
              // Ein Griff statt eines Klicks je Artikel. Der Statuswaechter
              // sieht trotzdem jede Zeile einzeln — was er abweist, nennt der
              // Endpunkt mit Grund.
              await fuehreAus('gemeindeseiten/publizieren')
            }}
            onZuGemeinden={() => setReiter('gemeinden')}
          />
          {autoKasten('gemeinde')}
        </Stack>
      )}

      {reiter === 'kanton' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Was der Kanton Basel-Landschaft und seine Polizei über eine Gemeinde mitteilen — täglich um 12 Uhr
            aus den zwei Listen der Startseite gelesen, über die Datentür, die die Seite selbst ruft. Nur
            Mitteilungen, die eine Gemeinde beim Namen nennen; eine Sichtung sortiert, was einen Blick lohnt,
            und der Lauf schreibt zu jedem Vorschlag die Meldung gleich mit.
          </Typography>
          <Kanton
            eintraege={kanton.data?.kantonsmitteilungen ?? []}
            lauf={kantonLaufStatus}
            gemeinden={gemeinden.data?.gemeinden ?? []}
            meldungen={meldungenAlle}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung }, [kanton.refetch])
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper, [kanton.refetch])
            }}
            onTermin={async (id, eingabe) => {
              await fuehreAus(`meldungen/${id}/termin`, eingabe, [kanton.refetch])
            }}
            heute={new Date().toISOString().slice(0, 10)}
            laeuft={sendet}
            onLauf={async () => {
              await fuehreAus('kanton/pruefen')
              await ladeKantonLauf()
            }}
            onUebernehmen={async (id, koerper) => {
              await fuehreAus(`kanton/${id}/meldung`, koerper, [kanton.refetch])
            }}
            onAblehnen={async (id, grund, kommentar) => {
              await fuehreAus(`kanton/${id}/ablehnen`, { grund, kommentar }, [kanton.refetch])
            }}
            onWeiterreichen={async (id, begruendung) => {
              await fuehreAus(`kanton/${id}/weiterreichen`, { begruendung }, [
                kanton.refetch,
                recherchehinweise.refetch
              ])
            }}
            onAllePublizieren={async () => {
              await fuehreAus('kanton/publizieren')
            }}
          />
          {autoKasten('kanton')}
        </Stack>
      )}

      {reiter === 'smd' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Was andere Medien über eine Gemeinde schreiben — das tägliche Dossier der Schweizer
            Mediendatenbank, um 14:45 Uhr aus dem Postfach gelesen. Ein Newsblog zählt nur mit seinen neuen
            Einträgen; der Lauf sucht zu jedem Beitrag den Online-Artikel beim Verlag und sagt, wo er keinen
            fand. Eine Sichtung benotet, was einen Blick lohnt; ab der eingestellten Stufe schreibt der Lauf
            die Meldung gleich vor, in eigenen Worten.
          </Typography>
          <Smd
            eintraege={smd.data?.smd_beitraege ?? []}
            lauf={smdLaufStatus}
            schwelle={einstellungSmd.schwelle}
            gemeinden={gemeinden.data?.gemeinden ?? []}
            meldungen={meldungenAlle}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung }, [smd.refetch])
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper, [smd.refetch])
            }}
            onTermin={async (id, eingabe) => {
              await fuehreAus(`meldungen/${id}/termin`, eingabe, [smd.refetch])
            }}
            heute={new Date().toISOString().slice(0, 10)}
            laeuft={sendet}
            onLauf={async () => {
              await fuehreAus('smd/pruefen')
              await ladeSmdLauf()
            }}
            onUebernehmen={async (id, koerper) => {
              await fuehreAus(`smd/${id}/meldung`, koerper, [smd.refetch])
            }}
            onAblehnen={async (id, grund, kommentar) => {
              await fuehreAus(`smd/${id}/ablehnen`, { grund, kommentar }, [smd.refetch])
            }}
            onWeiterreichen={async (id, begruendung) => {
              await fuehreAus(`smd/${id}/weiterreichen`, { begruendung }, [
                smd.refetch,
                recherchehinweise.refetch
              ])
            }}
            onLink={async (id, url, abo) => {
              await fuehreAus(`smd/${id}/link`, { url, abo }, [smd.refetch])
            }}
            onAllePublizieren={async () => {
              await fuehreAus('smd/publizieren')
            }}
          />
        </Stack>
      )}

      {reiter === 'veranstaltungen' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Was in den Gemeinden stattfindet — aus ihren eigenen Veranstaltungskalendern, täglich um 13 Uhr im
            selben Lauf wie die Newsseiten gelesen. Eine Zeile ist ein Anlass mit allen seinen Terminen, nicht
            ein Kalendertag. Was daran eine Meldung sein könnte, rechnet der Lauf aus; die Sichtung sortiert
            und stuft nie herab, weil ein Verein oder eine Partei dahintersteht.
          </Typography>
          <Veranstaltungen
            einstellung={einstellungAnlass}
            anlaesse={veranstaltungen.data?.veranstaltungen ?? []}
            quellen={veranstaltungsquellen.data?.veranstaltungsquellen ?? []}
            gemeinden={gemeinden.data?.gemeinden ?? []}
            meldungen={meldungenAlle}
            lauf={gemeindeseitenLaufStatus}
            heute={new Date().toISOString().slice(0, 10)}
            laeuft={sendet}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung }, [veranstaltungen.refetch])
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper, [veranstaltungen.refetch])
            }}
            onTermin={async (id, eingabe) => {
              await fuehreAus(`meldungen/${id}/termin`, eingabe, [veranstaltungen.refetch])
            }}
            onLauf={async () => {
              await fuehreAus('gemeindeseiten/pruefen')
              await ladeGemeindeseitenLauf()
            }}
            onUebernehmen={async (id, koerper) => {
              await fuehreAus(`veranstaltungen/${id}/meldung`, koerper, [veranstaltungen.refetch])
            }}
            onAblehnen={async (id, grund, kommentar) => {
              await fuehreAus(`veranstaltungen/${id}/ablehnen`, { grund, kommentar }, [
                veranstaltungen.refetch
              ])
            }}
            onWeiterreichen={async (id, begruendung) => {
              await fuehreAus(`veranstaltungen/${id}/weiterreichen`, { begruendung }, [
                veranstaltungen.refetch,
                recherchehinweise.refetch
              ])
            }}
            onDauerangebot={async (id, modus) => {
              // „jetzt" legt ohne Modellaufruf einen Vorschlag an; die beiden
              // anderen Stellungen sind Einstellungen, die bleiben.
              await fuehreAus(`veranstaltungen/${id}/dauerangebot`, { modus }, [veranstaltungen.refetch])
            }}
            onZuGemeinden={() => setReiter('gemeinden')}
          />
        </Stack>
      )}

      {(reiter === 'regionaljournal' || reiter === 'punkt6') && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            {reiter === 'punkt6'
              ? 'Die Nachrichtensendung punkt6 von Telebasel, täglich aus dem SMD-Transkript geholt und gegen telebasel.ch aufgelöst — jeder Beitrag mit seinem Ausschnitt im Video.'
              : 'Das Regionaljournal Basel Baselland von SRF, täglich aus dem SMD-Transkript geholt und gegen die SRGSSR-API aufgelöst — jeder Beitrag mit seiner Stelle im Audio.'}{' '}
            Wo ein Beitrag von einer bespielten Gemeinde handelt, ist er farbig hervorgehoben und trägt die
            Entscheide: daraus wird eine Meldung, oder eben nicht.
          </Typography>
          <SendungsDurchsicht
            sendung={reiter}
            kandidaten={alleKandidaten.filter((k) => k.quelle === reiter)}
            meldungen={meldungenAlle}
            laeuft={sendet}
            // Die Antwort wird gebraucht, nicht weggeworfen: der Tisch sagt,
            // wie viele Dossiers kamen, und verarbeitet sie danach einzeln.
            onPostfach={async () => {
              const pfad = reiter === 'punkt6' ? 'punkt6-dossiers' : 'dossiers'
              const antwort = await sitzungsFetch(`/api/${pfad}/ingest`, { method: 'POST' })
              if (!antwort.ok) return null
              const inhalt = (await antwort.json().catch(() => null)) as {
                data?: { created?: number; dossierIds?: string[] }
              } | null
              return {
                created: inhalt?.data?.created ?? 0,
                dossierIds: inhalt?.data?.dossierIds ?? []
              }
            }}
            onVerarbeiten={async (dossierId) => {
              const pfad = reiter === 'punkt6' ? 'punkt6-dossiers' : 'dossiers'
              const antwort = await sitzungsFetch(`/api/${pfad}/${dossierId}/process`, { method: 'POST' })
              if (!antwort.ok) return 'fehlgeschlagen'
              const inhalt = (await antwort.json().catch(() => null)) as {
                data?: { status?: string; grund?: string }
              } | null
              return verarbeitungsergebnis(inhalt?.data)
            }}
            onMeldung={async (id, koerper) => {
              await fuehreAus(`sendungen/${id}/meldung`, koerper)
            }}
            onAblehnen={async (id, grund, kommentar) => {
              await fuehreAus(`sendungen/${id}/ablehnen`, { grund, kommentar })
            }}
            onWeiterreichen={async (id, begruendung) => {
              await fuehreAus(`sendungen/${id}/weiterreichen`, { begruendung })
            }}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung })
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper)
            }}
            onAktualisieren={allesNeuLaden}
          />
        </Stack>
      )}

      {reiter === 'chefredaktion' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Der Tisch der Chefredaktion: Recherche-Hinweise (aus Leserbriefen, vom Inventar oder von der
            Redaktion weitergereicht) und die Perlen-Frage zu Beiträgen der Wochenblätter — unabhängig davon,
            ob eine Meldung daraus wird. Beides bleibt vierzehn Tage auf dem Tisch; was älter ist, liegt im
            Archiv darunter und zählt nicht mehr.
          </Typography>
          <Chefredaktion
            hinweise={recherchehinweise.data?.recherchehinweise ?? []}
            perlen={offenePerlen.data?.wochenblattkandidaten ?? []}
            laeuft={sendet}
            onHinweisUrteil={async (id, brauchbar, kommentar) => {
              await fuehreAus(`hinweise/${id}/bewerten`, {
                brauchbar,
                ...(kommentar === '' ? {} : { kommentar })
              })
              await recherchehinweise.refetch()
            }}
            onPerle={async (id, perle, kommentar) => {
              // Das Urteil hängt am Kandidaten — ob je eine Meldung daraus
              // wurde, spielt keine Rolle. Ihr Warum ist optional.
              await fuehreAus(`kandidaten/${id}/perle`, {
                perle,
                ...(kommentar === '' ? {} : { kommentar })
              })
              await offenePerlen.refetch()
            }}
            onZurueck={async (id) => {
              // Der Ursprung liegt wieder offen auf seinem Tisch — alle drei
              // Tische neu laden, welcher es war, weiss nur der Endpoint.
              await fuehreAus(`hinweise/${id}/zurueck`)
              await Promise.all([
                recherchehinweise.refetch(),
                wochenblaetter.refetch(),
                amtsblatt.refetch(),
                gemeindeseiten.refetch(),
                veranstaltungen.refetch(),
                kanton.refetch(),
                smd.refetch(),
                buschtelefonFunde.refetch(),
                sendungskandidaten.refetch()
              ])
            }}
          />
        </Stack>
      )}

      {(reiter === 'facebook' || reiter === 'instagram' || reiter === 'tiktok') && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Was in den sozialen Netzwerken der Gemeinden steht — Beiträge aus Gruppen und Konten, vom
            Buschtelefon gesammelt und einmal am Tag freigegeben, um 12 Uhr abgeholt. Rohmaterial, kein
            Urteil: die Sichtung der Redaktion benotet, der Lauf schreibt zu jedem Vorschlag den Entwurf, und
            über jeden Fund entscheidet eine Person.
          </Typography>
          {buschtelefonFunde.error !== undefined && (
            <Alert severity="error">
              Die Funde konnten nicht geladen werden: {buschtelefonFunde.error.message}
            </Alert>
          )}
          <Buschtelefon
            kanal={reiter}
            funde={buschtelefonFunde.data?.buschtelefon_funde ?? []}
            quellen={buschtelefonQuellen.data?.buschtelefon_quellen ?? []}
            stand={buschtelefonStand.data?.buschtelefon_stand ?? null}
            lauf={buschtelefonLaufStatus}
            gemeinden={gemeinden.data?.gemeinden ?? []}
            meldungen={meldungenAlle}
            schwelle={einstellungBuschtelefon.schwelle}
            laeuft={sendet}
            onChat={async (id, anweisung) => {
              await fuehreAus(`meldungen/${id}/chat`, { anweisung }, [buschtelefonFunde.refetch])
            }}
            onAktion={async (id, was, koerper) => {
              await fuehreAus(`meldungen/${id}/${was}`, koerper, [buschtelefonFunde.refetch])
            }}
            onTermin={async (id, eingabe) => {
              await fuehreAus(`meldungen/${id}/termin`, eingabe, [buschtelefonFunde.refetch])
            }}
            onLauf={async () => {
              await fuehreAus('buschtelefon/pruefen')
              await Promise.all([
                ladeBuschtelefonLauf(),
                buschtelefonQuellen.refetch(),
                buschtelefonStand.refetch()
              ])
            }}
            onUebernehmen={async (id, koerper) => {
              await fuehreAus(`buschtelefon/${id}/meldung`, koerper, [buschtelefonFunde.refetch])
            }}
            onAblehnen={async (id, grund, kommentar) => {
              await fuehreAus(`buschtelefon/${id}/ablehnen`, { grund, kommentar }, [
                buschtelefonFunde.refetch
              ])
            }}
            onWeiterreichen={async (id, begruendung) => {
              await fuehreAus(`buschtelefon/${id}/weiterreichen`, { begruendung }, [
                buschtelefonFunde.refetch,
                recherchehinweise.refetch
              ])
            }}
            onGemeinde={async (id, gemeinde) => {
              await fuehreAus(`buschtelefon/${id}/gemeinde`, { gemeinde }, [buschtelefonFunde.refetch])
            }}
          />
          {autoKasten('buschtelefon')}
        </Stack>
      )}

      {reiter === 'blog' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Der Blog, wie der Dorfkönig ihn bekommt: die Live-Ansicht der Schnittstelle /api/v1/artikel —
            jeder publizierte Beitrag mit Rubrik, Quelle, Termin und Prüfsiegel, in der Reihenfolge und mit
            den Zahlen der Schnittstelle. Was hier nicht steht, bekommt auch der Dorfkönig nicht.
          </Typography>
          <ApiBlog
            gemeinde={blogGemeinde}
            onGemeinde={(slug) => {
              setBlogGemeinde(slug)
              schreibeGemeindeInUrl(slug)
            }}
          />
        </Stack>
      )}

      {reiter === 'gelerntes' && (
        <Gelerntes
          regeln={wissen.data?.redaktionswissen ?? []}
          hinweise={recherchehinweise.data?.recherchehinweise ?? []}
          laeuft={sendet}
          onAktiv={async (id, aktiv) => {
            await schalteRegel({ variables: { id, aktiv } })
            await wissen.refetch()
          }}
          onWirkung={async (id, wirkung) => {
            await setzeWirkung({ variables: { id, wirkung } })
            await wissen.refetch()
          }}
          onAnlegen={async (regel) => {
            await fuehreAus('wissen', regel)
            await wissen.refetch()
          }}
          tische={tische.data?.tischeinstellungen ?? []}
          onTisch={async (tisch, felder) => {
            await fuehreAus(`tische/${tisch}`, felder)
            await Promise.all([tische.refetch(), gemeindeseiten.refetch(), veranstaltungen.refetch()])
          }}
          verbrauch={verbrauch}
          onVerbrauchTage={(tage) => void ladeVerbrauch(tage)}
          onEinstellung={async (felder) => {
            await fuehreAus('modelleinstellungen', felder)
            await ladeVerbrauch(verbrauch?.tage ?? 7)
          }}
          onPreis={async (preis) => {
            await fuehreAus('modellpreise', preis)
            await ladeVerbrauch(verbrauch?.tage ?? 7)
          }}
        />
      )}

      {reiter === 'gemeinden' && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Das Redaktionsgebiet: eine Karte je Gemeinde, mit Statistik, Vereinen, Wochenblatt und
            Abfuhrkalender an einem Ort. Änderungen gelten ab dem nächsten Lauf; bereits erzeugte Meldungen
            bleiben, wie sie sind.
          </Typography>
          <QuellenLauf
            status={quellenLaufStatus}
            laeuft={sendet}
            onStarten={async () => {
              await fuehreAus('quellen/lauf')
              await ladeQuellenLauf()
            }}
          />
          {gemeinden.loading && <CircularProgress />}
          <WochenblattErfassen
            blaetter={wochenblaetter.data?.wochenblaetter ?? []}
            gemeinden={gemeinden.data?.gemeinden ?? []}
            laeuft={sendet}
            onAnlegen={async (eingabe) => {
              await fuehreAus('wochenblaetter', eingabe)
              await wochenblaetter.refetch()
            }}
          />
          <GemeindenAuswahl
            gemeinden={gemeinden.data?.gemeinden ?? []}
            vereine={vereine.data?.vereine ?? []}
            blaetter={wochenblaetter.data?.wochenblaetter ?? []}
            kalender={kalender.data?.entsorgungskalender ?? []}
            portale={quellen.data?.quellen ?? []}
            laeuft={sendet}
            onUmschalten={(id, aktiv) => schalteGemeinden([id], aktiv)}
            onGemeindeErfassen={async (eingabe) => {
              await fuehreAus('gemeinden', eingabe)
              await gemeinden.refetch()
            }}
            onVerein={async (gemeindeId, eingabe, vereinId) => {
              // Ein Endpoint statt einer Mutation: die Regel, dass swissvolley
              // und handball eine Ergebnis-Adresse brauchen, muss auch gelten,
              // wenn jemand die Zeile im Directus-Admin anfasst.
              await fuehreAus(vereinId === null ? 'vereine' : `vereine/${vereinId}`, {
                ...eingabe,
                ...(vereinId === null ? { gemeinde: gemeindeId } : {})
              })
              await vereine.refetch()
            }}
            onBlattZuordnen={async (blattId, gemeindeId, entfernen) => {
              await fuehreAus(`wochenblaetter/${blattId}/gemeinden`, {
                gemeinde: gemeindeId,
                ...(entfernen ? { entfernen: true } : {})
              })
              await wochenblaetter.refetch()
            }}
            onZumEntsorgungsTab={() => setReiter('entsorgung')}
            onPlz={async (id, plz) => {
              await fuehreAus(`gemeinden/${id}/plz`, { plz })
            }}
            onNewsUrl={async (id, url) => {
              // Der Endpoint liest die Seite, BEVOR er schreibt — eine falsche
              // Adresse scheitert hier am Formular, nicht morgen um eins.
              await fuehreAus(`gemeinden/${id}/news-url`, { news_url: url })
              await gemeinden.refetch()
            }}
            quellen={veranstaltungsquellen.data?.veranstaltungsquellen ?? []}
            onKalenderErfassen={async (gemeindeId, eingabe) => {
              // Derselbe Handel wie bei der Newsseite: der Endpunkt LIEST die
              // Seite, bevor er sie speichert, und er prueft, ob es eine
              // Veranstaltungsuebersicht ist — eine vertauschte Adresse
              // scheitert hier am Formular und nicht morgen um eins. Die
              // Antwort geht an die Karte zurueck, weil dort geklickt wurde.
              const problem = await fuehreAus('veranstaltungsquellen', {
                gemeinde: gemeindeId,
                ...eingabe
              })
              await Promise.all([veranstaltungsquellen.refetch(), ladeGemeindeseitenLauf()])
              return problem
            }}
            onKalenderSchalten={async (quelleId, aktiv) => {
              await fuehreAus(`veranstaltungsquellen/${quelleId}`, { aktiv })
              await veranstaltungsquellen.refetch()
            }}
            onKalenderLoeschen={async (quelleId) => {
              await fuehreAus(`veranstaltungsquellen/${quelleId}/loeschen`)
              await Promise.all([veranstaltungsquellen.refetch(), veranstaltungen.refetch()])
            }}
          />
        </Stack>
      )}
    </Stack>
  )
}
