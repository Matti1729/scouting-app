// Berater (Agentur) zu einem Transfermarkt-Spieler.
// Seit ca. 17.11.2026 liefert tmapi nur noch attributes.consultantAgencyId statt des Objekts consultantAgency
// (Name, Link). 0 = kein Berater, 96 = „ohne Berater“ (keine eigene Seite), 1207 = Familienangehörige. Den Namen zur Nummer
// liefert das feste Verzeichnis tm_agencies (Nummer -> Name).

export const NO_AGENT = 'kein Beratereintrag'

// Sonderfälle ohne eigene Beraterseite: TM zeigt nur den Text
// Nummern, die Transfermarkt für „kein Berater“ benutzt
const NO_AGENT_IDS = new Set(['0', '96'])

const SPECIAL_AGENCIES: Record<string, string> = {
  '1207': 'Familienangehörige',
}

export interface AgencyInfo {
  agencyId: string | null // null = kein Berater
  name: string
  url: string | null
}

const nameCache = new Map<string, { name: string; url: string | null }>()

/** Agentur-Nummer aus dem tmapi-Spieler; alte Antworten hatten noch das Objekt consultantAgency. */
export function agencyIdOf(p: any): string | null {
  const a = p?.attributes
  const raw = a?.consultantAgencyId ?? a?.consultantAgency?.id ?? null
  const id = raw == null ? null : String(raw)
  return id && !NO_AGENT_IDS.has(id) ? id : null
}

/** Namen für Agentur-Nummern aus dem festen Verzeichnis tm_agencies holen (mit Zwischenspeicher).
 *  Bis 01.01.2027 kam der Name vom zuletzt aktualisierten Spieler mit derselben Nummer. Ein einzelner
 *  falscher Eintrag hat sich so auf alle Spieler der Agentur verbreitet (2793 EMG Mundial hieß bei
 *  35 Spielern „MK Sport Consulting“). Deshalb wird NIE mehr aus Spielerzeilen abgeschrieben:
 *  steht die Nummer nicht im Verzeichnis, heißt sie „Agentur (TM <Nr>)“, bis der Name eingetragen ist. */
export async function resolveAgencyNames(supabase: any, ids: string[]): Promise<void> {
  const open: string[] = []
  for (const id of [...new Set(ids)]) {
    if (nameCache.has(id)) continue
    if (SPECIAL_AGENCIES[id]) { nameCache.set(id, { name: SPECIAL_AGENCIES[id], url: null }); continue }
    open.push(id)
  }
  for (let i = 0; i < open.length; i += 200) {
    const part = open.slice(i, i + 200)
    const { data, error } = await supabase.from('tm_agencies').select('agency_id, name, url').in('agency_id', part)
    // Verzeichnis nicht lesbar: lieber abbrechen als tausende Spieler auf „Agentur (TM …)“ umzuschreiben
    if (error) throw new Error(`Agenturverzeichnis nicht lesbar: ${error.message}`)
    const found = new Map((data || []).map((r: any) => [String(r.agency_id), r]))
    for (const id of part) {
      const hit: any = found.get(id)
      const url = hit?.url || `https://www.transfermarkt.de/-/beraterfirma/berater/${id}`
      // Unbekannte Agentur: Nummer zeigen, Link führt trotzdem zur Beraterseite
      nameCache.set(id, { name: hit?.name || `Agentur (TM ${id})`, url })
    }
  }
}

/** Berater eines tmapi-Spielers; vorher resolveAgencyNames für alle Nummern aufrufen. */
export function agencyOf(p: any): AgencyInfo {
  const id = agencyIdOf(p)
  if (!id) return { agencyId: null, name: NO_AGENT, url: null }
  const hit = nameCache.get(id)
  return { agencyId: id, name: hit?.name || `Agentur (TM ${id})`, url: hit?.url ?? null }
}
