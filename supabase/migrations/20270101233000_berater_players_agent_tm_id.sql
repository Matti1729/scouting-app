-- Agentur-Nummer als eigenes Feld: Wechsel werden über die Nummer erkannt, der Name ist nur Anzeige.
-- '0' = kein Berater, '1207' = Familienangehörige, null = unbekannt (dann gilt der alte Namensvergleich).
alter table public.berater_players add column if not exists agent_tm_id text;
update public.berater_players set agent_tm_id = case
  when current_agent_name in ('kein Beratereintrag','ohne Berater') then '0'
  when current_agent_name = 'Familienangehörige' then '1207'
  when agent_url ~ '/berater/[0-9]+' and current_agent_name is not null and current_agent_name !~* 'unter 16'
    then substring(agent_url from '/berater/([0-9]+)')
  else null end
where agent_tm_id is null;
