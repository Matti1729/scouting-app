-- Hallenturniere als eigene Einträge (eine Zeile je Turnier, keine Einzelspiele).
-- Quelle: Turnierliste (meinturnierplan mit 2+ NLZ aus 1./2. Bundesliga + Raffas Liste),
-- befüllt und abgeglichen per Skript mit Service-Key. App liest nur (Scouting-Mitarbeiter).
create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  tournament_key text not null unique,        -- meinturnierplan-URL oder Name+Datum
  series_key   text,                          -- Turnierreihe (jährlich), für 27/28
  name         text not null,
  age_groups   text[] not null default '{}',  -- U14..U19
  start_date   date not null,
  end_date     date,
  start_time   text,                          -- 'HH:MM' falls bekannt
  hall         text,
  address      text,
  address_rough boolean not null default false, -- nur Ort bekannt
  lat double precision,
  lng double precision,
  plan_url     text,
  web_url      text,
  instagram_url text,
  teams        text[] not null default '{}',
  nlz          text[] not null default '{}',  -- NLZ aus 1./2. Bundesliga
  status       text not null default 'aktiv' check (status in ('aktiv','abgesagt')),
  change_note  text,                          -- z. B. "Teilnehmer stehen fest", "Abgesagt: Halle gesperrt"
  changed_at   timestamptz,
  source       text,
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now()
);
create index if not exists idx_tournaments_start on public.tournaments(start_date);

alter table public.tournaments enable row level security;
drop policy if exists tournaments_read on public.tournaments;
create policy tournaments_read on public.tournaments for select to authenticated
  using ((select public.is_scouting_staff()));
-- Schreiben nur per Service-Key (Abgleich-Skript), keine Policy für insert/update/delete.
