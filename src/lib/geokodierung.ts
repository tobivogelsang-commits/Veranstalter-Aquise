// Geokodierung über Nominatim (OpenStreetMap) - kostenlos, ohne Schlüssel.
//
// Nutzungsbedingungen: max. 1 Anfrage pro Sekunde und ein aussagekräftiger
// User-Agent. Beides wird hier eingehalten: Anfragen laufen über eine
// Warteschlange mit Mindestabstand, und jedes Ergebnis (auch "nicht gefunden")
// landet im geo_cache, damit dieselbe Adresse nie zweimal angefragt wird.
//
// Internes Server-Modul, kein Aktions-Endpunkt.
import "server-only";

import { supabaseAdmin as supabase } from "@/lib/supabaseAdmin";
import type { Koordinaten } from "@/lib/geo";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "veranstalter-akquise/1.0 (Bandbooking-Tool; Node fetch)";
const MINDESTABSTAND_MS = 1100;

export function normalisiereGeoSchluessel(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

// Baut aus Straße + Ort den Text für die Geokodierung. Ohne Ort wäre die
// Straße allein nicht eindeutig -> null.
export function adresseFuerGeokodierung(
  strasse: string | null | undefined,
  ort: string | null | undefined
): string | null {
  const o = ort?.trim();
  if (!o) return null;
  const s = strasse?.trim();
  return s ? `${s}, ${o}` : o;
}

// Serielle Warteschlange: jede Nominatim-Anfrage wartet, bis seit der letzten
// mindestens MINDESTABSTAND_MS vergangen sind. Gilt pro Server-Instanz - auf
// Vercel können parallele Instanzen das leicht überschreiten, der Cache hält
// die Gesamtzahl aber ohnehin klein.
let kette: Promise<unknown> = Promise.resolve();
let letzteAnfrage = 0;

function inWarteschlange<T>(fn: () => Promise<T>): Promise<T> {
  const naechste = kette.then(async () => {
    const warten = letzteAnfrage + MINDESTABSTAND_MS - Date.now();
    if (warten > 0) await new Promise((r) => setTimeout(r, warten));
    letzteAnfrage = Date.now();
    return fn();
  });
  kette = naechste.catch(() => undefined);
  return naechste;
}

type NominatimTreffer = { lat: string; lon: string; display_name?: string };

async function frageNominatim(
  text: string
): Promise<{ koordinaten: Koordinaten | null; anzeige: string | null }> {
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("q", text);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  // Die Bands spielen im deutschsprachigen Raum - verhindert, dass "Essen"
  // oder "Halle" irgendwo anders auf der Welt landet.
  url.searchParams.set("countrycodes", "de,at,ch,nl,be,lu,dk,fr,pl,cz");
  url.searchParams.set("accept-language", "de");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(url.toString(), {
      headers: { "User-Agent": USER_AGENT },
      signal: controller.signal,
    });
    if (!response.ok) return { koordinaten: null, anzeige: null };
    const json = (await response.json()) as NominatimTreffer[];
    const erster = json?.[0];
    if (!erster) return { koordinaten: null, anzeige: null };
    const lat = Number(erster.lat);
    const lng = Number(erster.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return { koordinaten: null, anzeige: null };
    }
    return { koordinaten: { lat, lng }, anzeige: erster.display_name ?? null };
  } catch {
    return { koordinaten: null, anzeige: null };
  } finally {
    clearTimeout(timeout);
  }
}

export type GeokodierungErgebnis = {
  koordinaten: Koordinaten | null;
  anzeige: string | null;
  ausCache: boolean;
};

