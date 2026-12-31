"use server";

// Veranstalter-Suche: eigene Datenbank + SerpApi, mit Zeitraum und Umkreis.
//
// Zwei Quellen, bewusst getrennt:
// 1. Eigene Datenbank - kostet kein Kontingent, kennt den Pipeline-Status und
//    projiziert wiederkehrende Termine (Stadtfest 2026 -> Kandidat für 2027).
// 2. SerpApi (Google Events/Maps/Websuche) - neue Veranstalter. Zeitraum wird
//    als "Monat Jahr" in den Suchtext gelegt (Google Events kennt keine
//    exakten Datumsfilter), Umkreis über den Mittelpunkt (Maps: ll=@lat,lng)
//    und die Entfernung der Treffer. Antworten liegen 7 Tage im Cache.

import { supabaseAdmin as supabase } from "@/lib/supabaseAdmin";
import { requireFreigabe } from "@/lib/authServer";
import { extrahiereVeranstaltungsdatum } from "@/lib/datum";
import { entfernungKm, zoomFuerRadius, type Koordinaten } from "@/lib/geo";
import { geokodiere, geokodiereMitBudget } from "@/lib/geokodierung";
import { getVenuesWithRelations } from "@/lib/queries";
import {
  MAX_MONATE_JE_SUCHE,
  istEventTyp,
  imZeitraum,
  monatText,
  monateImZeitraum,
  normalisiereZeitraum,
  ortAusAdresse,
  projiziereWiederkehrendenTermin,
  type Zeitraum,
} from "@/lib/sucheHelpers";
import type { Json, Status, VenueTyp } from "@/lib/database.types";

const CACHE_TAGE = 7;
// Nominatim-Live-Anfragen je Suche für Treffer-Orte (je ~1 s). Der Rest
// bekommt "Entfernung unbekannt" - beim nächsten Mal ist mehr im Cache.
const GEO_BUDGET_JE_SUCHE = 6;

export type SucheParameter = {
  typ: VenueTyp | "";
  ort: string;
  zusatz: string;
  von: string | null;
  bis: string | null;
  umkreisKm: number | null;
  bandFilter: string;
};

export type RechercheTreffer = {
  title: string;
  typen: string | null;
  adresse: string | null;
  telefon: string | null;
  website: string | null;
  // Ticket-/Info-Seite, falls Google Events keinen Link liefert. Nur zum
  // Anklicken, wird bewusst nicht als Website gespeichert.
  infoLink?: string | null;
  rating: number | null;
  reviews: number | null;
  datum: string | null;
  // Separat von "datum" (Anzeige-Text wie "Heute, 12:00–23:59 Uhr" oder "Sa,
  // 12:00–22:00 Uhr" - bei nahen Terminen oft ohne Tag/Monat, damit für die
  // automatische Datums-Erkennung unbrauchbar). Google Events liefert
  // zusätzlich date.start_date (z. B. "Jul 25"), das zuverlässig ein
  // erkennbares Datum enthält.
  datumStart: string | null;
  beschreibung: string | null;
  quelleEngine: "events" | "maps" | "web";
  // Google Maps liefert Koordinaten direkt; Events-Treffer werden über den
  // Ort der Adresse geokodiert (Budget-begrenzt), Websuche hat keine.
  lat: number | null;
  lng: number | null;
  // Erst nach der Suche gefüllt (abhängig von Mittelpunkt/Zeitraum/DB):
  entfernungKm: number | null;
  datumIso: string | null;
  vorhandenVenueId: string | null;
};

export type VeranstalterSucheResult =
  | {
      ok: true;
      treffer: RechercheTreffer[];
      hinweis?: string;
      anfragen: { gesamt: number; ausCache: number };
      mittelpunkt: (Koordinaten & { anzeige: string | null }) | null;
    }
  | { ok: false; fehler: string; leer?: boolean };

type EngineErgebnis =
  | { ok: true; treffer: RechercheTreffer[] }
  | { ok: false; fehler: string; leer?: boolean };

// Rohtreffer ohne die nachgelagerten Felder - so landen sie im Cache.
type RohTreffer = Omit<RechercheTreffer, "entfernungKm" | "datumIso" | "vorhandenVenueId">;

