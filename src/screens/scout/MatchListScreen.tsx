import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Pressable,
  FlatList,
  Modal,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { showAlert } from '../../utils/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme, ThemeOverride } from '../../contexts/ThemeContext';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  fetchMatchFromUrl,
  fetchLineupsFromUrl,
  isValidFussballDeUrl,
  formatDateForDisplay,
  isMatchFinished,
  MatchData,
  LineupsData,
  PlayerLineupData,
  ScrapeDebug,
} from '../../services/fussballDeService';
import {
  scrapeLineupsFromFussballDe,
  ScrapedPlayer,
} from '../../services/lineupScraperService';
import {
  searchAndScrapeKickerLineup,
  isProLeague,
} from '../../services/kickerService';
import {
  loadAreaData,
  areaAge,
  areaArt,
  stripAge,
  shortVenueName,
  resolveGameVenue,
  saveGameVenue,
  loadClubLogoMap,
  canonicalSpiel,
  clubBase,
  clubBaseQuery,
  clubLogoUriFor,
  AreaLeague,
  loadKmhPlayers,
  buildKmhClubIndex,
  buildKmhFrauenTeams,
  loadDfbKmhIndex,
  kmhClubKey,
  loadKmhClubIds,
  teamAge,
  KmhClubIndex,
  KmhClubIds,
  KmhPlayer,
  parseVenue,
  ParsedVenue,
  knownClubLogoUri,
} from '../../services/areaGamesService';
import { GamesMapView, GameMapFeature, MapPopupData, MapPopupMatch } from '../../components/GamesMapView';
import { Image } from 'react-native';

import { RETRO, HARD_SHADOW, HARD_SHADOW_LG, BLUE_GRADIENT, RETRO_BTN, RETRO_THEME, MONO, RETRO_CHIP, RETRO_CHIP_TEXT } from '../../theme/retro';
import {
  pickAndExtractLineups,
  MediaSource,
} from '../../services/visionLineupService';
import {
  findBestMatch,
  fetchAgentInfo,
  batchSearchPlayersWithFullInfo,
  batchFetchAgentInfo,
  getTransfermarktSearchUrl,
  TransfermarktAgentInfo,
  enrichFromBeraterDB,
  birthDatePlausibleForAgeGroup,
} from '../../services/transfermarktService';
import { supabase } from '../../config/supabase';
import { Dropdown } from '../../components/Dropdown';
import { LineupList } from '../../components/LineupList';
import { Player as LineupPlayer } from '../../components/PlayerRow';
import { Linking } from 'react-native';
import {
  loadMatches,
  createMatch,
  updateMatch,
  deleteMatch,
  setDfbAttending,
  loadLineups,
  replaceLineup,
  updatePlayer,
  DbMatch,
  DbLineup,
} from '../../services/matchService';
import {
  checkMatchChanges,
  applyMatchChange,
  MatchChangeInfo,
} from '../../services/matchChangeService';
import { Ionicons } from '@expo/vector-icons';
import { downloadIcs } from '../../utils/calendarExport';
import { loadBeraterStatusForLineup, BeraterStatusResult, loadReportCountsForLineup, isPlaceholderName } from '../../services/beraterService';
import { PlayerDetailModal } from '../../components/PlayerDetailModal';
import { fetchSearchPlayer, StipendiumSearchPlayer, ageFromBirthDate } from '../../services/stipendiumService';
import { ColumnDef } from '../../types/tableColumns';
import { useTableColumns } from '../../hooks/useTableColumns';
import { TableHeader } from '../../components/table/TableHeader';
import { RetroHeader } from '../../components/RetroHeader';
import { TeamLogo, CompactMatchTeams } from '../../components/ClubLogo';
import { PulseDot, ATTENDING_COLOR, OTHER_ATTENDING_COLOR } from '../../components/PulseDot';
import { currentUserId } from '../../services/currentUser';
import { loadTournaments } from '../../services/tournamentService';
import { TableRow } from '../../components/table/TableRow';
import { MatchNotesPanel } from '../../components/MatchNotesPanel';
import { SAFE_BOTTOM } from '../../utils/safeArea';

// Dropdown Optionen
const SPIELART_OPTIONS = [
  { value: 'Punktspiel', label: 'Punktspiel' },
  { value: 'Pokalspiel', label: 'Pokalspiel' },
  { value: 'Europapokal', label: 'Europapokal' },
  { value: 'Freundschaftsspiel', label: 'Freundschaftsspiel' },
  { value: 'Turnier', label: 'Turnier' },
  { value: 'Hallenturnier', label: 'Hallenturnier' },
  { value: 'Nationalmannschaft', label: 'Nationalmannschaft' },
];

const ALTERSKLASSE_OPTIONS = [
  { value: 'U13', label: 'U13' },
  { value: 'U14', label: 'U14' },
  { value: 'U15', label: 'U15' },
  { value: 'U16', label: 'U16' },
  { value: 'U17', label: 'U17' },
  { value: 'U18', label: 'U18' },
  { value: 'U19', label: 'U19' },
  { value: 'U20', label: 'U20' },
  { value: 'U21', label: 'U21' },
  { value: 'Herren', label: 'Herren' },
];

// Types
type SortField = 'datum' | 'zeit' | 'art' | 'spiel' | 'mannschaft' | 'ort';
type SortDirection = 'asc' | 'desc';

interface Match {
  id: string;
  datum: string;
  datumEnde: string | null;
  zeit: string;
  mannschaft: string;
  spiel: string;
  art: string;
  ort: string | null;
  selected?: boolean;
  // Original-Partie (fussball.de-Namen), wenn `spiel` vereinheitlicht wurde
  spielRaw?: string;
  // Altersklasse je Team aus den fussball.de-Namen (Umgebungs-Spiele): "RB Leipzig U16"
  // in der "U17 Regionalliga" ist die U16 — für die KMH-Spieler-Tags
  teamAges?: [string | null, string | null];
  // Frauenspiel: unsere Spielerinnen, zugeordnet über die fussball.de-Team-ID
  kmhFrauen?: string[];
  // fussball.de team-ids (Umgebungs-Spiele) für die Wappen-Auflösung über die Vereinsseite
  homeTeamId?: string | null;
  awayTeamId?: string | null;
  fussballDeUrl?: string;
  ergebnis?: string;
  isArchived?: boolean;
  // 'dfb' = automatisch von dfb.de gesynct (Termine U15–U21 + Kader)
  source?: string | null;
  // DFB-Termin: Link zur "Spiele und Termine"-Seite des Jahrgangs auf dfb.de
  dfbUrl?: string | null;
  // DFB-Termin zu "Meine Spiele" hinzugefügt ("Ich bin beim Spiel")
  attending?: boolean;
  // Spiel eines anderen + wer sonst noch dort ist (oranger Punkt mit Name)
  foreign?: boolean;
  others?: string[];
  // Automatisch übernommene fussball.de-Änderung (sync-own-matches) + schon angesehen?
  changeNote?: string | null;
  changeSeen?: boolean;
  // DFB-Termin: Kader-Überschrift + Datencenter-Spielseite (Aufstellung)
  kaderTitle?: string | null;
  dfbMatchUrl?: string | null;
  // Spiele "in der Umgebung" (aus der KMH-Datenbank, read-only)
  isAreaGame?: boolean;
  // Wettbewerb für Kalender-Notizen ("U19 Nachwuchsliga Gr. E", "Verbandspokal"), nur Umgebungs-Spiele
  wettbewerb?: string | null;
  lat?: number | null;
  lng?: number | null;
  venueAddress?: string | null;
  markerColor?: string;
  // Hallenturnier aus der Turnierliste (Tabelle tournaments): eine Zeile je Turnier
  isTournament?: boolean;
  tournamentLinks?: { plan: string | null; web: string | null; instagram: string | null };
  nlz?: string[];
  nlzAll?: string[];
  teams?: string[];
  addressRough?: boolean;
  cancelled?: boolean;
}

// Farbe für Hallenturniere: Violett (Schild TURNIER, Pokal, Kartenpunkt), Matti 01.01.2027.
// Datumsblock bleibt wie bei Spielen gelb bzw. am Tag grün.
const TOURNAMENT_COLOR = '#6d28d9';

interface Player {
  id: string;
  nummer: string;
  vorname: string;
  name: string;
  jahrgang: string;
  position: string;
  // Transfermarkt-Felder
  transfermarkt_url?: string;
  agent_name?: string;
  agent_company?: string;
  has_agent?: boolean;
  birth_date?: string;  // Vollständiges Geburtsdatum (DD.MM.YYYY) von Transfermarkt
  fussball_de_url?: string;
  isGoalkeeper?: boolean;  // Torwart-Flag aus Scraper
  isCaptain?: boolean;  // Kapitän-Flag
  club?: string;  // Verein (DFB-Kader)
}

// Leere Aufstellungen - werden erst durch Import oder manuelle Eingabe gefüllt
const INITIAL_LINEUP_HOME: Player[] = [];
const INITIAL_SUBS_HOME: Player[] = [];
const INITIAL_LINEUP_AWAY: Player[] = [];
const INITIAL_SUBS_AWAY: Player[] = [];

// Hilfsfunktion: Alter aus Geburtsdatum berechnen (Format: "DD.MM.YYYY")
const calculateAge = (birthDate: string): number | null => {
  if (!birthDate) return null;
  const parts = birthDate.split('.');
  if (parts.length !== 3) return null;
  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1; // JS Monate sind 0-basiert
  const year = parseInt(parts[2], 10);
  if (isNaN(day) || isNaN(month) || isNaN(year)) return null;

  const birth = new Date(year, month, day);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  return age;
};

// Hilfsfunktion: Geburtsjahr aus Geburtsdatum oder Jahrgang extrahieren
const getDisplayYear = (player: Player): string => {
  if (player.birth_date) {
    const parts = player.birth_date.split('.');
    if (parts.length === 3) return parts[2];
  }
  return player.jahrgang || '';
};

// Hilfsfunktion: Alter und Jahr für Anzeige formatieren
const getAgeDisplay = (player: Player): string => {
  // Wenn vollständiges Geburtsdatum vorhanden, Alter berechnen
  if (player.birth_date) {
    const age = calculateAge(player.birth_date);
    const year = getDisplayYear(player);
    if (age !== null && year) {
      return `${year}, ${age} J.`;
    }
  }
  // Fallback: nur Jahrgang
  return player.jahrgang || '';
};

// Badge-Farben für Spielarten
const getMatchTypeBadgeStyle = (matchType: string): { backgroundColor: string; color: string } => {
  const type = matchType?.toLowerCase() || '';
  if (type.includes('punktspiel') || type.includes('liga')) {
    return { backgroundColor: '#dbeafe', color: '#1d4ed8' }; // Blau
  }
  if (type.includes('pokal')) {
    return { backgroundColor: '#fef3c7', color: '#b45309' }; // Gold
  }
  if (type.includes('freundschaft') || type.includes('test')) {
    return { backgroundColor: '#f1f5f9', color: '#64748b' }; // Grau
  }
  if (type.includes('turnier') || type.includes('hallen')) {
    return { backgroundColor: '#ede9fe', color: '#7c3aed' }; // Lila
  }
  return { backgroundColor: '#f1f5f9', color: '#64748b' };
};

// Hilfsfunktion: Datum-String parsen (ISO oder deutsches Format)
const parseDateString = (dateStr: string): Date | null => {
  if (!dateStr) return null;
  // ISO Format: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) return date;
  }
  // Deutsches Format: "Sa, 25.01.2026" oder "25.01.2026"
  const germanMatch = dateStr.match(/(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})/);
  if (germanMatch) {
    const day = parseInt(germanMatch[1], 10);
    const month = parseInt(germanMatch[2], 10) - 1;
    let year = parseInt(germanMatch[3], 10);
    if (year < 100) year += 2000;
    return new Date(year, month, day);
  }
  return null;
};

// Datum als ISO "YYYY-MM-DD" (lokal, für Sortierung/Popup der Karte)
const toIsoDate = (dateStr: string): string | null => {
  if (/^\d{4}-\d{2}-\d{2}/.test(dateStr || '')) return dateStr.slice(0, 10);
  const d = parseDateString(dateStr);
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null;
};

// Prüfen ob Event aktuell läuft (zwischen Start- und Enddatum)
const isEventActive = (startDate: string, endDate: string | null): boolean => {
  if (!startDate) return false;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const start = parseDateString(startDate);
  if (!start) return false;
  start.setHours(0, 0, 0, 0);

  // Wenn kein Enddatum, prüfe nur ob heute = Startdatum
  if (!endDate) {
    return today.getTime() === start.getTime();
  }

  const end = parseDateString(endDate);
  if (!end) return false;
  end.setHours(23, 59, 59, 999);

  // Event läuft wenn heute zwischen Start und Ende liegt
  return today >= start && today <= end;
};

// Prüfen ob Event beendet ist (für Archivierung)
const isEventFinished = (startDate: string, endDate: string | null): boolean => {
  if (!startDate) return false;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Relevantes Datum ist Enddatum oder Startdatum
  const relevantDate = endDate ? parseDateString(endDate) : parseDateString(startDate);
  if (!relevantDate) return false;
  relevantDate.setHours(23, 59, 59, 999);

  // Event ist beendet wenn heute nach dem relevanten Datum liegt
  return today > relevantDate;
};

// Automatisch gesyncter DFB-Termin (Länderspiel/Lehrgang)? Diese liegen in der
// eigenen Tabelle, zählen aber erst mit attending = true zu "Meine Spiele".
// Tag "einer unserer Spieler" (KMH-Dunkelgrün auf hellem Grün, Retro-Kante)
const KMH_TAG = { bg: '#dff3e4', border: '#1f6b35', text: '#0f3d2a' };
// Karten-Punkte (auch in der Legende): Herren blau, Junioren orange, DFB dunkelgrün
const MAP_COLOR = { herren: '#3b82f6', jugend: '#f59e0b', dfb: '#14532d' };
// Hinweis "Verlegt / Gegner steht fest / Abgesagt" (Amber wie der fussball.de-Abgleich)
const CHANGE_TAG = { bg: '#fef3c7', text: '#92400e' };
const KmhPlayerTag = ({ name }: { name: string }) => (
  <View style={{
    backgroundColor: KMH_TAG.bg, borderWidth: 1.5, borderColor: KMH_TAG.border, borderRadius: 3,
    paddingHorizontal: 6, paddingVertical: 2,
  }}>
    <Text style={{ fontSize: 11, fontWeight: '600', color: KMH_TAG.text }} numberOfLines={1}>{name}</Text>
  </View>
);

// Legende unten links auf der Karte (Anstehend + Meine Spiele)
const MapLegend = ({ showHorizon }: { showHorizon: boolean }) => (
  <View
    pointerEvents="none"
    style={[HARD_SHADOW, {
      // mittig und mit Abstand zu den runden iPhone-Ecken (Matti 2026-10-25: wirkte links und abgeschnitten)
      position: 'absolute', left: 0, right: 0, bottom: 12 + SAFE_BOTTOM, marginHorizontal: 'auto', alignSelf: 'center',
      alignItems: 'center', backgroundColor: RETRO.white,
      paddingVertical: 6, paddingHorizontal: 10, gap: 3,
    }]}
  >
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
      {([['herren', 'Herren', MAP_COLOR.herren], ['jugend', 'Junioren', MAP_COLOR.jugend], ['dfb', 'DFB-Termin', MAP_COLOR.dfb], ['turnier', 'Hallenturnier', TOURNAMENT_COLOR]] as const).map(([k, label, color]) => (
        <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color, borderWidth: 1, borderColor: '#ffffff' }} />
          <Text style={{ fontSize: 10, fontFamily: MONO, color: RETRO.text }}>{label}</Text>
        </View>
      ))}
    </View>
    {showHorizon ? (
      <Text style={{ fontSize: 10, fontFamily: MONO, color: RETRO.textMuted }}>
        Spiele ca. 4 Wochen im Voraus · täglich aktualisiert
      </Text>
    ) : null}
  </View>
);

// Retro-Kästchen (Auswahl für den Kalender-Download in "Meine Spiele")
const SelectBox = ({ checked }: { checked: boolean }) => (
  <View style={{
    width: 18, height: 18, borderRadius: 2, borderWidth: 1.5, borderColor: RETRO.text,
    backgroundColor: checked ? RETRO.text : RETRO.white, alignItems: 'center', justifyContent: 'center',
  }}>
    {checked ? <Text style={{ fontSize: 11, fontWeight: '800', color: RETRO.yellow, lineHeight: 13 }}>✓</Text> : null}
  </View>
);

/** Wettbewerbs-Label: Sammel-Schlüssel ("U15 Ligen") -> fussball.de-Wettbewerb; Pokal/Testspiel -> Wettbewerb; sonst Liga */
function competitionLabel(leagueName: string, wettbewerb: string | null): string {
  const raw = (wettbewerb || '').trim();
  const w = /freundschaft/i.test(raw) ? 'Testspiel' : raw;
  if (/ligen$/i.test(leagueName)) return w || leagueName;
  if (w && !/liga|bundesliga/i.test(w)) return w;
  return leagueName || w;
}

/** Spielart-Text: bei Europapokal der Wettbewerb selbst ("Champions League", "UEFA Youth League") */
const artLabel = (m: Match): string => (m.art === 'Europapokal' && m.wettbewerb ? m.wettbewerb : m.art || '');

const isDfbSynced = (m: Match): boolean =>
  m.source === 'dfb' || m.art === 'Nationalmannschaft' || m.art === 'Hallenturnier';

// Hilfsfunktion: DbMatch zu Match konvertieren
const dbMatchToMatch = (dbMatch: DbMatch): Match => ({
  id: dbMatch.id,
  datum: dbMatch.match_date || '',
  datumEnde: dbMatch.match_date_end || null,
  zeit: dbMatch.match_time || '',
  mannschaft: dbMatch.age_group || 'Herren',
  // Anzeige immer bereinigt (ohne U-Labels, LZ/NLZ, Klammer-Zusätze) — wie in
  // den Spielzeilen; die DB behält die Original-Namen
  spiel: dbMatch.away_team
    ? `${stripAge(dbMatch.home_team)} - ${stripAge(dbMatch.away_team)}`
    : stripAge(dbMatch.home_team), // Für Events ohne Gegner (Lehrgänge etc.)
  art: dbMatch.match_type || 'Punktspiel',
  ort: dbMatch.location || null,
  fussballDeUrl: dbMatch.fussball_de_url || undefined,
  ergebnis: dbMatch.result || undefined,
  isArchived: dbMatch.is_archived,
  source: dbMatch.source || null,
  dfbUrl: dbMatch.source === 'dfb' ? dfbTerminePageUrl(dbMatch.age_group) : null,
  attending: !!dbMatch.attending,
  foreign: !!dbMatch.foreign,
  others: dbMatch.others || [],
  changeNote: dbMatch.change_note || null,
  changeSeen: !!dbMatch.change_seen_at,
  kaderTitle: dbMatch.kader_title || null,
  dfbMatchUrl: dbMatch.dfb_match_url || null,
  // DFB-Termine: Spielort auf der Karte (dunkelgrüner Marker)
  lat: dbMatch.lat ?? null,
  lng: dbMatch.lng ?? null,
  venueAddress: dbMatch.location || null,
  markerColor: dbMatch.source === 'dfb'
    ? MAP_COLOR.dfb
    : /^U\s?1\d/i.test(dbMatch.age_group || '') ? MAP_COLOR.jugend : MAP_COLOR.herren,
});

// dfb.de-Seite des Jahrgangs (U15–U21 Männer), z. B. .../u-16/spiele-und-termine
function dfbTerminePageUrl(ageGroup: string | null): string | null {
  const m = (ageGroup || '').match(/^U(\d{2})$/i);
  return m ? `https://www.dfb.de/maenner/nationalmannschaften/u-${m[1]}/spiele-und-termine` : null;
}

// Wochentag als Zwei-Buchstaben-Kürzel ("Mi") für die Titelleiste
const weekdayShort = (datum: string): string => {
  const d = parseDateString(datum);
  return d ? ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()] : '';
};

// Deutsches Datumsformat mit Datum-Range Support
const formatDateGerman = (datum: string, datumEnde: string | null): string => {
  if (!datum) return '-';

  const formatShort = (dateStr: string) => {
    const date = parseDateString(dateStr);
    if (!date) return '-';
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear().toString().slice(-2);
    return `${day}.${month}.${year}`;
  };

  if (datumEnde && datumEnde !== datum) {
    const startDate = parseDateString(datum);
    const endDate = parseDateString(datumEnde);
    if (!startDate || !endDate) return formatShort(datum);

    const startDay = startDate.getDate().toString().padStart(2, '0');
    const startMonth = (startDate.getMonth() + 1).toString().padStart(2, '0');

    // Gleicher Monat und Jahr: "08.-18.02.26"
    if (startDate.getMonth() === endDate.getMonth() && startDate.getFullYear() === endDate.getFullYear()) {
      return `${startDay}.-${formatShort(datumEnde)}`;
    }
    // Unterschiedlicher Monat: "28.02.-05.03.26"
    return `${startDay}.${startMonth}.-${formatShort(datumEnde)}`;
  }

  return formatShort(datum);
};

// Hilfsfunktion: DbLineup zu Player konvertieren
const dbLineupToPlayer = (dbLineup: DbLineup): Player => ({
  id: dbLineup.id,
  nummer: dbLineup.nummer || '',
  vorname: dbLineup.vorname || '',
  name: dbLineup.name,
  jahrgang: dbLineup.jahrgang || '',
  position: dbLineup.position || '',
  transfermarkt_url: dbLineup.transfermarkt_url || undefined,
  agent_name: dbLineup.agent_name || undefined,
  agent_company: dbLineup.agent_company || undefined,
  has_agent: dbLineup.has_agent,
  birth_date: dbLineup.birth_date || undefined,
  fussball_de_url: dbLineup.fussball_de_url || undefined,
  isGoalkeeper: dbLineup.is_goalkeeper ?? false,
  isCaptain: dbLineup.is_captain ?? false,
  club: dbLineup.club || undefined,
});

const MATCH_COLUMNS: ColumnDef[] = [
  { key: 'datum', label: 'DATUM', defaultFlex: 1, minWidth: 70 },
  { key: 'zeit', label: 'ZEIT', defaultFlex: 1, minWidth: 50 },
  { key: 'art', label: 'ART', defaultFlex: 1, minWidth: 60 },
  { key: 'spiel', label: 'BESCHREIBUNG', defaultFlex: 2.5, minWidth: 120 },
  { key: 'mannschaft', label: 'JAHRGANG', defaultFlex: 1.5, minWidth: 70 },
  { key: 'ort', label: 'ORT', defaultFlex: 1.5, minWidth: 80 },
];

