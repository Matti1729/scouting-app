// dfb-sync: DFB-Termine (U15–U21 Männer) + zugehörige Kader täglich von dfb.de
// abgleichen und in scouting_matches / scouting_lineups spiegeln.
//
// - Termine werden über einen stabilen source_key (Jahrgang|Startdatum|Titel)
//   angelegt bzw. aktualisiert (kein Löschen/Neuanlegen → IDs bleiben stabil,
//   Berichte/Notizen hängen weiter am richtigen Spiel).
// - Zukünftige DFB-Termine, die auf dfb.de verschwunden sind, werden gelöscht.
//   Vergangene bleiben als Archiv.
// - Kader (Datencenter-Tabelle oder PDF unter "Weitere Kader") werden dem/den
//   Termin(en) mit überlappendem Zeitraum zugeordnet und als Aufstellung (team
//   'home') gespeichert; Änderungen per Hash erkannt, Spieler per Name
//   abgeglichen (bestehende Zeilen bleiben erhalten → lineup_player_id stabil).
//
// Aufruf: POST /dfb-sync            → voller Lauf (Cron täglich)
//         GET  /dfb-sync?dry=1      → nur parsen, nichts schreiben
//         ?age=16                   → nur ein Jahrgang
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getDocumentProxy } from 'npm:unpdf@0.12.1'
import {
  AGES, termineUrl, teamUrl, parseTerminePage, parseTeamPage, kaderMatchesTermin,
  parsePeopleListHtml, parseKaderPdfItems, kaderHash,
  seasonplanUrl, parseSeasonplanHtml, parseMatchLineupHtml, stripNationalTeamSuffix,
  DfbLineupPlayer,
  type DfbKaderPlayer, type DfbKaderSource, type DfbTermin, type PdfTextItem,
} from './parse.ts'
import { denyUnlessAccess } from '../_shared/access.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    status,
  })
}

async function fetchText(url: string): Promise<string> {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': '*/*' } })
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`)
  return await r.text()
}
async function fetchJson(url: string): Promise<any> {
  return JSON.parse(await fetchText(url))
}

// Eingescannte Listen (DFB-Dateien seit Herbst 2026 teils reine Bilder) liest Claude. Ein Aufruf
// dauert bis zu ~30 s, deshalb je Lauf begrenzt; der Rest kommt beim nächsten Lauf dran.
const ANTHROPIC_API_KEY = Deno.env.get('ANTHROPIC_API_KEY') || ''
const SCAN_MODEL = 'claude-opus-5-5'
let scansLeft = 3

const SCAN_SCHEMA = {
  type: 'object',
  properties: {
    players: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nachname: { type: 'string' },
          vorname: { type: 'string' },
          verein: { type: 'string' },
          abschnitt: { type: 'string', enum: ['torhueter', 'feldspieler', 'auf_abruf'] },
        },
        required: ['nachname', 'vorname', 'verein', 'abschnitt'],
        additionalProperties: false,
      },
    },
  },
  required: ['players'],
  additionalProperties: false,
}

/** Eingescannte Kaderliste per Claude lesen (Laufnummern werden wie beim Text-PDF nicht übernommen) */
async function readKaderScan(buf: Uint8Array): Promise<DfbKaderPlayer[]> {
  if (!ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY fehlt')
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
    },
    body: JSON.stringify({
      model: SCAN_MODEL,
      max_tokens: 8000,
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCAN_SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: btoa(bin) } },
          { type: 'text', text: 'Das ist eine Kaderliste des DFB. Übertrage jeden Spieler genau wie gedruckt (Nachname, Vorname, Verein, auch Sonderzeichen). abschnitt ist die Überschrift, unter der er steht: TORHÜTER, FELDSPIELER oder AUF ABRUF. Trainer und Betreuer gehören nicht dazu.' },
        ],
      }],
    }),
  })
  if (!r.ok) throw new Error(`Anthropic HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`)
  const msg = await r.json()
  if (msg.stop_reason !== 'end_turn') throw new Error(`Anthropic stop_reason ${msg.stop_reason}`)
  const text = (msg.content || []).find((c: any) => c.type === 'text')?.text || '{}'
  return (JSON.parse(text).players || []).map((p: any): DfbKaderPlayer => ({
    nummer: null,
    vorname: p.vorname,
    name: p.nachname,
    club: p.verein || null,
    isGoalkeeper: p.abschnitt === 'torhueter',
    onCall: p.abschnitt === 'auf_abruf',
    profileUrl: null,
    games: null,
    goals: null,
    birthDate: null,
  }))
}