function vervollstaendige(roh: RohTreffer[]): RechercheTreffer[] {
  return roh.map((t) => ({
    ...t,
    entfernungKm: null,
    datumIso: null,
    vorhandenVenueId: null,
  }));
}

// ---------------------------------------------------------------------------
// SerpApi-Engines
// ---------------------------------------------------------------------------

// Einzelne SerpApi-Aufrufe (v. a. Google Events für ferne Monate) dauern
// gelegentlich 20–40 s. Damit eine Suche mit mehreren Aufrufen sicher unter
// maxDuration (60 s) bleibt, bricht jeder Aufruf nach dieser Zeit ab und
// zählt als "nicht erreichbar" - die anderen Quellen liefern trotzdem.
const SERPAPI_TIMEOUT_MS = 25_000;

async function serpApiAbruf(
  url: URL,
  engine: string
): Promise<{ ok: true; json: unknown } | { ok: false; fehler: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SERPAPI_TIMEOUT_MS);
  const start = Date.now();
  try {
    const response = await fetch(url.toString(), { signal: controller.signal });
    if (!response.ok) return { ok: false, fehler: `SerpApi-Fehler (${response.status}).` };
    const json = await response.json();
    return { ok: true, json };
  } catch (e) {
    const abgebrochen = e instanceof Error && e.name === "AbortError";
    return {
      ok: false,
      fehler: abgebrochen
        ? `SerpApi (${engine}) hat nicht innerhalb von ${SERPAPI_TIMEOUT_MS / 1000} s geantwortet.`
        : "SerpApi war nicht erreichbar.",
    };
  } finally {
    clearTimeout(timer);
    console.info(`[suche] serpapi ${engine} "${url.searchParams.get("q")}" ${Date.now() - start} ms`);
  }
}