// Schlägt eine Adresse oder einen Ort nach - erst im Cache, dann bei
// Nominatim. "Nicht gefunden" wird ebenfalls gecacht (lat/lng null), sonst
// würde jede Suche denselben Fehlschlag wiederholen.
export async function geokodiere(text: string): Promise<GeokodierungErgebnis> {
  const schluessel = normalisiereGeoSchluessel(text);
  if (!schluessel) return { koordinaten: null, anzeige: null, ausCache: true };

  const { data: cache } = await supabase
    .from("geo_cache")
    .select("lat, lng, anzeige")
    .eq("schluessel", schluessel)
    .maybeSingle();
  if (cache) {
    return {
      koordinaten:
        cache.lat != null && cache.lng != null
          ? { lat: cache.lat, lng: cache.lng }
          : null,
      anzeige: cache.anzeige,
      ausCache: true,
    };
  }

  const ergebnis = await inWarteschlange(() => frageNominatim(text));
  await supabase.from("geo_cache").upsert({
    schluessel,
    lat: ergebnis.koordinaten?.lat ?? null,
    lng: ergebnis.koordinaten?.lng ?? null,
    anzeige: ergebnis.anzeige,
  });
  return { ...ergebnis, ausCache: false };
}

// Nur nachschlagen, wenn es nichts kostet: Cache-Treffer oder noch Budget für
// Live-Anfragen übrig. Für Trefferlisten, bei denen 20 unbekannte Orte sonst
// 20 Sekunden dauern würden. `budget` wird bei Live-Anfragen heruntergezählt.
export async function geokodiereMitBudget(
  text: string,
  budget: { live: number }
): Promise<Koordinaten | null> {
  const schluessel = normalisiereGeoSchluessel(text);
  if (!schluessel) return null;
  const { data: cache } = await supabase
    .from("geo_cache")
    .select("lat, lng")
    .eq("schluessel", schluessel)
    .maybeSingle();
  if (cache) {
    return cache.lat != null && cache.lng != null
      ? { lat: cache.lat, lng: cache.lng }
      : null;
  }
  if (budget.live <= 0) return null;
  budget.live -= 1;
  return (await geokodiere(text)).koordinaten;
}

// Ermittelt die Koordinaten eines Veranstalters aus Straße + Ort und schreibt
// sie in die DB. geokodiert_am wird auch bei Misserfolg gesetzt, damit der
// Nachzieh-Lauf denselben Eintrag nicht endlos wiederholt. Fehler werden
// geschluckt - Geokodierung darf nie das Speichern selbst scheitern lassen.
export async function geokodiereVenue(
  venueId: string,
  strasse: string | null | undefined,
  ort: string | null | undefined
): Promise<Koordinaten | null> {
  const text = adresseFuerGeokodierung(strasse, ort);
  const jetzt = new Date().toISOString();
  if (!text) {
    await supabase
      .from("venues")
      .update({ lat: null, lng: null, geokodiert_am: jetzt })
      .eq("id", venueId);
    return null;
  }

  let ergebnis = await geokodiere(text);
  // Straße unbekannt oder Tippfehler: wenigstens den Ort treffen, damit die
  // Umkreissuche den Veranstalter nicht komplett verliert.
  if (!ergebnis.koordinaten && strasse?.trim()) {
    ergebnis = await geokodiere(ort!.trim());
  }

  await supabase
    .from("venues")
    .update({
      lat: ergebnis.koordinaten?.lat ?? null,
      lng: ergebnis.koordinaten?.lng ?? null,
      geokodiert_am: jetzt,
    })
    .eq("id", venueId);
  return ergebnis.koordinaten;
}

// Hat sich die Adresse geändert bzw. fehlen Koordinaten? Dann lohnt eine neue
// Geokodierung. Aufgerufen vom Autosave, das bei jedem Feld-Blur die ganze
// Adresse mitschickt - ohne diese Prüfung gäbe es bei jedem Blur eine Anfrage.
export function brauchtGeokodierung(
  alt: { strasse: string | null; ort: string | null; geokodiert_am: string | null },
  neu: { strasse: string | null; ort: string | null }
): boolean {
  if ((alt.strasse ?? "") !== (neu.strasse ?? "")) return true;
  if ((alt.ort ?? "") !== (neu.ort ?? "")) return true;
  return alt.geokodiert_am === null && Boolean(neu.ort);
}