/** Kader-PDF → Spieler (Text-Items mit Koordinaten, Seiten per y-Offset getrennt) */
async function loadKaderPdf(url: string): Promise<DfbKaderPlayer[]> {
  const r = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`)
  const buf = new Uint8Array(await r.arrayBuffer())
  // Kopie: pdf.js übernimmt den Puffer, readKaderScan braucht ihn danach noch
  const doc = await getDocumentProxy(buf.slice())
  const items: PdfTextItem[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const tc = await page.getTextContent()
    for (const it of tc.items as any[]) {
      if (typeof it.str !== 'string') continue
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5] - p * 10000 })
    }
  }
  const players = parseKaderPdfItems(items)
  if (players.length >= 5 || scansLeft <= 0) return players
  scansLeft--
  return await readKaderScan(buf)
}

async function loadKader(src: DfbKaderSource): Promise<DfbKaderPlayer[]> {
  if (src.kind === 'datencenter') return parsePeopleListHtml(await fetchText(src.url))
  return await loadKaderPdf(src.url)
}

const normName = (s: string) =>
  (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const playerKey = (name: string, vorname: string) => `${normName(name)}|${normName(vorname)}`

/**
 * Aufstellung eines DFB-Termins mit dem Kader abgleichen:
 * vorhandene Spieler (gleicher Name) aktualisieren, neue einfügen, nur
 * DFB-stämmige Zeilen entfernen, die nicht mehr im Kader stehen.
 */
type KaderChanges = { added: string[]; removed: string[]; toKader: string[]; toAbruf: string[] }

/** Kader-Änderung eines anstehenden Lehrgangs/Turniers als Telegram-Text */
function kaderChangeText(age: string, title: string, c: KaderChanges, src?: string): string | null {
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const block = (head: string, list: string[]) => list.length ? `\n<b>${head}</b>\n${list.map((n) => `• ${esc(n)}`).join('\n')}` : ''
  const body = block('Neu im Kader', c.added) + block('Nicht mehr dabei', c.removed)
    + block('Von Abruf in den Kader', c.toKader) + block('Jetzt auf Abruf', c.toAbruf)
  // Link zur Kaderliste (Matti 2026-12-17): PDF direkt, sonst die Team-Seite des Jahrgangs auf dfb.de
  const url = src && /^https:\/\/assets\.dfb\.de\//.test(src) ? src : `https://www.dfb.de/maenner/nationalmannschaften/u-${age.replace(/\D/g, '')}/team`
  const link = `\n\n👉 <a href="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">Zur Kaderliste</a>`
  return body ? `🇩🇪 <b>${age} Kader geändert</b>\n${esc(title)}${body}${link}` : null
}

/** Hinweis an Matti (Telegram, wie sync-own-matches) */
async function notifyMatti(sb: SupabaseClient, text: string): Promise<string | null> {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!token) return 'TELEGRAM_BOT_TOKEN fehlt'
  const { data } = await sb.from('advisor_telegram_links').select('telegram_chat_id').eq('advisor_id', '892d4dbc-3c5b-4908-9735-ac0ca3794dfc')
  for (const l of data || []) {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: Number(l.telegram_chat_id), text, parse_mode: 'HTML', disable_web_page_preview: true }),
    })
    if (!r.ok) return `Telegram HTTP ${r.status}`
  }
  return null
}