function ersatzLink(angaben?: { link?: string; link_type?: string }[]): string | null {
  const gueltig = (angaben ?? []).filter((a) => /^https?:\/\//i.test(a.link ?? ""));
  const info = gueltig.find((a) => a.link_type === "more info");
  return (info ?? gueltig[0])?.link ?? null;
}

async function sucheGoogleEvents(query: string, apiKey: string): Promise<EngineErgebnis> {
  const url = new URL("https://serpapi.com/search.json");
  url.searchParams.set("engine", "google_events");
  url.searchParams.set("q", query);
  url.searchParams.set("hl", "de");
  url.searchParams.set("gl", "de");
  url.searchParams.set("api_key", apiKey);

  const antwort = await serpApiAbruf(url, "events");
  if (!antwort.ok) return antwort;
  const json = antwort.json as { events_results?: unknown[] };
  const ergebnisse = Array.isArray(json.events_results) ? json.events_results : [];
  if (ergebnisse.length === 0) {
    return { ok: false, fehler: "Keine Google-Events-Treffer.", leer: true };
  }

  type EventsRoh = {
    title?: string;
    address?: string[];
    link?: string;
    ticket_info?: { link?: string; link_type?: string }[];
    date?: { when?: string; start_date?: string };
    venue?: { name?: string; rating?: number };
    description?: string;
  };
  const roh: RohTreffer[] = (ergebnisse as EventsRoh[]).slice(0, 20).map(
    (r) => ({
      title: r.title ?? "Unbenannt",
      typen: r.venue?.name ?? null,
      adresse: Array.isArray(r.address) ? r.address.join(", ") : null,
      telefon: null,
      website: r.link ?? null,
      infoLink: r.link ? null : ersatzLink(r.ticket_info),
      rating: typeof r.venue?.rating === "number" ? r.venue.rating : null,
      reviews: null,
      datum: r.date?.when ?? null,
      datumStart: r.date?.start_date ?? null,
      beschreibung: r.description ?? null,
      quelleEngine: "events" as const,
      lat: null,
      lng: null,
    })
  );
  return { ok: true, treffer: vervollstaendige(roh) };
}

async function sucheGoogleMaps(
  query: string,
  apiKey: string,
  mittelpunkt: Koordinaten | null,
  radiusKm: number | null
): Promise<EngineErgebnis> {
  const url = new URL("https://serpapi.com/search.json");
  url.searchParams.set("engine", "google_maps");
  url.searchParams.set("q", query);
  url.searchParams.set("type", "search");
  url.searchParams.set("hl", "de");
  url.searchParams.set("gl", "de");
  // Maps kennt keinen Radius, aber einen Kartenausschnitt: Mittelpunkt + Zoom.
  if (mittelpunkt) {
    const zoom = zoomFuerRadius(radiusKm ?? 25);
    url.searchParams.set("ll", `@${mittelpunkt.lat},${mittelpunkt.lng},${zoom}z`);
  }
  url.searchParams.set("api_key", apiKey);

  const antwort = await serpApiAbruf(url, "maps");
  if (!antwort.ok) return antwort;
  const json = antwort.json as { local_results?: unknown[] };
  const ergebnisse = Array.isArray(json.local_results) ? json.local_results : [];
  if (ergebnisse.length === 0) {
    return { ok: false, fehler: "Keine Ergebnisse gefunden.", leer: true };
  }

  type MapsRoh = {
    title?: string;
    types?: string[];
    type?: string;
    address?: string;
    phone?: string;
    website?: string;
    rating?: number;
    reviews?: number;
    description?: string;
    gps_coordinates?: { latitude?: number; longitude?: number };
  };
  const roh: RohTreffer[] = (ergebnisse as MapsRoh[]).slice(0, 20).map(
    (r) => ({
      title: r.title ?? "Unbenannt",
      typen: Array.isArray(r.types) ? r.types.join(", ") : r.type ?? null,
      adresse: r.address ?? null,
      telefon: r.phone ?? null,
      website: r.website ?? null,
      rating: typeof r.rating === "number" ? r.rating : null,
      reviews: typeof r.reviews === "number" ? r.reviews : null,
      datum: null,
      datumStart: null,
      beschreibung: r.description ?? null,
      quelleEngine: "maps" as const,
      lat:
        typeof r.gps_coordinates?.latitude === "number"
          ? r.gps_coordinates.latitude
          : null,
      lng:
        typeof r.gps_coordinates?.longitude === "number"
          ? r.gps_coordinates.longitude
          : null,
    })
  );
  return { ok: true, treffer: vervollstaendige(roh) };
}

// Fallback für Festival/Stadtfest, wenn Google Events nichts findet: viele
// kleinere/wiederkehrende Stadtfeste sind dort nicht gelistet, tauchen aber in
// der normalen Websuche auf - Termine dann nur als Text im Ausschnitt.
async function sucheGoogleWeb(query: string, apiKey: string): Promise<EngineErgebnis> {
  const url = new URL("https://serpapi.com/search.json");
  url.searchParams.set("engine", "google");
  url.searchParams.set("q", query);
  url.searchParams.set("hl", "de");
  url.searchParams.set("gl", "de");
  url.searchParams.set("num", "10");
  url.searchParams.set("api_key", apiKey);

  const antwort = await serpApiAbruf(url, "web");
  if (!antwort.ok) return antwort;
  const json = antwort.json as { organic_results?: unknown[] };
  const ergebnisse = Array.isArray(json.organic_results) ? json.organic_results : [];
  if (ergebnisse.length === 0) {
    return { ok: false, fehler: "Keine Ergebnisse gefunden.", leer: true };
  }

  type WebRoh = { title?: string; link?: string; snippet?: string };
  const roh: RohTreffer[] = (ergebnisse as WebRoh[]).slice(0, 10).map(
    (r) => ({
      title: r.title ?? "Unbenannt",
      typen: null,
      adresse: null,
      telefon: null,
      website: r.link ?? null,
      rating: null,
      reviews: null,
      datum: null,
      datumStart: null,
      beschreibung: r.snippet ?? null,
      quelleEngine: "web" as const,
      lat: null,
      lng: null,
    })
  );
  return { ok: true, treffer: vervollstaendige(roh) };
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

type Zaehler = { gesamt: number; ausCache: number };

// Gleiche Anfrage innerhalb von CACHE_TAGE -> Antwort aus der DB. Nur
// erfolgreiche Antworten werden gemerkt; ein Fehler soll beim nächsten Mal
// erneut versucht werden. "Leer" wird gemerkt (ist ja eine gültige Antwort).
async function mitCache(
  schluessel: string,
  zaehler: Zaehler,
  fn: () => Promise<EngineErgebnis>
): Promise<EngineErgebnis> {
  zaehler.gesamt += 1;
  const grenze = new Date(Date.now() - CACHE_TAGE * 86400_000).toISOString();
  const { data } = await supabase
    .from("recherche_cache")
    .select("antwort")
    .eq("schluessel", schluessel)
    .gte("erstellt_am", grenze)
    .maybeSingle();
  if (data) {
    zaehler.ausCache += 1;
    const roh = data.antwort as unknown as RohTreffer[];
    if (roh.length === 0) return { ok: false, fehler: "Keine Ergebnisse (Cache).", leer: true };
    return { ok: true, treffer: vervollstaendige(roh) };
  }

  const ergebnis = await fn();
  if (ergebnis.ok || ergebnis.leer) {
    const roh: RohTreffer[] = ergebnis.ok
      ? ergebnis.treffer.map((t) => {
          const kopie: Partial<RechercheTreffer> = { ...t };
          delete kopie.entfernungKm;
          delete kopie.datumIso;
          delete kopie.vorhandenVenueId;
          return kopie as RohTreffer;
        })
      : [];
    await supabase.from("recherche_cache").upsert({
      schluessel,
      antwort: roh as unknown as Json,
      erstellt_am: new Date().toISOString(),
    });
  }
  return ergebnis;
}

function cacheSchluessel(engine: string, query: string, extra = ""): string {
  return `${engine}|${query.toLowerCase().replace(/\s+/g, " ").trim()}|${extra}`;
}

// ---------------------------------------------------------------------------
// Nachbearbeitung
// ---------------------------------------------------------------------------

function datumFuerTreffer(t: RechercheTreffer): string | null {
  if (t.quelleEngine === "events") {
    return (
      extrahiereVeranstaltungsdatum(t.datumStart, { naechstesJahrWennVergangen: true }) ??
      extrahiereVeranstaltungsdatum(t.datum, { naechstesJahrWennVergangen: true })
    );
  }
  if (t.quelleEngine === "web") {
    // Ausschnitt zuerst (dort steht meist der Termin), sonst der Titel
    // ("Kölschtour am 26.06.2027 in Köln").
    return (
      extrahiereVeranstaltungsdatum(t.beschreibung) ??
      extrahiereVeranstaltungsdatum(t.title)
    );
  }
  return null;
}

function dedupliziere(treffer: RechercheTreffer[]): RechercheTreffer[] {
  const gesehen = new Set<string>();
  return treffer.filter((t) => {
    const key = `${t.title.toLowerCase().trim()}|${(t.adresse ?? "").toLowerCase().trim()}`;
    if (gesehen.has(key)) return false;
    gesehen.add(key);
    return true;
  });
}

function sortiere<T extends { datumIso: string | null; entfernungKm: number | null; title: string }>(
  liste: T[]
): T[] {
  return [...liste].sort((a, b) => {
    if (a.datumIso !== b.datumIso) {
      if (a.datumIso === null) return 1;
      if (b.datumIso === null) return -1;
      return a.datumIso < b.datumIso ? -1 : 1;
    }
    if (a.entfernungKm !== b.entfernungKm) {
      if (a.entfernungKm === null) return 1;
      if (b.entfernungKm === null) return -1;
      return a.entfernungKm - b.entfernungKm;
    }
    return a.title.localeCompare(b.title, "de");
  });
}

// ---------------------------------------------------------------------------
// Öffentliche Suche: SerpApi
// ---------------------------------------------------------------------------

export async function sucheVeranstalter(
  params: SucheParameter
): Promise<VeranstalterSucheResult> {
  await requireFreigabe("akquise");
  const apiKey = process.env.SERPAPI_KEY;
  if (!apiKey) {
    return { ok: false, fehler: "SERPAPI_KEY ist nicht konfiguriert (.env.local)." };
  }
  const ort = params.ort.trim();
  if (!ort) return { ok: false, fehler: "Ort/Region ist ein Pflichtfeld." };

  const typ = params.typ;
  const zeitraum = normalisiereZeitraum(params.von, params.bis);
  const radius = params.umkreisKm && params.umkreisKm > 0 ? params.umkreisKm : null;
  const hinweise: string[] = [];
  const zaehler: Zaehler = { gesamt: 0, ausCache: 0 };

  // Mittelpunkt: nötig für Umkreis (Filter) und hilfreich für Maps (ll).
  let mittelpunkt: (Koordinaten & { anzeige: string | null }) | null = null;
  const geo = await geokodiere(ort);
  if (geo.koordinaten) {
    mittelpunkt = { ...geo.koordinaten, anzeige: geo.anzeige };
  } else if (radius) {
    hinweise.push(`„${ort}" konnte nicht geokodiert werden - Umkreis wird ignoriert.`);
  }
  const umkreis = mittelpunkt && radius ? radius : null;

  // Suchtexte: ohne Zeitraum einer, mit Zeitraum einer je Monat (gedeckelt).
  const basis = [typ, params.zusatz, ort].filter((teil) => teil?.trim()).join(" ");
  let monatsTexte: string[] = [];
  if (zeitraum) {
    const monate = monateImZeitraum(zeitraum);
    if (monate.length > MAX_MONATE_JE_SUCHE) {
      hinweise.push(
        `Zeitraum umfasst ${monate.length} Monate - bei Google werden nur die ersten ${MAX_MONATE_JE_SUCHE} abgefragt (Kontingent).`
      );
    }
    monatsTexte = monate.slice(0, MAX_MONATE_JE_SUCHE).map(monatText);
  }
  const eventQueries = monatsTexte.length > 0 ? monatsTexte.map((m) => `${basis} ${m}`) : [basis];
  const llExtra = mittelpunkt
    ? `${mittelpunkt.lat.toFixed(3)},${mittelpunkt.lng.toFixed(3)},${zoomFuerRadius(radius ?? 25)}`
    : "";

  const events = () =>
    Promise.all(
      eventQueries.map((q) =>
        mitCache(cacheSchluessel("events", q), zaehler, () => sucheGoogleEvents(q, apiKey))
      )
    );
  const maps = () =>
    mitCache(cacheSchluessel("maps", basis, llExtra), zaehler, () =>
      sucheGoogleMaps(basis, apiKey, mittelpunkt, radius)
    );
  const web = (q: string) =>
    mitCache(cacheSchluessel("web", q), zaehler, () => sucheGoogleWeb(q, apiKey));

  let treffer: RechercheTreffer[] = [];
  let fehler: string | null = null;

  if (!typ) {
    // Kein Typ: alle Quellen kombinieren (siehe Kommentar in der alten
    // Fassung - keine Quelle ist allein zuverlässig).
    const [ev, mp, wb] = await Promise.all([events(), maps(), web(eventQueries[0])]);
    treffer = [
      ...ev.flatMap((e) => (e.ok ? e.treffer : [])),
      ...(mp.ok ? mp.treffer : []),
      ...(wb.ok ? wb.treffer : []),
    ];
    const quellen = [
      ev.some((e) => e.ok) ? "Google Events" : null,
      mp.ok ? "Google Maps" : null,
      wb.ok ? "Websuche" : null,
    ].filter((q): q is string => q !== null);
    if (treffer.length === 0) {
      fehler = "Keine Ergebnisse gefunden (Google Events, Maps und Websuche).";
    } else {
      hinweise.push(
        `Kein Typ festgelegt - Treffer kombiniert aus: ${quellen.join(", ")}. Bitte pro Treffer die Kategorie prüfen.`
      );
    }
  } else if (!istEventTyp(typ)) {
    const mp = await maps();
    if (mp.ok) treffer = mp.treffer;
    else fehler = mp.fehler;
  } else {
    const ev = await events();
    treffer = ev.flatMap((e) => (e.ok ? e.treffer : []));
    const harterFehler = ev.find((e) => !e.ok && !e.leer);
    if (treffer.length === 0 && harterFehler && !harterFehler.ok) {
      fehler = harterFehler.fehler;
    } else if (treffer.length === 0) {
      const wb = await web(eventQueries[0]);
      if (wb.ok) {
        treffer = wb.treffer;
        hinweise.push(
          "Keine strukturierten Google-Events-Treffer - stattdessen normale Websuche. Termine ggf. nur im Textausschnitt erkennbar, bitte prüfen."
        );
      } else {
        fehler = wb.fehler;
      }
    }
  }

  if (fehler && treffer.length === 0) return { ok: false, fehler };

  treffer = dedupliziere(treffer);

  // Datum erkennen und auf den Zeitraum filtern (unbekanntes Datum bleibt).
  for (const t of treffer) t.datumIso = datumFuerTreffer(t);
  if (zeitraum) {
    const vorher = treffer.length;
    treffer = treffer.filter((t) => t.datumIso === null || imZeitraum(t.datumIso, zeitraum));
    const ohneDatum = treffer.filter((t) => t.datumIso === null && t.quelleEngine !== "maps").length;
    if (vorher - treffer.length > 0) {
      hinweise.push(`${vorher - treffer.length} Treffer außerhalb des Zeitraums ausgeblendet.`);
    }
    if (ohneDatum > 0) {
      hinweise.push(`${ohneDatum} Treffer ohne erkennbares Datum - bitte selbst prüfen.`);
    }
  }

  // Entfernung: Maps hat Koordinaten; Events-Orte werden nachgeschlagen
  // (Budget-begrenzt, Rest beim nächsten Mal aus dem Cache).
  if (mittelpunkt) {
    const budget = { live: GEO_BUDGET_JE_SUCHE };
    for (const t of treffer) {
      if (t.lat == null || t.lng == null) {
        const ortText = t.quelleEngine === "events" ? ortAusAdresse(t.adresse) : null;
        if (ortText) {
          const k = await geokodiereMitBudget(ortText, budget);
          if (k) {
            t.lat = k.lat;
            t.lng = k.lng;
          }
        }
      }
      if (t.lat != null && t.lng != null) {
        t.entfernungKm = entfernungKm(mittelpunkt, { lat: t.lat, lng: t.lng });
      }
    }
    if (umkreis) {
      const vorher = treffer.length;
      treffer = treffer.filter((t) => t.entfernungKm === null || t.entfernungKm <= umkreis);
      if (vorher - treffer.length > 0) {
        hinweise.push(`${vorher - treffer.length} Treffer außerhalb von ${umkreis} km ausgeblendet.`);
      }
    }
  }

  // Schon in der eigenen Datenbank? (Namensvergleich wie beim Anlegen.)
  const { data: venues } = await supabase.from("venues").select("id, name");
  const nachName = new Map((venues ?? []).map((v) => [v.name.toLowerCase().trim(), v.id]));
  for (const t of treffer) {
    t.vorhandenVenueId = nachName.get(t.title.toLowerCase().trim()) ?? null;
  }

  treffer = sortiere(treffer);

  if (treffer.length === 0) {
    return {
      ok: false,
      fehler: [
        "Keine passenden Treffer" + (zeitraum || umkreis ? " im gewählten Zeitraum/Umkreis." : "."),
        ...hinweise,
      ].join(" "),
    };
  }

  return {
    ok: true,
    treffer,
    hinweis: hinweise.length > 0 ? hinweise.join(" ") : undefined,
    anfragen: zaehler,
    mittelpunkt,
  };
}

// ---------------------------------------------------------------------------
// Öffentliche Suche: eigene Datenbank
// ---------------------------------------------------------------------------

export type EigenerTreffer = {
  venueId: string;
  name: string;
  typ: VenueTyp | null;
  ort: string | null;
  strasse: string | null;
  veranstaltungsdatum: string | null;
  // Termin, der im Suchzeitraum liegt - entweder das echte Datum oder die
  // Projektion eines vergangenen (wiederkehrenden) Termins aufs Suchjahr.
  datumIso: string | null;
  istProjiziert: boolean;
  entfernungKm: number | null;
  ohneKoordinaten: boolean;
  title: string; // = name, für die gemeinsame Sortierung
  bands: { bandId: string; bandName: string; status: Status }[];
};

export type EigeneSucheResult =
  | { ok: true; treffer: EigenerTreffer[]; hinweis?: string }
  | { ok: false; fehler: string };

function passtOrtText(venueOrt: string | null, region: string | null, suchOrt: string): boolean {
  const s = suchOrt.toLowerCase();
  return (
    (venueOrt?.toLowerCase().includes(s) ?? false) ||
    (region?.toLowerCase().includes(s) ?? false)
  );
}

export async function sucheInEigenerDatenbank(
  params: SucheParameter
): Promise<EigeneSucheResult> {
  await requireFreigabe("akquise");
  const ort = params.ort.trim();
  if (!ort) return { ok: false, fehler: "Ort/Region ist ein Pflichtfeld." };

  const zeitraum: Zeitraum | null = normalisiereZeitraum(params.von, params.bis);
  const radius = params.umkreisKm && params.umkreisKm > 0 ? params.umkreisKm : null;
  const hinweise: string[] = [];

  let mittelpunkt: Koordinaten | null = null;
  if (radius) {
    const geo = await geokodiere(ort);
    mittelpunkt = geo.koordinaten;
    if (!mittelpunkt) {
      hinweise.push(`„${ort}" konnte nicht geokodiert werden - es zählt nur der Ortsname.`);
    }
  }

  const venues = await getVenuesWithRelations();
  const treffer: EigenerTreffer[] = [];
  let ohneKoordinatenImOrt = 0;

  for (const v of venues) {
    // Bewusst WEDER Typ- noch Band-Filter: Der Typ steuert nur, welche Google-
    // Quelle läuft; im eigenen Bestand ist auch ein Festival relevant, wenn
    // man "Stadtfest" gewählt hat. Und ein Veranstalter, der nur der anderen
    // Band zugeordnet ist, ist für diese Band ein guter Kandidat - Typ und
    // Status je Band werden mit angezeigt.

    // Ort/Umkreis
    let entfernung: number | null = null;
    let ohneKoordinaten = false;
    if (mittelpunkt && radius) {
      if (v.lat != null && v.lng != null) {
        entfernung = entfernungKm(mittelpunkt, { lat: v.lat, lng: v.lng });
        if (entfernung > radius) continue;
      } else {
        if (!passtOrtText(v.ort, v.region, ort)) continue;
        ohneKoordinaten = true;
        ohneKoordinatenImOrt += 1;
      }
    } else if (!passtOrtText(v.ort, v.region, ort)) {
      continue;
    }

    // Zeitraum
    let datumIso: string | null = null;
    let istProjiziert = false;
    if (zeitraum) {
      if (v.veranstaltungsdatum) {
        const projiziert = projiziereWiederkehrendenTermin(v.veranstaltungsdatum, zeitraum);
        if (!projiziert) continue;
        datumIso = projiziert;
        istProjiziert = projiziert !== v.veranstaltungsdatum;
      }
      // Ohne Datum: Locations (Club etc.) sind jederzeit buchbar, und auch
      // ein Stadtfest ohne bekannten Termin ist ein Kandidat zum Nachfragen.
    } else {
      datumIso = v.veranstaltungsdatum;
    }

    treffer.push({
      venueId: v.id,
      name: v.name,
      title: v.name,
      typ: v.typ,
      ort: v.ort,
      strasse: v.strasse,
      veranstaltungsdatum: v.veranstaltungsdatum,
      datumIso,
      istProjiziert,
      entfernungKm: entfernung,
      ohneKoordinaten,
      bands: v.venue_band_status.map((r) => ({
        bandId: r.band_id,
        bandName: r.band.name,
        status: r.status,
      })),
    });
  }

  if (ohneKoordinatenImOrt > 0) {
    hinweise.push(
      `${ohneKoordinatenImOrt} Treffer ohne Koordinaten (nur über den Ortsnamen gefunden).`
    );
  }

  return {
    ok: true,
    treffer: sortiere(treffer).slice(0, 150),
    hinweis: hinweise.length > 0 ? hinweise.join(" ") : undefined,
  };
}
