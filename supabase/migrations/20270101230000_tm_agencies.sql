-- Festes Agenturverzeichnis: Transfermarkt-Beraternummer -> Name.
-- Grund: tmapi liefert seit 17.11.2026 nur noch die Nummer. Der Name wurde bisher vom zuletzt
-- aktualisierten Spieler mit derselben Nummer abgeschrieben; ein einzelner falscher Eintrag hat sich
-- so auf alle Spieler der Agentur verbreitet (z. B. 2793 EMG Mundial als „MK Sport Consulting“).
-- Jetzt gilt nur noch dieses Verzeichnis. Unbekannte Nummern erscheinen als „Agentur (TM <Nr>)“.
create table if not exists public.tm_agencies (
  agency_id  text primary key,               -- Zahl aus …/beraterfirma/berater/<Nr>
  name       text not null,
  url        text,                           -- Beraterseite bei Transfermarkt
  source     text,                           -- 'vor 17.11.' | 'Slug' | 'nachgeschlagen' | 'unbestätigt'
  verified   boolean not null default true,  -- false = Name nicht unabhängig belegt
  updated_at timestamptz not null default now()
);
alter table public.tm_agencies enable row level security;
drop policy if exists tm_agencies_read on public.tm_agencies;
create policy tm_agencies_read on public.tm_agencies for select to authenticated
  using ((select public.is_scouting_staff()));
-- Schreiben nur per Service-Key.