async function syncLineup(
  sb: SupabaseClient,
  matchId: string,
  players: DfbKaderPlayer[],
  jahrgang: string | null,
): Promise<{ inserted: number; updated: number; deleted: number; changes: KaderChanges }> {
  const { data: existing, error } = await sb
    .from('scouting_lineups')
    .select('id, name, vorname, source, club, nummer, is_goalkeeper, jahrgang, birth_date, dfb_games, dfb_goals, dfb_profile_url, dfb_on_call')
    .eq('match_id', matchId)
  if (error) throw error
  const byKey = new Map<string, any>()
  for (const row of existing || []) byKey.set(playerKey(row.name, row.vorname || ''), row)
  // Die App kürzt Vornamen beim Transfermarkt-Abgleich ("Jasper Fynn" -> "Jasper"): dann über
  // das DFB-Profil bzw. Nachname + ersten Vornamen zuordnen, sonst Löschen + Neuanlage je Lauf
  const byProfile = new Map<string, any>()
  const byLoose = new Map<string, any>()
  const looseKey = (name: string, vorname: string) => `${normName(name)}|${normName((vorname || '').split(/\s+/)[0] || '')}`
  for (const row of existing || []) {
    if (row.dfb_profile_url) byProfile.set(row.dfb_profile_url, row)
    byLoose.set(looseKey(row.name, row.vorname || ''), row)
  }
  const matchedIds = new Set<string>()

  const seen = new Set<string>()
  const inserts: any[] = []
  let updated = 0
  const changes: KaderChanges = { added: [], removed: [], toKader: [], toAbruf: [] }
  const label = (vorname: string | null, name: string, club: string | null) =>
    `${[vorname, name].filter(Boolean).join(' ')}${club ? ` (${club})` : ''}`
  for (const p of players) {
    const key = playerKey(p.name, p.vorname)
    if (seen.has(key)) continue
    seen.add(key)
    const ex = byKey.get(key) || (p.profileUrl ? byProfile.get(p.profileUrl) : undefined) || byLoose.get(looseKey(p.name, p.vorname))
    if (ex) matchedIds.add(ex.id)
    const birth = p.birthDate ? p.birthDate.split('.').reverse().join('-') : null
    if (ex) {
      const patch: any = {}
      if (p.club && ex.club !== p.club) patch.club = p.club
      // Rückennummer nur aus dem Kader übernehmen, wenn noch keine (Aufstellung) gesetzt ist
      if (p.nummer && (ex.nummer || null) !== p.nummer) patch.nummer = p.nummer
      if (p.isGoalkeeper !== !!ex.is_goalkeeper) patch.is_goalkeeper = p.isGoalkeeper
      if (!!p.onCall !== !!ex.dfb_on_call) {
        patch.dfb_on_call = !!p.onCall
        ;(p.onCall ? changes.toAbruf : changes.toKader).push(label(p.vorname, p.name, p.club))
      }
      if (!ex.jahrgang && jahrgang) patch.jahrgang = jahrgang
      if (!ex.birth_date && birth) patch.birth_date = birth
      if (p.games != null && ex.dfb_games !== p.games) patch.dfb_games = p.games
      if (p.goals != null && ex.dfb_goals !== p.goals) patch.dfb_goals = p.goals
      if (p.profileUrl && ex.dfb_profile_url !== p.profileUrl) patch.dfb_profile_url = p.profileUrl
      if (!ex.source) patch.source = 'dfb'
      if (Object.keys(patch).length) {
        const { error: ue } = await sb.from('scouting_lineups').update(patch).eq('id', ex.id)
        if (ue) throw ue
        updated++
      }
    } else {
      changes.added.push(`${label(p.vorname, p.name, p.club)}${p.onCall ? ' · auf Abruf' : ''}`)
      inserts.push({
        match_id: matchId,
        team: 'home',
        is_starter: true,
        nummer: p.nummer,
        vorname: p.vorname || null,
        name: p.name,
        jahrgang,
        birth_date: birth,
        is_goalkeeper: p.isGoalkeeper,
        dfb_on_call: !!p.onCall,
        club: p.club,
        source: 'dfb',
        dfb_games: p.games,
        dfb_goals: p.goals,
        dfb_profile_url: p.profileUrl,
      })
    }
  }
  if (inserts.length) {
    const { error: ie } = await sb.from('scouting_lineups').insert(inserts)
    if (ie) throw ie
  }
  const toDelete = (existing || [])
    .filter((r) => r.source === 'dfb' && !matchedIds.has(r.id))
    .map((r) => r.id)
  for (const r of existing || []) {
    if (r.source === 'dfb' && !matchedIds.has(r.id)) changes.removed.push(label(r.vorname, r.name, r.club))
  }
  if (toDelete.length) {
    const { error: de } = await sb.from('scouting_lineups').delete().in('id', toDelete)
    if (de) throw de
  }
  return { inserted: inserts.length, updated, deleted: toDelete.length, changes }
}

