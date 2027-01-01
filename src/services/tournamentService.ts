// tournamentService: Hallenturniere als eigene Einträge (Tabelle tournaments).
// Eine Zeile je Turnier; befüllt und abgeglichen per Skript (Service-Key), die App liest nur.
import { supabase } from '../config/supabase';

export interface Tournament {
  id: string;
  tournament_key: string;
  name: string;
  age_groups: string[];
  start_date: string;
  end_date: string | null;
  start_time: string | null;
  hall: string | null;
  address: string | null;
  address_rough: boolean;
  lat: number | null;
  lng: number | null;
  plan_url: string | null;
  web_url: string | null;
  instagram_url: string | null;
  teams: string[];
  nlz: string[];
  nlz_all: string[];
  status: 'aktiv' | 'abgesagt';
  change_note: string | null;
  changed_at: string | null;
}

/** Anstehende und laufende Turniere (Ende heute oder später) */
export async function loadTournaments(): Promise<Tournament[]> {
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from('tournaments')
    .select('id, tournament_key, name, age_groups, start_date, end_date, start_time, hall, address, address_rough, lat, lng, plan_url, web_url, instagram_url, teams, nlz, nlz_all, status, change_note, changed_at')
    .or(`end_date.gte.${today},and(end_date.is.null,start_date.gte.${today})`)
    .order('start_date')
    .limit(500);
  if (error) {
    // Tabelle fehlt oder keine Rechte: Liste ohne Turniere anzeigen
    console.error('tournaments laden fehlgeschlagen:', error);
    return [];
  }
  return (data as Tournament[]) || [];
}
