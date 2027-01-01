-- Alle NLZ je Turnier (1. bis 4. Liga + Ausland), zusätzlich zu nlz (nur 1./2. Bundesliga)
alter table public.tournaments add column if not exists nlz_all text[] not null default '{}';