// ---------------------------------------------------------------------------
// Geokodierung der Spielorte (Karte). Bekannte DFB-Sportschulen fest, sonst
// Nominatim (1 Anfrage/s, UA Pflicht). Reine Ländernamen → kein Marker.
// ---------------------------------------------------------------------------
const KNOWN_VENUES: Array<[RegExp, { lat: number; lng: number }]> = [
  [/dfb-?campus/i, { lat: 50.0830, lng: 8.6514 }],                    // Frankfurt
  [/wedau|^duisburg$/i, { lat: 51.4033, lng: 6.7786 }],               // Sportschule Wedau
  [/sch[oö]neck/i, { lat: 48.9980, lng: 8.4898 }],                    // Sportschule Schöneck, Karlsruhe
  [/^leipzig$|sportschule leipzig|egidius/i, { lat: 51.3690, lng: 12.4290 }], // Sportschule Egidius Braun
  [/oberhaching/i, { lat: 48.0368, lng: 11.5907 }],
  [/kaiserau/i, { lat: 51.5760, lng: 7.6137 }],                       // Kamen
  [/gr[uü]nberg/i, { lat: 50.5867, lng: 8.9750 }],
  [/malente/i, { lat: 54.1607, lng: 10.5611 }],                       // Uwe Seeler Fußball Park
  [/herzogenaurach/i, { lat: 49.5738, lng: 10.8926 }],
  [/emirhan|belek/i, { lat: 36.8633, lng: 31.0578 }],                 // Antalya/Belek
  [/sch[uü]co ?arena/i, { lat: 52.0320, lng: 8.5168 }],               // Bielefeld
]
const COUNTRY_ONLY = /^(deutschland|türkei|tuerkei|spanien|portugal|lettland|malta|italien|tschechien|österreich|polen|griechenland|frankreich|england|niederlande|belgien|schweiz|dänemark|schweden|norwegen|kroatien|serbien|ungarn|slowakei|slowenien|ukraine|georgien|israel|aserbaidschan|litauen|nordirland|finnland|wales|tunesien|usa|japan)$/i

