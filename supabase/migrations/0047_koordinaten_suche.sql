-- Koordinaten für Veranstalter + Caches für die Zeitraum-/Umkreissuche.
--
-- Umkreissuche ("was liegt 50 km um Köln?") braucht Koordinaten. Die werden
-- beim Anlegen/Ändern der Adresse per Geokodierung (Nominatim/OpenStreetMap)
-- ermittelt und hier abgelegt; Google-Maps-Treffer bringen sie direkt mit.
-- geokodiert_am merkt sich den Versuch - auch einen erfolglosen, damit nicht
-- bei jedem Speichern erneut angefragt wird.
alter table venues
  add column lat double precision,
  add column lng double precision,
  add column geokodiert_am timestamptz;

-- Geokodierungs-Cache: Nominatim erlaubt nur 1 Anfrage/Sekunde. Jede
-- Adresse/jeder Ort wird deshalb nur einmal nachgeschlagen; auch "nicht
-- gefunden" (lat/lng null) wird gemerkt. Schlüssel = normalisierter Text.
create table geo_cache (
  schluessel text primary key,
  lat double precision,
  lng double precision,
  anzeige text,
  erstellt_am timestamptz not null default now()
);

-- Recherche-Cache: SerpApi hat ein begrenztes Monatskontingent. Die
-- Zeitraum-/Umkreissuche stellt pro Suche mehrere Anfragen (eine je Monat,
-- je Engine). Gleiche Anfragen innerhalb weniger Tage kommen aus dem Cache.
-- Schlüssel = Engine + Suchtext + Ortsparameter, Antwort = fertige Trefferliste.
create table recherche_cache (
  schluessel text primary key,
  antwort jsonb not null,
  erstellt_am timestamptz not null default now()
);

create index recherche_cache_erstellt_idx on recherche_cache (erstellt_am);

-- Wie alle Tabellen seit Migration 0016: RLS an, KEINE Policy. Zugriff nur
-- serverseitig über den service_role-Client.
alter table geo_cache enable row level security;
alter table recherche_cache enable row level security;