export function MatchListScreen({ navigation, route }: any) {
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMatches, setSelectedMatches] = useState<string[]>([]);
  const [matchTableWidth, setMatchTableWidth] = useState(0);
  const matchTable = useTableColumns(MATCH_COLUMNS, matchTableWidth > 40 ? matchTableWidth - 40 : 0); // subtract checkbox width
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [shouldReopenModal, setShouldReopenModal] = useState(false);

  // Neues Spiel anlegen / bearbeiten Modal
  const [addMatchModalVisible, setAddMatchModalVisible] = useState(false);
  const [isEditingMatch, setIsEditingMatch] = useState(false);
  const [fussballDeUrl, setFussballDeUrl] = useState('');
  const [isLoadingUrl, setIsLoadingUrl] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [scrapeDebugInfo, setScrapeDebugInfo] = useState<ScrapeDebug | null>(null);

  // Lösch-Bestätigung Modal
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);

  // Spieler hinzufügen Modal
  const [addPlayerModalVisible, setAddPlayerModalVisible] = useState(false);
  const [newPlayerData, setNewPlayerData] = useState({
    vorname: '',
    name: '',
    nummer: '',
    team: 'home' as 'home' | 'away',
  });

  // Bearbeitungsmodus im Aufstellungs-Modal
  const [isEditMode, setIsEditMode] = useState(false);
  const [editedMatchData, setEditedMatchData] = useState({
    homeTeam: '',
    awayTeam: '',
    datum: '',
    zeit: '',
    matchType: 'Punktspiel',
    mannschaft: 'Herren',
  });
  const [editedHomeLineup, setEditedHomeLineup] = useState<Player[]>([]);
  const [editedAwayLineup, setEditedAwayLineup] = useState<Player[]>([]);

  // Aktuelle Aufstellungen (persistiert)
  const [homeLineup, setHomeLineup] = useState<Player[]>(INITIAL_LINEUP_HOME);
  const [awayLineup, setAwayLineup] = useState<Player[]>(INITIAL_LINEUP_AWAY);
  const [homeSubs, setHomeSubs] = useState<Player[]>(INITIAL_SUBS_HOME);
  const [awaySubs, setAwaySubs] = useState<Player[]>(INITIAL_SUBS_AWAY);

  // Bearbeitungsmodus für Auswechselspieler
  const [editedHomeSubs, setEditedHomeSubs] = useState<Player[]>([]);
  const [editedAwaySubs, setEditedAwaySubs] = useState<Player[]>([]);

  // Mobile Team-Tab State
  const [activeTeam, setActiveTeam] = useState<'home' | 'away'>('home');
  // Spielnotizen (Diktat + KI-Auswertung) statt Aufstellung im Spiel-Modal
  const [notesOpen, setNotesOpen] = useState(false);

  // Neue Spiel-Formularfelder
  const [newMatchData, setNewMatchData] = useState({
    homeTeam: '',
    awayTeam: '',
    date: '',
    time: '',
    mannschaft: 'Herren',
    matchType: 'Punktspiel',
    location: '',
  });
  const [matches, setMatches] = useState<Match[]>([]);
  const [isLoadingMatches, setIsLoadingMatches] = useState(true);
  // Abweichungen übernommener Spiele ggü. fussball.de-Sync (Datum/Ort verlegt, abgesetzt)
  const [matchChanges, setMatchChanges] = useState<Map<string, MatchChangeInfo>>(new Map());

  // Spiele "in der Umgebung" (aus der KMH-App) + Ansicht/Filter
  const [areaMatches, setAreaMatches] = useState<Match[]>([]);
  const [jahrgangFilter, setJahrgangFilter] = useState<string[]>([]);
  const [artFilter, setArtFilter] = useState<string[]>([]);
  const [filterMenu, setFilterMenu] = useState<'jahrgang' | 'art' | null>(null);
  const [dateFilter, setDateFilter] = useState(''); // ISO "YYYY-MM-DD", leer = alle
  // Tab-Wechsel (Anstehend / Meine Spiele / Archiv): immer filterfrei starten
  const switchViewTab = (tab: 'anstehend' | 'meine' | 'archiv') => {
    setSearchQuery('');
    setJahrgangFilter([]);
    setArtFilter([]);
    setDateFilter('');
    setFilterMenu(null);
    setViewTab(tab);
  };
  const [hoveredMapKey, setHoveredMapKey] = useState<string | null>(null);
  // Liste wird portionsweise gerendert (RN-Web misst die Zeilenhöhen der
  // FlatList nicht zuverlässig → Virtualisierung blieb bei 10 Zeilen hängen).
  // Nachgeladen wird beim Scrollen anhand der echten DOM-Scrollwerte.
  const LIST_PAGE = 60;
  const [listVisibleCount, setListVisibleCount] = useState(LIST_PAGE);
  const handleListScroll = useCallback((e: any, total: number) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent || {};
    if (!contentOffset || !contentSize || !layoutMeasurement) return;
    if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 800) {
      setListVisibleCount((c) => (c < total ? Math.min(c + LIST_PAGE, total) : c));
    }
  }, []);
  // Vereinswappen (normalisierte Vereins-Basis -> tm_club_id)
  const [clubLogoMap, setClubLogoMap] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    loadClubLogoMap().then(setClubLogoMap).catch(() => {});
  }, []);
  const clubLogoUri = (teamName: string): string | null => clubLogoUriFor(clubLogoMap, teamName);
  // Unsere eigenen Spieler (KMH-Spielerübersicht): Zuordnung über hinterlegten Verein + Altersklasse
  const [kmhPlayers, setKmhPlayers] = useState<KmhPlayer[]>([]);
  const [kmhIndex, setKmhIndex] = useState<KmhClubIndex>(new Map());
  const [kmhClubIds, setKmhClubIds] = useState<KmhClubIds>(new Map());
  useEffect(() => {
    Promise.all([loadKmhPlayers(), loadKmhClubIds()])
      .then(([players, ids]) => { setKmhPlayers(players); setKmhClubIds(ids); setKmhIndex(buildKmhClubIndex(players, ids)); })
      .catch(() => {});
  }, []);
  // DFB-Termine: unsere Spieler aus der Kaderliste des Lehrgangs/Länderspiels
  const [dfbKmhIndex, setDfbKmhIndex] = useState<Map<string, string[]>>(new Map());
  const dfbMatchIdsKey = useMemo(
    () => matches.filter((m) => m.source === 'dfb').map((m) => m.id).sort().join(','),
    [matches],
  );
  useEffect(() => {
    if (!dfbMatchIdsKey || !kmhPlayers.length) return;
    loadDfbKmhIndex(dfbMatchIdsKey.split(','), kmhPlayers).then(setDfbKmhIndex).catch(() => {});
  }, [dfbMatchIdsKey, kmhPlayers]);
  /** Namen unserer Spieler in diesem Spiel (Heim zuerst, dann Gast) */
  const kmhPlayersFor = (m: Match): string[] => {
    if (m.source === 'dfb') return dfbKmhIndex.get(m.id) || [];
    // Frauenspiel: nie über den Vereinsnamen (sonst hängen die Männer desselben Vereins dran)
    if (m.kmhFrauen) return m.kmhFrauen;
    if (kmhIndex.size === 0) return [];
    const out: string[] = [];
    const age = m.mannschaft || 'Herren';
    for (const spiel of [m.spielRaw, m.spiel]) {
      if (!spiel) continue;
      const [h, ...rest] = spiel.split(' - ');
      if (!rest.length) continue;
      const teams = [h, rest.join(' - ')];
      teams.forEach((team, i) => {
        const teamAgeHere = m.teamAges?.[i] || age;
        for (const n of kmhIndex.get(kmhClubKey(team, teamAgeHere, kmhClubIds)) || []) if (!out.includes(n)) out.push(n);
      });
    }
    return out;
  };
  // Detail-Modal für Umgebungs-Spiele (+ "Zu Meine Spiele hinzufügen")
  const [areaDetail, setAreaDetail] = useState<Match | null>(null);
  const [teamsOpen, setTeamsOpen] = useState(false); // Turnier-Fenster: Teilnehmer aufgeklappt
  useEffect(() => { setTeamsOpen(false); }, [areaDetail?.id]);
  // Änderungshinweis (sync-own-matches) gilt als gelesen, sobald das Spiel geöffnet wird;
  // im offenen Modal bleibt er sichtbar, in der Liste verschwindet er
  useEffect(() => {
    const m = areaDetail;
    if (!m || m.isAreaGame || !m.changeNote || m.changeSeen) return;
    updateMatch(m.id, { change_seen_at: new Date().toISOString() } as any)
      .then((res) => {
        if (res.success) setMatches((prev) => prev.map((x) => (x.id === m.id ? { ...x, changeSeen: true } : x)));
      })
      .catch(() => {});
  }, [areaDetail?.id]);

  // Vom Dashboard: "openMatchId" öffnet das Spiel-Popup, sobald die Daten da sind
  const pendingOpenRef = useRef<string | null>(null);
  useEffect(() => {
    const key = route?.params?.openMatchId;
    if (key) {
      pendingOpenRef.current = key;
      navigation.setParams?.({ openMatchId: undefined });
    }
  }, [route?.params?.openMatchId]);
  useEffect(() => {
    const target = pendingOpenRef.current;
    if (!target) return;
    const source = target.startsWith('area:') ? areaMatches : matches;
    const m = source.find((x) => x.id === target);
    if (m) {
      pendingOpenRef.current = null;
      setAreaDetail(m);
    }
  }, [areaMatches, matches]);
  const [addingAreaGame, setAddingAreaGame] = useState(false);

  // Aufstellung Import
  const [isLoadingLineups, setIsLoadingLineups] = useState(false);
  const [lineupStatus, setLineupStatus] = useState<'none' | 'loading' | 'available' | 'unavailable'>('none');

  // Archiv-Ansicht
  // Tabs: Anstehend (Umgebung + eigene) | Meine Spiele (eigene, kommend) | Archiv (eigene, vergangen)
  const [viewTab, setViewTab] = useState<'anstehend' | 'meine' | 'archiv'>('anstehend');
  const showArchive = viewTab !== 'anstehend'; // eigene-Spiele-Pool (Meine/Archiv) statt Umgebungs-Pool
  const showMap = viewTab !== 'archiv'; // Karte bei Anstehend UND Meine Spiele (Archiv: nur Liste)
  // "Nur Kartenausschnitt": Liste zeigt nur Spiele, deren Punkt im sichtbaren Kartenbereich liegt
  const [mapBounds, setMapBounds] = useState<[number, number, number, number] | null>(null);
  const [onlyInView, setOnlyInView] = useState<boolean>(() => {
    try { return Platform.OS === 'web' && window.localStorage.getItem('scouting_only_in_view') === '1'; } catch { return false; }
  });
  const toggleOnlyInView = () => setOnlyInView((v) => {
    try { if (Platform.OS === 'web') window.localStorage.setItem('scouting_only_in_view', v ? '0' : '1'); } catch {}
    return !v;
  });

  // Aktionsmenü (mobile "..." Menü)
  const [actionMenuVisible, setActionMenuVisible] = useState(false);

  // Sortierung
  const [sortField, setSortField] = useState<SortField>('datum');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  // Archiv: aktuellste zuerst, Anstehend/Meine Spiele: nächste zuerst
  useEffect(() => {
    setSortDirection(viewTab === 'archiv' ? 'desc' : 'asc');
    setSelectedMatches([]); // Kalender-Auswahl gilt nur im Tab "Meine Spiele"
  }, [viewTab]);

  // Mobil: Umschalter Liste/Karte + eingeklapptes Filter-Panel
  const [mobileView, setMobileView] = useState<'liste' | 'karte'>('liste');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // Spielerprofil-Modal State
  const [playerProfileModalVisible, setPlayerProfileModalVisible] = useState(false);
  const [selectedPlayerForProfile, setSelectedPlayerForProfile] = useState<Player | null>(null);
  const [isLoadingPlayerData, setIsLoadingPlayerData] = useState(false);
  const [playerTmUrl, setPlayerTmUrl] = useState<string | null>(null);
  const [playerAgentInfo, setPlayerAgentInfo] = useState<TransfermarktAgentInfo | null>(null);

  // Transfermarkt Batch-Suche State
  const [isSearchingTM, setIsSearchingTM] = useState(false);
  const [tmSearchProgress, setTmSearchProgress] = useState({ current: 0, total: 0, playerName: '' });

  // Aufstellungen laden Modal
  const [lineupSourceModalVisible, setLineupSourceModalVisible] = useState(false);

  // Bewertete Spieler (Set von lineup player IDs)
  const [evaluatedPlayerIds, setEvaluatedPlayerIds] = useState<Set<string>>(new Set());

  // Berater-Status für Lineup-Spieler (interessant/uninteressant/watchlist)
  const [beraterStatusMap, setBeraterStatusMap] = useState<Map<string, BeraterStatusResult>>(new Map());
  // Berichte-Anzahl je Aufstellungs-Spieler über alle Spiele ("schon X-mal gesehen")
  const [reportCounts, setReportCounts] = useState<Map<string, number>>(new Map());

  // Modal wieder öffnen wenn man von PlayerEvaluation zurückkommt
  useFocusEffect(
    React.useCallback(() => {
      if (shouldReopenModal && selectedMatch) {
        setModalVisible(true);
        setShouldReopenModal(false);
        // Bewertungs-Indikatoren neu laden
        fetchLineupForMatch(selectedMatch.id);
      }
    }, [shouldReopenModal, selectedMatch])
  );

  // Spiele aus Supabase laden
  const fetchMatches = async () => {
    setIsLoadingMatches(true);
    const result = await loadMatches();
    if (result.success && result.data) {
      setMatches(result.data.map(dbMatchToMatch));
      // Abgleich gegen den fussball.de-Sync im Hintergrund (nicht blockierend)
      checkMatchChanges(result.data).then(setMatchChanges).catch(() => {});
    }
    setIsLoadingMatches(false);
  };

  // Erkannte Änderung (Datum/Zeit/Ort) ins Spiel übernehmen
  const handleApplyMatchChange = async (matchId: string) => {
    const info = matchChanges.get(matchId);
    if (!info) return;
    const res = await applyMatchChange(matchId, info);
    if (!res.success) {
      showAlert('Fehler', res.error || 'Änderung konnte nicht übernommen werden.');
      return;
    }
    const u = res.updates || {};
    setMatches(prev => prev.map(m => m.id === matchId ? {
      ...m,
      datum: u.match_date ?? m.datum,
      zeit: u.match_time ?? m.zeit,
      ort: u.location ?? m.ort,
    } : m));
    setMatchChanges(prev => { const next = new Map(prev); next.delete(matchId); return next; });
  };

  // Spiele "in der Umgebung" laden (geteilte KMH-Datenbank, bereits geocodiert)
  const fetchAreaGames = async () => {
    const [{ leagues, clubs, games }, players, tournaments] = await Promise.all([loadAreaData(), loadKmhPlayers(), loadTournaments()]);
    // Hallenturniere: eine Zeile je Turnier (Einzelspiele aus fussball.de kommen nicht mehr)
    const tournamentItems: Match[] = tournaments.map((t) => ({
      id: `area:turnier:${t.id}`,
      datum: t.start_date,
      datumEnde: t.end_date && t.end_date !== t.start_date ? t.end_date : null,
      zeit: t.start_time || '',
      mannschaft: t.age_groups.join(' · '),
      spiel: t.name,
      art: 'Hallenturnier',
      ort: t.address || t.hall || null,
      fussballDeUrl: t.plan_url || t.web_url || `turnier:${t.tournament_key}`,
      isAreaGame: true,
      isTournament: true,
      tournamentLinks: { plan: t.plan_url, web: t.web_url, instagram: t.instagram_url },
      nlz: t.nlz || [],
      nlzAll: t.nlz_all && t.nlz_all.length ? t.nlz_all : t.nlz || [],
      teams: t.teams || [],
      addressRough: t.address_rough,
      cancelled: t.status === 'abgesagt',
      // Änderungsschild: bei Absage immer, sonst 3 Tage nach der Änderung
      changeNote: t.status === 'abgesagt' || (t.changed_at && Date.now() - new Date(t.changed_at).getTime() < 3 * 86400000) ? t.change_note : null,
      changeSeen: false,
      lat: t.lat,
      lng: t.lng,
      venueAddress: t.address || t.hall || null,
      markerColor: TOURNAMENT_COLOR,
    }));
    const frauenTeams = buildKmhFrauenTeams(players);
    const leagueName = (key: string) => leagues.find((l) => l.league_key === key)?.name || '';
    const groupColor = (key: string) => {
      const g = leagues.find((l) => l.league_key === key)?.marker_group;
      return g === 'jugend' ? MAP_COLOR.jugend : g === 'gemischt' ? '#a855f7' : MAP_COLOR.herren;
    };
    // Heimverein nachschlagen (per fussball.de-Team-ID, sonst Liga+Name):
    // liefert Spielstätte/Koordinaten, wenn das Spiel selbst keine hat.
    const clubByTeamId = new Map(clubs.filter((c) => c.fussballde_team_id).map((c) => [c.fussballde_team_id as string, c]));
    const clubByName = new Map(clubs.map((c) => [`${c.league_key}::${c.name}`, c]));
    setAreaMatches(
      games.map((g) => {
        const homeClub = (g.home_team_id && clubByTeamId.get(g.home_team_id))
          || clubByName.get(`${g.league_key}::${g.home_name}`)
          || null;
        const venue = g.venue || homeClub?.venue || null;
        // Letzter Fallback: Heimvereinsname als Maps-Suche (findet das Vereinsgelände)
        const venueAddress = g.venue_address || homeClub?.venue_address || (venue ? null : stripAge(g.home_name));
        // Frauenspiel unserer Spielerin (fussball.de-Name ohne "Frauen", nur die Team-ID verrät es)
        const frauen = [g.home_team_id, g.away_team_id].flatMap((id) => (id && frauenTeams.get(id)) || []);
        const isFrauen = [g.home_team_id, g.away_team_id].some((id) => id && frauenTeams.has(id));
        return {
          id: `area:${g.match_key}`,
          datum: g.kickoff_date, // ISO — parseDateString/formatDateGerman können das
          datumEnde: null,
          zeit: g.kickoff_time || '',
          mannschaft: isFrauen ? 'Frauen' : areaAge(g, leagueName(g.league_key)),
          spiel: `${stripAge(g.home_name)} - ${stripAge(g.away_name)}`,
          teamAges: isFrauen ? ['Frauen', 'Frauen'] : [teamAge(g.home_name), teamAge(g.away_name)],
          kmhFrauen: isFrauen ? frauen : undefined,
          art: areaArt(g),
          wettbewerb: competitionLabel(leagueName(g.league_key), g.wettbewerb),
          // venue enthält teils schon die Adresse -> entdoppeln (sonst "Allee 9, Allee 9")
          ort: venueAddress ? parseVenue(venue, venueAddress).full : venue,
          fussballDeUrl: g.game_url || undefined,
          isAreaGame: true,
          homeTeamId: g.home_team_id || null,
          awayTeamId: g.away_team_id || null,
          lat: g.lat ?? homeClub?.lat ?? null,
          lng: g.lng ?? homeClub?.lng ?? null,
          venueAddress,
          markerColor: groupColor(g.league_key),
        } as Match;
      }).concat(tournamentItems)
    );

    // Fehlende Spiel-Adressen im Hintergrund von der fussball.de-Spielseite
    // nachladen (der nächtliche Sync arbeitet Budget-begrenzt) und in die
    // Datenbank zurückschreiben — nächste Ladungen haben sie dann direkt.
    const missing = games.filter((g) => !g.venue_address && g.game_url).slice(0, 25);
    for (const g of missing) {
      const r = await resolveGameVenue(g.game_url as string);
      if (!r?.address) continue;
      const ortText = parseVenue(r.venue, r.address).full || r.address;
      setAreaMatches((prev) =>
        prev.map((m) =>
          m.id === `area:${g.match_key}` ? { ...m, ort: ortText, venueAddress: r.address } : m
        )
      );
      saveGameVenue(g.match_key, r.venue, r.address);
    }
  };

  // Aufstellung für ein Spiel laden
  const fetchLineupForMatch = async (matchId: string) => {
    const result = await loadLineups(matchId);
    if (result.success && result.data) {
      // DFB-Länderspiel: Lehrgangskader ohne Einsatz im Spieltagskader nicht als Bank zeigen
      const inSquad = result.data.filter(p => !p.dfb_not_in_squad);
      const homePlayers = inSquad.filter(p => p.team === 'home');
      const awayPlayers = inSquad.filter(p => p.team === 'away');

      setHomeLineup(homePlayers.filter(p => p.is_starter).map(dbLineupToPlayer));
      setHomeSubs(homePlayers.filter(p => !p.is_starter).map(dbLineupToPlayer));
      setAwayLineup(awayPlayers.filter(p => p.is_starter).map(dbLineupToPlayer));
      setAwaySubs(awayPlayers.filter(p => !p.is_starter).map(dbLineupToPlayer));

      // Bewertete Spieler laden - nur wenn echte Inhalte vorhanden (Körper, Athletik, Notiz, Rating)
      const { data: evals } = await supabase
        .from('player_evaluations')
        .select('lineup_player_id, last_name, first_name, body_structure, speed_athleticism, notes, overall_rating')
        .eq('match_id', matchId);
      if (evals) {
        const evalIds = new Set<string>();
        const allLineupPlayers = result.data;
        for (const ev of evals) {
          // Nur als bewertet zählen wenn echte Inhalte vorhanden
          const hasBodyContent = ev.body_structure && Object.values(ev.body_structure).some((v: any) => v !== null);
          const hasSpeedContent = ev.speed_athleticism && Object.values(ev.speed_athleticism).some((v: any) => v !== null);
          const hasContent = hasBodyContent || hasSpeedContent || !!ev.notes || (ev.overall_rating != null && ev.overall_rating > 0);
          if (!hasContent) continue;

          if (ev.lineup_player_id) {
            evalIds.add(ev.lineup_player_id);
          } else if (!isPlaceholderName(ev.last_name)) {
            // Namens-Fallback nur für echte Namen — "k.A." würde ALLE
            // unbekannten Spieler fälschlich als bewertet markieren
            const match = allLineupPlayers.find(
              p => p.name === ev.last_name && (p.vorname || '') === (ev.first_name || '')
            );
            if (match) evalIds.add(match.id);
          }
        }
        setEvaluatedPlayerIds(evalIds);
      }

      // Berater-Status laden (interessant/uninteressant/watchlist)
      const allLineupForBerater = result.data.map(p => ({
        id: p.id,
        name: p.name,
        vorname: p.vorname || '',
        transfermarkt_url: p.transfermarkt_url || undefined,
      }));
      const statusMap = await loadBeraterStatusForLineup(allLineupForBerater);
      setBeraterStatusMap(statusMap);

      // Berichte-Anzahl aus ANDEREN Spielen ("schon X-mal gesehen") fürs Badge;
      // der Bericht zum aktuellen Spiel wird nur über das Stift-Symbol gezeigt
      loadReportCountsForLineup(allLineupForBerater, matchId)
        .then(setReportCounts)
        .catch(() => setReportCounts(new Map()));
    } else {
      // Keine Aufstellung vorhanden
      setHomeLineup([]);
      setHomeSubs([]);
      setAwayLineup([]);
      setAwaySubs([]);
      setEvaluatedPlayerIds(new Set());
      setBeraterStatusMap(new Map());
      setReportCounts(new Map());
    }
  };

  // Berater-Status Farben für Lineup berechnen
  const evalColors = useMemo(() => {
    const map = new Map<string, { bg: string; border: string }>();
    for (const [playerId, entry] of beraterStatusMap) {
      if (entry.status === 'interessant') {
        map.set(playerId, { bg: colors.success + '12', border: colors.success });
      } else if (entry.status === 'nicht_interessant') {
        map.set(playerId, { bg: colors.error + '12', border: colors.error });
      } else if (entry.status === 'watchlist') {
        map.set(playerId, { bg: colors.warning + '12', border: colors.warning });
      }
    }
    return map;
  }, [beraterStatusMap, colors]);

  // Grünes W hinter dem Namen für Spieler auf der Watchlist (Matti 2026-11-15)
  const watchlistPlayerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [playerId, entry] of beraterStatusMap) if (entry.onWatchlist || entry.status === 'watchlist') ids.add(playerId);
    return ids;
  }, [beraterStatusMap]);

  // OPTIMIERTE Transfermarkt-Suche: Findet Spieler UND holt Berater + Geburtsdatum in EINEM Durchgang
  const searchTransfermarktForLineup = async (matchId: string, homeTeam: string, awayTeam: string) => {
    // Alle Spieler aus Supabase laden
    const result = await loadLineups(matchId);
    if (!result.success || !result.data) return;

    // Altersklasse des Spiels für die Plausibilitätsprüfung (U15-Spiel -> kein Jahrgang 1994)
    const { data: matchRow } = await supabase
      .from('scouting_matches')
      .select('age_group')
      .eq('id', matchId)
      .maybeSingle();
    const matchAgeGroup: string | null = (matchRow as any)?.age_group || null;

    const allPlayers = result.data;

    // Spieler ohne TM-URL oder ohne vollständige Profildaten suchen.
    // Platzhalter-Namen ("k.A.") NIE suchen — die TM-Namenssuche würde einen
    // beliebigen Treffer liefern und ihn allen unbekannten Spielern zuordnen.
    const playersToSearch = allPlayers.filter(p =>
      !isPlaceholderName(p.name) && (!p.transfermarkt_url || !p.agent_name || !p.birth_date)
    );
    if (playersToSearch.length === 0) {
      console.log('All players already have TM data');
      return;
    }

    setIsSearchingTM(true);
    setTmSearchProgress({ current: 0, total: playersToSearch.length, playerName: 'DB-Lookup...' });

    try {
      // SCHRITT 1: Zuerst in berater_players DB nachschlagen (sofort, kein Rate-Limiting)
      const dbResults = await enrichFromBeraterDB(
        playersToSearch.map(p => ({
          id: p.id,
          name: p.name,
          vorname: p.vorname || undefined,
          clubHint: p.club || (p.team === 'home' ? homeTeam : awayTeam),
          transfermarkt_url: p.transfermarkt_url,
          agent_name: p.agent_name,
          agent_company: p.agent_company,
          has_agent: p.has_agent,
          birth_date: p.birth_date,
        })),
      );

      // DB-Treffer sofort speichern + DB-Namen in Aufstellung übernehmen
      const dbMatched = dbResults.filter(r => r.matched);
      for (const dbResult of dbMatched) {
        // Falscher Namensvetter? Geburtsjahr muss zur Altersklasse passen
        if (!birthDatePlausibleForAgeGroup(dbResult.birth_date, matchAgeGroup)) {
          console.log(`[BeraterDB] SKIP (Alter passt nicht zu ${matchAgeGroup}): ${dbResult.db_player_name} (${dbResult.birth_date})`);
          continue;
        }
        const updates: Record<string, any> = {};
        if (dbResult.transfermarkt_url) updates.transfermarkt_url = dbResult.transfermarkt_url;
        if (dbResult.agent_name) updates.agent_name = dbResult.agent_name;
        if (dbResult.agent_company) updates.agent_company = dbResult.agent_company;
        updates.has_agent = dbResult.has_agent;
        if (dbResult.birth_date) updates.birth_date = dbResult.birth_date;

        // DB-Spielernamen übernehmen (korrekte Umlaute, TM-Schreibweise)
        if (dbResult.db_player_name) {
          const nameParts = dbResult.db_player_name.split(' ');
          if (nameParts.length === 1) {
            // Künstlername (z.B. "Bernardo")
            updates.name = nameParts[0];
            updates.vorname = '';
          } else {
            // Nachname = letztes Wort, Vorname = Rest
            updates.name = nameParts[nameParts.length - 1];
            updates.vorname = nameParts.slice(0, -1).join(' ');
          }
        }

        if (Object.keys(updates).length > 0) {
          await updatePlayer(dbResult.id, updates);
        }
      }

      console.log(`[BeraterDB] ${dbMatched.length}/${playersToSearch.length} from DB`);

      // SCHRITT 2: Für nicht-gematchte Spieler → TM-Proxy Fallback
      const unmatchedPlayers = dbResults
        .filter(r => !r.matched)
        .map(r => playersToSearch.find(p => p.id === r.id)!)
        .filter(Boolean);

      if (unmatchedPlayers.length > 0) {
        console.log(`[TM-Fallback] ${unmatchedPlayers.length} players need TM search`);
        setTmSearchProgress({ current: dbMatched.length, total: playersToSearch.length, playerName: 'TM-Suche...' });

        const tmResults = await batchSearchPlayersWithFullInfo(
          unmatchedPlayers.map(p => ({
            id: p.id,
            name: p.name,
            vorname: p.vorname || undefined,
            clubHint: p.club || (p.team === 'home' ? homeTeam : awayTeam),
            transfermarkt_url: p.transfermarkt_url,
            agent_name: p.agent_name,
            agent_company: p.agent_company,
            has_agent: p.has_agent,
            birth_date: p.birth_date,
          })),
          (current, total, playerName) => {
            setTmSearchProgress({ current: dbMatched.length + current, total: playersToSearch.length, playerName });
          }
        );

        // TM-Treffer speichern
        for (const tmResult of tmResults) {
          // Falscher Namensvetter? Geburtsjahr muss zur Altersklasse passen
          if (!birthDatePlausibleForAgeGroup(tmResult.birth_date, matchAgeGroup)) {
            console.log(`[TM] SKIP (Alter passt nicht zu ${matchAgeGroup}): ${tmResult.birth_date}`);
            continue;
          }
          if (tmResult.transfermarkt_url || tmResult.agent_name || tmResult.birth_date) {
            await updatePlayer(tmResult.id, {
              transfermarkt_url: tmResult.transfermarkt_url ?? undefined,
              agent_name: tmResult.agent_name ?? undefined,
              agent_company: tmResult.agent_company ?? undefined,
              has_agent: tmResult.has_agent,
              birth_date: tmResult.birth_date ?? undefined,
            });
          }
        }

        const tmFound = tmResults.filter(r => r.transfermarkt_url).length;
        console.log(`[TM-Fallback] ${tmFound}/${unmatchedPlayers.length} found via TM`);
      }

      // Aufstellung neu laden um UI zu aktualisieren
      await fetchLineupForMatch(matchId);

      const allResults = [...dbResults];
      const found = allResults.filter(r => r.transfermarkt_url).length;
      console.log(`TM search complete: ${dbMatched.length} from DB, ${unmatchedPlayers.length} via TM-Fallback`);

    } catch (err) {
      console.error('TM batch search error:', err);
    } finally {
      setIsSearchingTM(false);
    }
  };

  // Berater-Info für alle Spieler mit TM-URL abrufen
  // Kann eigenständig aufgerufen werden oder als Teil der TM-Suche (dann skipStatusReset=true)
  const fetchAgentInfoForLineup = async (matchId: string, skipStatusReset = false) => {
    // Alle Spieler aus Supabase laden
    const result = await loadLineups(matchId);
    if (!result.success || !result.data) return;

    const allPlayers = result.data;

    // Nur Spieler mit TM-URL aber ohne Berater-Info
    const playersWithTM = allPlayers.filter(p =>
      p.transfermarkt_url &&
      !p.agent_name &&
      p.has_agent !== true
    );

    if (playersWithTM.length === 0) {
      console.log('All players already have agent info or no TM URL');
      return;
    }

    if (!skipStatusReset) {
      setIsSearchingTM(true);
    }
    setTmSearchProgress({ current: 0, total: playersWithTM.length, playerName: 'Berater laden...' });

    try {
      const agentResults = await batchFetchAgentInfo(
        playersWithTM.map(p => ({
          id: p.id,
          name: `${p.vorname || ''} ${p.name}`,
          transfermarkt_url: p.transfermarkt_url,
          agent_name: p.agent_name,
          has_agent: p.has_agent,
        })),
        (current, total, playerName) => {
          setTmSearchProgress({ current, total, playerName: `Berater: ${playerName}` });
        }
      );

      // Berater-Info und Geburtsdatum in Supabase speichern
      for (const result of agentResults) {
        await updatePlayer(result.id, {
          agent_name: result.agent_name ?? undefined,
          agent_company: result.agent_company ?? undefined,
          has_agent: result.has_agent,
          birth_date: result.birth_date ?? undefined,
        });
      }

      // Aufstellung neu laden
      await fetchLineupForMatch(matchId);

      console.log(`Agent fetch complete: ${agentResults.filter(r => r.has_agent).length} agents found`);
    } catch (err) {
      console.error('Agent batch fetch error:', err);
    } finally {
      if (!skipStatusReset) {
        setIsSearchingTM(false);
      }
    }
  };

  // Initial laden
  useEffect(() => {
    fetchMatches();
    fetchAreaGames();
  }, []);

  // Fussball.de URL laden
  const handleLoadFromUrl = async () => {
    if (!fussballDeUrl.trim()) {
      setUrlError('Bitte eine URL eingeben');
      return;
    }

    if (!isValidFussballDeUrl(fussballDeUrl)) {
      setUrlError('Bitte eine gültige fussball.de URL eingeben');
      return;
    }

    setIsLoadingUrl(true);
    setUrlError('');

    try {
      const result = await fetchMatchFromUrl(fussballDeUrl);

      if (result.success && result.data) {
        setNewMatchData({
          homeTeam: result.data.homeTeam || '',
          awayTeam: result.data.awayTeam || '',
          date: result.data.date || '',
          time: result.data.time || '',
          mannschaft: result.data.ageGroup || 'Herren',
          matchType: result.data.matchType || 'Punktspiel',
          location: result.data.location || '',
        });
        setUrlError('');
        // Debug-Info speichern wenn Ort leer ist
        if (!result.data.location && result.debug) {
          setScrapeDebugInfo(result.debug);
        } else {
          setScrapeDebugInfo(null);
        }
      } else {
        setUrlError(result.error || 'Konnte Daten nicht laden');
        // Debug-Info bei Fehler speichern
        if (result.debug) {
          setScrapeDebugInfo(result.debug);
        }
      }
    } catch (err) {
      setUrlError('Fehler beim Laden der Daten');
    } finally {
      setIsLoadingUrl(false);
    }
  };

  // Neues Spiel erstellen oder bearbeiten
  const handleCreateMatch = async () => {
    if (!newMatchData.homeTeam || !newMatchData.awayTeam) {
      setUrlError('Bitte beide Teams eingeben');
      return;
    }

    if (isEditingMatch && selectedMatch) {
      // Bestehendes Spiel aktualisieren
      const result = await updateMatch(selectedMatch.id, {
        home_team: newMatchData.homeTeam,
        away_team: newMatchData.awayTeam,
        match_date: newMatchData.date || undefined,
        match_time: newMatchData.time || undefined,
        age_group: newMatchData.mannschaft,
        match_type: newMatchData.matchType,
        location: newMatchData.location || undefined,
        fussball_de_url: fussballDeUrl || undefined,
      });

      if (result.success) {
        await fetchMatches(); // Neu laden
      }
    } else {
      // Neues Spiel erstellen
      console.log('Creating match with fussball_de_url:', fussballDeUrl);
      const result = await createMatch({
        home_team: newMatchData.homeTeam,
        away_team: newMatchData.awayTeam,
        match_date: newMatchData.date ? formatDateForDisplay(newMatchData.date) : undefined,
        match_time: newMatchData.time || undefined,
        age_group: newMatchData.mannschaft,
        match_type: newMatchData.matchType,
        location: newMatchData.location || undefined,
        fussball_de_url: fussballDeUrl || undefined,
      });
      console.log('Create match result:', result.success, result.data?.fussball_de_url);

      if (result.success) {
        await fetchMatches(); // Neu laden
      }
    }

    setAddMatchModalVisible(false);
    resetAddMatchForm();
  };

  // Formular zurücksetzen
  const resetAddMatchForm = () => {
    setFussballDeUrl('');
    setUrlError('');
    setIsEditingMatch(false);
    setScrapeDebugInfo(null);
    setNewMatchData({
      homeTeam: '',
      awayTeam: '',
      date: '',
      time: '',
      mannschaft: 'Herren',
      matchType: 'Punktspiel',
      location: '',
    });
  };

  // Sortier-Funktionen
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const getSortIndicator = (field: SortField): string => {
    if (sortField !== field) return '';
    return sortDirection === 'asc' ? ' ▲' : ' ▼';
  };

  // Alters-Rang für die Sortierung: Herren zuerst, dann absteigend U23, U21, U19, U17 ...
  const ageRank = (mannschaft: string): number => {
    const m = (mannschaft || '').trim();
    if (/^herren/i.test(m)) return 0;
    const u = m.match(/^u\s*(\d+)/i);
    if (u) return 100 - parseInt(u[1], 10);
    return 999; // Unbekanntes (z.B. "Frauen", Turniere) ans Ende der Gleichstand-Gruppe
  };

  // "9:00" / "15:30 Uhr" → "09:00" (lexikografisch sortierbar); ohne Zeit ans Ende
  const normTime = (zeit: string | null | undefined): string => {
    const m = (zeit || '').match(/(\d{1,2})[:.](\d{2})/);
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '99:99';
  };

  const getSortedMatches = (matchList: Match[]): Match[] => {
    return [...matchList].sort((a, b) => {
      let valueA: any, valueB: any;
      switch (sortField) {
        case 'datum':
          // Deutsches Datum korrekt parsen (DD.MM.YY oder DD.MM.YYYY)
          const dateA = parseDateString(a.datum);
          const dateB = parseDateString(b.datum);
          valueA = dateA ? dateA.getTime() : 0;
          valueB = dateB ? dateB.getTime() : 0;
          break;
        case 'zeit':
          valueA = a.zeit || '';
          valueB = b.zeit || '';
          break;
        case 'art':
          valueA = a.art?.toLowerCase() || '';
          valueB = b.art?.toLowerCase() || '';
          break;
        case 'spiel':
          valueA = a.spiel?.toLowerCase() || '';
          valueB = b.spiel?.toLowerCase() || '';
          break;
        case 'mannschaft':
          valueA = a.mannschaft || '';
          valueB = b.mannschaft || '';
          break;
        case 'ort':
          valueA = a.ort?.toLowerCase() || '';
          valueB = b.ort?.toLowerCase() || '';
          break;
        default:
          return 0;
      }
      if (valueA < valueB) return sortDirection === 'asc' ? -1 : 1;
      if (valueA > valueB) return sortDirection === 'asc' ? 1 : -1;
      // Gleichstand: Datum → Uhrzeit → Alter (Herren, U23, U21, ...) → Alphabet
      const dA = parseDateString(a.datum)?.getTime() ?? 0;
      const dB = parseDateString(b.datum)?.getTime() ?? 0;
      if (dA !== dB) return dA - dB;
      const tA = normTime(a.zeit);
      const tB = normTime(b.zeit);
      if (tA !== tB) return tA < tB ? -1 : 1;
      const rA = ageRank(a.mannschaft);
      const rB = ageRank(b.mannschaft);
      if (rA !== rB) return rA - rB;
      return (a.spiel || '').localeCompare(b.spiel || '', 'de');
    });
  };

  const toggleMatchSelection = (matchId: string) => {
    setSelectedMatches(prev =>
      prev.includes(matchId)
        ? prev.filter(id => id !== matchId)
        : [...prev, matchId]
    );
  };

  // Alle sichtbaren Spiele auswählen/abwählen
  const toggleSelectAll = () => {
    const visibleMatchIds = filteredMatches.map(m => m.id);
    const allSelected = visibleMatchIds.every(id => selectedMatches.includes(id));

    if (allSelected) {
      // Alle abwählen
      setSelectedMatches(prev => prev.filter(id => !visibleMatchIds.includes(id)));
    } else {
      // Alle auswählen
      setSelectedMatches(prev => [...new Set([...prev, ...visibleMatchIds])]);
    }
  };

  // Kalender-Export (.ics, siehe utils/calendarExport): feste UID je Spiel, Zeiten in
  // Europe/Berlin, unsere Spieler + fussball.de-Link in der Beschreibung
  const exportGamesToCalendar = (games: Match[], filename: string) => {
    // Wettbewerb eigener Spiele vom gleichen Umgebungs-Spiel (gleicher fussball.de-Link)
    const compByUrl = new Map(areaMatches.filter((a) => a.fussballDeUrl && a.wettbewerb).map((a) => [a.fussballDeUrl as string, a.wettbewerb as string]));
    return downloadIcs(
      games.map((g) => ({
        ...g,
        wettbewerb: g.wettbewerb || (g.fussballDeUrl ? compByUrl.get(g.fussballDeUrl) : null) || g.art,
        players: kmhPlayersFor(g),
      })),
      filename,
    );
  };

  const exportSelectedToCalendar = () => {
    const selectedGames = matches.filter(m => selectedMatches.includes(m.id));
    if (selectedGames.length === 0) {
      showAlert('Hinweis', 'Bitte wähle mindestens ein Spiel aus.');
      return;
    }
    void exportGamesToCalendar(selectedGames, `spiele_${new Date().toISOString().split('T')[0]}.ics`);

    // Auswahl zurücksetzen
    setSelectedMatches([]);
  };

  // Aufstellung automatisch von fussball.de holen, wenn noch keine gespeichert ist.
  // Läuft still im Hintergrund: liefert fussball.de (noch) nichts, passiert einfach nichts.
  const autoScrapeLineupIfEmpty = async (matchId: string, fussballDeUrl?: string | null, spiel?: string) => {
    if (!fussballDeUrl) return;
    try {
      const existing = await loadLineups(matchId);
      if (existing.success && existing.data && existing.data.length > 0) return; // schon vorhanden
      const scraperResult = await scrapeLineupsFromFussballDe(fussballDeUrl);
      if (!(scraperResult.success && scraperResult.data?.available)) return; // noch nicht veröffentlicht
      const d = scraperResult.data;
      const prep = (
        players: { nummer: string; vorname: string; name: string; jahrgang: string; position: string; isGoalkeeper?: boolean; isCaptain?: boolean }[],
        team: 'home' | 'away',
        isStarter: boolean
      ) => players.map(p => ({
        team, is_starter: isStarter, nummer: p.nummer, vorname: p.vorname, name: p.name,
        jahrgang: p.jahrgang, position: p.position,
        is_goalkeeper: p.isGoalkeeper ?? false, is_captain: p.isCaptain ?? false,
      }));
      const all = [
        ...prep(d.homeStarters, 'home', true),
        ...prep(d.homeSubs, 'home', false),
        ...prep(d.awayStarters, 'away', true),
        ...prep(d.awaySubs, 'away', false),
      ];
      if (!all.length) return;
      const saved = await replaceLineup(matchId, all);
      if (saved.success) {
        await fetchLineupForMatch(matchId); // aktualisiert das (evtl. offene) Spiel-Modal
        const [homeTeam, awayTeam] = (spiel || '').split(' - ');
        searchTransfermarktForLineup(matchId, homeTeam || '', awayTeam || '');
      }
    } catch { /* Auto-Load ist Komfort — Fehler nie durchschlagen lassen */ }
  };

  const handleMatchPress = async (match: Match) => {
    // Umgebungs-Spiel: Detail-Modal mit Spieldaten + "Zu Meine Spiele hinzufügen"
    if (match.isAreaGame) {
      setAreaDetail(match);
      return;
    }
    setSelectedMatch(match);
    setNotesOpen(false);
    setModalVisible(true);
    // Aufstellung aus Supabase laden
    await fetchLineupForMatch(match.id);
    // Noch keine Aufstellung? Im Hintergrund automatisch von fussball.de holen
    // (vor Ort: Spiel öffnen genügt, die Aufstellungen erscheinen von selbst).
    // Im Archiv NICHT nachladen: die gespeicherte Aufstellung bleibt maßgeblich,
    // auch wenn fussball.de das Spiel längst gelöscht hat.
    if (viewTab !== 'archiv') {
      void autoScrapeLineupIfEmpty(match.id, match.fussballDeUrl, match.spiel);
    }
  };

  // Umgebungs-Spiel als eigenes Event übernehmen (bekommt damit Aufstellung/Scouting)
  const handleAddAreaGameToMyGames = async () => {
    if (!areaDetail || addingAreaGame) return;
    setAddingAreaGame(true);
    // DFB-Termin (liegt schon in der Tabelle): nur "Ich bin dabei" setzen
    if (!areaDetail.isAreaGame && areaDetail.source === 'dfb') {
      if (await setDfbAttending(areaDetail.id, true)) {
        setMatches(prev => prev.map(m => m.id === areaDetail.id ? { ...m, attending: true } : m));
        setAreaDetail({ ...areaDetail, attending: true });
      }
      setAddingAreaGame(false);
      return;
    }
    // Turniername nicht in Heim/Gast zerlegen
    const [home, ...rest] = areaDetail.isTournament ? [areaDetail.spiel] : areaDetail.spiel.split(' - ');
    // Duplikat-Schutz: gleiches Spiel existiert schon als eigenes? Über den fussball.de-Link, sonst
    // Teams + Datum + Altersklasse. Ohne Altersklasse galt U14 als Duplikat des U15-Spiels derselben
    // Vereine am selben Tag und ließ sich nicht hinzufügen (Dortmund - Leverkusen, Matti 2026-11-14).
    let dupeQuery = supabase
      .from('scouting_matches')
      .select('id')
      .eq('match_date', areaDetail.datum)
      .is('source', null)
      .or(`created_by.is.null,created_by.eq.${currentUserId()}`);
    if (areaDetail.fussballDeUrl) {
      dupeQuery = dupeQuery.eq('fussball_de_url', areaDetail.fussballDeUrl);
    } else {
      dupeQuery = dupeQuery
        .eq('home_team', home?.trim() || areaDetail.spiel)
        .eq('away_team', rest.join(' - ').trim());
      dupeQuery = areaDetail.mannschaft ? dupeQuery.eq('age_group', areaDetail.mannschaft) : dupeQuery.is('age_group', null);
    }
    const { data: dupe } = await dupeQuery.limit(1);
    if (dupe && dupe.length > 0) {
      await fetchMatches();
      setAddingAreaGame(false);
      return;
    }
    const result = await createMatch({
      home_team: home?.trim() || areaDetail.spiel,
      away_team: rest.join(' - ').trim(),
      match_date: areaDetail.datum,
      match_time: areaDetail.zeit || null,
      age_group: areaDetail.mannschaft || null,
      match_type: areaDetail.art || 'Punktspiel',
      location: areaDetail.ort || null,
      fussball_de_url: areaDetail.fussballDeUrl || null,
      // Hallenturnier: mehrtägig + gilt sofort als "Ich bin dabei" (Art Hallenturnier
      // wird in Meine Spiele sonst wie ein DFB-Termin ohne Zusage ausgeblendet)
      ...(areaDetail.isTournament ? { match_date_end: areaDetail.datumEnde || null, attending: true } : {}),
    } as any);
    if (result.success) {
      await fetchMatches(); // eigene Liste aktualisieren (Umgebungs-Duplikat wird ausgeblendet)
      // Aufstellung direkt automatisch laden (falls fussball.de sie schon hat)
      if (result.data && !areaDetail.isTournament) {
        void autoScrapeLineupIfEmpty(result.data.id, areaDetail.fussballDeUrl, areaDetail.spiel);
      }
    }
    setAddingAreaGame(false);
  };

  // Nachfrage vor dem Entfernen aus "Meine Spiele" (Umgebungs-Detail)
  const [confirmRemoveArea, setConfirmRemoveArea] = useState(false);
  const [removingArea, setRemovingArea] = useState(false);
  const handleRemoveAreaFromMyGames = async (ownId: string) => {
    if (removingArea) return;
    setRemovingArea(true);
    const own = matches.find(m => m.id === ownId);
    if (own?.source === 'dfb') {
      // DFB-Termin bleibt in "Anstehend", verliert nur die Markierung
      await setDfbAttending(ownId, false);
    } else {
      await deleteMatch(ownId);
    }
    await fetchMatches();
    setRemovingArea(false);
    setConfirmRemoveArea(false);
    // Detail-Fenster schließen: es zeigt sonst weiter "Ich bin beim Spiel"
    setAreaDetail(null);
  };

  // DFB-Kaderliste (wie auf dfb.de: Funktion · Name · Geburtstag · Verein · Spiele · Tore)
  const [kaderView, setKaderView] = useState<{ match: Match; rows: DbLineup[]; loading: boolean } | null>(null);
  // Spielerprofil (geteiltes Retro-Modal wie Watchlist/Dashboard) aus der Kaderliste
  const [kaderDetailPlayer, setKaderDetailPlayer] = useState<StipendiumSearchPlayer | null>(null);
  const openKaderPlayer = async (r: DbLineup) => {
    const fullName = [r.vorname, r.name].filter(Boolean).join(' ');
    const tmId = (r.transfermarkt_url || '').match(/\/spieler\/(\d+)/)?.[1] || null;
    const sp = await fetchSearchPlayer(tmId, fullName);
    // Geburtsdatum aus dem DFB-Kader ist ISO → "DD.MM.YYYY"
    const iso = (r.birth_date || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    const birth = iso ? `${iso[3]}.${iso[2]}.${iso[1]}` : (r.birth_date || null);
    setKaderDetailPlayer(sp || {
      id: r.id,
      player_name: fullName,
      birth_date: birth,
      age: ageFromBirthDate(birth),
      position: r.is_goalkeeper ? 'TW' : (r.position || null),
      current_agent_name: /^kein berater/i.test(r.agent_name || '') ? null : (r.agent_name || null),
      current_agent_company: r.agent_company || null,
      agent_url: null,
      tm_player_id: tmId,
      tm_profile_url: r.transfermarkt_url || null,
      market_value: null,
      contract_until: null,
      is_vereinslos: false,
      club_name: r.club || null,
      club_tm_id: null,
      league_name: null,
    });
  };
  const dfbGermanySide = (m: Match): 'home' | 'away' => {
    const [home] = (m.spiel || '').split(' - ');
    return /deutschland/i.test(home || '') || !(m.spiel || '').includes(' - ') ? 'home' : 'away';
  };
  const openKader = async (m: Match) => {
    setKaderView({ match: m, rows: [], loading: true });
    const res = await loadLineups(m.id);
    const side = dfbGermanySide(m);
    const rows = (res.success && res.data ? res.data : [])
      // Kader = deutsche Seite (Gegner-Zeilen aus der Aufstellung haben keinen Verein)
      .filter((r) => r.team === side || !!r.club)
      .sort((a, b) => (Number(!!b.is_goalkeeper) - Number(!!a.is_goalkeeper)) || (a.name || '').localeCompare(b.name || '', 'de'));
    setKaderView({ match: m, rows, loading: false });
    // Transfermarkt-Profil + Berater nachziehen (Verein des Spielers als Suchhinweis), dann Liste aktualisieren
    if (rows.some((r) => !isPlaceholderName(r.name) && (!r.transfermarkt_url || !r.agent_name))) {
      await searchTransfermarktForLineup(m.id, 'Deutschland', '');
      const again = await loadLineups(m.id);
      if (again.success && again.data) {
        const byId = new Map(again.data.map((r) => [r.id, r]));
        setKaderView((cur) => cur && cur.match.id === m.id ? { ...cur, rows: cur.rows.map((r) => byId.get(r.id) || r) } : cur);
      }
    }
  };
  // DFB-Länderspiel: Aufstellung von der Datencenter-Spielseite holen, dann Scouting öffnen
  const [dfbLineupLoading, setDfbLineupLoading] = useState(false);
  const openDfbScouting = async (m: Match) => {
    setAreaDetail(null);
    setSelectedMatch(m);
    setModalVisible(true);
    await fetchLineupForMatch(m.id);
    if (!(m.spiel || '').includes(' - ')) return; // Lehrgang: nur Kader
    setDfbLineupLoading(true);
    try {
      const { data } = await supabase.functions.invoke('dfb-sync', { body: { lineup: m.id } });
      if (data?.available) await fetchLineupForMatch(m.id);
    } catch { /* Aufstellung ist Komfort — Kader bleibt sichtbar */ }
    setDfbLineupLoading(false);
  };

  // Ist das Umgebungs-Spiel schon als eigenes Event übernommen?
  const isAreaGameAdded = (m: Match | null): boolean =>
    !!m?.fussballDeUrl && matches.some((x) => !x.foreign && x.fussballDeUrl === m.fussballDeUrl);

  // Spiele anderer (Scouts, Kollegen) nach fussball.de-Link: zeigt den orangen Punkt auch
  // an der eigenen Zeile und am Umgebungs-Spiel
  const othersByUrl = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const m of matches) {
      if (m.foreign && m.fussballDeUrl) map.set(m.fussballDeUrl, [...(map.get(m.fussballDeUrl) || []), ...(m.others || [])]);
    }
    return map;
  }, [matches]);
  const ownUrls = useMemo(() => new Set(matches.filter((m) => !m.foreign).map((m) => m.fussballDeUrl).filter(Boolean)), [matches]);

  // Ort in Karten-App öffnen (Google Maps / Apple Maps)
  const openLocationInMaps = (location: string) => {
    if (!location) return;

    const encodedLocation = encodeURIComponent(location);

    // Auf iOS Apple Maps bevorzugen, sonst Google Maps
    if (Platform.OS === 'ios') {
      // Apple Maps URL Schema
      const appleUrl = `maps://maps.apple.com/?q=${encodedLocation}`;
      Linking.canOpenURL(appleUrl).then((supported) => {
        if (supported) {
          Linking.openURL(appleUrl);
        } else {
          // Fallback zu Google Maps im Browser
          Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodedLocation}`);
        }
      });
    } else {
      // Android/Web: Google Maps
      Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodedLocation}`);
    }
  };

  const handlePlayerSelect = useCallback(async (player: Player) => {
    if (!selectedMatch) return;

    // Bestimmen ob Spieler von Heim- oder Auswärtsmannschaft
    const [homeTeam, awayTeam] = selectedMatch.spiel.split(' - ') || [];
    const isHomePlayer = homeLineup.some(p => p.id === player.id) || homeSubs.some(p => p.id === player.id);
    // DFB-Kader: Verein aus der Kaderliste (nicht "Lehrgang"); sonst Mannschaft aus der Begegnung
    const playerClub = player.club || (isHomePlayer ? homeTeam : awayTeam);

    // TM-URL und Agent-Info suchen wenn noch nicht vorhanden
    let tmUrl = player.transfermarkt_url;

    // U16-Platzhalter ("Berater bekannt - Spieler unter 16") aus früherer Suche:
    // Berater jetzt über die TM-API nachladen (Proxy löst ihn auf)
    if (tmUrl && /spieler unter 16/i.test(player.agent_name || '')) {
      try {
        const result = await fetchAgentInfo(tmUrl);
        if (result.success && result.agentInfo?.agentName && !/spieler unter 16/i.test(result.agentInfo.agentName)) {
          await updatePlayer(player.id, {
            agent_name: result.agentInfo.agentName,
            agent_company: result.agentInfo.agentCompany ?? undefined,
            has_agent: result.agentInfo.hasAgent,
          });
          player.agent_name = result.agentInfo.agentName;
          const patch = (players: Player[]) => players.map(p => (p.id === player.id ? { ...p, agent_name: player.agent_name } : p));
          setHomeLineup(prev => patch(prev));
          setAwayLineup(prev => patch(prev));
          setHomeSubs(prev => patch(prev));
          setAwaySubs(prev => patch(prev));
        }
      } catch (err) {
        console.error('Fehler beim Nachladen des U16-Beraters:', err);
      }
    }

    if (!tmUrl) {
      const fullName = `${player.vorname} ${player.name}`;
      // Vereinsname aus dem aktuellen Spiel für besseres Matching
      const clubHint = playerClub || '';

      console.log('Searching player:', fullName, 'Club:', clubHint);

      // Transfermarkt-Suche mit Vereins-Hint
      const searchResult = await findBestMatch(fullName, clubHint);

      if (searchResult.success && searchResult.player?.profileUrl) {
        tmUrl = searchResult.player.profileUrl;

        // In Supabase speichern
        await updatePlayer(player.id, {
          transfermarkt_url: tmUrl,
        });

        // Agent-Info nachladen
        try {
          const result = await fetchAgentInfo(tmUrl);
          if (result.success && result.agentInfo) {
            await updatePlayer(player.id, {
              agent_name: result.agentInfo.agentName ?? undefined,
              agent_company: result.agentInfo.agentCompany ?? undefined,
              has_agent: result.agentInfo.hasAgent,
              birth_date: result.agentInfo.birthDate ?? undefined,
            });
            // Player-Objekt aktualisieren für Navigation
            player.agent_name = result.agentInfo.agentName ?? undefined;
            player.birth_date = result.agentInfo.birthDate ?? undefined;
          }
        } catch (err) {
          console.error('Fehler beim Laden der Agent-Info:', err);
        }

        // Lokalen State aktualisieren
        const updatePlayerTmData = (players: Player[]): Player[] => {
          return players.map(p =>
            p.id === player.id
              ? {
                  ...p,
                  transfermarkt_url: tmUrl,
                  agent_name: player.agent_name,
                  birth_date: player.birth_date,
                }
              : p
          );
        };
        setHomeLineup(prev => updatePlayerTmData(prev));
        setAwayLineup(prev => updatePlayerTmData(prev));
        setHomeSubs(prev => updatePlayerTmData(prev));
        setAwaySubs(prev => updatePlayerTmData(prev));
      }
    }

    // Direkt zur Spielerbewertung navigieren
    setModalVisible(false);
    setShouldReopenModal(true);
    navigation.navigate('PlayerEvaluation', {
      matchId: selectedMatch.id,
      lineupPlayerId: player.id,
      matchName: selectedMatch.spiel,
      matchDate: selectedMatch.datum,
      matchArt: selectedMatch.art,
      matchZeit: selectedMatch.zeit,
      fussballDeUrl: selectedMatch.fussballDeUrl,
      mannschaft: selectedMatch.mannschaft,
      playerName: `${player.name}, ${player.vorname}`,
      playerNumber: player.nummer?.replace(/^0+/, '') || '', // Führende Nullen entfernen
      // Torwart-Flag (T) aus der Aufstellung -> Position TW vorbelegen
      playerPosition: player.isGoalkeeper ? 'TW' : player.position,
      playerBirthYear: player.jahrgang,
      playerBirthDate: player.birth_date || undefined, // Vollständiges Geburtsdatum von TM
      playerClub: playerClub || '', // Vereinsname aus Aufstellung
      transfermarktUrl: tmUrl,
      agentName: player.agent_name || undefined,
      playerHeight: undefined,
      beraterPlayerId: beraterStatusMap.get(player.id)?.beraterPlayerId || undefined,
    });
  }, [selectedMatch, homeLineup, homeSubs, navigation, beraterStatusMap]);

  // Memoized handlers for field changes in edit mode (combined for lineup + subs)
  const handleHomeFieldChange = useCallback((playerId: string, field: keyof Player, value: string) => {
    // Update in lineup if found there
    setEditedHomeLineup(prev => {
      if (prev.some(p => p.id === playerId)) {
        return prev.map(p => p.id === playerId ? { ...p, [field]: value } : p);
      }
      return prev;
    });
    // Update in subs if found there
    setEditedHomeSubs(prev => {
      if (prev.some(p => p.id === playerId)) {
        return prev.map(p => p.id === playerId ? { ...p, [field]: value } : p);
      }
      return prev;
    });
  }, []);

  const handleAwayFieldChange = useCallback((playerId: string, field: keyof Player, value: string) => {
    // Update in lineup if found there
    setEditedAwayLineup(prev => {
      if (prev.some(p => p.id === playerId)) {
        return prev.map(p => p.id === playerId ? { ...p, [field]: value } : p);
      }
      return prev;
    });
    // Update in subs if found there
    setEditedAwaySubs(prev => {
      if (prev.some(p => p.id === playerId)) {
        return prev.map(p => p.id === playerId ? { ...p, [field]: value } : p);
      }
      return prev;
    });
  }, []);

  const handleNewPlayer = () => {
    if (!selectedMatch) return;
    // Modal schließen aber merken dass es wieder geöffnet werden soll
    setModalVisible(false);
    setShouldReopenModal(true);
    navigation.navigate('PlayerEvaluation', {
      matchId: selectedMatch.id,
      matchName: selectedMatch.spiel,
      matchDate: selectedMatch.datum,
      matchArt: selectedMatch.art,
      matchZeit: selectedMatch.zeit,
      fussballDeUrl: selectedMatch.fussballDeUrl,
      mannschaft: selectedMatch.mannschaft,
    });
  };

  // Spielerprofil-Modal öffnen und automatisch TM-Daten laden
  const handleOpenPlayerProfile = async (player: Player) => {
    setSelectedPlayerForProfile(player);
    setPlayerTmUrl(player.transfermarkt_url || null);
    setPlayerAgentInfo(null);
    setIsLoadingPlayerData(true);
    setPlayerProfileModalVisible(true);

    try {
      // Wenn noch kein TM-Link vorhanden, suchen
      let tmUrl = player.transfermarkt_url;

      if (!tmUrl) {
        const fullName = `${player.vorname} ${player.name}`;
        // Vereinsname aus dem aktuellen Spiel für besseres Matching
        const [homeTeam, awayTeam] = selectedMatch?.spiel.split(' - ') || [];
        // TODO: Wissen wir ob der Spieler Home oder Away ist? Für jetzt beide probieren
        const clubHint = homeTeam || awayTeam || '';
        const searchResult = await findBestMatch(fullName, clubHint);

        if (searchResult.success && searchResult.player) {
          tmUrl = searchResult.player.profileUrl;
          setPlayerTmUrl(tmUrl);

          // In Supabase speichern
          await updatePlayer(player.id, { transfermarkt_url: tmUrl });

          // Agent-Info nachladen
          try {
            const result = await fetchAgentInfo(tmUrl);
            if (result.success && result.agentInfo) {
              await updatePlayer(player.id, {
                agent_name: result.agentInfo.agentName ?? undefined,
                agent_company: result.agentInfo.agentCompany ?? undefined,
                has_agent: result.agentInfo.hasAgent,
                birth_date: result.agentInfo.birthDate ?? undefined,
              });
              // selectedPlayerForProfile aktualisieren
              setSelectedPlayerForProfile(prev => prev ? {
                ...prev,
                transfermarkt_url: tmUrl,
                agent_name: result.agentInfo?.agentName ?? undefined,
                birth_date: result.agentInfo?.birthDate ?? undefined,
              } : null);
            }
          } catch (err) {
            console.error('Fehler beim Laden der Agent-Info:', err);
          }

          // Lokalen State aktualisieren
          const updatePlayerTmData = (players: Player[]): Player[] => {
            return players.map(p =>
              p.id === player.id ? { ...p, transfermarkt_url: tmUrl } : p
            );
          };
          setHomeLineup(prev => updatePlayerTmData(prev));
          setAwayLineup(prev => updatePlayerTmData(prev));
          setHomeSubs(prev => updatePlayerTmData(prev));
          setAwaySubs(prev => updatePlayerTmData(prev));
        }
      } else if (tmUrl && (!player.agent_name || !player.birth_date)) {
        // URL vorhanden aber Agent-Info fehlt - nachladen
        try {
          const result = await fetchAgentInfo(tmUrl);
          if (result.success && result.agentInfo) {
            await updatePlayer(player.id, {
              agent_name: result.agentInfo.agentName ?? undefined,
              agent_company: result.agentInfo.agentCompany ?? undefined,
              has_agent: result.agentInfo.hasAgent,
              birth_date: result.agentInfo.birthDate ?? undefined,
            });
            // selectedPlayerForProfile aktualisieren
            setSelectedPlayerForProfile(prev => prev ? {
              ...prev,
              agent_name: result.agentInfo?.agentName ?? undefined,
              birth_date: result.agentInfo?.birthDate ?? undefined,
            } : null);
          }
        } catch (err) {
          console.error('Fehler beim Laden der Agent-Info:', err);
        }
      }

      // TM-Link ist jetzt verfügbar
      if (tmUrl) {
        setPlayerTmUrl(tmUrl);
      }
    } catch (err) {
      console.error('Fehler beim Laden der Spielerdaten:', err);
    } finally {
      setIsLoadingPlayerData(false);
    }
  };

  // Transfermarkt-URL öffnen
  const handleOpenTransfermarkt = (url: string) => {
    Linking.openURL(url);
  };

  // Von Spielerprofil zur Bewertung navigieren
  const handleEvaluateFromProfile = () => {
    // Aus dem DFB-Kader-Modal geöffnet: Termin des Kaders verwenden
    const evalMatch = selectedMatch ?? kaderView?.match ?? null;
    if (!evalMatch || !selectedPlayerForProfile) return;
    setPlayerProfileModalVisible(false);
    setModalVisible(false);
    if (kaderView) { setKaderView(null); setAreaDetail(null); } else setShouldReopenModal(true);
    navigation.navigate('PlayerEvaluation', {
      matchId: evalMatch.id,
      matchName: evalMatch.spiel,
      matchDate: evalMatch.datum,
      matchArt: evalMatch.art,
      matchZeit: evalMatch.zeit,
      fussballDeUrl: evalMatch.fussballDeUrl,
      mannschaft: evalMatch.mannschaft,
      playerName: `${selectedPlayerForProfile.name}, ${selectedPlayerForProfile.vorname}`,
      playerNumber: selectedPlayerForProfile.nummer,
      playerPosition: selectedPlayerForProfile.isGoalkeeper ? 'TW' : selectedPlayerForProfile.position,
      playerBirthYear: selectedPlayerForProfile.jahrgang,
      // TM-Daten
      playerBirthDate: selectedPlayerForProfile.birth_date,
      agentName: selectedPlayerForProfile.agent_name,
      transfermarktUrl: selectedPlayerForProfile.transfermarkt_url,
    });
  };

  // Bearbeitungsmodus aktivieren
  const handleEditMatch = () => {
    if (!selectedMatch) return;

    const [homeTeam, awayTeam] = selectedMatch.spiel.split(' - ');

    setEditedMatchData({
      homeTeam: homeTeam || '',
      awayTeam: awayTeam || '',
      datum: selectedMatch.datum,
      zeit: selectedMatch.zeit,
      matchType: selectedMatch.art || 'Punktspiel',
      mannschaft: selectedMatch.mannschaft || 'Herren',
    });

    // Spieleraufstellungen für Bearbeitung kopieren
    setEditedHomeLineup([...homeLineup]);
    setEditedAwayLineup([...awayLineup]);
    setEditedHomeSubs([...homeSubs]);
    setEditedAwaySubs([...awaySubs]);

    setIsEditMode(true);
  };

  // Bearbeitungen speichern
  const handleSaveEditedMatch = async () => {
    if (!selectedMatch) return;

    // In Supabase speichern
    const [homeTeam, awayTeam] = editedMatchData.homeTeam && editedMatchData.awayTeam
      ? [editedMatchData.homeTeam, editedMatchData.awayTeam]
      : selectedMatch.spiel.split(' - ');

    await updateMatch(selectedMatch.id, {
      home_team: homeTeam,
      away_team: awayTeam,
      match_date: editedMatchData.datum || undefined,
      match_time: editedMatchData.zeit || undefined,
      match_type: editedMatchData.matchType,
      age_group: editedMatchData.mannschaft,
    });

    setMatches(prev => prev.map(m => {
      if (m.id === selectedMatch.id) {
        return {
          ...m,
          spiel: `${editedMatchData.homeTeam} - ${editedMatchData.awayTeam}`,
          datum: editedMatchData.datum,
          zeit: editedMatchData.zeit,
          art: editedMatchData.matchType,
          mannschaft: editedMatchData.mannschaft,
        };
      }
      return m;
    }));

    // Spieleraufstellungen speichern
    setHomeLineup([...editedHomeLineup]);
    setAwayLineup([...editedAwayLineup]);
    setHomeSubs([...editedHomeSubs]);
    setAwaySubs([...editedAwaySubs]);

    // Update selectedMatch für die Anzeige
    setSelectedMatch({
      ...selectedMatch,
      spiel: `${editedMatchData.homeTeam} - ${editedMatchData.awayTeam}`,
      datum: editedMatchData.datum,
      zeit: editedMatchData.zeit,
      art: editedMatchData.matchType,
      mannschaft: editedMatchData.mannschaft,
    });

    setIsEditMode(false);
  };

  // Bearbeitung abbrechen
  const handleCancelEdit = () => {
    setIsEditMode(false);
  };

  // Spiel löschen - Bestätigungsdialog öffnen
  const handleDeleteMatch = () => {
    if (!selectedMatch) return;
    setDeleteConfirmVisible(true);
  };

  // Spiel wirklich löschen
  const confirmDeleteMatch = async () => {
    if (!selectedMatch) return;

    // Aus Datenbank löschen
    const result = await deleteMatch(selectedMatch.id);
    if (!result.success) {
      console.error('Fehler beim Löschen:', result.error);
      // Trotzdem UI schließen, aber Fehler loggen
    }

    // Aus lokalem State entfernen
    setMatches(prev => prev.filter(m => m.id !== selectedMatch.id));
    setDeleteConfirmVisible(false);
    setModalVisible(false);
    setSelectedMatch(null);
  };

  // Spieler hinzufügen
  const handleAddPlayer = () => {
    setAddPlayerModalVisible(true);
  };

  // Neuen Spieler speichern
  const handleSaveNewPlayer = () => {
    if (!newPlayerData.name || !newPlayerData.vorname) {
      return;
    }
    // TODO: Spieler zur Aufstellung hinzufügen (wenn Backend implementiert)
    console.log('Neuer Spieler:', newPlayerData);
    setAddPlayerModalVisible(false);
    setNewPlayerData({ vorname: '', name: '', nummer: '', team: 'home' });
  };

  // Aufstellungen von fussball.de importieren und in Supabase speichern
  const handleImportLineups = async () => {
    if (!selectedMatch?.fussballDeUrl) {
      console.log('handleImportLineups: Keine fussballDeUrl vorhanden', {
        selectedMatch: selectedMatch?.id,
        fussballDeUrl: selectedMatch?.fussballDeUrl
      });
      showAlert(
        'Keine URL hinterlegt',
        'Für dieses Spiel ist keine fussball.de URL hinterlegt. Bitte Spiel bearbeiten und URL hinzufügen, oder Screenshot importieren.'
      );
      setLineupStatus('unavailable');
      return;
    }

    setIsLoadingLineups(true);
    setLineupStatus('loading');

    try {
      // Hilfsfunktion: Spieler für Supabase vorbereiten
      const preparePlayersForDb = (
        players: { nummer: string; vorname: string; name: string; jahrgang: string; position: string; isGoalkeeper?: boolean; isCaptain?: boolean }[],
        team: 'home' | 'away',
        isStarter: boolean
      ) => players.map(p => ({
        team,
        is_starter: isStarter,
        nummer: p.nummer,
        vorname: p.vorname,
        name: p.name,
        jahrgang: p.jahrgang,
        position: p.position,
        is_goalkeeper: p.isGoalkeeper ?? false,
        is_captain: p.isCaptain ?? false,
      }));

      // 1. Versuche zuerst den Puppeteer-Scraper (wenn Backend konfiguriert)
      const scraperResult = await scrapeLineupsFromFussballDe(selectedMatch.fussballDeUrl);
      console.log('Puppeteer scraper result:', scraperResult.success, scraperResult.error);

      if (scraperResult.success && scraperResult.data?.available) {
        console.log('Aufstellungen via Scraper geladen!');

        const data = scraperResult.data;

        // In Supabase speichern
        const allPlayers = [
          ...preparePlayersForDb(data.homeStarters, 'home', true),
          ...preparePlayersForDb(data.homeSubs, 'home', false),
          ...preparePlayersForDb(data.awayStarters, 'away', true),
          ...preparePlayersForDb(data.awaySubs, 'away', false),
        ];

        const saveResult = await replaceLineup(selectedMatch.id, allPlayers);

        if (saveResult.success) {
          // Aufstellung neu laden (mit korrekten IDs aus DB)
          await fetchLineupForMatch(selectedMatch.id);

          // Transfermarkt-Links automatisch suchen
          const [homeTeam, awayTeam] = selectedMatch.spiel.split(' - ');
          searchTransfermarktForLineup(selectedMatch.id, homeTeam || '', awayTeam || '');
        }

        // Metadaten (Datum, Uhrzeit, Ort, Ergebnis) speichern wenn vorhanden
        const metaUpdates: Record<string, string | undefined> = {};
        if (data.matchDate) metaUpdates.match_date = data.matchDate;
        if (data.matchTime) metaUpdates.match_time = data.matchTime;
        if (data.location) metaUpdates.location = data.location;
        if (data.result) metaUpdates.result = data.result;

        if (Object.keys(metaUpdates).length > 0) {
          await updateMatch(selectedMatch.id, metaUpdates);
          const matchUpdates: Partial<Match> = {};
          if (data.matchDate) matchUpdates.datum = data.matchDate;
          if (data.matchTime) matchUpdates.zeit = data.matchTime;
          if (data.location) matchUpdates.ort = data.location;
          if (data.result) matchUpdates.ergebnis = data.result;
          setMatches(prev => prev.map(m =>
            m.id === selectedMatch.id ? { ...m, ...matchUpdates } : m
          ));
          setSelectedMatch(prev => prev ? { ...prev, ...matchUpdates } : prev);
        }

        setLineupStatus('available');
        return;
      }

      // 2. Fallback: AJAX-Methode
      console.log('Trying AJAX method for lineups...');
      const result = await fetchLineupsFromUrl(selectedMatch.fussballDeUrl);
      console.log('AJAX result:', JSON.stringify(result, null, 2));

      // Liga-Info aus Scraper oder AJAX sammeln
      const detectedLeague = scraperResult.data?.league || result.data?.league || '';

      if (result.success && result.data) {
        // Metadaten immer speichern (auch wenn keine Aufstellung)
        const ajaxMeta: Record<string, string | undefined> = {};
        if (result.data.matchDate) ajaxMeta.match_date = result.data.matchDate;
        if (result.data.matchTime) ajaxMeta.match_time = result.data.matchTime;
        if (result.data.location) ajaxMeta.location = result.data.location;
        if (result.data.result) ajaxMeta.result = result.data.result;

        if (Object.keys(ajaxMeta).length > 0) {
          await updateMatch(selectedMatch.id, ajaxMeta);
          const matchUpdates: Partial<Match> = {};
          if (result.data.matchDate) matchUpdates.datum = result.data.matchDate;
          if (result.data.matchTime) matchUpdates.zeit = result.data.matchTime;
          if (result.data.location) matchUpdates.ort = result.data.location;
          if (result.data.result) matchUpdates.ergebnis = result.data.result;
          setMatches(prev => prev.map(m =>
            m.id === selectedMatch.id ? { ...m, ...matchUpdates } : m
          ));
          setSelectedMatch(prev => prev ? { ...prev, ...matchUpdates } : prev);
        }

        if (result.data.available) {
          // Aufstellung von fussball.de verfügbar
          const allPlayers = [
            ...preparePlayersForDb(result.data.homeStarters, 'home', true),
            ...preparePlayersForDb(result.data.homeSubs, 'home', false),
            ...preparePlayersForDb(result.data.awayStarters, 'away', true),
            ...preparePlayersForDb(result.data.awaySubs, 'away', false),
          ];

          const saveResult = await replaceLineup(selectedMatch.id, allPlayers);

          if (saveResult.success) {
            await fetchLineupForMatch(selectedMatch.id);
            const [homeTeam, awayTeam] = selectedMatch.spiel.split(' - ');
            searchTransfermarktForLineup(selectedMatch.id, homeTeam || '', awayTeam || '');
          }

          setLineupStatus('available');
          return;
        }
      }

      // 3. Kicker.de Fallback für Profi-Ligen (1./2./3. Liga)
      if (isProLeague(detectedLeague)) {
        console.log(`Pro-Liga erkannt (${detectedLeague}), versuche Kicker.de...`);
        const [homeTeam, awayTeam] = selectedMatch.spiel.split(' - ');

        const kickerResult = await searchAndScrapeKickerLineup(
          homeTeam || '',
          awayTeam || '',
          detectedLeague
        );

        if (kickerResult.success && kickerResult.data?.available) {
          console.log('Aufstellung von Kicker.de geladen!');
          const data = kickerResult.data;

          const allPlayers = [
            ...preparePlayersForDb(data.homeStarters, 'home', true),
            ...preparePlayersForDb(data.homeSubs, 'home', false),
            ...preparePlayersForDb(data.awayStarters, 'away', true),
            ...preparePlayersForDb(data.awaySubs, 'away', false),
          ];

          const saveResult = await replaceLineup(selectedMatch.id, allPlayers);

          if (saveResult.success) {
            await fetchLineupForMatch(selectedMatch.id);
            searchTransfermarktForLineup(selectedMatch.id, homeTeam || '', awayTeam || '');
          }

          if (data.result) {
            await updateMatch(selectedMatch.id, { result: data.result });
            setMatches(prev => prev.map(m =>
              m.id === selectedMatch.id ? { ...m, ergebnis: data.result } : m
            ));
            setSelectedMatch(prev => prev ? { ...prev, ergebnis: data.result } : prev);
          }

          setLineupStatus('available');
          showAlert('Kicker.de', `Aufstellung aus Kicker.de geladen (${detectedLeague}).`);
          return;
        } else {
          console.log('Kicker.de Fallback fehlgeschlagen:', kickerResult.error);
        }
      }

      setLineupStatus('unavailable');
    } catch (err) {
      console.error('Fehler beim Importieren:', err);
      setLineupStatus('unavailable');
    } finally {
      setIsLoadingLineups(false);
    }
  };

  // Aufstellungen aus Bild/PDF extrahieren
  const handleExtractFromMedia = async (source: MediaSource) => {
    if (!selectedMatch) return;

    setLineupSourceModalVisible(false);
    setIsLoadingLineups(true);
    setLineupStatus('loading');

    try {
      const [homeTeam, awayTeam] = selectedMatch.spiel.split(' - ');

      const result = await pickAndExtractLineups(source, homeTeam, awayTeam);

      if (!result.success || !result.data) {
        if (result.error !== 'Keine Datei ausgewählt') {
          showAlert('Fehler', result.error || 'Keine Daten extrahiert');
        }
        setLineupStatus('unavailable');
        return;
      }

      if (!result.data.available) {
        showAlert('Hinweis', 'Keine Aufstellung im Bild erkannt');
        setLineupStatus('unavailable');
        return;
      }

      // Spieler für DB vorbereiten (wie bei handleImportLineups)
      const preparePlayersForDb = (
        players: { nummer: string; vorname: string; name: string; jahrgang: string; position: string; isGoalkeeper?: boolean; isCaptain?: boolean }[],
        team: 'home' | 'away',
        isStarter: boolean
      ) => players.map(p => ({
        team,
        is_starter: isStarter,
        nummer: p.nummer,
        vorname: p.vorname,
        name: p.name,
        jahrgang: p.jahrgang,
        position: p.position,
        is_goalkeeper: p.isGoalkeeper ?? false,
        is_captain: p.isCaptain ?? false,
      }));

      const data = result.data;
      const allPlayers = [
        ...preparePlayersForDb(data.homeStarters, 'home', true),
        ...preparePlayersForDb(data.homeSubs, 'home', false),
        ...preparePlayersForDb(data.awayStarters, 'away', true),
        ...preparePlayersForDb(data.awaySubs, 'away', false),
      ];

      const saveResult = await replaceLineup(selectedMatch.id, allPlayers);

      if (saveResult.success) {
        await fetchLineupForMatch(selectedMatch.id);

        searchTransfermarktForLineup(selectedMatch.id, homeTeam || '', awayTeam || '');
      }

      setLineupStatus('available');

    } catch (err) {
      console.error('Vision extraction error:', err);
      showAlert('Fehler', 'Bildverarbeitung fehlgeschlagen');
      setLineupStatus('unavailable');
    } finally {
      setIsLoadingLineups(false);
    }
  };

  // Quellenauswahl für Aufstellungen anzeigen
  const handleLoadLineups = () => {
    setLineupSourceModalVisible(true);
  };

  // Spiel archivieren (wenn beendet) - auch in DB persistieren
  const archiveFinishedMatches = async () => {
    const toArchive = matches.filter(m => !m.isArchived && isEventFinished(m.datum, m.datumEnde));
    if (toArchive.length === 0) return;
    for (const match of toArchive) {
      await updateMatch(match.id, { is_archived: true });
    }
    setMatches(prev => prev.map(match => {
      if (toArchive.find(a => a.id === match.id)) {
        return { ...match, isArchived: true };
      }
      return match;
    }));
  };

  // Archivierung beim Laden prüfen (nach fetchMatches)
  React.useEffect(() => {
    if (matches.length > 0) {
      archiveFinishedMatches();
    }
  }, [matches.length]);

  // Jahrgang einer Zeile normalisieren ("U17", sonst "Herren") — fürs Filtern
  const rowJahrgang = (m: Match): string => {
    if (/^frauen/i.test(m.mannschaft || '')) return 'Frauen';
    const hit = (m.mannschaft || '').match(/\bU[\s-]?(\d{2})\b/i);
    return hit ? `U${hit[1]}` : 'Herren';
  };

  // Filter-Logik: eigene Termine + Spiele "in der Umgebung" (nur Anstehend),
  // gefiltert nach Suche, Jahrgang und Art
  const filteredMatches = useMemo(() => {
    // Bereits als eigenes Event übernommene Umgebungs-Spiele ausblenden (kein Duplikat)
    const rawPool = showArchive
      ? matches
      : [...matches, ...areaMatches.filter((a) => !a.fussballDeUrl || !ownUrls.has(a.fussballDeUrl))];
    // Vereinsnamen vereinheitlichen (RB Leipzig = RasenBallsport Leipzig); Original für die Suche behalten
    // Zu „Meine Spiele" hinzugefügte Turniere: Turnierdaten (Punkt, Farbe, Links, Teilnehmer) übernehmen,
    // sonst wird der violette Punkt zum normalen Junioren-Punkt und das Fenster zeigt keinen Turnierplan
    const tournamentByUrl = new Map(areaMatches.filter((a) => a.isTournament && a.fussballDeUrl).map((a) => [a.fussballDeUrl as string, a]));
    const pool = rawPool.map((m0) => {
      const t = !m0.isAreaGame && m0.source !== 'dfb' && m0.fussballDeUrl ? tournamentByUrl.get(m0.fussballDeUrl) : undefined;
      const m: Match = t ? {
        ...m0, isTournament: true, tournamentLinks: t.tournamentLinks, nlz: t.nlz, nlzAll: t.nlzAll, teams: t.teams,
        addressRough: t.addressRough, cancelled: t.cancelled, lat: m0.lat ?? t.lat, lng: m0.lng ?? t.lng,
        markerColor: TOURNAMENT_COLOR, datumEnde: m0.datumEnde || t.datumEnde, ort: m0.ort || t.ort, venueAddress: m0.venueAddress || t.venueAddress,
      } : m0;
      // Turniernamen nie vereinheitlichen (sonst wird "U15-Cup …" zu "-Cup …")
      const spiel = m.source === 'dfb' || m.isTournament ? m.spiel : canonicalSpiel(clubLogoMap, m.spiel);
      return spiel === m.spiel ? m : { ...m, spiel, spielRaw: m.spiel };
    });
    const q = searchQuery.toLowerCase();
    const qBase = clubBaseQuery(q);
    const filtered = pool.filter(match => {
      const matchesSearch =
        searchQuery === '' ||
        match.spiel.toLowerCase().includes(q) ||
        (match.spielRaw && match.spielRaw.toLowerCase().includes(q)) ||
        // Vereins-Basis vergleichen (Wortanfang): "Rasenballsport" → "rb" findet "RB Leipzig"
        (qBase.length > 0 && (` ${clubBase(match.spiel)} `).includes(` ${qBase}`)) ||
        match.mannschaft.toLowerCase().includes(q) ||
        // Spielort bewusst nicht durchsuchen: "Köln" fand sonst Leverkusen (Kurtekotten, 51061 Köln), Matti 2026-11-12
        // Ausnahme Hallenturniere: kein Vereinsname, also auch über den Ort finden ("Lübbecke" → Freeway Cup), Matti 2027-01-02
        (!!match.isTournament && !!match.ort && match.ort.toLowerCase().includes(q)) ||
        match.art.toLowerCase().includes(q);

      const matchesJahrgang =
        jahrgangFilter.length === 0 || jahrgangFilter.includes(rowJahrgang(match));

      const matchesArt = artFilter.length === 0 || artFilter.includes(match.art);

      // Datums-Filter: Tag muss im Zeitraum des Events liegen
      let matchesDate = true;
      if (dateFilter) {
        const day = parseDateString(dateFilter);
        const start = parseDateString(match.datum);
        const end = match.datumEnde ? parseDateString(match.datumEnde) : start;
        matchesDate = !!(day && start && end && day >= new Date(start.setHours(0, 0, 0, 0)) && day <= new Date(end.setHours(23, 59, 59, 999)));
      }

      // "Meine Spiele" = eigene kommende Spiele; "Archiv" = eigene vergangene
      // (ab dem Folgetag); "Anstehend" = alles, was noch nicht beendet ist.
      // DFB-Termine (automatisch gesynct) stehen immer in "Anstehend"; in
      // "Meine Spiele"/"Archiv" nur, wenn sie einzeln hinzugefügt wurden (attending).
      if ((viewTab === 'meine' || viewTab === 'archiv') && isDfbSynced(match) && !match.attending && !match.others?.length) return false;
      // Spiele anderer: in "Anstehend" steht das Spiel schon mit orangem Punkt, in "Meine
      // Spiele" reicht die eigene Zeile, wenn ich selbst auch hingehe
      if (match.foreign && (viewTab === 'anstehend' || (viewTab === 'meine' && ownUrls.has(match.fussballDeUrl)))) return false;
      const isArchived = match.isArchived || isEventFinished(match.datum, match.datumEnde);
      const matchesArchiveFilter = viewTab === 'archiv' ? isArchived : !isArchived;

      return matchesSearch && matchesJahrgang && matchesArt && matchesDate && matchesArchiveFilter;
    });
    return getSortedMatches(filtered);
  }, [matches, areaMatches, ownUrls, searchQuery, jahrgangFilter, artFilter, dateFilter, viewTab, sortField, sortDirection, clubLogoMap]);
  // Koordinaten je Spiel wie auf der Karte (eigene Spiele übernehmen sie vom gleichen Umgebungs-Spiel)
  const areaCoordsByUrl = useMemo(() => {
    const m = new Map<string, { lat: number; lng: number }>();
    for (const a of areaMatches) if (a.fussballDeUrl && a.lat != null && a.lng != null) m.set(a.fussballDeUrl, { lat: a.lat, lng: a.lng });
    return m;
  }, [areaMatches]);
  const viewActive = showMap && onlyInView && !!mapBounds;
  const listMatches = useMemo(() => {
    if (!viewActive || !mapBounds) return filteredMatches;
    const [w, so, e, n] = mapBounds;
    return filteredMatches.filter((m) => {
      const c = m.lat != null && m.lng != null ? { lat: m.lat, lng: m.lng } : (m.fussballDeUrl ? areaCoordsByUrl.get(m.fussballDeUrl) : undefined);
      return !!c && c.lat >= so && c.lat <= n && c.lng >= w && c.lng <= e;
    });
  }, [filteredMatches, viewActive, mapBounds, areaCoordsByUrl]);
  const listCountLabel = viewActive
    ? `${listMatches.length} im Kartenausschnitt`
    : String(filteredMatches.length);
  // Zurück auf die erste Portion, wenn sich Filter/Tab/Sortierung ändern
  // (nicht bei jeder Neuberechnung der Liste, sonst springt sie beim Nachladen zurück)
  const listResetKey = [viewTab, searchQuery, jahrgangFilter.join(','), artFilter.join(','), dateFilter, sortField, sortDirection, listMatches.length].join('|');
  useEffect(() => { setListVisibleCount(LIST_PAGE); }, [listResetKey]);
  const listData = useMemo(() => listMatches.slice(0, listVisibleCount), [listMatches, listVisibleCount]);
  // Spiele-Liste (Desktop + Mobile): im Web als einfacher ScrollView mit
  // portionsweisem Nachladen (die FlatList-Virtualisierung misst dort die
  // Zeilen nicht und blieb bei 10 Zeilen stehen); nativ als FlatList.
  // "Meine Spiele": Kalender-Leiste über der Liste (Kästchen je Spiel, Auswahl oder alle als .ics)
  const calendarBar = viewTab === 'meine' && listMatches.length > 0 ? (() => {
    const visibleIds = listMatches.map((m) => m.id);
    const selCount = visibleIds.filter((id) => selectedMatches.includes(id)).length;
    const allSel = selCount === visibleIds.length;
    return (
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap',
        paddingVertical: 8, paddingHorizontal: 12, backgroundColor: RETRO.white,
        borderBottomWidth: 1, borderBottomColor: RETRO.rowBorder,
      }}>
        {/* Ein Export-Symbol: lädt die angehakten Spiele als .ics (alle über "Alle auswählen") */}
        <TouchableOpacity
          disabled={selCount === 0}
          onPress={exportSelectedToCalendar}
          accessibilityLabel="Ausgewählte Spiele in den Kalender exportieren"
          style={[RETRO_BTN, HARD_SHADOW, {
            minHeight: 24, minWidth: 30, paddingVertical: 3, paddingHorizontal: 7,
            alignItems: 'center', justifyContent: 'center', backgroundColor: RETRO.face, opacity: selCount === 0 ? 0.4 : 1, marginRight: 'auto',
          }]}
        >
          <Ionicons name="share-outline" size={16} color={RETRO.text} />
        </TouchableOpacity>
        {/* "Alle auswählen" rechts: Kästchen genau über den Kästchen der Spielzeilen (paddingRight wie dort) */}
        <TouchableOpacity onPress={toggleSelectAll} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 4 }} activeOpacity={0.7}>
          <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>Alle auswählen</Text>
          <SelectBox checked={allSel} />
        </TouchableOpacity>
      </View>
    );
  })() : null;

  const renderGamesList = (style: any) => {
    const empty = (
      <View style={styles.emptyState}>
        <Text style={[styles.emptyText, { color: RETRO.textMuted }]}>
          {viewTab === 'archiv' ? 'Keine archivierten Spiele' : viewActive ? 'Keine Spiele im Kartenausschnitt' : 'Keine Spiele gefunden'}
        </Text>
      </View>
    );
    if (Platform.OS === 'web') {
      return (
        <ScrollView
          style={style}
          onScroll={(e) => handleListScroll(e, listMatches.length)}
          scrollEventThrottle={100}
        >
          {calendarBar}
          {listData.length === 0
            ? empty
            : listData.map((item) => <React.Fragment key={item.id}>{renderGameRow({ item })}</React.Fragment>)}
        </ScrollView>
      );
    }
    return (
      <FlatList
        style={style}
        data={listData}
        keyExtractor={(item) => item.id}
        renderItem={renderGameRow}
        initialNumToRender={LIST_PAGE}
        onEndReached={() => setListVisibleCount((c) => Math.min(c + LIST_PAGE, listMatches.length))}
        onEndReachedThreshold={1}
        ListHeaderComponent={calendarBar}
        ListEmptyComponent={empty}
      />
    );
  };

  // Anzahl archivierter Spiele
  // Zähler für "Meine Spiele"/"Archiv": DFB-Termine nur, wenn hinzugefügt (attending)
  const ownMatchCount = useMemo(
    () => matches.filter(m => !isDfbSynced(m) || m.attending || m.others?.length),
    [matches]
  );
  const archivedCount = ownMatchCount.filter(m => m.isArchived || isEventFinished(m.datum, m.datumEnde)).length;
  const meineCount = ownMatchCount.length - archivedCount;

  // Jahrgangs-Optionen dynamisch: nur Jahrgänge, die im Spielplan vorkommen
  const jahrgangOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of [...matches, ...areaMatches]) set.add(rowJahrgang(m));
    const jugend = Array.from(set)
      .filter((x) => x !== 'Herren' && x !== 'Frauen')
      .sort((a, b) => parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10));
    return [...jugend, ...(set.has('Herren') ? ['Herren'] : []), ...(set.has('Frauen') ? ['Frauen'] : [])];
  }, [matches, areaMatches]);

  // Filter-Pill mit Mehrfachauswahl-Dropdown (Jahrgang bzw. Art)
  const renderFilterPill = (key: 'jahrgang' | 'art') => {
    const isJahr = key === 'jahrgang';
    const options = isJahr ? jahrgangOptions : SPIELART_OPTIONS.map(o => o.value);
    const sel = isJahr ? jahrgangFilter : artFilter;
    const setSel = isJahr ? setJahrgangFilter : setArtFilter;
    const open = filterMenu === key;
    const label = isJahr ? 'Jahrgang' : 'Art';
    const text = sel.length === 0 ? label : sel.length <= 2 ? sel.join(', ') : `${label} (${sel.length})`;
    return (
      <View style={{ position: 'relative', zIndex: open ? 1000 : 1 }}>
        <TouchableOpacity
          style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, backgroundColor: RETRO.white },
            sel.length > 0 && { backgroundColor: RETRO.faceSelected }]}
          onPress={() => setFilterMenu(open ? null : key)}
        >
          <Text style={{ fontSize: 11, fontWeight: sel.length ? '700' : '600', color: RETRO.text }}>{text} ▾</Text>
        </TouchableOpacity>
        {open && (
          <View style={[HARD_SHADOW_LG, {
            position: 'absolute', top: 40, left: 0, width: 200,
            backgroundColor: RETRO.white, borderWidth: 1, borderColor: RETRO.shadowDark,
            paddingVertical: 4, zIndex: 1000,
          }]}>
            <TouchableOpacity
              style={{ paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: RETRO.rowBorder }}
              onPress={() => setSel([])}
            >
              <Text style={{ color: sel.length === 0 ? RETRO.text : RETRO.textMuted, fontSize: 13, fontWeight: sel.length === 0 ? '700' : '400' }}>
                Alle
              </Text>
            </TouchableOpacity>
            <ScrollView style={{ maxHeight: 280 }}>
              {options.map(opt => {
                const on = sel.includes(opt);
                return (
                  <TouchableOpacity
                    key={opt}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, paddingHorizontal: 12 }}
                    onPress={() => setSel(on ? sel.filter(x => x !== opt) : [...sel, opt])}
                  >
                    <View style={{
                      width: 16, height: 16, borderWidth: 1.5,
                      borderColor: on ? RETRO.headerBg : RETRO.rowBorder,
                      backgroundColor: on ? RETRO.headerBg : 'transparent',
                      alignItems: 'center', justifyContent: 'center',
                    }}>
                      {on && <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>✓</Text>}
                    </View>
                    <Text style={{ color: RETRO.text, fontSize: 13 }}>{opt}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}
      </View>
    );
  };

  // Zeile im Karten-Popup -> Spiel wie aus der Liste öffnen
  const openMapMatch = (key: string) => {
    const m = filteredMatches.find((x) => x.id === key);
    // Genau wie ein Klick auf die Listenzeile: Spiel-Modal (Archiv: Aufstellungs-Modal)
    if (m) { if (viewTab === 'archiv' && !m.isAreaGame) void handleMatchPress(m); else setAreaDetail(m); }
  };

  // Karten-Marker: ein Pin je Spielort; das Popup (GamesMapView, Variante A/B) bekommt
  // Platzname, Adresse und die Spiele an diesem Ort als JSON
  const mapFeatures = useMemo<GameMapFeature[]>(() => {
    if (!showMap) return [];
    // Eigene Spiele haben oft (noch) keine Koordinaten: vom gleichen Umgebungs-Spiel übernehmen
    const areaCoords = new Map<string, { lat: number; lng: number }>();
    for (const a of areaMatches) if (a.fussballDeUrl && a.lat != null && a.lng != null) areaCoords.set(a.fussballDeUrl, { lat: a.lat, lng: a.lng });
    const byLoc: Record<string, { lat: number; lng: number; color: string; venue: ParsedVenue | null; matches: MapPopupMatch[]; keys: string[] }> = {};
    for (const m0 of filteredMatches) {
      const fb = m0.lat == null && m0.fussballDeUrl ? areaCoords.get(m0.fussballDeUrl) : undefined;
      const m = fb ? { ...m0, ...fb } : m0;
      if (m.lat == null || m.lng == null) continue;
      const k = `${m.lat.toFixed(4)},${m.lng.toFixed(4)}`;
      if (!byLoc[k]) byLoc[k] = { lat: m.lat, lng: m.lng, color: m.markerColor || '#3b82f6', venue: null, matches: [], keys: [] };
      const loc = byLoc[k];
      loc.keys.push(m.id);
      const [home, away] = (m.spiel || '').split(' - ');
      loc.matches.push({
        id: m.id,
        date: toIsoDate(m.datum) || '',
        // Mehrtägig (DFB-Lehrgang/Turnier): Beginn – Ende wie im Datumsblock der Liste
        dateEnd: m.datumEnde && m.datumEnde !== m.datum ? toIsoDate(m.datumEnde) : null,
        time: m.zeit || '',
        age: m.mannschaft || '',
        home: (home || '').trim(),
        away: (away || '').trim(),
        type: artLabel(m),
        // Wappen wie in der Liste (DFB-Lehrgang ohne Gegner: DFB-Wappen)
        homeLogo: knownClubLogoUri(clubLogoMap, !away && m.source === 'dfb' ? 'Deutschland' : (home || '').trim()),
        awayLogo: away ? knownClubLogoUri(clubLogoMap, away.trim()) : null,
      });
      // Adresse vom ersten Spiel mit vollständiger Angabe (Straße/PLZ)
      if (!loc.venue?.street) {
        const pv = parseVenue(m.ort, m.venueAddress && m.venueAddress !== m.ort ? m.venueAddress : null);
        if (pv.name || pv.street) loc.venue = pv;
      }
    }
    return Object.values(byLoc).map((v) => {
      const matches = v.matches.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
      const data: MapPopupData = { name: v.venue?.name || null, street: v.venue?.street || null, zip: v.venue?.zip || null, city: v.venue?.city || null, matches };
      return {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [v.lng, v.lat] as [number, number] },
        properties: { color: v.color, keys: v.keys, title: '', data: JSON.stringify(data) },
      };
    });
  }, [showMap, filteredMatches, areaMatches, clubLogoMap]);

  // Desktop: Tabellen-Zeile
  const renderMatchRow = ({ item }: { item: Match }) => {
    const isSelected = selectedMatches.includes(item.id);
    const isActive = isEventActive(item.datum, item.datumEnde);
    const isPast = viewTab === 'archiv';
    const badgeStyle = getMatchTypeBadgeStyle(item.art);

    return (
      <View
        style={[
          styles.row,
          {
            backgroundColor: isActive && !isPast ? (isDark ? '#064e3b' : '#dcfce7') : isPast ? colors.surfaceSecondary : colors.surface,
            borderLeftColor: isSelected ? colors.primary : isActive && !isPast ? '#10b981' : 'transparent',
            borderBottomColor: colors.border,
          },
        ]}
      >
        {/* Checkbox - separate touchable */}
        <Pressable
          style={styles.checkboxCell}
          onPress={() => toggleMatchSelection(item.id)}
        >
          <View
            style={[
              styles.checkbox,
              {
                borderColor: isSelected ? colors.primary : colors.border,
                backgroundColor: isSelected ? colors.primary : 'transparent',
              },
            ]}
          >
            {isSelected && <Text style={styles.checkmark}>✓</Text>}
          </View>
        </Pressable>

        {/* Row content - clickable to open modal */}
        <TableRow
          columnOrder={matchTable.columnOrder}
          getColumnWidth={matchTable.getColumnWidth}
          onPress={() => handleMatchPress(item)}
          style={{ flex: 1 }}
          renderCell={(key) => {
            switch (key) {
              case 'datum':
                return (
                  <Text style={[styles.cellText, styles.datumText, { color: colors.text }]} numberOfLines={1}>
                    {matchChanges.has(item.id) ? '⚠️ ' : ''}{formatDateGerman(item.datum, item.datumEnde)}
                  </Text>
                );
              case 'zeit':
                return (
                  <Text style={[styles.cellText, { color: colors.textSecondary }]}>
                    {item.zeit || '-'}
                  </Text>
                );
              case 'art':
                return (
                  <View style={[styles.artBadge, { backgroundColor: badgeStyle.backgroundColor }]}>
                    <Text style={[styles.artBadgeText, { color: badgeStyle.color }]}>
                      {artLabel(item)}
                    </Text>
                  </View>
                );
              case 'spiel':
                return (
                  <View style={styles.spielCell}>
                    <Text style={[styles.cellText, { color: colors.text }]} numberOfLines={1}>
                      {item.spiel}
                    </Text>
                    {item.ergebnis && (
                      <Text style={[styles.ergebnisText, { color: colors.primary }]}>
                        {item.ergebnis}
                      </Text>
                    )}
                  </View>
                );
              case 'mannschaft':
                return (
                  <Text style={[styles.cellText, { color: colors.text }]}>
                    {item.mannschaft}
                  </Text>
                );
              case 'ort':
                return item.ort ? (
                  <TouchableOpacity onPress={() => openLocationInMaps(item.ort || '')}>
                    <Text style={[styles.cellText, { color: colors.accent }]} numberOfLines={1}>
                      {item.ort}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={[styles.cellText, { color: colors.textSecondary }]} numberOfLines={1}>-</Text>
                );
              default:
                return null;
            }
          }}
        />
      </View>
    );
  };

  // Mobile: Card-Layout
  const renderMatchCard = ({ item }: { item: Match }) => {
    const isSelected = selectedMatches.includes(item.id);
    const isActive = isEventActive(item.datum, item.datumEnde);
    const isPast = viewTab === 'archiv';
    const badgeStyle = getMatchTypeBadgeStyle(item.art);

    return (
      <TouchableOpacity
        style={[
          styles.matchCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
          isActive && !isPast && { backgroundColor: isDark ? '#064e3b' : '#dcfce7', borderColor: '#10b981' },
          isPast && { backgroundColor: colors.surfaceSecondary },
        ]}
        onPress={() => handleMatchPress(item)}
        onLongPress={() => toggleMatchSelection(item.id)}
        activeOpacity={0.7}
      >
        {/* Header: Mannschaft-Badge + Art-Badge + Datum */}
        <View style={styles.matchCardHeader}>
          <View style={styles.matchCardBadges}>
            {item.mannschaft && (
              <View style={[styles.matchCardBadge, { backgroundColor: colors.primary }]}>
                <Text style={[styles.matchCardBadgeText, { color: colors.primaryText }]}>{item.mannschaft}</Text>
              </View>
            )}
            {item.art && (
              <View style={[styles.matchCardBadge, { backgroundColor: isPast ? colors.surfaceSecondary : badgeStyle.backgroundColor }]}>
                <Text style={[styles.matchCardBadgeText, { color: isPast ? colors.textSecondary : badgeStyle.color }]}>{artLabel(item)}</Text>
              </View>
            )}
          </View>
          <Text style={[styles.matchCardDate, { color: isPast ? colors.textSecondary : colors.textSecondary }]}>
            {formatDateGerman(item.datum, item.datumEnde)}{item.zeit ? `, ${item.zeit}` : ''}
          </Text>
        </View>

        {/* Warnung: Abweichung zum fussball.de-Sync (verlegt / Ort geändert / abgesetzt) */}
        {(() => {
          const chg = matchChanges.get(item.id);
          if (!chg) return null;
          const parts: string[] = [];
          if (chg.missing) parts.push('Nicht mehr im fussball.de-Spielplan — evtl. abgesetzt/verlegt');
          if (chg.newDate) parts.push(`Verlegt auf ${formatDateGerman(chg.newDate, null)}${chg.newTime ? `, ${chg.newTime}` : ''}`);
          if (!chg.newDate && chg.newTime) parts.push(`Neue Anstoßzeit: ${chg.newTime}`);
          if (chg.newVenue) parts.push(`Neuer Spielort: ${chg.newVenue}`);
          return (
            <View style={{
              backgroundColor: isDark ? '#451a03' : '#fef3c7',
              borderColor: '#f59e0b', borderWidth: 1, borderRadius: 8,
              paddingHorizontal: 10, paddingVertical: 6, marginTop: 8,
              flexDirection: 'row', alignItems: 'center', gap: 8,
            }}>
              <Text style={{ flex: 1, fontSize: 13, color: isDark ? '#fcd34d' : '#92400e' }}>
                ⚠️ {parts.join(' · ')}
              </Text>
              {!chg.missing && (
                <TouchableOpacity
                  onPress={() => handleApplyMatchChange(item.id)}
                  style={{ backgroundColor: '#f59e0b', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '600', color: '#451a03' }}>Übernehmen</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })()}

        {/* Mitte: Spielpaarung + Ergebnis */}
        <View style={styles.matchCardCenter}>
          <Text style={[styles.matchCardTitle, { color: isPast ? colors.textSecondary : colors.text }]} numberOfLines={2}>
            {item.spiel}
          </Text>
          {item.ergebnis && (
            <Text style={[styles.matchCardResult, { color: colors.primary }]}>
              ({item.ergebnis})
            </Text>
          )}
        </View>

        {/* Footer: Checkbox (Ort steht im Spiel-Modal) */}
        <View style={[styles.matchCardFooter, { borderTopColor: colors.border }]}>
          <View style={{ flex: 1 }} />
          <TouchableOpacity
            style={[
              styles.matchCardCheckbox,
              { backgroundColor: colors.surface, borderColor: colors.border },
              isSelected && styles.matchCardCheckboxSelected,
            ]}
            onPress={() => toggleMatchSelection(item.id)}
          >
            {isSelected && <Text style={styles.matchCardCheckmark}>✓</Text>}
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  // Anstehend-Zähler (übernommene Umgebungs-Spiele nicht doppelt zählen)
  const anstehendCount = (() => {
    return (
      matches.filter((m) => !m.foreign && !m.isArchived && !isMatchFinished(m.datum)).length +
      areaMatches.filter((a) => !a.fussballDeUrl || !ownUrls.has(a.fussballDeUrl)).length
    );
  })();

  // Spielzeile (Retro): Datum/Zeit-Block links, AK/Art + Teams gestapelt —
  // gemeinsamer Renderer für Desktop-Liste und mobile Ansicht
  const renderGameRow = ({ item }: { item: Match }) => {
    const isToday = isEventActive(item.datum, item.datumEnde);
    const kmh = kmhPlayersFor(item);
    const hasKmh = kmh.length > 0;
    return (
                    <TouchableOpacity
                      onPress={() => (viewTab === 'archiv' && !item.isAreaGame ? handleMatchPress(item) : setAreaDetail(item))}
                      {...(Platform.OS === 'web'
                        ? ({ onMouseEnter: () => setHoveredMapKey(item.id), onMouseLeave: () => setHoveredMapKey(null) } as any)
                        : {})}
                      style={{
                        flexDirection: 'row', alignItems: 'stretch',
                        backgroundColor: RETRO.white,
                        borderBottomWidth: 1, borderBottomColor: RETRO.rowBorder,
                      }}
                    >
                      {/* Datum/Anstoßzeit-Block links (heute: grün statt gelb) */}
                      <View style={{
                        width: 86, backgroundColor: isToday ? '#22c55e' : RETRO.yellow,
                        alignItems: 'center', justifyContent: 'center',
                        paddingVertical: 8, paddingHorizontal: 4,
                        borderRightWidth: 1, borderRightColor: RETRO.rowBorder,
                        // Dunkelgrüner Strich = einer unserer Spieler spielt hier
                        borderLeftWidth: hasKmh ? 4 : 0, borderLeftColor: KMH_TAG.border,
                      }}>
                        {(item.source === 'dfb' || item.isTournament) && item.datumEnde && item.datumEnde !== item.datum ? (
                          // Mehrtägiger DFB-Termin oder Hallenturnier: Beginn / bis / Ende
                          <>
                            <Text style={{ fontSize: 10, fontWeight: '700', fontFamily: MONO, color: RETRO.text }} numberOfLines={1}>
                              {formatDateGerman(item.datum, null)}
                            </Text>
                            <Text style={{ fontSize: 10, fontFamily: MONO, color: RETRO.text, opacity: 0.75, marginTop: 1 }} numberOfLines={1}>
                              -
                            </Text>
                            <Text style={{ fontSize: 10, fontWeight: '700', fontFamily: MONO, color: RETRO.text, marginTop: 1 }} numberOfLines={1}>
                              {formatDateGerman(item.datumEnde, null)}
                            </Text>
                          </>
                        ) : (
                          <>
                            <Text style={{ fontSize: 10, fontWeight: '700', fontFamily: MONO, color: RETRO.text, opacity: 0.75 }} numberOfLines={1}>
                              {isToday ? 'Heute' : formatDateGerman(item.datum, item.datumEnde)}
                            </Text>
                            <Text style={{ fontSize: 14, fontWeight: '800', color: RETRO.text, marginTop: 1 }} numberOfLines={1}>
                              {item.zeit || '–'}
                            </Text>
                          </>
                        )}
                      </View>
                      {/* Inhalt: Altersklasse/Art oben, darunter Heim + Gast je eigene Zeile */}
                      <View style={{ flex: 1, paddingVertical: 8, paddingHorizontal: 12, justifyContent: 'center' }}>
                        <View style={{
                          flexDirection: 'row', alignItems: 'center', gap: 4,
                          
                        }}>
                          {item.isTournament ? (
                            <View style={{ backgroundColor: TOURNAMENT_COLOR, borderRadius: 2, paddingHorizontal: 5, paddingVertical: 1 }}>
                              <Text style={{ fontSize: 9, fontWeight: '700', fontFamily: MONO, letterSpacing: 1.2, color: '#ffffff' }}>TURNIER</Text>
                            </View>
                          ) : null}
                          {item.mannschaft ? (
                            <Text style={{ fontSize: 10, color: RETRO.textMuted }}>{item.mannschaft}</Text>
                          ) : null}
                          {item.art && !item.isTournament ? (
                            <Text style={{ fontSize: 10, color: RETRO.textMuted }}>{artLabel(item)}</Text>
                          ) : null}
                        </View>
                        {/* Kurzer Trennstrich */}
                        <View style={{ width: 28, height: 1, backgroundColor: 'rgba(198, 194, 186, 0.9)', marginTop: 3 }} />
                        {(() => {
                          // Turniernamen nicht als Heim/Gast trennen ("Gerd Schädlich - Gedenkturnier")
                          const [home, ...rest] = item.isTournament ? [item.spiel || ''] : (item.spiel || '').split(' - ');
                          const away = rest.join(' - ');
                          // DFB-Event ohne Gegner (Lehrgang, Turnier, Camp): DFB-Wappen vor dem Titel; Ort nur im Modal
                          const isDfbEvent = !away && item.source === 'dfb';
                          const attending = !item.foreign && (item.source === 'dfb' ? !!item.attending : (!item.isAreaGame || isAreaGameAdded(item)));
                          const others = item.foreign
                            ? item.others || []
                            : [...(item.others || []), ...((item.fussballDeUrl && othersByUrl.get(item.fussballDeUrl)) || [])];
                          return (
                            // Partie (Heim/Gast) · dahinter pulsierender Punkt = "Ich bin bei diesem Spiel"
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                              <View style={isMobile ? { flex: 1, minWidth: 0 } : { flexShrink: 1, minWidth: 0 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
                                  {item.isTournament ? (
                                    <Ionicons name="trophy-outline" size={16} color={TOURNAMENT_COLOR} />
                                  ) : (
                                    <TeamLogo name={isDfbEvent ? 'Deutschland' : home} map={clubLogoMap} teamId={item.homeTeamId} />
                                  )}
                                  <Text style={[{ color: RETRO.text, fontSize: 13, fontWeight: '700', flexShrink: 1 }, item.cancelled && { textDecorationLine: 'line-through', opacity: 0.6 }]} numberOfLines={1}>
                                    {home}
                                  </Text>
                                </View>
                                {/* Turnier: NLZ aus 1./2. Liga (Ort steht nur im Fenster) */}
                                {item.isTournament && item.nlz && item.nlz.length > 0 ? (
                                  <Text style={{ fontSize: 11, color: RETRO.textMuted, marginTop: 2 }} numberOfLines={1}>
                                    {`${item.nlz.length} NLZ: ${item.nlz.join(', ')}`}
                                  </Text>
                                ) : null}
                                {away ? (
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                                    <TeamLogo name={away} map={clubLogoMap} teamId={item.awayTeamId} />
                                    <Text style={{ color: RETRO.text, fontSize: 13, fontWeight: '700', flexShrink: 1 }} numberOfLines={1}>
                                      {away}
                                    </Text>
                                  </View>
                                ) : null}
                                {/* Automatisch übernommene Änderung (verlegt / Gegner steht fest / abgesagt), bis das Spiel geöffnet wurde */}
                                {item.changeNote && !item.changeSeen ? (
                                  <View style={{ flexDirection: 'row', marginTop: 4 }}>
                                    <View style={{ backgroundColor: item.cancelled ? '#fde2e1' : CHANGE_TAG.bg, borderRadius: 3, paddingHorizontal: 6, paddingVertical: 2, ...HARD_SHADOW }}>
                                      <Text style={{ fontSize: 11, fontWeight: '600', color: item.cancelled ? '#9b1c1c' : CHANGE_TAG.text }} numberOfLines={1}>
                                        {item.changeNote}
                                      </Text>
                                    </View>
                                  </View>
                                ) : null}
                                {/* Unsere Spieler: immer in eigener Zeile unter der Partie (Zeile sonst zu voll) */}
                                {hasKmh ? (
                                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                                    {kmh.map((n) => <KmhPlayerTag key={n} name={n} />)}
                                  </View>
                                ) : null}
                              </View>
                              {attending ? (
                                <View style={{ paddingLeft: isMobile ? 10 : 14, paddingRight: 10 }}>
                                  <PulseDot />
                                </View>
                              ) : null}
                              {others.length > 0 ? (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: attending ? 0 : (isMobile ? 10 : 14), paddingRight: 10, flexShrink: 0, maxWidth: isMobile ? 110 : 200 }}>
                                  <PulseDot color={OTHER_ATTENDING_COLOR} />
                                  <Text style={{ fontSize: 11, color: RETRO.text, flexShrink: 1 }} numberOfLines={1}>{others.join(', ')}</Text>
                                </View>
                              ) : null}
                              {/* Meine Spiele: Kästchen für den Kalender-Download (eigener Klickbereich) */}
                              {viewTab === 'meine' && !item.isAreaGame && !item.foreign ? (
                                <Pressable
                                  onPress={(e: any) => { e?.stopPropagation?.(); toggleMatchSelection(item.id); }}
                                  hitSlop={10}
                                  style={{ marginLeft: 'auto', paddingLeft: 10, paddingRight: 4 }}
                                >
                                  <SelectBox checked={selectedMatches.includes(item.id)} />
                                </Pressable>
                              ) : null}
                            </View>
                          );
                        })()}
                      {(() => {
                        const chg = matchChanges.get(item.id);
                        if (!chg) return null;
                        const parts: string[] = [];
                        if (chg.missing) parts.push('Nicht mehr im fussball.de-Spielplan — evtl. abgesetzt/verlegt');
                        if (chg.newDate) parts.push(`Verlegt auf ${formatDateGerman(chg.newDate, null)}${chg.newTime ? `, ${chg.newTime}` : ''}`);
                        if (!chg.newDate && chg.newTime) parts.push(`Neue Anstoßzeit: ${chg.newTime}`);
                        if (chg.newVenue) parts.push(`Neuer Spielort: ${chg.newVenue}`);
                        return (
                          <View style={{
                            backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#f59e0b',
                            paddingHorizontal: 8, paddingVertical: 4, marginTop: 5,
                            flexDirection: 'row', alignItems: 'center', gap: 6,
                          }}>
                            <Text style={{ flex: 1, fontSize: 11, color: '#92400e' }}>⚠️ {parts.join(' · ')}</Text>
                            {!chg.missing && (
                              <TouchableOpacity
                                onPress={() => handleApplyMatchChange(item.id)}
                                style={{ backgroundColor: '#f59e0b', paddingHorizontal: 8, paddingVertical: 3 }}
                              >
                                <Text style={{ fontSize: 11, fontWeight: '700', color: '#451a03' }}>Übernehmen</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        );
                      })()}
                      </View>
                    </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: RETRO.page }]}>
      {/* Verwaschenes Hintergrundfoto (Anstoss-Optik, nur Desktop) */}
      {!isMobile && (
        <Image
          source={require('../../../assets/retro-bg.jpg')}
          style={{
            position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
            width: '100%', height: '100%', opacity: 0.55,
            ...(Platform.OS === 'web'
              ? ({ objectFit: 'cover', objectPosition: 'center', backgroundSize: 'cover', backgroundPosition: 'center' } as any)
              : {}),
          } as any}
          resizeMode="cover"
        />
      )}
      {/* Mobile: gelber Titelbalken + Tabs im gelben Bereich, darunter Suche/Filter */}
      {isMobile ? (
        <>
          <RetroHeader
            title="Übersicht Spiele"
            onBack={() => navigation.navigate('Dashboard')}
            tabs={[
              { key: 'anstehend', label: `Anstehend (${anstehendCount})` },
              { key: 'meine', label: `Meine (${meineCount})` },
              { key: 'archiv', label: `Archiv (${archivedCount})` },
            ]}
            activeTab={viewTab}
            onTabChange={(k) => switchViewTab(k as typeof viewTab)}
          />
          {/* Suche + Filter + Event anlegen */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingTop: 10 }}>
            <View style={[HARD_SHADOW, { flex: 1, height: 25, backgroundColor: RETRO.inputBg, borderRadius: 2, justifyContent: 'center', paddingHorizontal: 10 }]}>
              <TextInput
                style={{ fontSize: 13, color: RETRO.text, height: '100%', ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) }}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Team, Spiel, Ort ..."
                placeholderTextColor={RETRO.textMuted}
              />
            </View>
            {/* Datum: eigener Button, natives Date-Picker-Input liegt unsichtbar darüber */}
            <View style={[HARD_SHADOW, { backgroundColor: dateFilter ? RETRO.faceSelected : RETRO.white, borderRadius: 2, minHeight: 25, flexDirection: 'row', alignItems: 'center' }]}>
              <View style={{ paddingVertical: 5, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', minHeight: 25 }}>
                {dateFilter ? (
                  <Text style={{ fontSize: 11, fontWeight: '700', color: RETRO.text }}>
                    {dateFilter.split('-').reverse().join('.')}
                  </Text>
                ) : (
                  <Ionicons name="calendar-outline" size={14} color={RETRO.text} />
                )}
                {Platform.OS === 'web' && React.createElement('input' as any, {
                  type: 'date',
                  value: dateFilter,
                  onChange: (e: any) => setDateFilter(e.target.value),
                  'aria-label': 'Datum filtern',
                  style: { position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', colorScheme: 'light' },
                })}
              </View>
              {!!dateFilter && (
                <TouchableOpacity onPress={() => setDateFilter('')} hitSlop={6} style={{ paddingRight: 8, paddingLeft: 2, minHeight: 25, justifyContent: 'center' }}>
                  <Ionicons name="close" size={13} color={RETRO.text} />
                </TouchableOpacity>
              )}
            </View>
            {(() => {
              const filterCount = jahrgangFilter.length + artFilter.length;
              return (
                <TouchableOpacity
                  style={[HARD_SHADOW, { backgroundColor: RETRO.white, borderRadius: 2, paddingVertical: 5, paddingHorizontal: 10, minHeight: 25, alignItems: 'center', justifyContent: 'center' }, filterCount > 0 && { backgroundColor: RETRO.faceSelected }]}
                  onPress={() => setMobileFilterOpen(true)}
                  activeOpacity={0.7}
                >
                  <Text style={{ fontSize: 11, fontWeight: filterCount > 0 ? '700' : '600', color: RETRO.text }}>
                    {filterCount > 0 ? `Filter · ${filterCount}` : 'Filter'}
                  </Text>
                </TouchableOpacity>
              );
            })()}
            <TouchableOpacity
              style={[HARD_SHADOW, { backgroundColor: RETRO.headerBg, borderRadius: 2, minHeight: 25, minWidth: 25, alignItems: 'center', justifyContent: 'center' }]}
              onPress={() => setAddMatchModalVisible(true)}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#ffffff', lineHeight: 16 }}>+</Text>
            </TouchableOpacity>
          </View>
          {/* Umschalter Liste/Karte: volle Segmente (wie blauer Listen-Header) */}
          <View style={[HARD_SHADOW, { flexDirection: 'row', marginTop: 12 }]}>
            <TouchableOpacity
              style={[
                { flex: 1, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: RETRO.face },
                mobileView === 'liste' && [{ backgroundColor: RETRO.headerBg }, BLUE_GRADIENT],
              ]}
              onPress={() => setMobileView('liste')}
              activeOpacity={0.7}
            >
              <Text style={{
                fontSize: 11, fontWeight: '700', fontFamily: MONO, letterSpacing: 1.5,
                color: mobileView === 'liste' ? '#ffffff' : RETRO.text,
              }}>
                {`${viewTab === 'archiv' ? 'ARCHIV' : viewTab === 'meine' ? 'MEINE SPIELE' : 'SPIELE'} (${listCountLabel})`}
              </Text>
            </TouchableOpacity>
            {showMap && (
              <TouchableOpacity
                style={[
                  { flex: 1, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: RETRO.face },
                  mobileView === 'karte' && [{ backgroundColor: RETRO.headerBg }, BLUE_GRADIENT],
                ]}
                onPress={() => setMobileView('karte')}
                activeOpacity={0.7}
              >
                <Text style={{
                  fontSize: 11, fontWeight: '700', fontFamily: MONO, letterSpacing: 1.5,
                  color: mobileView === 'karte' ? '#ffffff' : RETRO.text,
                }}>KARTE</Text>
              </TouchableOpacity>
            )}
          </View>
          {/* Filter-Modal (Jahrgang / Art) – Aufbau wie die Bestätigungs-Modale (gelber Balken, Standard-Buttons) */}
          {mobileFilterOpen && (() => {
            const chunk = <T,>(arr: T[], n: number): T[][] => arr.reduce<T[][]>((rows, x, i) => { (rows[Math.floor(i / n)] ||= []).push(x); return rows; }, []);
            const renderTile = (key: string, label: string, sel: boolean, onPress: () => void) => (
              <TouchableOpacity
                key={key}
                style={[HARD_SHADOW, { flex: 1, backgroundColor: sel ? RETRO.text : RETRO.white, borderRadius: 2, paddingVertical: 5, paddingHorizontal: 6, minHeight: 25, alignItems: 'center', justifyContent: 'center' }]}
                onPress={onPress}
                activeOpacity={0.7}
              >
                <Text style={{ fontSize: 11, fontWeight: sel ? '700' : '600', color: sel ? RETRO.yellow : RETRO.text }} numberOfLines={1}>{label}</Text>
              </TouchableOpacity>
            );
            const jahrRows = chunk(jahrgangOptions, 5);
            const artRows = chunk(SPIELART_OPTIONS, 2);
            return (
              <Modal visible transparent animationType="fade" onRequestClose={() => setMobileFilterOpen(false)}>
                <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', padding: 20 }} onPress={() => setMobileFilterOpen(false)}>
                  <Pressable style={[HARD_SHADOW_LG, { backgroundColor: '#e9e5dd', borderRadius: 2, width: 380, maxWidth: '100%', paddingBottom: 14 }]}>
                    <View style={[HARD_SHADOW, { backgroundColor: RETRO.yellow, paddingVertical: 9, paddingHorizontal: 14, margin: 10, marginBottom: 4, flexDirection: 'row', alignItems: 'center' }]}>
                      <Text style={{ fontSize: 16, fontWeight: '700', color: RETRO.text, flex: 1 }}>Filter</Text>
                      <TouchableOpacity onPress={() => setMobileFilterOpen(false)} hitSlop={8}>
                        <Ionicons name="close" size={18} color={RETRO.text} />
                      </TouchableOpacity>
                    </View>
                    <Text style={{ fontSize: 10, fontWeight: '700', fontFamily: MONO, letterSpacing: 1, color: RETRO.textMuted, paddingHorizontal: 14, marginTop: 8 }}>JAHRGANG</Text>
                    <View style={{ paddingHorizontal: 14, paddingTop: 6, gap: 6 }}>
                      {jahrRows.map((row, ri) => (
                        <View key={ri} style={{ flexDirection: 'row', gap: 6 }}>
                          {row.map((j) => renderTile(j, j, jahrgangFilter.includes(j), () => setJahrgangFilter((prev) => prev.includes(j) ? prev.filter((x) => x !== j) : [...prev, j])))}
                          {row.length < 5 && Array.from({ length: 5 - row.length }).map((_, i) => <View key={`f${i}`} style={{ flex: 1 }} />)}
                        </View>
                      ))}
                    </View>
                    <Text style={{ fontSize: 10, fontWeight: '700', fontFamily: MONO, letterSpacing: 1, color: RETRO.textMuted, paddingHorizontal: 14, marginTop: 14 }}>ART</Text>
                    <View style={{ paddingHorizontal: 14, paddingTop: 6, gap: 6 }}>
                      {artRows.map((row, ri) => (
                        <View key={ri} style={{ flexDirection: 'row', gap: 6 }}>
                          {row.map((o) => renderTile(o.value, o.label, artFilter.includes(o.value), () => setArtFilter((prev) => prev.includes(o.value) ? prev.filter((x) => x !== o.value) : [...prev, o.value])))}
                          {row.length < 2 && <View style={{ flex: 1 }} />}
                        </View>
                      ))}
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, paddingHorizontal: 14, paddingTop: 16 }}>
                      <TouchableOpacity
                        style={[HARD_SHADOW, { backgroundColor: RETRO.white, borderRadius: 0, paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center' }]}
                        onPress={() => { setJahrgangFilter([]); setArtFilter([]); }}
                        activeOpacity={0.7}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>Zurücksetzen</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[HARD_SHADOW, { backgroundColor: '#1a5f2a', borderRadius: 0, paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center' }]}
                        onPress={() => setMobileFilterOpen(false)}
                        activeOpacity={0.7}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '600', color: '#ffffff' }}>Anwenden</Text>
                      </TouchableOpacity>
                    </View>
                  </Pressable>
                </Pressable>
              </Modal>
            );
          })()}
        </>
      ) : (
        <>
        {/* Desktop: gelber Titelbalken (wie Dashboard) */}
        <RetroHeader
          title="Übersicht Spiele"
          subtitle="Spiele, Lehrgänge & Turniere"
          onBack={() => navigation.navigate('Dashboard')}
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {(
                [
                  {
                    key: 'anstehend' as const,
                    label: `Anstehend (${(() => {
                      // Übernommene Umgebungs-Spiele nicht doppelt zählen
                      return matches.filter(m => !m.foreign && !m.isArchived && !isMatchFinished(m.datum)).length
                        + areaMatches.filter(a => !a.fussballDeUrl || !ownUrls.has(a.fussballDeUrl)).length;
                    })()})`,
                  },
                  { key: 'meine' as const, label: `Meine Spiele (${meineCount})` },
                  { key: 'archiv' as const, label: `Archiv (${archivedCount})` },
                ]
              ).map((t) => (
                <TouchableOpacity
                  key={t.key}
                  style={[
                    HARD_SHADOW,
                    { backgroundColor: '#ffffff', borderRadius: 2, paddingVertical: 5, paddingHorizontal: 10, minHeight: 25, alignItems: 'center' as const, justifyContent: 'center' as const },
                    viewTab === t.key && { backgroundColor: RETRO.text },
                  ]}
                  onPress={() => switchViewTab(t.key)}
                  activeOpacity={0.7}
                >
                  <Text style={{
                    fontSize: 12, fontWeight: '700', fontFamily: MONO,
                    color: viewTab === t.key ? RETRO.yellow : RETRO.text,
                  }}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          }
        />

        {/* Desktop: Toolbar */}
        <View style={[styles.header, { backgroundColor: 'transparent', borderBottomWidth: 0 }, filterMenu ? ({ zIndex: 1000 } as any) : null]}>
          {/* Suchleiste */}
          <View style={[styles.searchContainer, HARD_SHADOW, {
            backgroundColor: RETRO.inputBg, borderWidth: 0, borderRadius: 0,
          }]}>
            <TextInput
              style={[styles.searchInput, { color: RETRO.text }]}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Team, Spiel, Ort suchen..."
              placeholderTextColor={RETRO.textMuted}
            />
          </View>

          {/* Filter: Datum / Jahrgang / Art */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginRight: 8, zIndex: filterMenu ? 1000 : 1 }}>
            {Platform.OS === 'web' &&
              React.createElement('input' as any, {
                type: 'date',
                value: dateFilter,
                onChange: (e: any) => setDateFilter(e.target.value),
                title: 'Datum filtern',
                style: {
                  background: RETRO.inputBg,
                  color: RETRO.text,
                  border: 'none',
                  borderRadius: 0,
                  padding: '0 8px',
                  height: 24,
                  fontSize: 12,
                  colorScheme: 'light',
                  width: 130,
                  boxShadow: '2px 2px 3px rgba(20, 20, 45, 0.45)',
                },
              })}
            {renderFilterPill('jahrgang')}
            {renderFilterPill('art')}
          </View>

          {/* Tab-Leiste: + Neues Spiel / Export */}
          <View style={styles.tabBar}>
            {/* Neues Spiel Button */}
            <TouchableOpacity
              style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, backgroundColor: RETRO.white }]}
              onPress={() => setAddMatchModalVisible(true)}
            >
              <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>+ Event anlegen</Text>
            </TouchableOpacity>
          </View>
        </View>
        </>
      )}

      {/* Klick außerhalb schließt das offene Filter-Menü */}
      {filterMenu && (
        <Pressable
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 500 }}
          onPress={() => setFilterMenu(null)}
        />
      )}

      {/* Spiel-Detail-Modal (Anstoss-Optik) — für alle Spiele in der Liste */}
      {areaDetail && (() => {
        const isOwn = !areaDetail.isAreaGame;
        // DFB-Termine liegen zwar in der eigenen Tabelle, gelten aber erst mit
        // attending als "Meine Spiele"
        const isDfb = isOwn && areaDetail.source === 'dfb';
        const added = isDfb ? !!areaDetail.attending : (isOwn || isAreaGameAdded(areaDetail));
        // Vergangene Spiele: "Ich bin beim Spiel" ergibt keinen Sinn mehr
        // Mehrtägige Termine (Lehrgänge) gelten bis zum Enddatum als aktuell
        const isPastGame = !!areaDetail.datum && String(areaDetail.datumEnde || areaDetail.datum).slice(0, 10) < new Date().toISOString().slice(0, 10);
        // Zugehöriges eigenes Event (für "Aufstellung & Scouting öffnen")
        const ownMatch = isOwn
          ? areaDetail
          : matches.find((x) => !x.foreign && x.fussballDeUrl && x.fussballDeUrl === areaDetail.fussballDeUrl) || null;
        const infoRow = (label: string, value: React.ReactNode) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6, gap: 10, paddingHorizontal: 4 }}>
            <Text style={{ width: 100, fontSize: 13, color: RETRO.text }}>{label}</Text>
            {typeof value === 'string' ? (
              <Text style={{ fontSize: 14, fontWeight: '600', flex: 1, textAlign: 'right', color: RETRO.text }}>{value}</Text>
            ) : value}
          </View>
        );
        // Turnier: Turnierplan (sonst Webseite) als Knopf neben „Zu Meine Spiele"
        const planUrl = areaDetail.isTournament ? (areaDetail.tournamentLinks?.plan || areaDetail.tournamentLinks?.web || null) : null;
        const planBtn = planUrl ? (
          <TouchableOpacity
            style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center', marginRight: 'auto' }]}
            onPress={() => { if (Platform.OS === 'web') window.open(planUrl, '_blank'); else Linking.openURL(planUrl); }}
          >
            <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>{areaDetail.tournamentLinks?.plan ? 'Turnierplan' : 'Webseite'}</Text>
          </TouchableOpacity>
        ) : null;
        return (
          <Modal visible transparent animationType="fade" onRequestClose={() => setAreaDetail(null)}>
            <Pressable
              style={{ flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}
              onPress={() => setAreaDetail(null)}
            >
              <Pressable style={[HARD_SHADOW_LG, {
                width: '100%', maxWidth: 480, borderWidth: 1, borderColor: RETRO.shadowDark,
                borderRadius: 2, padding: 16, backgroundColor: 'rgba(238, 234, 226, 0.97)',
              }]}>
                {/* Gelber Namens-Balken */}
                <View style={[HARD_SHADOW, {
                  flexDirection: 'row', alignItems: 'center', backgroundColor: RETRO.yellow,
                  paddingVertical: 6, paddingHorizontal: 10, marginBottom: 10, gap: 8,
                }]}>
                  {isMobile ? (
                    <>
                      {/* Mobil: fussball.de-Icon links, Begegnung mittig, ✕ rechts */}
                      {areaDetail.fussballDeUrl && !areaDetail.isTournament ? (
                        <TouchableOpacity
                          onPress={() => {
                            if (Platform.OS === 'web') window.open(areaDetail.fussballDeUrl as string, '_blank');
                            else Linking.openURL(areaDetail.fussballDeUrl as string);
                          }}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        >
                          <Image
                            source={require('../../../assets/fussballde-logo.png')}
                            style={{ width: 20, height: 20, borderWidth: 1, borderColor: RETRO.shadowDark }}
                          />
                        </TouchableOpacity>
                      ) : <View style={{ width: 20 }} />}
                      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', justifyContent: 'center' }}>
                        {areaDetail.isTournament ? (
                          <Text style={{ fontSize: 14, fontWeight: '700', color: RETRO.text, textAlign: 'center' }} numberOfLines={2}>{areaDetail.spiel}</Text>
                        ) : (
                        <CompactMatchTeams matchName={(areaDetail.source === 'dfb' ? areaDetail.spiel : canonicalSpiel(clubLogoMap, areaDetail.spiel))} size={24} textStyle={{ fontSize: 14, fontWeight: '700', color: RETRO.text }} sepStyle={{ fontSize: 14, fontWeight: '700', color: RETRO.text }} />
                        )}
                      </View>
                    </>
                  ) : (
                  <Text style={{ fontSize: 16, fontWeight: '700', color: RETRO.text, flex: 1 }} numberOfLines={2}>
                    {/* Titel wie in der Liste (einheitliche Vereinsnamen) */}
                    {(areaDetail.source === 'dfb' || areaDetail.isTournament ? areaDetail.spiel : canonicalSpiel(clubLogoMap, areaDetail.spiel))}
                  </Text>
                  )}
                  {areaDetail.fussballDeUrl && !areaDetail.isTournament && !isMobile ? (
                    <TouchableOpacity
                      onPress={() => {
                        if (Platform.OS === 'web') window.open(areaDetail.fussballDeUrl as string, '_blank');
                        else Linking.openURL(areaDetail.fussballDeUrl as string);
                      }}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <Image
                        source={require('../../../assets/fussballde-logo.png')}
                        style={{ width: 20, height: 20, borderWidth: 1, borderColor: RETRO.shadowDark }}
                      />
                    </TouchableOpacity>
                  ) : null}
                  {areaDetail.dfbUrl ? (
                    <TouchableOpacity
                      onPress={() => {
                        if (Platform.OS === 'web') window.open(areaDetail.dfbUrl as string, '_blank');
                        else Linking.openURL(areaDetail.dfbUrl as string);
                      }}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <Image
                        source={require('../../../assets/dfb-logo.png')}
                        style={{ width: 20, height: 20, borderWidth: 1, borderColor: RETRO.shadowDark }}
                      />
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity onPress={() => setAreaDetail(null)} hitSlop={8}>
                    <Ionicons name="close" size={20} color={RETRO.text} />
                  </TouchableOpacity>
                </View>

                {/* Nur beim ersten Öffnen nach der Änderung (danach ist change_seen_at gesetzt) */}
                {areaDetail.changeNote && !areaDetail.changeSeen ? infoRow('Änderung', (
                  <Text style={{ fontSize: 14, fontWeight: '600', flex: 1, textAlign: 'right', color: CHANGE_TAG.text }}>
                    {areaDetail.changeNote}
                  </Text>
                )) : null}
                {infoRow('Datum', (
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 8 }}>
                    {areaDetail.datum === new Date().toISOString().slice(0, 10) ? (
                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#15803d' }}>Heute</Text>
                    ) : null}
                    <Text style={{ fontSize: 14, fontWeight: '600', color: RETRO.text }}>
                      {`${weekdayShort(areaDetail.datum) ? `${weekdayShort(areaDetail.datum)}, ` : ''}${formatDateGerman(areaDetail.datum, areaDetail.datumEnde)}`}
                    </Text>
                  </View>
                ))}
                {infoRow('Uhrzeit', areaDetail.zeit ? `${areaDetail.zeit} Uhr` : '—')}
                {infoRow('Altersklasse', areaDetail.mannschaft || '—')}
                {infoRow('Art', areaDetail.art)}
                {areaDetail.ort
                  ? infoRow('Ort', (
                      <TouchableOpacity
                        style={{ flex: 1 }}
                        onPress={() => {
                          const q = areaDetail.venueAddress || areaDetail.ort || '';
                          if (Platform.OS === 'web') window.open(`https://www.google.de/maps?q=${encodeURIComponent(q)}`, '_blank');
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: '600', textAlign: 'right', color: '#2563eb' }} numberOfLines={1}>
                          {shortVenueName(areaDetail.ort)}
                        </Text>
                      </TouchableOpacity>
                    ))
                  : null}

                {/* Hallenturnier: alle NLZ, Teilnehmer zum Aufklappen (Links als Knopf unten) */}
                {areaDetail.isTournament ? (
                  <>
                    {areaDetail.addressRough ? infoRow('Halle', 'noch nicht veröffentlicht') : null}
                    {areaDetail.teams && areaDetail.teams.length ? (
                      <>
                        {infoRow('Teilnehmer', (
                          <TouchableOpacity style={{ flex: 1 }} onPress={() => setTeamsOpen((v) => !v)} hitSlop={6}>
                            <Text style={{ fontSize: 13, fontWeight: '600', textAlign: 'right', color: '#2563eb' }}>
                              {`${areaDetail.teams.length} Mannschaften ${teamsOpen ? '▴' : '▾'}`}
                            </Text>
                          </TouchableOpacity>
                        ))}
                        {teamsOpen ? (
                          <Text style={{ fontSize: 12, color: RETRO.text, textAlign: 'right', paddingHorizontal: 4, marginBottom: 6 }}>
                            {areaDetail.teams.join(' · ')}
                          </Text>
                        ) : null}
                      </>
                    ) : infoRow('Teilnehmer', 'noch nicht veröffentlicht')}
                  </>
                ) : null}

                {/* Zu Meine Spiele hinzufügen */}
                <View style={{ borderTopWidth: 1, borderTopColor: RETRO.rowBorder, marginTop: 14, paddingTop: 12 }}>
                  {added ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {planBtn}
                      {ownMatch && ownMatch.source === 'dfb' && (
                        <TouchableOpacity
                          style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center', marginRight: 'auto' }]}
                          onPress={() => void openKader(ownMatch)}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>Kader</Text>
                        </TouchableOpacity>
                      )}
                      {!isPastGame && (
                      <TouchableOpacity
                        style={[HARD_SHADOW, {
                          backgroundColor: ATTENDING_COLOR, paddingVertical: 5, paddingHorizontal: 10,
                          minHeight: 24, alignItems: 'center', justifyContent: 'center',
                        }]}
                        onPress={() => setConfirmRemoveArea(true)}
                        activeOpacity={0.7}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '600', color: '#ffffff' }}>✓ Ich bin beim Spiel</Text>
                      </TouchableOpacity>
                      )}
                      {confirmRemoveArea && (
                        <Modal visible transparent animationType="fade" onRequestClose={() => setConfirmRemoveArea(false)}>
                          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
                            <View style={[HARD_SHADOW_LG, { backgroundColor: RETRO.page, borderRadius: 2, width: 420, maxWidth: '92%', paddingBottom: 14 }]}>
                              <View style={[HARD_SHADOW, { flexDirection: 'row', alignItems: 'center', backgroundColor: RETRO.yellow, paddingVertical: 9, paddingHorizontal: 14, margin: 10, marginBottom: 4 }]}>
                                <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: RETRO.text }}>Spiel entfernen</Text>
                                <TouchableOpacity onPress={() => setConfirmRemoveArea(false)} hitSlop={8}>
                                  <Ionicons name="close" size={18} color={RETRO.text} />
                                </TouchableOpacity>
                              </View>
                              <Text style={{ fontSize: 14, color: RETRO.text, paddingHorizontal: 14, paddingVertical: 14 }}>
                                Soll das Spiel wirklich aus „Meine Spiele" entfernt werden?
                              </Text>
                              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, paddingHorizontal: 14 }}>
                                <TouchableOpacity
                                  style={[HARD_SHADOW, { backgroundColor: '#ffffff', paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center' }]}
                                  onPress={() => setConfirmRemoveArea(false)}
                                  activeOpacity={0.7}
                                >
                                  <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>Abbrechen</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={[HARD_SHADOW, { backgroundColor: '#dc2626', paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center' }, removingArea && { opacity: 0.5 }]}
                                  onPress={() => ownMatch && handleRemoveAreaFromMyGames(ownMatch.id)}
                                  disabled={removingArea || !ownMatch}
                                  activeOpacity={0.7}
                                >
                                  <Text style={{ fontSize: 11, fontWeight: '600', color: '#ffffff' }}>Entfernen</Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                          </View>
                        </Modal>
                      )}
                      {/* DFB-Termin: Kaderliste (wie dfb.de) + Scouting (Spiel: Aufstellung von der DFB-Spielseite) */}
                      {ownMatch && ownMatch.source === 'dfb' && (
                        <TouchableOpacity
                          style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center' }]}
                          onPress={() => void openDfbScouting(ownMatch)}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>{ownMatch.spiel.includes(' - ') ? 'Aufstellung & Scouting' : 'Scouting'}</Text>
                        </TouchableOpacity>
                      )}
                      {/* Aufstellung nur im "Meine Spiele"-Tab anbieten */}
                      {ownMatch && ownMatch.source !== 'dfb' && showArchive && (
                        <TouchableOpacity
                          style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center' }]}
                          onPress={() => {
                            const m = ownMatch;
                            setAreaDetail(null);
                            setSelectedMatch(m);
                            setModalVisible(true);
                            fetchLineupForMatch(m.id).then(() => {
                              // Noch keine Aufstellung? Automatisch von fussball.de holen
                              void autoScrapeLineupIfEmpty(m.id, m.fussballDeUrl, m.spiel);
                            });
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>Aufstellung & Scouting</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {planBtn}
                    {isDfb && (
                      <TouchableOpacity
                          style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center', marginRight: 'auto' }]}
                          onPress={() => void openKader(areaDetail)}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>Kader</Text>
                        </TouchableOpacity>
                    )}
                    {!isPastGame && (
                    <TouchableOpacity
                      style={[HARD_SHADOW, {
                        backgroundColor: RETRO.headerBg, paddingVertical: 5, paddingHorizontal: 10,
                        minHeight: 24, alignItems: 'center', justifyContent: 'center',
                      }, BLUE_GRADIENT]}
                      onPress={handleAddAreaGameToMyGames}
                      disabled={addingAreaGame}
                    >
                      {addingAreaGame ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Text style={{ fontSize: 11, fontWeight: '600', color: '#fff' }}>Zu „Meine Spiele" hinzufügen</Text>
                      )}
                    </TouchableOpacity>
                    )}
                    {/* DFB-Termin: Kaderliste + Scouting immer einsehbar, auch ohne "Meine Spiele" */}
                    {isDfb && (
                      <TouchableOpacity
                        style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 5, paddingHorizontal: 10, minHeight: 24, alignItems: 'center', justifyContent: 'center' }]}
                        onPress={() => void openDfbScouting(areaDetail)}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '600', color: RETRO.text }}>{areaDetail.spiel.includes(' - ') ? 'Aufstellung & Scouting' : 'Scouting'}</Text>
                      </TouchableOpacity>
                    )}
                    </View>
                  )}
                </View>
              </Pressable>
            </Pressable>
          </Modal>
        );
      })()}

      {/* DFB-Kaderliste: exakt wie auf dfb.de (Funktion · Name · Geburtstag · Verein · Spiele · Tore) */}
      {kaderView && (() => {
        const { match: km, rows, loading } = kaderView;
        // "auf Abruf" wie auf dfb.de als eigener Abschnitt unter dem Kader
        const gks = rows.filter((r) => r.is_goalkeeper && !r.dfb_on_call);
        const field = rows.filter((r) => !r.is_goalkeeper && !r.dfb_on_call);
        const onCall = rows.filter((r) => r.dfb_on_call);
        const fmtBirth = (d: string | null) => {
          if (!d) return '—';
          const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
          return m ? `${m[3]}.${m[2]}.${m[1]}` : d;
        };
        const cell = (txt: string, flex: number, bold = false, align: 'left' | 'right' = 'left') => (
          <Text numberOfLines={1} style={{ flex, fontSize: isMobile ? 12 : 13, color: RETRO.text, fontWeight: bold ? '600' : '400', textAlign: align }}>{txt}</Text>
        );
        const headCell = (txt: string, flex: number, align: 'left' | 'right' = 'left') => (
          <Text style={{ flex, fontSize: 10, fontFamily: MONO, letterSpacing: 0.5, color: RETRO.textMuted, textAlign: align }}>{txt.toUpperCase()}</Text>
        );
        const section = (title: string, list: DbLineup[]) => list.length === 0 ? null : (
          <View key={title}>
            <View style={{ paddingVertical: 6, paddingHorizontal: 8, backgroundColor: 'rgba(0,0,0,0.04)' }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: RETRO.text }}>{title}</Text>
            </View>
            {list.map((r) => (
              <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 7, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: RETRO.rowBorder, gap: 8 }}>
                <TouchableOpacity style={{ flex: 2.2 }} onPress={() => void openKaderPlayer(r)} hitSlop={4}>
                  <Text numberOfLines={1} style={{ fontSize: isMobile ? 12 : 13, color: RETRO.text, fontWeight: '600' }}>{[r.vorname, r.name].filter(Boolean).join(' ')}</Text>
                </TouchableOpacity>
                {!isMobile && cell(fmtBirth(r.birth_date), 1.1)}
                {cell(r.club || '—', 2)}
                {cell(/^kein berater/i.test(r.agent_name || '') ? '—' : (r.agent_name || r.agent_company || '—'), 1.6)}
              </View>
            ))}
          </View>
        );
        return (
          <Modal visible transparent animationType="fade" onRequestClose={() => setKaderView(null)}>
            <Pressable
              style={{ flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: isMobile ? 'flex-end' : 'center', alignItems: 'center', padding: isMobile ? 0 : 20 }}
              onPress={() => setKaderView(null)}
            >
              <Pressable style={[HARD_SHADOW_LG, {
                width: '100%', maxWidth: isMobile ? undefined : 760, maxHeight: '90%', borderWidth: 1, borderColor: RETRO.shadowDark,
                borderRadius: 2, padding: isMobile ? 10 : 16, backgroundColor: 'rgba(238, 234, 226, 0.97)',
              }]}>
                <View style={[HARD_SHADOW, {
                  flexDirection: 'row', alignItems: 'center', backgroundColor: RETRO.yellow,
                  paddingVertical: 6, paddingHorizontal: 10, marginBottom: 10, gap: 8,
                }]}>
                  <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: RETRO.text }} numberOfLines={1}>{`Kader ${km.mannschaft} · ${km.spiel}`}</Text>
                  {km.dfbUrl ? (
                    <TouchableOpacity
                      onPress={() => { if (Platform.OS === 'web') window.open(km.dfbUrl as string, '_blank'); else Linking.openURL(km.dfbUrl as string); }}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <Image source={require('../../../assets/dfb-logo.png')} style={{ width: 20, height: 20, borderWidth: 1, borderColor: RETRO.shadowDark }} />
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity onPress={() => setKaderView(null)} hitSlop={8}>
                    <Ionicons name="close" size={18} color={RETRO.text} />
                  </TouchableOpacity>
                </View>
                {km.kaderTitle ? (
                  <Text style={{ fontSize: 13, fontWeight: '600', color: RETRO.text, paddingHorizontal: 4, marginBottom: 10 }}>{km.kaderTitle}</Text>
                ) : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 8, borderBottomWidth: 2, borderBottomColor: RETRO.shadowDark, gap: 8 }}>
                  {headCell('Name', 2.2)}
                  {!isMobile && headCell('Geburtstag', 1.1)}
                  {headCell('Verein', 2)}
                  {headCell('Berater', 1.6)}
                </View>
                <ScrollView style={{ flexGrow: 0 }}>
                  {loading ? (
                    <ActivityIndicator style={{ marginVertical: 24 }} color={RETRO.text} />
                  ) : rows.length === 0 ? (
                    <Text style={{ padding: 16, fontSize: 13, color: RETRO.textMuted }}>Noch kein Kader auf dfb.de veröffentlicht.</Text>
                  ) : (
                    <>
                      {section('Torwart', gks)}
                      {section('Feldspieler', field)}
                      {section('Auf Abruf', onCall)}
                    </>
                  )}
                </ScrollView>
              </Pressable>
            </Pressable>
          </Modal>
        );
      })()}

      {/* Kombinierte Ansicht (wie KMH-App): links die Spiele-Liste, rechts die Karte.
          Im Archiv nur die Liste (archivierte Events haben keine Koordinaten). */}
      {!isMobile ? (
        <View style={{ flex: 1, flexDirection: 'row', marginHorizontal: 16, marginBottom: 16, marginTop: 4, gap: 14 }}>
          {/* Liste links: Karte mit blauem Chip auf der Oberkante (wie im Spielerprofil) */}
          <View style={{ flex: 1, minWidth: 420, marginTop: 10 }}>
            <View style={[HARD_SHADOW, { flex: 1, backgroundColor: RETRO.panel }]}>
              <View style={RETRO_CHIP as any}>
                <Text style={RETRO_CHIP_TEXT}>
                  {`${viewTab === 'archiv' ? 'ARCHIV' : viewTab === 'meine' ? 'MEINE SPIELE' : 'SPIELE'} (${listCountLabel})`}
                </Text>
              </View>
              {renderGamesList({ marginTop: 12, flex: 1, minHeight: 0 })}
            </View>
          </View>
          {/* Karte rechts (Anstehend + Meine Spiele): gleiche Chip-Optik wie die Liste */}
          {showMap && (
            <View style={{ flex: 1.2, marginTop: 10 }}>
              <View style={[HARD_SHADOW_LG, { flex: 1 }]}>
                <View style={[RETRO_CHIP as any, { zIndex: 10 }]}>
                  <Text style={RETRO_CHIP_TEXT}>KARTE</Text>
                </View>
                <View style={{ flex: 1, overflow: 'hidden' }}>
                  <GamesMapView features={mapFeatures} hoverKey={hoveredMapKey} onOpen={openMapMatch} onBounds={setMapBounds} />
                  <TouchableOpacity
                    onPress={toggleOnlyInView}
                    activeOpacity={0.8}
                    style={[RETRO_BTN, HARD_SHADOW, {
                      position: 'absolute', top: 10, left: 10, flexDirection: 'row', alignItems: 'center', gap: 6,
                      paddingVertical: 5, paddingHorizontal: 8, backgroundColor: onlyInView ? RETRO.faceSelected : RETRO.white,
                    }]}
                  >
                    <SelectBox checked={onlyInView} />
                    <Text style={{ fontSize: 11, fontWeight: onlyInView ? '700' : '600', color: RETRO.text }}>Nur Kartenausschnitt</Text>
                  </TouchableOpacity>
                  <MapLegend showHorizon={viewTab === 'anstehend'} />
                </View>
              </View>
            </View>
          )}
        </View>
      ) : (
        /* Mobile: gleiche Retro-Zeilen wie am Desktop; Liste ODER Karte (Segmente oben) */
        <View style={{ flex: 1 }}>
          {mobileView === 'liste' || !showMap ? (
            <View style={[HARD_SHADOW, { flex: 1, backgroundColor: RETRO.panel }]}>
              {renderGamesList({ flex: 1, minHeight: 0 })}
            </View>
          ) : (
            <View style={[HARD_SHADOW_LG, { flex: 1, overflow: 'hidden' }]}>
              <GamesMapView features={mapFeatures} hoverKey={hoveredMapKey} onOpen={openMapMatch} onBounds={setMapBounds} />
                  <TouchableOpacity
                    onPress={toggleOnlyInView}
                    activeOpacity={0.8}
                    style={[RETRO_BTN, HARD_SHADOW, {
                      position: 'absolute', top: 10, left: 10, flexDirection: 'row', alignItems: 'center', gap: 6,
                      paddingVertical: 5, paddingHorizontal: 8, backgroundColor: onlyInView ? RETRO.faceSelected : RETRO.white,
                    }]}
                  >
                    <SelectBox checked={onlyInView} />
                    <Text style={{ fontSize: 11, fontWeight: onlyInView ? '700' : '600', color: RETRO.text }}>Nur Kartenausschnitt</Text>
                  </TouchableOpacity>
              <MapLegend showHorizon={viewTab === 'anstehend'} />
            </View>
          )}
        </View>
      )}

      {/* Match Detail Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={[styles.modalOverlay, isMobile && styles.modalOverlayMobile]}>
          {/* Retro-Optik wie die Spiele-Übersicht: Farb-Override für das ganze Modal */}
          <ThemeOverride colors={RETRO_THEME}>
          {(() => { const colors = RETRO_THEME; return (
          <View style={[styles.modalContent, isMobile && styles.modalContentMobile, HARD_SHADOW_LG,
            { backgroundColor: colors.background, borderColor: RETRO.shadowDark, borderRadius: isMobile ? undefined : 0 }]}>
            {selectedMatch && (
              <>
                {/* Modal Header */}
                <View style={[styles.modalHeader, isMobile && styles.modalHeaderMobile,
                  { borderBottomColor: colors.border },
                  // View-Mode: kompakter Kopf ohne Trennlinie → mehr Platz für die Aufstellungen
                  !isEditMode && { borderBottomWidth: 0, paddingBottom: 4, paddingTop: 12 },
                  // Mobil identisch zur Titelleiste im Bewertungsdialog (8 px Rand, 8 px Innenabstand)
                  !isEditMode && isMobile && { padding: 8, paddingBottom: 4 }]}>
                  {isEditMode ? (
                    <>
                      {/* Edit Mode: Original layout */}
                      <View style={styles.modalHeaderRow}>
                        <View style={styles.modalHeaderLeft}>
                          <Dropdown
                            options={ALTERSKLASSE_OPTIONS}
                            value={editedMatchData.mannschaft}
                            onChange={(value) => setEditedMatchData(prev => ({ ...prev, mannschaft: value as string }))}
                            placeholder="Altersklasse"
                          />
                          <Dropdown
                            options={SPIELART_OPTIONS}
                            value={editedMatchData.matchType}
                            onChange={(value) => setEditedMatchData(prev => ({ ...prev, matchType: value as string }))}
                            placeholder="Spielart"
                          />
                        </View>
                        <View style={styles.editHeaderCenter}>
                          <TextInput
                            style={[styles.editHeaderInput, { backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, color: colors.text }]}
                            value={editedMatchData.homeTeam}
                            onChangeText={(text) => setEditedMatchData(prev => ({ ...prev, homeTeam: text }))}
                            placeholder="Heimmannschaft"
                            placeholderTextColor={colors.textSecondary}
                          />
                          <Text style={[styles.editHeaderVs, { color: colors.textSecondary }]}>-</Text>
                          <TextInput
                            style={[styles.editHeaderInput, { backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, color: colors.text }]}
                            value={editedMatchData.awayTeam}
                            onChangeText={(text) => setEditedMatchData(prev => ({ ...prev, awayTeam: text }))}
                            placeholder="Auswärtsmannschaft"
                            placeholderTextColor={colors.textSecondary}
                          />
                        </View>
                        <View style={styles.modalHeaderRight}>
                          <View style={styles.editDateTimeContainer}>
                            <TextInput
                              style={[styles.editDateInput, { backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, color: colors.text }]}
                              value={editedMatchData.datum}
                              onChangeText={(text) => setEditedMatchData(prev => ({ ...prev, datum: text }))}
                              placeholder="Datum"
                              placeholderTextColor={colors.textSecondary}
                            />
                            <TextInput
                              style={[styles.editTimeInput, { backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, color: colors.text }]}
                              value={editedMatchData.zeit}
                              onChangeText={(text) => setEditedMatchData(prev => ({ ...prev, zeit: text }))}
                              placeholder="Zeit"
                              placeholderTextColor={colors.textSecondary}
                            />
                          </View>
                          <TouchableOpacity
                            style={[styles.modalCloseButton, { borderColor: colors.border }]}
                            onPress={() => { setIsEditMode(false); setModalVisible(false); }}
                            activeOpacity={0.7}
                          >
                            <Text style={[styles.modalCloseButtonText, { color: colors.textSecondary }]}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </>
                  ) : (
                    <>
                      {/* Gelbe Titelleiste: links Badge+Art · Mitte Titel · rechts Wochentag/Datum/Zeit · Icon · ✕ */}
                      <View style={[HARD_SHADOW, {
                        backgroundColor: RETRO.yellow,
                        paddingVertical: 8, paddingHorizontal: isMobile ? 8 : 12, marginBottom: isMobile ? 0 : 8,
                        flexDirection: 'row', alignItems: 'center', gap: isMobile ? 6 : 10,
                      }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          {/* kompaktes, eckiges Badge wie in der Spiele-Liste */}
                          <View style={{ backgroundColor: colors.primary, paddingHorizontal: 5, paddingVertical: 1 }}>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.primaryText }}>
                              {selectedMatch.mannschaft}
                            </Text>
                          </View>
                          <Text style={{ fontSize: isMobile ? 11 : 13, fontWeight: '600', color: RETRO.text }} numberOfLines={1}>
                            {selectedMatch.art}
                          </Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                          {isMobile ? (
                            <CompactMatchTeams matchName={selectedMatch.spiel} size={22} textStyle={{ fontSize: 13, fontWeight: '800', color: RETRO.text }} sepStyle={{ fontSize: 13, fontWeight: '800', color: RETRO.text }} />
                          ) : (
                          <Text style={{ fontSize: 16, fontWeight: '800', color: RETRO.text }} numberOfLines={1}>
                            {selectedMatch.spiel}
                          </Text>
                          )}
                          {selectedMatch.fussballDeUrl ? (
                            <TouchableOpacity
                              onPress={() => Linking.openURL(selectedMatch.fussballDeUrl!)}
                              activeOpacity={0.7}
                              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            >
                              <Image
                                source={require('../../../assets/fussballde-logo.png')}
                                style={{ width: 20, height: 20, borderWidth: 1, borderColor: RETRO.shadowDark }}
                              />
                            </TouchableOpacity>
                          ) : null}
                          {selectedMatch.dfbUrl ? (
                            <TouchableOpacity
                              onPress={() => Linking.openURL(selectedMatch.dfbUrl!)}
                              activeOpacity={0.7}
                              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            >
                              <Image
                                source={require('../../../assets/dfb-logo.png')}
                                style={{ width: 20, height: 20, borderWidth: 1, borderColor: RETRO.shadowDark }}
                              />
                            </TouchableOpacity>
                          ) : null}
                        </View>
                        <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '600', color: RETRO.text, flexShrink: 0 }} numberOfLines={1}>
                          {!isMobile && weekdayShort(selectedMatch.datum) ? `${weekdayShort(selectedMatch.datum)}, ` : ''}{formatDateGerman(selectedMatch.datum, selectedMatch.datumEnde)}{selectedMatch.zeit && !isMobile ? ` · ${selectedMatch.zeit}` : ''}
                        </Text>
                        <TouchableOpacity
                          onPress={() => { setIsEditMode(false); setActionMenuVisible(false); setModalVisible(false); }}
                          activeOpacity={0.7}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Ionicons name="close" size={20} color={RETRO.text} />
                        </TouchableOpacity>
                      </View>
                    </>
                  )}
                </View>

                {/* Aufstellungen - Zwei Spalten */}
                <View style={styles.modalBody}>
                  {/* Import Status */}
                  {!isEditMode && (
                    <View style={styles.importSection}>
                      {dfbLineupLoading && (
                        <View style={styles.tmSearchProgress}>
                          <ActivityIndicator size="small" color={colors.primary} />
                          <Text style={[styles.tmSearchText, { color: colors.textSecondary }]}>
                            Aufstellung wird von der DFB-Spielseite geladen …
                          </Text>
                        </View>
                      )}
                      {lineupStatus === 'unavailable' && selectedMatch?.source !== 'dfb' && (
                        <Text style={[styles.lineupStatusText, { color: colors.textSecondary }]}>
                          Keine Aufstellung bei fussball.de. Screenshot importieren oder manuell anlegen.
                        </Text>
                      )}
                      {/* lineupStatus === 'available' — kein Text nötig, Aufstellung ist sichtbar */}
                      {isSearchingTM && (
                        <View style={styles.tmSearchProgress}>
                          <ActivityIndicator size="small" color={colors.primary} />
                          <Text style={[styles.tmSearchText, { color: colors.textSecondary }]}>
                            TM-Suche: {tmSearchProgress.current}/{tmSearchProgress.total} - {tmSearchProgress.playerName}
                          </Text>
                        </View>
                      )}
                      {selectedMatch.ergebnis && (
                        <View style={[styles.resultBadge, { backgroundColor: colors.primary }]}>
                          <Text style={[styles.resultText, { color: colors.primaryText }]}>
                            Ergebnis: {selectedMatch.ergebnis}
                          </Text>
                        </View>
                      )}
                    </View>
                  )}

                  {/* Mobile: Team-Tabs */}
                  {isMobile && !(notesOpen && !isEditMode) && !(selectedMatch.source === 'dfb' && !selectedMatch.spiel.includes(' - ') && !isEditMode) && (
                    <View style={styles.teamTabsContainer}>
                      <TouchableOpacity
                        style={[
                          styles.teamTab,
                          !notesOpen && activeTeam === 'home' && styles.teamTabActive,
                          !notesOpen && activeTeam === 'home' && { borderBottomColor: colors.primary }
                        ]}
                        onPress={() => { setNotesOpen(false); setActiveTeam('home'); }}
                      >
                        <Text style={[
                          styles.teamTabText,
                          { color: !notesOpen && activeTeam === 'home' ? colors.primary : colors.textSecondary }
                        ]}>
                          {selectedMatch.spiel.split(' - ')[0]}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.teamTab,
                          !notesOpen && activeTeam === 'away' && styles.teamTabActive,
                          !notesOpen && activeTeam === 'away' && { borderBottomColor: colors.primary }
                        ]}
                        onPress={() => { setNotesOpen(false); setActiveTeam('away'); }}
                      >
                        <Text style={[
                          styles.teamTabText,
                          { color: !notesOpen && activeTeam === 'away' ? colors.primary : colors.textSecondary }
                        ]}>
                          {selectedMatch.spiel.split(' - ')[1]}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {notesOpen && !isEditMode ? (
                    <View style={{ flex: 1, minHeight: 0, paddingHorizontal: isMobile ? 8 : 16, paddingBottom: isMobile ? 76 + SAFE_BOTTOM : 8 }}>
                      <MatchNotesPanel
                        match={{ id: selectedMatch.id, spiel: selectedMatch.spiel, datum: selectedMatch.datum, mannschaft: selectedMatch.mannschaft }}
                        homeName={selectedMatch.spiel.split(' - ')[0] || 'Heim'}
                        awayName={selectedMatch.spiel.split(' - ')[1] || 'Gast'}
                        isMobile={isMobile}
                        onApplied={() => { void fetchLineupForMatch(selectedMatch.id); }}
                      />
                    </View>
                  ) : (
                  <View style={[styles.lineupsContainer, isMobile && styles.lineupsContainerMobile]}>
                    {/* Heimmannschaft - Desktop oder wenn auf Mobile activeTeam === 'home' */}
                    {(!isMobile || activeTeam === 'home') && (
                      <View style={[styles.lineupColumn, isMobile && styles.lineupColumnMobile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        {!isMobile && (
                          isEditMode ? (
                            <TextInput
                              style={[styles.lineupTitleInput, { backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, color: colors.text }]}
                              value={editedMatchData.homeTeam}
                              onChangeText={(text) => setEditedMatchData(prev => ({ ...prev, homeTeam: text }))}
                              placeholder="Heimmannschaft"
                              placeholderTextColor={colors.textSecondary}
                            />
                          ) : (
                            <Text style={[styles.lineupTitle, { color: colors.text }]}>
                              {selectedMatch.spiel.split(' - ')[0]}
                            </Text>
                          )
                        )}
                        <LineupList
                          bottomInset={isMobile && !isEditMode ? 84 + SAFE_BOTTOM : 0}
                          players={isEditMode ? editedHomeLineup : homeLineup}
                          subs={isEditMode ? editedHomeSubs : homeSubs}
                          onPlayerPress={handlePlayerSelect}
                          onFieldChange={isEditMode ? handleHomeFieldChange : undefined}
                          isEditMode={isEditMode}
                          emptyMessage="Keine Spieler vorhanden"
                          evaluatedPlayerIds={evaluatedPlayerIds}
                          evalColors={evalColors}
                          watchlistPlayerIds={watchlistPlayerIds}
                          reportCounts={reportCounts}
                        />
                      </View>
                    )}

                    {/* Trennlinie - nur auf Desktop */}
                    {!isMobile && <View style={[styles.lineupDivider, { backgroundColor: 'transparent' }]} />}

                    {/* Auswärtsmannschaft - Desktop oder wenn auf Mobile activeTeam === 'away' */}
                    {/* DFB-Lehrgang/Turnier ohne Gegner: Gast-Spalte ausblenden (außer beim Bearbeiten) */}
                    {(!isMobile || activeTeam === 'away') && !(selectedMatch.source === 'dfb' && !selectedMatch.spiel.includes(' - ') && !isEditMode) && (
                      <View style={[styles.lineupColumn, isMobile && styles.lineupColumnMobile, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        {!isMobile && (
                          isEditMode ? (
                            <TextInput
                              style={[styles.lineupTitleInput, { backgroundColor: colors.inputBackground, borderColor: colors.inputBorder, color: colors.text }]}
                              value={editedMatchData.awayTeam}
                              onChangeText={(text) => setEditedMatchData(prev => ({ ...prev, awayTeam: text }))}
                              placeholder="Auswärtsmannschaft"
                              placeholderTextColor={colors.textSecondary}
                            />
                          ) : (
                            <Text style={[styles.lineupTitle, { color: colors.text }]}>
                              {selectedMatch.spiel.split(' - ')[1]}
                            </Text>
                          )
                        )}
                        <LineupList
                          bottomInset={isMobile && !isEditMode ? 84 + SAFE_BOTTOM : 0}
                          players={isEditMode ? editedAwayLineup : awayLineup}
                          subs={isEditMode ? editedAwaySubs : awaySubs}
                          onPlayerPress={handlePlayerSelect}
                          onFieldChange={isEditMode ? handleAwayFieldChange : undefined}
                          isEditMode={isEditMode}
                          emptyMessage="Keine Spieler vorhanden"
                          evaluatedPlayerIds={evaluatedPlayerIds}
                          evalColors={evalColors}
                          watchlistPlayerIds={watchlistPlayerIds}
                          reportCounts={reportCounts}
                        />
                      </View>
                    )}
                  </View>
                  )}
                </View>

                {/* Footer */}
                {isEditMode ? (
                  <View style={[styles.modalFooter, { borderTopColor: colors.border }]}>
                    {!selectedMatch?.foreign && (
                    <TouchableOpacity
                      style={[styles.footerButtonSmall, { backgroundColor: colors.error }]}
                      onPress={handleDeleteMatch}
                    >
                      <Text style={[styles.footerButtonSmallText, { color: '#fff' }]}>Spiel löschen</Text>
                    </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[styles.footerButtonSmall, { backgroundColor: colors.primary }]}
                      onPress={handleAddPlayer}
                    >
                      <Text style={[styles.footerButtonSmallText, { color: colors.primaryText }]}>Spieler hinzufügen</Text>
                    </TouchableOpacity>
                    <View style={{ flex: 1 }} />
                    <TouchableOpacity
                      style={[styles.footerButtonSmall, { backgroundColor: colors.border }]}
                      onPress={handleCancelEdit}
                    >
                      <Text style={[styles.footerButtonSmallText, { color: colors.text }]}>Abbrechen</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.footerButtonSmall, { backgroundColor: colors.primary }]}
                      onPress={handleSaveEditedMatch}
                    >
                      <Text style={[styles.footerButtonSmallText, { color: colors.primaryText }]}>Speichern</Text>
                    </TouchableOpacity>
                  </View>
                ) : !isMobile ? (
                  <View style={[styles.modalFooter, { borderTopColor: colors.border, justifyContent: 'flex-end', gap: 8 }]}>
                    <TouchableOpacity
                      style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 6, paddingHorizontal: 12 }, notesOpen && { backgroundColor: RETRO.text }]}
                      onPress={() => setNotesOpen((v) => !v)}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '600', color: notesOpen ? '#fff' : RETRO.text }}>{notesOpen ? 'Aufstellung' : 'Spielnotizen'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 6, paddingHorizontal: 12 }]}
                      onPress={handleLoadLineups}
                      disabled={isLoadingLineups}
                    >
                      {isLoadingLineups ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Text style={{ fontSize: 13, fontWeight: '600', color: RETRO.text }}>Aufstellungen laden</Text>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[RETRO_BTN, HARD_SHADOW, { paddingVertical: 6, paddingHorizontal: 12 }]}
                      onPress={handleEditMatch}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '600', color: RETRO.text }}>Bearbeiten</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {/* Mobile FAB "..." Menü — unten rechts */}
                {isMobile && !isEditMode && (
                  <View style={styles.mobileMenuContainer}>
                    {actionMenuVisible && (
                      <Pressable style={styles.mobileMenuOverlay} onPress={() => setActionMenuVisible(false)} />
                    )}
                    {actionMenuVisible && (
                      <View style={[styles.mobileMenuDropdown, { backgroundColor: colors.surface, borderColor: colors.border, bottom: 60 + SAFE_BOTTOM }]}>
                        <TouchableOpacity style={[styles.mobileMenuItem, { borderBottomColor: colors.border }]} onPress={() => { setActionMenuVisible(false); handleEditMatch(); }}>
                          <Text style={[styles.mobileMenuItemText, { color: colors.text }]}>Bearbeiten</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.mobileMenuItem, { borderBottomColor: colors.border }]} onPress={() => { setActionMenuVisible(false); handleAddPlayer(); }}>
                          <Text style={[styles.mobileMenuItemText, { color: colors.text }]}>Spieler hinzufügen</Text>
                        </TouchableOpacity>
                        {!selectedMatch?.foreign && (
                        <TouchableOpacity style={[styles.mobileMenuItem, { borderBottomWidth: 0 }]} onPress={() => { setActionMenuVisible(false); handleDeleteMatch(); }}>
                          <Text style={[styles.mobileMenuItemText, { color: colors.error || '#ef4444' }]}>Spiel löschen</Text>
                        </TouchableOpacity>
                        )}
                      </View>
                    )}
                    {/* Spielnotizen: gelber Knopf links neben ⋮ (Matti 2026-10-25, Variante A) */}
                    {!actionMenuVisible && (
                      <TouchableOpacity
                        onPress={() => setNotesOpen((v) => !v)}
                        activeOpacity={0.8}
                        style={[HARD_SHADOW, {
                          position: 'absolute', right: 74, bottom: 16 + SAFE_BOTTOM, height: 48, borderRadius: 24,
                          paddingLeft: 14, paddingRight: 18, flexDirection: 'row', alignItems: 'center', gap: 8,
                          backgroundColor: notesOpen ? RETRO.white : RETRO.yellow, borderWidth: 1, borderColor: RETRO.text,
                        }]}
                      >
                        <Ionicons name={notesOpen ? 'list-outline' : 'mic-outline'} size={20} color={RETRO.text} />
                        <Text style={{ fontSize: 14, fontWeight: '700', color: RETRO.text }}>{notesOpen ? 'Aufstellung' : 'Notiz'}</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[styles.mobileMenuButton, { backgroundColor: colors.surface, borderColor: colors.border, bottom: 16 + SAFE_BOTTOM }]}
                      onPress={() => setActionMenuVisible(!actionMenuVisible)}
                    >
                      <Text style={[styles.mobileMenuButtonText, { color: colors.text }]}>{actionMenuVisible ? '\u2715' : '\u22EE'}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </>
            )}
          </View>
          ); })()}
          </ThemeOverride>
        </View>
      </Modal>

      {/* Spiel hinzufügen Modal */}
      <Modal
        visible={addMatchModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setAddMatchModalVisible(false);
          resetAddMatchForm();
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.addMatchModalContent, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {/* Modal Header */}
            <View style={[styles.addMatchHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.addMatchTitle, { color: colors.text }]}>
                {isEditingMatch ? 'Spiel bearbeiten' : 'Neues Spiel anlegen'}
              </Text>
              <TouchableOpacity onPress={() => {
                setAddMatchModalVisible(false);
                resetAddMatchForm();
              }}>
                <Text style={[styles.modalClose, { color: colors.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.addMatchBody} contentContainerStyle={styles.addMatchBodyContent}>
              {/* Fussball.de URL Eingabe */}
              <View style={styles.urlSection}>
                <Text style={[styles.sectionLabel, { color: colors.text }]}>
                  Von fussball.de importieren
                </Text>
                <View style={styles.urlInputRow}>
                  <TextInput
                    style={[
                      styles.urlInput,
                      {
                        backgroundColor: colors.inputBackground,
                        borderColor: colors.inputBorder,
                        color: colors.text,
                      },
                    ]}
                    value={fussballDeUrl}
                    onChangeText={setFussballDeUrl}
                    placeholder="https://www.fussball.de/spiel/..."
                    placeholderTextColor={colors.textSecondary}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <TouchableOpacity
                    style={[styles.loadUrlButton, { backgroundColor: colors.primary }]}
                    onPress={handleLoadFromUrl}
                    disabled={isLoadingUrl}
                  >
                    {isLoadingUrl ? (
                      <ActivityIndicator size="small" color={colors.primaryText} />
                    ) : (
                      <Text style={[styles.loadUrlButtonText, { color: colors.primaryText }]}>Laden</Text>
                    )}
                  </TouchableOpacity>
                </View>
                {urlError ? (
                  <Text style={[styles.errorText, { color: colors.error || '#e53e3e' }]}>{urlError}</Text>
                ) : null}
              </View>

              {/* Trennlinie */}
              <View style={styles.dividerRow}>
                <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
                <Text style={[styles.dividerText, { color: colors.textSecondary }]}>oder manuell eingeben</Text>
                <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
              </View>

              {/* Manuelle Eingabe */}
              <View style={styles.formSection}>
                {/* 1. Spielart und Altersklasse */}
                <View style={styles.formRow}>
                  <View style={styles.formField}>
                    <Dropdown
                      label="Spielart"
                      options={SPIELART_OPTIONS}
                      value={newMatchData.matchType}
                      onChange={(value) => setNewMatchData(prev => ({ ...prev, matchType: value as string }))}
                      placeholder="Spielart wählen..."
                    />
                  </View>
                  <View style={styles.formField}>
                    <Dropdown
                      label="Altersklasse"
                      options={ALTERSKLASSE_OPTIONS}
                      value={newMatchData.mannschaft}
                      onChange={(value) => setNewMatchData(prev => ({ ...prev, mannschaft: value as string }))}
                      placeholder="Altersklasse wählen..."
                    />
                  </View>
                </View>

                {/* 3. Teams */}
                <View style={styles.formRow}>
                  <View style={styles.formField}>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Heimmannschaft</Text>
                    <TextInput
                      style={[
                        styles.formInput,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor: colors.inputBorder,
                          color: colors.text,
                        },
                      ]}
                      value={newMatchData.homeTeam}
                      onChangeText={(text) => setNewMatchData(prev => ({ ...prev, homeTeam: text }))}
                      placeholder="z.B. FC Bayern München"
                      placeholderTextColor={colors.textSecondary}
                    />
                  </View>
                  <View style={styles.formField}>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Auswärtsmannschaft</Text>
                    <TextInput
                      style={[
                        styles.formInput,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor: colors.inputBorder,
                          color: colors.text,
                        },
                      ]}
                      value={newMatchData.awayTeam}
                      onChangeText={(text) => setNewMatchData(prev => ({ ...prev, awayTeam: text }))}
                      placeholder="z.B. TSV 1860 München"
                      placeholderTextColor={colors.textSecondary}
                    />
                  </View>
                </View>

                {/* 4. Datum und Zeit */}
                <View style={styles.formRow}>
                  <View style={styles.formField}>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Datum</Text>
                    <TextInput
                      style={[
                        styles.formInput,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor: colors.inputBorder,
                          color: colors.text,
                        },
                      ]}
                      value={newMatchData.date}
                      onChangeText={(text) => setNewMatchData(prev => ({ ...prev, date: text }))}
                      placeholder="TT.MM.JJJJ"
                      placeholderTextColor={colors.textSecondary}
                    />
                  </View>
                  <View style={styles.formField}>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Uhrzeit</Text>
                    <TextInput
                      style={[
                        styles.formInput,
                        {
                          backgroundColor: colors.inputBackground,
                          borderColor: colors.inputBorder,
                          color: colors.text,
                        },
                      ]}
                      value={newMatchData.time}
                      onChangeText={(text) => setNewMatchData(prev => ({ ...prev, time: text }))}
                      placeholder="HH:MM"
                      placeholderTextColor={colors.textSecondary}
                    />
                  </View>
                </View>

                {/* 5. Ort */}
                <View style={styles.formRow}>
                  <View style={[styles.formField, { flex: 1 }]}>
                    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Ort</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TextInput
                        style={[
                          styles.formInput,
                          {
                            backgroundColor: colors.inputBackground,
                            borderColor: colors.inputBorder,
                            color: colors.text,
                            flex: 1,
                          },
                        ]}
                        value={newMatchData.location}
                        onChangeText={(text) => setNewMatchData(prev => ({ ...prev, location: text }))}
                        placeholder="z.B. Allianz Arena, München"
                        placeholderTextColor={colors.textSecondary}
                      />
                      {/* Debug-Button wenn Ort leer und Debug-Info vorhanden */}
                      {!newMatchData.location && scrapeDebugInfo && (
                        <TouchableOpacity
                          style={{
                            backgroundColor: colors.warning,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            borderRadius: 6,
                          }}
                          onPress={() => {
                            showAlert(
                              'Debug: HTML-Snippet',
                              `URL: ${scrapeDebugInfo.url}\n\nVerwendete Patterns: ${scrapeDebugInfo.foundPatterns?.join(', ') || 'keine'}\n\nHTML um location:\n${scrapeDebugInfo.locationHtml || scrapeDebugInfo.htmlSnippet || 'Kein HTML verfügbar'}`,
                              [{ text: 'OK' }]
                            );
                          }}
                        >
                          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '600' }}>HTML</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                </View>
              </View>
            </ScrollView>

            {/* Footer */}
            <View style={[styles.addMatchFooter, { borderTopColor: colors.border }]}>
              <TouchableOpacity
                style={[styles.cancelButton, { borderColor: colors.border }]}
                onPress={() => {
                  setAddMatchModalVisible(false);
                  resetAddMatchForm();
                }}
              >
                <Text style={[styles.cancelButtonText, { color: colors.text }]}>Abbrechen</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.createButton, { backgroundColor: colors.primary }]}
                onPress={handleCreateMatch}
              >
                <Text style={[styles.createButtonText, { color: colors.primaryText }]}>
                  {isEditingMatch ? 'Speichern' : 'Spiel anlegen'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Lösch-Bestätigung Modal */}
      <Modal
        visible={deleteConfirmVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteConfirmVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.confirmModal, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.confirmTitle, { color: colors.text }]}>Spiel löschen</Text>
            <Text style={[styles.confirmText, { color: colors.textSecondary }]}>
              Möchtest du das Spiel "{selectedMatch?.spiel}" wirklich löschen?
            </Text>
            <View style={styles.confirmButtons}>
              <TouchableOpacity
                style={[styles.confirmButton, { borderColor: colors.border }]}
                onPress={() => setDeleteConfirmVisible(false)}
              >
                <Text style={[styles.confirmButtonText, { color: colors.text }]}>Abbrechen</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmButton, { backgroundColor: colors.error }]}
                onPress={confirmDeleteMatch}
              >
                <Text style={[styles.confirmButtonText, { color: '#fff' }]}>Löschen</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Spieler hinzufügen Modal */}
      <Modal
        visible={addPlayerModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAddPlayerModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.addPlayerModal, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.addPlayerHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.addPlayerTitle, { color: colors.text }]}>Spieler hinzufügen</Text>
              <TouchableOpacity onPress={() => setAddPlayerModalVisible(false)}>
                <Text style={[styles.modalClose, { color: colors.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.addPlayerBody}>
              {/* Mannschaftsauswahl */}
              <View style={styles.addPlayerField}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Mannschaft</Text>
                <View style={styles.teamSelectRow}>
                  <TouchableOpacity
                    style={[
                      styles.teamSelectButton,
                      {
                        backgroundColor: newPlayerData.team === 'home' ? colors.primary : colors.surfaceSecondary,
                        borderColor: newPlayerData.team === 'home' ? colors.primary : colors.border,
                      },
                    ]}
                    onPress={() => setNewPlayerData(prev => ({ ...prev, team: 'home' }))}
                  >
                    <Text style={[
                      styles.teamSelectText,
                      { color: newPlayerData.team === 'home' ? colors.primaryText : colors.text }
                    ]}>
                      {selectedMatch?.spiel.split(' - ')[0] || 'Heimmannschaft'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.teamSelectButton,
                      {
                        backgroundColor: newPlayerData.team === 'away' ? colors.primary : colors.surfaceSecondary,
                        borderColor: newPlayerData.team === 'away' ? colors.primary : colors.border,
                      },
                    ]}
                    onPress={() => setNewPlayerData(prev => ({ ...prev, team: 'away' }))}
                  >
                    <Text style={[
                      styles.teamSelectText,
                      { color: newPlayerData.team === 'away' ? colors.primaryText : colors.text }
                    ]}>
                      {selectedMatch?.spiel.split(' - ')[1] || 'Auswärtsmannschaft'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.addPlayerField}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Vorname</Text>
                <TextInput
                  style={[
                    styles.formInput,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor: colors.inputBorder,
                      color: colors.text,
                    },
                  ]}
                  value={newPlayerData.vorname}
                  onChangeText={(text) => setNewPlayerData(prev => ({ ...prev, vorname: text }))}
                  placeholder="Vorname"
                  placeholderTextColor={colors.textSecondary}
                />
              </View>

              <View style={styles.addPlayerField}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Nachname</Text>
                <TextInput
                  style={[
                    styles.formInput,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor: colors.inputBorder,
                      color: colors.text,
                    },
                  ]}
                  value={newPlayerData.name}
                  onChangeText={(text) => setNewPlayerData(prev => ({ ...prev, name: text }))}
                  placeholder="Nachname"
                  placeholderTextColor={colors.textSecondary}
                />
              </View>

              <View style={styles.addPlayerField}>
                <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Trikotnummer</Text>
                <TextInput
                  style={[
                    styles.formInput,
                    {
                      backgroundColor: colors.inputBackground,
                      borderColor: colors.inputBorder,
                      color: colors.text,
                    },
                  ]}
                  value={newPlayerData.nummer}
                  onChangeText={(text) => setNewPlayerData(prev => ({ ...prev, nummer: text }))}
                  placeholder="z.B. 10"
                  placeholderTextColor={colors.textSecondary}
                  keyboardType="number-pad"
                />
              </View>
            </View>

            <View style={[styles.addPlayerFooter, { borderTopColor: colors.border }]}>
              <TouchableOpacity
                style={[styles.confirmButton, { borderColor: colors.border }]}
                onPress={() => {
                  setAddPlayerModalVisible(false);
                  setNewPlayerData({ vorname: '', name: '', nummer: '', team: 'home' });
                }}
              >
                <Text style={[styles.confirmButtonText, { color: colors.text }]}>Abbrechen</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmButton, { backgroundColor: colors.primary }]}
                onPress={handleSaveNewPlayer}
              >
                <Text style={[styles.confirmButtonText, { color: colors.primaryText }]}>Hinzufügen</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Spielerprofil aus der DFB-Kaderliste (geteiltes Modal) — mountet zuletzt, liegt über Popup + Kader */}
      {kaderDetailPlayer && (
        <PlayerDetailModal
          player={kaderDetailPlayer}
          onClose={() => setKaderDetailPlayer(null)}
          onCreateReport={(navParams) => {
            setKaderDetailPlayer(null);
            setKaderView(null);
            setAreaDetail(null);
            (navigation as any).navigate('PlayerEvaluation', navParams);
          }}
          onOpenEvaluation={(ev) => {
            setKaderDetailPlayer(null);
            setKaderView(null);
            setAreaDetail(null);
            (navigation as any).navigate('PlayerEvaluation', {
              evaluationId: ev.id,
              matchId: ev.match_id,
              matchName: ev.match_name,
              matchDate: ev.match_date,
              mannschaft: ev.age_group,
              playerName: `${ev.last_name || ''}, ${ev.first_name || ''}`,
              playerNumber: ev.jersey_number,
              playerPosition: ev.positions?.split(', ')[0] || null,
              playerBirthDate: ev.birth_date,
              agentName: ev.agent_name,
              transfermarktUrl: ev.transfermarkt_url,
              beraterPlayerId: kaderDetailPlayer.id,
            });
          }}
        />
      )}
      {/* Spielerprofil Modal — erst beim Öffnen mounten, damit es über Termin-Popup und Kader liegt */}
      {playerProfileModalVisible && (
      <Modal
        visible={playerProfileModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPlayerProfileModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.playerProfileModal, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {selectedPlayerForProfile && (
              <>
                {/* Header mit Berater-Status oben rechts */}
                <View style={[styles.playerProfileHeader, { borderBottomColor: colors.border }]}>
                  <View style={styles.playerProfileHeaderLeft}>
                    <View style={[styles.playerProfileNumber, { backgroundColor: colors.primary }]}>
                      <Text style={[styles.playerProfileNumberText, { color: colors.primaryText }]}>
                        {selectedPlayerForProfile.nummer}
                      </Text>
                    </View>
                    <View>
                      <Text style={[styles.playerProfileName, { color: colors.text }]}>
                        {selectedPlayerForProfile.vorname} {selectedPlayerForProfile.name}
                      </Text>
                      <Text style={[styles.playerProfileMeta, { color: colors.textSecondary }]}>
                        {selectedPlayerForProfile.position ? `${selectedPlayerForProfile.position} • ` : ''}
                        {selectedPlayerForProfile.jahrgang ? `Jg. ${selectedPlayerForProfile.jahrgang}` : ''}
                      </Text>
                    </View>
                  </View>

                  {/* Berater-Status oben rechts */}
                  <View style={styles.playerProfileHeaderRight}>
                    {isLoadingPlayerData ? (
                      <View style={[styles.agentBadgeLoading, { backgroundColor: colors.surfaceSecondary }]}>
                        <ActivityIndicator size="small" color={colors.textSecondary} />
                      </View>
                    ) : playerAgentInfo?.hasAgent ? (
                      <View style={[styles.agentBadge, { backgroundColor: '#fef3c7', borderColor: '#f59e0b' }]}>
                        <Text style={[styles.agentBadgeLabel, { color: '#92400e' }]}>Berater</Text>
                        <Text style={[styles.agentBadgeName, { color: '#78350f' }]} numberOfLines={1}>
                          {playerAgentInfo.agentName || 'Vorhanden'}
                        </Text>
                        {playerAgentInfo.agentCompany && (
                          <Text style={[styles.agentBadgeCompany, { color: '#a16207' }]} numberOfLines={1}>
                            {playerAgentInfo.agentCompany}
                          </Text>
                        )}
                      </View>
                    ) : !isLoadingPlayerData && playerTmUrl ? (
                      <View style={[styles.agentBadge, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
                        <Text style={[styles.agentBadgeLabel, { color: colors.textSecondary }]}>Berater</Text>
                        <Text style={[styles.agentBadgeName, { color: colors.text }]}>Kein Berater</Text>
                      </View>
                    ) : null}

                    <TouchableOpacity onPress={() => setPlayerProfileModalVisible(false)}>
                      <Text style={[styles.modalClose, { color: colors.textSecondary }]}>✕</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Body */}
                <View style={styles.playerProfileBody}>
                  {/* Transfermarkt Link */}
                  <View style={styles.playerProfileSection}>
                    <Text style={[styles.playerProfileSectionTitle, { color: colors.text }]}>
                      Transfermarkt
                    </Text>

                    {isLoadingPlayerData ? (
                      <View style={[styles.tmLoadingContainer, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
                        <ActivityIndicator size="small" color={colors.primary} />
                        <Text style={[styles.tmLoadingText, { color: colors.textSecondary }]}>
                          Suche auf Transfermarkt...
                        </Text>
                      </View>
                    ) : playerTmUrl ? (
                      <TouchableOpacity
                        style={[styles.tmLinkButton, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}
                        onPress={() => handleOpenTransfermarkt(playerTmUrl)}
                      >
                        <Text style={[styles.tmLinkText, { color: colors.primary }]}>
                          Transfermarkt-Profil öffnen
                        </Text>
                        <Text style={[styles.tmLinkArrow, { color: colors.primary }]}>→</Text>
                      </TouchableOpacity>
                    ) : (
                      <View style={[styles.tmNotFoundContainer, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
                        <Text style={[styles.tmNotFoundText, { color: colors.textSecondary }]}>
                          Kein Transfermarkt-Profil gefunden
                        </Text>
                        <TouchableOpacity
                          style={[styles.tmManualSearchButton, { borderColor: colors.primary }]}
                          onPress={() => {
                            const fullName = `${selectedPlayerForProfile.vorname} ${selectedPlayerForProfile.name}`;
                            Linking.openURL(getTransfermarktSearchUrl(fullName));
                          }}
                        >
                          <Text style={[styles.tmManualSearchText, { color: colors.primary }]}>
                            Manuell suchen
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>

                  {/* fussball.de Link wenn vorhanden */}
                  {selectedPlayerForProfile.fussball_de_url && (
                    <View style={styles.playerProfileSection}>
                      <Text style={[styles.playerProfileSectionTitle, { color: colors.text }]}>
                        fussball.de
                      </Text>
                      <TouchableOpacity
                        style={[styles.tmLinkButton, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}
                        onPress={() => Linking.openURL(selectedPlayerForProfile.fussball_de_url!)}
                      >
                        <Text style={[styles.tmLinkText, { color: colors.primary }]}>
                          fussball.de-Profil öffnen
                        </Text>
                        <Text style={[styles.tmLinkArrow, { color: colors.primary }]}>→</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {/* Footer */}
                <View style={[styles.playerProfileFooter, { borderTopColor: colors.border }]}>
                  <TouchableOpacity
                    style={[styles.playerProfileCancelButton, { borderColor: colors.border }]}
                    onPress={() => setPlayerProfileModalVisible(false)}
                  >
                    <Text style={[styles.playerProfileCancelText, { color: colors.text }]}>
                      Schließen
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.playerProfileEvaluateButton, { backgroundColor: colors.primary }]}
                    onPress={handleEvaluateFromProfile}
                  >
                    <Text style={[styles.playerProfileEvaluateText, { color: colors.primaryText }]}>
                      Spieler bewerten
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
      )}

      {/* Aufstellungen laden - Quellenauswahl Modal */}
      <Modal
        visible={lineupSourceModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setLineupSourceModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.sourceModalContent, { backgroundColor: colors.surface }]}>
            <Text style={[styles.sourceModalTitle, { color: colors.text }]}>
              Aufstellungen laden
            </Text>

            {selectedMatch?.fussballDeUrl ? (
              <TouchableOpacity
                style={[styles.sourceOption, { borderColor: colors.border }]}
                onPress={() => {
                  setLineupSourceModalVisible(false);
                  handleImportLineups();
                }}
              >
                <Text style={[styles.sourceOptionText, { color: colors.text }]}>
                  Von fussball.de laden
                </Text>
                <Text style={[styles.sourceOptionSubtext, { color: colors.textSecondary }]}>
                  Automatisch aus fussball.de extrahieren
                </Text>
              </TouchableOpacity>
            ) : (
              <View style={[styles.sourceOption, { borderColor: colors.border, opacity: 0.6 }]}>
                <Text style={[styles.sourceOptionText, { color: colors.textSecondary }]}>
                  Keine fussball.de URL hinterlegt
                </Text>
                <Text style={[styles.sourceOptionSubtext, { color: colors.textSecondary }]}>
                  Beim Erstellen des Spiels die URL eingeben, oder Screenshot nutzen
                </Text>
              </View>
            )}

            <TouchableOpacity
              style={[styles.sourceOption, { borderColor: colors.border }]}
              onPress={() => handleExtractFromMedia('camera')}
            >
              <Text style={[styles.sourceOptionText, { color: colors.text }]}>
                Foto aufnehmen
              </Text>
              <Text style={[styles.sourceOptionSubtext, { color: colors.textSecondary }]}>
                Aufstellung fotografieren
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sourceOption, { borderColor: colors.border }]}
              onPress={() => handleExtractFromMedia('gallery')}
            >
              <Text style={[styles.sourceOptionText, { color: colors.text }]}>
                Bild auswählen
              </Text>
              <Text style={[styles.sourceOptionSubtext, { color: colors.textSecondary }]}>
                Screenshot oder Foto aus Galerie
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sourceOption, { borderColor: colors.border }]}
              onPress={() => handleExtractFromMedia('document')}
            >
              <Text style={[styles.sourceOptionText, { color: colors.text }]}>
                PDF/Dokument hochladen
              </Text>
              <Text style={[styles.sourceOptionSubtext, { color: colors.textSecondary }]}>
                PDF-Dokument mit Aufstellung
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sourceModalCancelButton, { backgroundColor: colors.surfaceSecondary }]}
              onPress={() => setLineupSourceModalVisible(false)}
            >
              <Text style={[styles.sourceModalCancelButtonText, { color: colors.text }]}>
                Abbrechen
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: 1,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButtonText: {
    fontSize: 20,
    fontWeight: '500',
  },
  searchContainer: {
    // Höhe wie die Standard-Buttons in der Toolbar
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 24,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    height: '100%',
  },
  // Mobile Header Styles (wie KMH-App)
  mobileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  mobileMenuBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mobileMenuIcon: {
    fontSize: 20,
    color: '#1a1a1a',
  },
  mobileHeaderTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1a1a1a',
  },
  desktopTitleContainer: {
    flex: 1,
    alignItems: 'center',
  },
  desktopHeaderTitle: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  desktopHeaderSubtitle: {
    fontSize: 13,
    marginTop: 2,
    textAlign: 'center',
  },
  desktopTopHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  desktopMenuBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  desktopProfileBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  desktopProfileInitials: {
    fontSize: 14,
    fontWeight: '600',
  },
  mobileProfileBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1a1a1a',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mobileProfileInitials: {
    fontSize: 14,
    fontWeight: '600',
    color: '#fff',
  },
  mobileToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 8,
  },
  // Exakt wie KMH: mobileGamesToolbarBtn
  mobileBackBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Exakt wie KMH: mobileGamesToolbarBtnText
  mobileBackBtnText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '500',
  },
  mobileToolbarBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileToolbarBtnText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '500',
  },
  mobileIconBtn: {
    width: 40,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileIconBtnActive: {
    backgroundColor: '#1a1a1a',
    borderColor: '#1a1a1a',
  },
  mobileIconBtnText: {
    fontSize: 16,
    color: '#64748b',
  },
  toolbarCheckbox: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#64748b',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  toolbarCheckboxSelected: {
    backgroundColor: 'transparent',
    borderColor: '#fff',
  },
  toolbarCheckmark: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
    marginTop: -1,
  },
  mobileToggle: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    padding: 4,
    marginHorizontal: 12,
    marginTop: 12,
  },
  mobileToggleBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
  },
  mobileToggleBtnActive: {
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  mobileToggleBtnText: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '500',
  },
  floatingExportBtn: {
    position: 'absolute',
    bottom: 80,
    left: 20,
    right: 20,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#10b981',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  floatingExportBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  floatingAddBtn: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 8,
  },
  floatingAddBtnText: {
    color: '#1a1a1a',
    fontSize: 24,
    fontWeight: '300',
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
  },
  headerText: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tableContainer: {
    flex: 1,
    margin: 16,
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  // Card List Styles
  cardList: {
    flex: 1,
  },
  cardListContent: {
    padding: 12,
    paddingBottom: 80,
  },
  // Match Card Styles (wie KMH-App "Weitere Termine")
  matchCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    minHeight: 80,
    justifyContent: 'space-between',
  },
  matchCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  matchCardBadges: {
    flexDirection: 'row',
    gap: 4,
    flexWrap: 'wrap',
    flex: 1,
  },
  matchCardBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  matchCardBadgeText: {
    fontSize: 10,
    fontWeight: '600',
  },
  matchCardDate: {
    fontSize: 13,
    color: '#64748b',
    marginLeft: 8,
  },
  matchCardCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  matchCardTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: '#1a1a1a',
    textAlign: 'center',
  },
  matchCardResult: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  matchCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  matchCardLocationBtn: {
    flex: 1,
    marginRight: 8,
  },
  matchCardLocation: {
    fontSize: 13,
  },
  matchCardCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  matchCardCheckboxSelected: {
    backgroundColor: '#10b981',
    borderColor: '#10b981',
  },
  matchCardCheckmark: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  // Empty State
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  emptyText: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 16,
  },
  emptyButton: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
  },
  emptyButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  // Legacy (for compatibility)
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderLeftWidth: 3,
  },
  rowContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkboxCell: {
    width: 40,
    alignItems: 'center',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkmark: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  cell: {
    flex: 1,
    paddingHorizontal: 6,
  },
  cellDatum: {
    flex: 1,
    paddingHorizontal: 6,
  },
  cellMannschaft: {
    flex: 1.5,
    paddingHorizontal: 6,
  },
  cellSpiel: {
    flex: 2.5,
    paddingHorizontal: 6,
  },
  cellArt: {
    flex: 1,
    paddingHorizontal: 6,
  },
  cellOrt: {
    flex: 1.5,
    paddingHorizontal: 6,
  },
  cellText: {
    fontSize: 13,
  },
  datumText: {
    fontWeight: '500',
  },
  artBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  artBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  spielCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ergebnisText: {
    fontSize: 13,
    fontWeight: '600',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalOverlayMobile: {
    padding: 0,
    justifyContent: 'flex-end',
  },
  modalContent: {
    width: '95%',
    maxWidth: 1200,
    maxHeight: '90%',
    borderRadius: 0, // eckig wie der Retro-Look
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalContentMobile: {
    width: '100%',
    maxWidth: '100%',
    maxHeight: '90%',
    borderTopLeftRadius: 0, // eckig wie der Retro-Look
    borderTopRightRadius: 0,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderWidth: 0,
  },
  modalHeader: {
    padding: 20,
    borderBottomWidth: 1,
  },
  modalHeaderMobile: {
    padding: 16,
    paddingTop: 12,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  modalHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalDateTime: {
    alignItems: 'flex-end',
  },
  modalDateText: {
    fontSize: 14,
    fontWeight: '600',
  },
  modalTimeText: {
    fontSize: 13,
  },
  modalArt: {
    fontSize: 13,
  },
  modalBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  modalBadgeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  modalClose: {
    fontSize: 24,
    fontWeight: '300',
    padding: 4,
  },
  modalCloseButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  // Edit Mode Styles
  editHeaderCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 2,
    justifyContent: 'center',
  },
  editHeaderInput: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 6,
    fontSize: 14,
    textAlign: 'center',
  },
  editHeaderVs: {
    fontSize: 16,
    fontWeight: '600',
  },
  editDateTimeContainer: {
    flexDirection: 'row',
    gap: 8,
  },
  editDateInput: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: 4,
    fontSize: 13,
    width: 90,
    textAlign: 'center',
  },
  editTimeInput: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: 4,
    fontSize: 13,
    width: 60,
    textAlign: 'center',
  },
  lineupTitleInput: {
    fontSize: 16,
    fontWeight: '600',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 6,
    marginBottom: 8,
    textAlign: 'center',
  },
  modalTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalTopBarButton: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  modalTopBarButtonText: {
    fontSize: 11,
    fontWeight: '600',
  },
  // Mobile FAB Menu Styles (like KMH App)
  mobileMenuContainer: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    zIndex: 100,
  },
  mobileMenuOverlay: {
    position: 'absolute',
    top: -2000,
    left: -2000,
    right: -2000,
    bottom: 0,
    backgroundColor: 'transparent',
  },
  mobileMenuDropdown: {
    position: 'absolute',
    bottom: 60,
    right: 10,
    borderRadius: 0, // eckig wie der Retro-Look
    paddingVertical: 8,
    minWidth: 200,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 10,
    borderWidth: 1,
  },
  mobileMenuItem: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  mobileMenuItemText: {
    fontSize: 14,
  },
  mobileMenuButton: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
    borderWidth: 1,
  },
  mobileMenuButtonText: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  modalInfoCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 4,
    flexWrap: 'wrap',
  },
  modalInfoText: {
    fontSize: 13,
  },
  modalInfoDot: {
    fontSize: 13,
  },
  modalTitleContainer: {
    flex: 2,
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  fussballDeLinkContainer: {
    alignItems: 'center',
    marginTop: 4,
  },
  fussballDeLink: {
    fontSize: 13,
    marginTop: 2,
    textDecorationLine: 'underline',
  },
  modalBody: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 16,
  },
  lineupsContainer: {
    flexDirection: 'row',
    flex: 1,
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  lineupsContainerMobile: {
    flexDirection: 'column',
    paddingHorizontal: 12,
  },
  teamTabsContainer: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    marginBottom: 12,
  },
  teamTab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  teamTabActive: {
    borderBottomWidth: 2,
  },
  teamTabText: {
    fontSize: 14,
    fontWeight: '600',
  },
  lineupColumn: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderWidth: 1,
    borderRadius: 0, // Anstoss-Optik: eckig
  },
  lineupColumnMobile: {
    paddingHorizontal: 12,
  },
  lineupDivider: {
    width: 1,
    marginHorizontal: 16,
  },
  lineupTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  lineupList: {
    flex: 1,
  },
  noPlayersText: {
    fontSize: 14,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 20,
  },
  playerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  playerNumber: {
    width: 26,
    height: 26,
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  playerNumberText: {
    fontSize: 11,
    fontWeight: '700',
  },
  playerInfo: {
    flex: 1,
  },
  playerNameDisplay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  playerName: {
    fontSize: 13,
    fontWeight: '500',
  },
  playerJahrgang: {
    fontSize: 11,
  },
  playerAgent: {
    fontSize: 10,
    fontWeight: '500',
    marginLeft: 4,
  },
  playerPosition: {
    fontSize: 11,
    marginTop: 1,
  },
  subsTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 12,
    marginBottom: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0,0,0,0.1)',
  },
  playerArrow: {
    fontSize: 16,
    fontWeight: '300',
  },
  tmBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginRight: 8,
  },
  tmBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  playerNumberInput: {
    width: 34,
    height: 26,
    borderRadius: 4,
    borderWidth: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    marginRight: 8,
    paddingHorizontal: 2,
  },
  playerNameInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: 4,
  },
  playerNameRow: {
    flexDirection: 'row',
    gap: 6,
    flex: 1,
  },
  modalFooter: {
    padding: 12,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  footerButton: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  footerButtonSmall: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerButtonSmallText: {
    fontSize: 11,
    fontWeight: '600',
  },
  // Tab-Leiste Styles
  tabBar: {
    flexDirection: 'row',
    gap: 8,
  },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabActive: {
    // Active styles werden inline gesetzt
  },
  tabText: {
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },
  // Import Section
  importSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 4,
    marginBottom: 4,
    flexWrap: 'wrap',
  },
  importButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  importButtonText: {
    fontSize: 13,
    fontWeight: '500',
  },
  lineupStatusText: {
    fontSize: 13,
    fontStyle: 'italic',
  },
  tmSearchProgress: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 8,
  },
  tmSearchText: {
    fontSize: 13,
    fontStyle: 'italic',
  },
  resultBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    marginLeft: 'auto',
  },
  resultText: {
    fontSize: 14,
    fontWeight: '700',
  },
  // Add Match Modal Styles
  addMatchModalContent: {
    width: '95%',
    maxWidth: 700,
    maxHeight: '90%',
    borderRadius: 0, // eckig wie der Retro-Look
    borderWidth: 1,
    overflow: 'hidden',
  },
  addMatchHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
  },
  addMatchTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  addMatchBody: {
    flex: 1,
  },
  addMatchBodyContent: {
    padding: 20,
    gap: 20,
  },
  urlSection: {
    gap: 10,
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  urlInputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  urlInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  loadUrlButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    justifyContent: 'center',
    minWidth: 80,
    alignItems: 'center',
  },
  loadUrlButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 13,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 13,
  },
  formSection: {
    gap: 16,
  },
  formRow: {
    flexDirection: 'row',
    gap: 16,
  },
  formField: {
    flex: 1,
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  formInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  addMatchFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    padding: 16,
    borderTopWidth: 1,
  },
  cancelButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: '500',
  },
  createButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  createButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  // Bestätigungs-Modal Styles
  confirmModal: {
    width: '90%',
    maxWidth: 400,
    borderRadius: 0, // eckig wie der Retro-Look
    borderWidth: 1,
    padding: 24,
  },
  confirmTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
    textAlign: 'center',
  },
  confirmText: {
    fontSize: 14,
    lineHeight: 22,
    marginBottom: 24,
    textAlign: 'center',
  },
  confirmButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  confirmButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  confirmButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  // Spieler hinzufügen Modal Styles
  addPlayerModal: {
    width: '90%',
    maxWidth: 450,
    borderRadius: 0, // eckig wie der Retro-Look
    borderWidth: 1,
  },
  addPlayerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },
  addPlayerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  addPlayerBody: {
    padding: 20,
    gap: 16,
  },
  addPlayerField: {
    gap: 6,
  },
  addPlayerFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    padding: 16,
    borderTopWidth: 1,
  },
  teamSelectRow: {
    flexDirection: 'row',
    gap: 12,
  },
  teamSelectButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  teamSelectText: {
    fontSize: 14,
    fontWeight: '500',
  },
  // Spielerprofil Modal Styles
  playerProfileModal: {
    width: '90%',
    maxWidth: 500,
    borderRadius: 0, // eckig wie der Retro-Look
    borderWidth: 1,
    overflow: 'hidden',
  },
  playerProfileHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
  },
  playerProfileHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    flex: 1,
  },
  playerProfileHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  agentBadge: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: 160,
  },
  agentBadgeLoading: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
  },
  agentBadgeLabel: {
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  agentBadgeName: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  agentBadgeCompany: {
    fontSize: 11,
    marginTop: 1,
  },
  playerProfileNumber: {
    width: 48,
    height: 48,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playerProfileNumberText: {
    fontSize: 20,
    fontWeight: '700',
  },
  playerProfileName: {
    fontSize: 20,
    fontWeight: '700',
  },
  playerProfileMeta: {
    fontSize: 14,
    marginTop: 2,
  },
  playerProfileBody: {
    padding: 20,
    gap: 24,
  },
  playerProfileSection: {
    gap: 12,
  },
  playerProfileSectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tmLinkContainer: {
    gap: 8,
  },
  tmLinkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  tmLinkText: {
    fontSize: 14,
    fontWeight: '500',
  },
  tmLinkArrow: {
    fontSize: 16,
    fontWeight: '600',
  },
  tmLoadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 10,
    borderWidth: 1,
  },
  tmLoadingText: {
    fontSize: 14,
  },
  tmNotFoundContainer: {
    padding: 16,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    gap: 12,
  },
  tmNotFoundText: {
    fontSize: 14,
  },
  tmManualSearchButton: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
  },
  tmManualSearchText: {
    fontSize: 14,
    fontWeight: '500',
  },
  playerProfileFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
    padding: 16,
    borderTopWidth: 1,
  },
  playerProfileCancelButton: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    borderWidth: 1,
  },
  playerProfileCancelText: {
    fontSize: 14,
    fontWeight: '500',
  },
  playerProfileEvaluateButton: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  playerProfileEvaluateText: {
    fontSize: 14,
    fontWeight: '600',
  },
  // Aufstellungen laden - Quellenauswahl Modal Styles
  sourceModalContent: {
    width: '85%',
    maxWidth: 400,
    borderRadius: 0, // eckig wie der Retro-Look
    padding: 20,
  },
  sourceModalTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 16,
    textAlign: 'center',
  },
  sourceOption: {
    padding: 16,
    borderWidth: 1,
    borderRadius: 8,
    marginBottom: 12,
  },
  sourceOptionText: {
    fontSize: 16,
    fontWeight: '500',
    marginBottom: 4,
  },
  sourceOptionSubtext: {
    fontSize: 13,
  },
  sourceModalCancelButton: {
    padding: 14,
    borderRadius: 8,
    marginTop: 4,
    alignItems: 'center',
  },
  sourceModalCancelButtonText: {
    fontSize: 16,
    fontWeight: '500',
  },
});