const geoCache = new Map<string, { lat: number; lng: number } | null>()
let lastNominatim = 0
async function nominatim(q: string): Promise<{ lat: number; lng: number } | null> {
  const wait = 1100 - (Date.now() - lastNominatim)
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastNominatim = Date.now()
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1&accept-language=de`,
      { headers: { 'User-Agent': 'kmh-scouting-app/1.0 (matti@warubi-sports.com)' } },
    )
    if (!r.ok) return null
    const j = await r.json()
    if (!Array.isArray(j) || !j.length) return null
    const lat = parseFloat(j[0].lat), lng = parseFloat(j[0].lon)
    return isFinite(lat) && isFinite(lng) ? { lat, lng } : null
  } catch {
    return null
  }
}

async function geocodeLocation(location: string): Promise<{ lat: number; lng: number } | null> {
  const q = location.trim()
  if (!q || COUNTRY_ONLY.test(q)) return null
  for (const [re, pos] of KNOWN_VENUES) if (re.test(q)) return pos
  if (geoCache.has(q)) return geoCache.get(q)!
  let pos = await nominatim(q)
  // Fallback: nur der letzte Teil ("Daugava Stadion, Riga" → "Riga")
  if (!pos && q.includes(',')) pos = await nominatim(q.split(',').pop()!.trim())
  geoCache.set(q, pos)
  return pos
}

function terminRow(t: DfbTermin) {
  return {
    home_team: t.homeTeam,
    away_team: t.awayTeam,
    match_date: t.start,
    match_date_end: t.end,
    match_time: t.time,
    age_group: t.age,
    match_type: 'Nationalmannschaft',
    location: t.location,
    source: 'dfb',
    source_key: t.sourceKey,
  }
}

// ---------------------------------------------------------------------------
// Aufstellung eines Länderspiels von der Datencenter-Spielseite übernehmen
// (auf Abruf aus der App). Deutsche Spieler werden mit dem Kader (Name)
// zusammengeführt, damit lineup_player_id/Berichte stabil bleiben; Gegner
// werden als eigene Zeilen angelegt.
// ---------------------------------------------------------------------------
async function importDfbLineup(sb: SupabaseClient, matchId: string) {
  const { data: m, error } = await sb
    .from('scouting_matches')
    .select('id, home_team, away_team, dfb_match_url, source, age_group')
    .eq('id', matchId)
    .maybeSingle()
  if (error) throw error
  if (!m) return { available: false, reason: 'match_not_found' }
  if (!m.dfb_match_url) return { available: false, reason: 'no_match_url' }

  const parsed = parseMatchLineupHtml(await fetchText(m.dfb_match_url))
  if (!parsed || (parsed.homeStarters.length + parsed.awayStarters.length) < 11) {
    return { available: false, reason: 'not_published', url: m.dfb_match_url }
  }

  // Welche Seite der DFB-Seite ist Deutschland, und welche Seite ist das bei uns?
  const pageGermanyHome = /deutschland/i.test(parsed.homeName) || !/deutschland/i.test(parsed.awayName)
  const ourGermanySide: 'home' | 'away' = /deutschland/i.test(m.home_team || '') ? 'home' : 'away'
  const ourOpponentSide: 'home' | 'away' = ourGermanySide === 'home' ? 'away' : 'home'
  const germany = pageGermanyHome
    ? { starters: parsed.homeStarters, subs: parsed.homeSubs }
    : { starters: parsed.awayStarters, subs: parsed.awaySubs }
  const opponent = pageGermanyHome
    ? { starters: parsed.awayStarters, subs: parsed.awaySubs }
    : { starters: parsed.homeStarters, subs: parsed.homeSubs }

  const { data: existing, error: le } = await sb
    .from('scouting_lineups')
    .select('id, name, vorname, team, source, club, nummer, is_starter, is_goalkeeper, dfb_profile_url, dfb_not_in_squad')
    .eq('match_id', matchId)
  if (le) throw le
  const rows = existing || []
  const stats = { inserted: 0, updated: 0, deleted: 0 }

  const apply = async (
    players: { p: DfbLineupPlayer; starter: boolean }[],
    side: 'home' | 'away',
    candidates: any[],
    deleteUnseen: boolean,
  ) => {
    const byKey = new Map<string, any>()
    for (const r of candidates) byKey.set(playerKey(r.name, r.vorname || ''), r)
    const seen = new Set<string>()
    const inserts: any[] = []
    for (const { p, starter } of players) {
      const key = playerKey(p.name, p.vorname)
      if (seen.has(key)) continue
      seen.add(key)
      const ex = byKey.get(key)
      if (ex) {
        const patch: any = {}
        if (ex.team !== side) patch.team = side
        if ((ex.nummer || null) !== (p.nummer || null) && p.nummer) patch.nummer = p.nummer
        if (!!ex.is_starter !== starter) patch.is_starter = starter
        if (!!ex.is_goalkeeper !== p.isGoalkeeper) patch.is_goalkeeper = p.isGoalkeeper
        if (p.profileUrl && ex.dfb_profile_url !== p.profileUrl) patch.dfb_profile_url = p.profileUrl
        if (!ex.source) patch.source = 'dfb'
        if (ex.dfb_not_in_squad) patch.dfb_not_in_squad = false
        if (Object.keys(patch).length) {
          const { error: ue } = await sb.from('scouting_lineups').update(patch).eq('id', ex.id)
          if (ue) throw ue
          stats.updated++
        }
      } else {
        inserts.push({
          match_id: matchId, team: side, is_starter: starter, nummer: p.nummer,
          vorname: p.vorname || null, name: p.name, is_goalkeeper: p.isGoalkeeper,
          source: 'dfb', dfb_profile_url: p.profileUrl,
        })
      }
    }
    if (inserts.length) {
      const { error: ie } = await sb.from('scouting_lineups').insert(inserts)
      if (ie) throw ie
      stats.inserted += inserts.length
    }
    // Nicht (mehr) aufgestellte Zeilen: Kader-Spieler bleiben (Bank), Gegner werden entfernt
    for (const r of candidates) {
      if (seen.has(playerKey(r.name, r.vorname || ''))) continue
      if (deleteUnseen) {
        if (r.source === 'dfb') {
          const { error: de } = await sb.from('scouting_lineups').delete().eq('id', r.id)
          if (de) throw de
          stats.deleted++
        }
      } else if (r.is_starter || r.team !== side || !r.dfb_not_in_squad) {
        // Kader-Spieler ohne Einsatz im Spieltagskader: bleiben für den Kader (Bewertungen stabil),
        // im Spiel-Modal aber ausgeblendet (Matti: Spieldaten statt ganzem Lehrgangskader)
        const { error: ue } = await sb.from('scouting_lineups').update({ is_starter: false, team: side, dfb_not_in_squad: true }).eq('id', r.id)
        if (ue) throw ue
        stats.updated++
      }
    }
  }

  // Deutschland-Zeilen: alle Aufgestellten, dazu Kader-Zeilen (haben einen Verein
  // aus der DFB-Kaderliste; der Sync legt sie immer als 'home' an, auch bei
  // Auswärtsspielen) und alles, was schon auf der deutschen Seite steht.
  const germanyKeys = new Set([...germany.starters, ...germany.subs].map((p) => playerKey(p.name, p.vorname)))
  const opponentKeys = new Set([...opponent.starters, ...opponent.subs].map((p) => playerKey(p.name, p.vorname)))
  const germanyRows = rows.filter((r) => {
    const key = playerKey(r.name, r.vorname || '')
    if (germanyKeys.has(key)) return true
    if (opponentKeys.has(key)) return false
    return !!r.club || r.team === ourGermanySide
  })
  const opponentRows = rows.filter((r) => !germanyRows.includes(r))
  await apply(
    [...germany.starters.map((p) => ({ p, starter: true })), ...germany.subs.map((p) => ({ p, starter: false }))],
    ourGermanySide, germanyRows, false,
  )
  await apply(
    [...opponent.starters.map((p) => ({ p, starter: true })), ...opponent.subs.map((p) => ({ p, starter: false }))],
    ourOpponentSide, opponentRows, true,
  )

  const { error: me } = await sb.from('scouting_matches')
    .update({ dfb_lineup_loaded_at: new Date().toISOString() }).eq('id', matchId)
  if (me) throw me
  return {
    available: true, url: m.dfb_match_url, ...stats,
    germany: { starters: germany.starters.length, subs: germany.subs.length },
    opponent: { name: pageGermanyHome ? parsed.awayName : parsed.homeName, starters: opponent.starters.length, subs: opponent.subs.length },
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const denied = await denyUnlessAccess(req, corsHeaders, 'scouting')
  if (denied) return denied

  // Aufstellung auf Abruf: ?lineup=<matchId> oder Body {"lineup": "<matchId>"}
  {
    const u = new URL(req.url)
    let lineupId = u.searchParams.get('lineup')
    if (!lineupId && req.method === 'POST') {
      try { lineupId = (await req.clone().json())?.lineup || null } catch { /* kein JSON */ }
    }
    if (lineupId) {
      const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
      try {
        return json(await importDfbLineup(sb, lineupId))
      } catch (e) {
        return json({ available: false, error: (e as Error).message }, 500)
      }
    }
  }

  const url = new URL(req.url)
  const dry = url.searchParams.get('dry') === '1'
  const onlyAge = url.searchParams.get('age') ? Number(url.searchParams.get('age')) : null
  const ages = onlyAge ? AGES.filter((a) => a === onlyAge) : [...AGES]
  const today = new Date().toISOString().slice(0, 10)

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const stats = {
    dry,
    ages: ages.map((a) => `U${a}`),
    termine: 0, inserted: 0, updated: 0, unchanged: 0, deleted: 0, legacyDeleted: 0,
    kaderAssigned: 0, kaderUnchanged: 0, lineups: { inserted: 0, updated: 0, deleted: 0 },
    geocoded: 0, geocodeFailed: 0, matchUrls: 0,
    errors: [] as string[],
    preview: [] as any[],
  }

  // Bestehende DFB-Termine (alle, auch vergangene → Kader-Hash & Update)
  const { data: existingRows, error: exErr } = await sb
    .from('scouting_matches')
    .select('id, source_key, attending, match_date, kader_hash, kader_source, kader_title, dfb_match_url, home_team, away_team, match_date_end, match_time, location, age_group, lat, lng, geo_query')
    .eq('source', 'dfb')
  if (exErr && !dry) return json({ error: exErr.message }, 500)
  if (exErr) stats.errors.push(`DB (dry, ignoriert): ${exErr.message}`)
  const existingByKey = new Map<string, any>()
  for (const r of existingRows || []) if (r.source_key) existingByKey.set(r.source_key, r)
  const seenKeys = new Set<string>()
  const kaderNotices: string[] = []
  const notifiedSources = new Set<string>()

  for (const age of ages) {
    try {
      const tp = parseTerminePage(age, await fetchJson(termineUrl(age)))
      let kaderSources: DfbKaderSource[] = []
      try {
        kaderSources = parseTeamPage(age, await fetchJson(teamUrl(age)), tp.seasonStartYear)
      } catch (e) {
        stats.errors.push(`U${age} Team-Seite: ${(e as Error).message}`)
      }
      const kaderCache = new Map<string, Promise<DfbKaderPlayer[]>>()
      const loadCached = (src: DfbKaderSource) => {
        if (!kaderCache.has(src.url)) kaderCache.set(src.url, loadKader(src))
        return kaderCache.get(src.url)!
      }
      // Länderspiele dieses Jahrgangs → Datencenter-Spielseite (für die Aufstellung)
      const games: { t: DfbTermin; matchId: string; ex: any }[] = []

      for (const t of tp.termine) {
        stats.termine++
        const row = terminRow(t)
        // Schlüssel nicht gefunden (Titel/Gegner geändert, z. B. "N.N." -> Gegner): gleicher
        // Jahrgang + Datum + Art (Spiel/Termin) noch nicht zugeordnet -> dasselbe Spiel weiterführen
        let ex = existingByKey.get(t.sourceKey)
        if (!ex) {
          const cand = (existingRows || []).filter((r) =>
            r.source_key && !seenKeys.has(r.source_key) && r.age_group === t.age && r.match_date === t.start &&
            !!r.away_team === t.isGame && !tp.termine.some((o) => o.sourceKey === r.source_key))
          if (cand.length === 1) ex = cand[0]
        }
        seenKeys.add(t.sourceKey)
        if (ex?.source_key) seenKeys.add(ex.source_key)

        // Passende Kader-Quelle: Datencenter (Profil-Links) vor PDF
        const srcs = kaderSources.filter((k) => kaderMatchesTermin(k, t))
        const src = srcs.find((k) => k.kind === 'datencenter') || srcs[0] || null

        if (dry) {
          // Trockenlauf lädt den Kader trotzdem (testet Datencenter/PDF-Parser), schreibt aber nichts
          let kaderCount: number | null = null
          if (src) {
            try { kaderCount = (await loadCached(src)).length }
            catch (e) { stats.errors.push(`U${age} Kader ${src.url}: ${(e as Error).message}`) }
          }
          stats.preview.push({ ...row, kader: src ? `${src.kind}: ${src.title}` : null, kaderCount, existing: !!ex })
          continue
        }

        let matchId: string | null = ex?.id || null
        if (ex) {
          const changed = ['home_team', 'away_team', 'match_date', 'match_date_end', 'match_time', 'location', 'age_group', 'source_key']
            .some((k) => (ex[k] ?? null) !== ((row as any)[k] ?? null))
          if (changed) {
            const { error } = await sb.from('scouting_matches')
              .update({ ...row, updated_at: new Date().toISOString() }).eq('id', ex.id)
            if (error) throw error
            stats.updated++
          } else stats.unchanged++
        } else {
          const { data, error } = await sb.from('scouting_matches')
            .insert({ ...row, is_archived: false }).select('id').single()
          if (error) throw error
          matchId = data.id
          stats.inserted++
        }

        // Koordinaten für die Karte (nur wenn Ort neu/geändert oder noch keine vorhanden)
        if (matchId && t.location && (!ex || ex.geo_query !== t.location || ex.lat == null)) {
          try {
            const pos = await geocodeLocation(t.location)
            const { error } = await sb.from('scouting_matches')
              .update({ lat: pos?.lat ?? null, lng: pos?.lng ?? null, geo_query: t.location }).eq('id', matchId)
            if (error) throw error
            if (pos) stats.geocoded++
            else stats.geocodeFailed++
          } catch (e) {
            stats.errors.push(`U${age} Geocode "${t.location}": ${(e as Error).message}`)
          }
        }

        if (t.isGame && matchId) games.push({ t, matchId, ex })
        if (src && matchId && !dry && (ex?.kader_title || null) !== src.title) {
          const { error } = await sb.from('scouting_matches').update({ kader_title: src.title }).eq('id', matchId)
          if (error) stats.errors.push(`U${age} Kader-Titel: ${error.message}`)
        }

        // PDF-Links tragen einen Zeitstempel: gleicher Link = gleiche Datei, nicht neu laden (Scan kostet)
        if (src && matchId && src.kind === 'pdf' && ex?.kader_hash && ex?.kader_source === src.url) {
          stats.kaderUnchanged++
        } else if (src && matchId) {
          try {
            const players = await loadCached(src)
            if (players.length >= 5) {
              const hash = await kaderHash(players)
              if (ex?.kader_hash === hash) {
                stats.kaderUnchanged++
              } else {
                const r = await syncLineup(sb, matchId, players, tp.jahrgang)
                // Kader eines anstehenden Termins (bis 14 Tage vorher, auch während er läuft) hat sich
                // geändert -> Matti informieren; erste Zuordnung ist keine Änderung, gleiche Quelle nur 1x
                const soon = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
                if (ex?.kader_hash && (t.end || t.start) >= today && t.start <= soon && !notifiedSources.has(src.url)) {
                  const text = kaderChangeText(`U${age}`, src.title, r.changes, src.url)
                  if (text) { notifiedSources.add(src.url); kaderNotices.push(text) }
                }
                stats.lineups.inserted += r.inserted
                stats.lineups.updated += r.updated
                stats.lineups.deleted += r.deleted
                const { error } = await sb.from('scouting_matches')
                  .update({ kader_hash: hash, kader_source: src.url }).eq('id', matchId)
                if (error) throw error
                stats.kaderAssigned++
              }
            }
          } catch (e) {
            stats.errors.push(`U${age} Kader ${src.url}: ${(e as Error).message}`)
          }
        }
      }

      // Spielseiten-Links (Saisonplan im Datencenter) nachtragen
      if (games.length && !dry) {
        try {
          const plan = parseSeasonplanHtml(await fetchText(seasonplanUrl(age)))
          const norm = (x: string) => normName(stripNationalTeamSuffix(x))
          for (const g of games) {
            const opp = norm(/deutschland/i.test(g.t.homeTeam) ? g.t.awayTeam : g.t.homeTeam)
            const hit = plan.find((p) => p.date === g.t.start && (norm(p.home) === opp || norm(p.away) === opp))
              || plan.find((p) => p.date === g.t.start)
            if (hit && g.ex?.dfb_match_url !== hit.url) {
              const { error } = await sb.from('scouting_matches').update({ dfb_match_url: hit.url }).eq('id', g.matchId)
              if (error) throw error
              stats.matchUrls++
            }
          }
        } catch (e) {
          stats.errors.push(`U${age} Saisonplan: ${(e as Error).message}`)
        }
      }
    } catch (e) {
      stats.errors.push(`U${age}: ${(e as Error).message}`)
    }
  }

  if (!dry) {
    // Zukünftige DFB-Termine, die es auf dfb.de nicht mehr gibt → löschen
    // (nur für die tatsächlich verarbeiteten Jahrgänge und nur, wenn deren
    // Seite fehlerfrei geladen wurde — sonst würde ein Ausfall alles löschen)
    const failedAges = new Set(stats.errors.map((e) => e.match(/^U(\d+):/)?.[1]).filter(Boolean).map(Number))
    const stale = (existingRows || []).filter((r) =>
      // nur echte Zukunft (am Spieltag hängt dfb.de das Ergebnis an) und nie "Meine Spiele"
      r.source_key && !seenKeys.has(r.source_key) && r.match_date > today && !r.attending &&
      ages.includes(Number(String(r.age_group || '').replace(/^U/, ''))) &&
      !failedAges.has(Number(String(r.age_group || '').replace(/^U/, ''))),
    )
    if (stale.length) {
      const { error } = await sb.from('scouting_matches').delete().in('id', stale.map((r) => r.id))
      if (error) stats.errors.push(`Löschen: ${error.message}`)
      else stats.deleted = stale.length
    }
    // Einmalige Bereinigung: alte, aus der statischen Liste angelegte
    // Nationalmannschafts-Termine (ohne source) in der Zukunft entfernen
    if (!onlyAge) {
      const { data: legacy, error } = await sb.from('scouting_matches')
        .select('id')
        .eq('match_type', 'Nationalmannschaft')
        .is('source', null)
        .gte('match_date', today)
      if (!error && legacy && legacy.length) {
        const { error: de } = await sb.from('scouting_matches').delete().in('id', legacy.map((r) => r.id))
        if (de) stats.errors.push(`Legacy-Löschen: ${de.message}`)
        else stats.legacyDeleted = legacy.length
      }
    }
  }

  for (const text of kaderNotices) {
    const err = await notifyMatti(sb, text)
    if (err) stats.errors.push(`Telegram: ${err}`)
  }

  return json({ ...stats, kaderNotices: kaderNotices.length })
})
