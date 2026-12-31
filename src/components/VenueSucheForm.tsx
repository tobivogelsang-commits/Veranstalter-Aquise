"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ergaenzeFehlendeKoordinaten, legeVenueAusRechercheAn } from "@/lib/actions";
import {
  sucheInEigenerDatenbank,
  sucheVeranstalter,
  type EigenerTreffer,
  type RechercheTreffer,
  type SucheParameter,
} from "@/lib/sucheActions";
import { VENUE_TYPEN } from "@/lib/constants";
import { formatEntfernung, UMKREIS_OPTIONEN } from "@/lib/geo";
import { formatIsoDatum, istEventTyp } from "@/lib/sucheHelpers";
import { extrahiereStrasse } from "@/lib/adresse";
import { StatusBadge } from "@/components/StatusBadge";
import type { VenueTyp } from "@/lib/database.types";

const inputClass =
  "w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm focus:border-slate-500 focus:outline-none";

type AnlegenStatus = {
  laeuft: boolean;
  venueId: string | null;
  bereitsVorhanden: boolean;
  fehler: string | null;
  sperrhinweis: string | null;
};

// Letzte Suche wird im Browser gespeichert (nicht in der DB - rein lokaler
// UI-Zustand), damit sie beim erneuten Öffnen der Seite automatisch wieder da
// ist. Spart wiederholte SerpApi-Aufrufe (begrenztes Monats-Kontingent).
// Versions-Suffix: ältere Speicherstände (ohne Zeitraum/Umkreis) werden
// ignoriert statt halb geladen.
const STORAGE_KEY = "veranstalter-akquise:letzte-suche:v2";

type Kriterien = {
  typ: VenueTyp | "";
  ort: string;
  zusatz: string;
  von: string;
  bis: string;
  umkreisKm: number | null;
};

type GespeicherteSuche = {
  kriterien: Kriterien;
  treffer: RechercheTreffer[];
  eigene: EigenerTreffer[];
  hinweis: string | null;
  eigeneHinweis: string | null;
  anfragen: { gesamt: number; ausCache: number } | null;
  trefferTyp: Record<number, VenueTyp>;
  status: Record<number, AnlegenStatus>;
};

const LEERE_KRITERIEN: Kriterien = {
  typ: "",
  ort: "",
  zusatz: "",
  von: "",
  bis: "",
  umkreisKm: null,
};

function ladeGespeicherteSuche(): GespeicherteSuche | null {
  if (typeof window === "undefined") return null;
  try {
    const roh = window.localStorage.getItem(STORAGE_KEY);
    return roh ? (JSON.parse(roh) as GespeicherteSuche) : null;
  } catch {
    return null;
  }
}

const QUELLE_LABEL: Record<RechercheTreffer["quelleEngine"], string> = {
  events: "SerpApi Recherche (Google Events)",
  maps: "SerpApi Recherche (Google Maps)",
  web: "SerpApi Recherche (Websuche)",
};

// Schätzt nach dem Suchen eine plausible Kategorie, wenn kein Typ vorher
// festgelegt wurde - der Nutzer kann sie pro Treffer noch anpassen, bevor
// der Veranstalter angelegt wird.
function typVorschlag(treffer: RechercheTreffer, suchbegriffe: string): VenueTyp {
  const text = suchbegriffe.toLowerCase();

  if (treffer.quelleEngine === "maps") {
    const kategorie = (treffer.typen ?? "").toLowerCase();
    if (/nachtclub|diskothek|bar\b|kneipe|lounge/.test(kategorie)) return "Club";
    if (/hochzeit/.test(kategorie)) return "Hochzeit";
    if (/tagung|konferenz|firmen/.test(kategorie)) return "Firmenevent";
    if (/festival/.test(kategorie)) return "Festival";
    if (/stadtfest/.test(kategorie)) return "Stadtfest";
    return "Sonstiges";
  }

  // Events- oder Web-Treffer: meist Festival/Stadtfest-artig, da diese Pfade
  // primär für Veranstaltungssuchen ohne festen Typ greifen.
  if (/stadtfest/.test(text)) return "Stadtfest";
  if (/festival/.test(text)) return "Festival";
  return treffer.quelleEngine === "events" ? "Festival" : "Sonstiges";
}

export function VenueSucheForm({
  bandFilter,
  ohneKoordinaten,
}: {
  bandFilter: string;
  ohneKoordinaten: number;
}) {
  const [kriterien, setKriterien] = useState<Kriterien>(
    () => ladeGespeicherteSuche()?.kriterien ?? LEERE_KRITERIEN
  );

  const [suche, setSuche] = useState<{
    laeuft: boolean;
    fehler: string | null;
    hinweis: string | null;
    treffer: RechercheTreffer[];
    anfragen: { gesamt: number; ausCache: number } | null;
  }>(() => {
    const g = ladeGespeicherteSuche();
    return {
      laeuft: false,
      fehler: null,
      hinweis: g?.hinweis ?? null,
      treffer: g?.treffer ?? [],
      anfragen: g?.anfragen ?? null,
    };
  });

  const [eigene, setEigene] = useState<{
    laeuft: boolean;
    fehler: string | null;
    hinweis: string | null;
    treffer: EigenerTreffer[];
    gesucht: boolean;
  }>(() => {
    const g = ladeGespeicherteSuche();
    return {
      laeuft: false,
      fehler: null,
      hinweis: g?.eigeneHinweis ?? null,
      treffer: g?.eigene ?? [],
      gesucht: Boolean(g),
    };
  });

  const [trefferTyp, setTrefferTyp] = useState<Record<number, VenueTyp>>(
    () => ladeGespeicherteSuche()?.trefferTyp ?? {}
  );
  const [status, setStatus] = useState<Record<number, AnlegenStatus>>(
    () => ladeGespeicherteSuche()?.status ?? {}
  );

  // Nachziehen fehlender Koordinaten (Bestand vor Migration 0047).
  const [nachziehen, setNachziehen] = useState<{
    laeuft: boolean;
    verbleibend: number;
    gefunden: number;
    fehler: string | null;
  }>({ laeuft: false, verbleibend: ohneKoordinaten, gefunden: 0, fehler: null });

  // Speichert die aktuelle Suche (Kriterien + Treffer + Anlegen-Status) bei
  // jeder Änderung im Browser, damit sie beim nächsten Aufruf der Seite
  // automatisch wiederhergestellt wird.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (suche.treffer.length === 0 && eigene.treffer.length === 0) return;

    const gespeichert: GespeicherteSuche = {
      kriterien,
      treffer: suche.treffer,
      eigene: eigene.treffer,
      hinweis: suche.hinweis,
      eigeneHinweis: eigene.hinweis,
      anfragen: suche.anfragen,
      trefferTyp,
      status,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(gespeichert));
  }, [kriterien, suche, eigene, trefferTyp, status]);

  function setze<K extends keyof Kriterien>(key: K, wert: Kriterien[K]) {
    setKriterien((prev) => ({ ...prev, [key]: wert }));
  }

  function parameter(): SucheParameter {
    return {
      typ: kriterien.typ,
      ort: kriterien.ort,
      zusatz: kriterien.zusatz,
      von: kriterien.von || null,
      bis: kriterien.bis || null,
      umkreisKm: kriterien.umkreisKm,
      bandFilter,
    };
  }

  async function handleSuche(e: React.FormEvent) {
    e.preventDefault();
    const params = parameter();
    setSuche({ laeuft: true, fehler: null, hinweis: null, treffer: [], anfragen: null });
    setEigene({ laeuft: true, fehler: null, hinweis: null, treffer: [], gesucht: true });
    setStatus({});
    setTrefferTyp({});

    // Eigene DB ist schnell und kostenlos - deren Ergebnis zuerst zeigen,
    // während Google noch läuft.
    const eigenesVersprechen = sucheInEigenerDatenbank(params).then((ergebnis) => {
      if (ergebnis.ok) {
        setEigene({
          laeuft: false,
          fehler: null,
          hinweis: ergebnis.hinweis ?? null,
          treffer: ergebnis.treffer,
          gesucht: true,
        });
      } else {
        setEigene({ laeuft: false, fehler: ergebnis.fehler, hinweis: null, treffer: [], gesucht: true });
      }
    });

    const ergebnis = await sucheVeranstalter(params);
    await eigenesVersprechen;

    if (!ergebnis.ok) {
      setSuche({ laeuft: false, fehler: ergebnis.fehler, hinweis: null, treffer: [], anfragen: null });
      return;
    }

    if (!kriterien.typ) {
      const vorschlaege: Record<number, VenueTyp> = {};
      ergebnis.treffer.forEach((t, i) => {
        vorschlaege[i] = typVorschlag(t, kriterien.zusatz);
      });
      setTrefferTyp(vorschlaege);
    }

    setSuche({
      laeuft: false,
      fehler: null,
      hinweis: ergebnis.hinweis ?? null,
      treffer: ergebnis.treffer,
      anfragen: ergebnis.anfragen,
    });
  }

  async function handleAnlegen(index: number, treffer: RechercheTreffer) {
    setStatus((prev) => ({
      ...prev,
      [index]: {
        laeuft: true,
        venueId: null,
        bereitsVorhanden: false,
        fehler: null,
        sperrhinweis: null,
      },
    }));

    // Straße/Hausnummer wird aus treffer.adresse extrahiert und geht direkt
    // ins eigene Feld - der volle Adresstext kommt nur in die Notizen, wenn
    // sich daraus keine Straße erkennen ließ (sonst wäre er redundant).
    const strasse = extrahiereStrasse(treffer.adresse);

    const notizen =
      [
        treffer.typen
          ? treffer.quelleEngine === "events"
            ? `Venue laut Google: ${treffer.typen}`
            : `Kategorie (Google Maps): ${treffer.typen}`
          : null,
        treffer.adresse && !strasse ? `Adresse: ${treffer.adresse}` : null,
        treffer.rating
          ? `Bewertung: ${treffer.rating} (${treffer.reviews ?? 0} Rezensionen)`
          : null,
        treffer.beschreibung ? `Ausschnitt: "${treffer.beschreibung}"` : null,
      ]
        .filter(Boolean)
        .join("\n") || null;

    const endgueltigerTyp = kriterien.typ || trefferTyp[index] || "Sonstiges";

    const ergebnis = await legeVenueAusRechercheAn({
      name: treffer.title,
      typ: endgueltigerTyp,
      ort: kriterien.ort,
      website: treffer.website,
      telefon: treffer.telefon,
      notizen,
      quelle: QUELLE_LABEL[treffer.quelleEngine],
      strasse,
      bandFilter,
      // Nur Festival/Stadtfest sind datierte Veranstaltungen - bei festen
      // Locations darf nie automatisch ein Datum vorausgefüllt werden. Das
      // erkannte Datum (datumIso) kommt vom Server: Google Events "start_date"
      // zuerst, dann der Anzeige-Text, bei der Websuche der Beschreibungstext.
      veranstaltungsdatum: istEventTyp(endgueltigerTyp) ? treffer.datumIso : null,
      lat: treffer.lat,
      lng: treffer.lng,
    });

    if (!ergebnis.ok) {
      setStatus((prev) => ({
        ...prev,
        [index]: {
          laeuft: false,
          venueId: null,
          bereitsVorhanden: false,
          fehler: ergebnis.fehler,
          sperrhinweis: null,
        },
      }));
      return;
    }

    setStatus((prev) => ({
      ...prev,
      [index]: {
        laeuft: false,
        venueId: ergebnis.venueId,
        bereitsVorhanden: ergebnis.bereitsVorhanden,
        fehler: null,
        sperrhinweis: ergebnis.sperrhinweis ?? null,
      },
    }));
  }

  // Ruft die Nachzieh-Aktion so lange auf, bis nichts mehr offen ist. Jede
  // Runde verarbeitet nur wenige Einträge (Nominatim: 1 Anfrage/Sekunde).
  async function handleNachziehen() {
    setNachziehen((prev) => ({ ...prev, laeuft: true, fehler: null }));
    let gefunden = 0;
    try {
      for (let runde = 0; runde < 50; runde += 1) {
        const ergebnis = await ergaenzeFehlendeKoordinaten();
        gefunden += ergebnis.gefunden;
        setNachziehen({
          laeuft: ergebnis.verbleibend > 0,
          verbleibend: ergebnis.verbleibend,
          gefunden,
          fehler: null,
        });
        if (ergebnis.verbleibend === 0 || ergebnis.verarbeitet === 0) break;
      }
    } catch {
      setNachziehen((prev) => ({
        ...prev,
        laeuft: false,
        fehler: "Nachziehen abgebrochen - bitte erneut starten.",
      }));
    }
    setNachziehen((prev) => ({ ...prev, laeuft: false }));
  }

  const zeitraumAktiv = Boolean(kriterien.von || kriterien.bis);

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={handleSuche}
        className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4"
      >
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600">Typ</span>
            <select
              value={kriterien.typ}
              onChange={(e) => setze("typ", e.target.value as VenueTyp | "")}
              className={inputClass}
            >
              <option value="">Alle Typen (nach Suche festlegen)</option>
              {VENUE_TYPEN.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600">
              Ort/Region (Mittelpunkt) *
            </span>
            <input
              required
              value={kriterien.ort}
              onChange={(e) => setze("ort", e.target.value)}
              placeholder="z. B. Köln"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600">Umkreis</span>
            <select
              value={kriterien.umkreisKm ?? ""}
              onChange={(e) =>
                setze("umkreisKm", e.target.value ? Number(e.target.value) : null)
              }
              className={inputClass}
            >
              <option value="">Nur dieser Ort</option>
              {UMKREIS_OPTIONEN.map((km) => (
                <option key={km} value={km}>
                  {km} km
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600">
              Zusätzliche Suchbegriffe
            </span>
            <input
              value={kriterien.zusatz}
              onChange={(e) => setze("zusatz", e.target.value)}
              placeholder="z. B. Meine Stadt Live"
              className={inputClass}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600">Zeitraum von</span>
            <input
              type="date"
              value={kriterien.von}
              onChange={(e) => setze("von", e.target.value)}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-600">bis</span>
            <input
              type="date"
              value={kriterien.bis}
              min={kriterien.von || undefined}
              onChange={(e) => setze("bis", e.target.value)}
              className={inputClass}
            />
          </label>
          {zeitraumAktiv && (
            <button
              type="button"
              onClick={() => {
                setze("von", "");
                setze("bis", "");
              }}
              className="pb-2 text-xs text-slate-500 underline"
            >
              Zeitraum löschen
            </button>
          )}
          <div className="ml-auto flex items-end gap-3">
            {zeitraumAktiv && (
              <p className="max-w-sm text-xs text-slate-500">
                Google wird pro Monat einmal abgefragt (max. 3 Monate je Suche).
                Eigene Einträge mit Vorjahrestermin werden aufs Suchjahr
                übertragen.
              </p>
            )}
            <button
              type="submit"
              disabled={suche.laeuft}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {suche.laeuft ? "Suche läuft…" : "Suchen"}
            </button>
          </div>
        </div>
      </form>

      {nachziehen.verbleibend > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          <span>
            {nachziehen.verbleibend} Veranstalter ohne Koordinaten - sie werden bei
            der Umkreissuche nur über den Ortsnamen gefunden.
            {nachziehen.gefunden > 0 && ` Bisher ${nachziehen.gefunden} ergänzt.`}
          </span>
          <button
            type="button"
            onClick={handleNachziehen}
            disabled={nachziehen.laeuft}
            className="rounded-md border border-amber-300 bg-white px-3 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
          >
            {nachziehen.laeuft ? "Läuft… (ca. 1 s je Eintrag)" : "Koordinaten jetzt ergänzen"}
          </button>
        </div>
      )}
      {nachziehen.verbleibend === 0 && nachziehen.gefunden > 0 && (
        <p className="text-sm text-green-700">
          Koordinaten ergänzt ({nachziehen.gefunden} gefunden).
        </p>
      )}
      {nachziehen.fehler && <p className="text-sm text-red-600">{nachziehen.fehler}</p>}

      {/* ---------------- Eigene Datenbank ---------------- */}
      {eigene.gesucht && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Aus eurer Datenbank
            {!eigene.laeuft && ` (${eigene.treffer.length})`}
          </h2>
          {eigene.laeuft && <p className="text-sm text-slate-500">Wird durchsucht…</p>}
          {eigene.fehler && <p className="text-sm text-red-600">{eigene.fehler}</p>}
          {eigene.hinweis && <p className="text-xs text-amber-700">{eigene.hinweis}</p>}
          {!eigene.laeuft && !eigene.fehler && eigene.treffer.length === 0 && (
            <p className="text-sm text-slate-500">
              Keine passenden Einträge in der eigenen Datenbank.
            </p>
          )}
          {eigene.treffer.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Termin</th>
                    <th className="px-3 py-2">Veranstalter</th>
                    <th className="px-3 py-2">Ort</th>
                    <th className="px-3 py-2 text-right">Entfernung</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {eigene.treffer.map((t) => (
                    <tr key={t.venueId} className="align-top">
                      <td className="whitespace-nowrap px-3 py-2">
                        {t.datumIso ? (
                          <span className={t.istProjiziert ? "text-indigo-700" : "font-medium text-slate-900"}>
                            {formatIsoDatum(t.datumIso)}
                            {t.istProjiziert && (
                              <span
                                className="ml-1 text-xs text-slate-500"
                                title={`Vorjahrestermin: ${formatIsoDatum(t.veranstaltungsdatum)} - Datum fürs Suchjahr noch nicht bestätigt`}
                              >
                                (Vorjahr)
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">kein Termin</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Link
                          href={`/venues/${t.venueId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-slate-900 underline-offset-2 hover:underline"
                        >
                          {t.name}
                        </Link>
                        {t.typ && <span className="ml-2 text-xs text-slate-500">{t.typ}</span>}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {[t.strasse, t.ort].filter(Boolean).join(", ")}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right text-slate-600">
                        {formatEntfernung(t.entfernungKm) ??
                          (t.ohneKoordinaten ? (
                            <span className="text-xs text-slate-400" title="Keine Koordinaten hinterlegt">
                              –
                            </span>
                          ) : (
                            ""
                          ))}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {t.bands.length === 0 && (
                            <span className="text-xs text-slate-400">keiner Band zugeordnet</span>
                          )}
                          {t.bands.map((b) => (
                            <span key={b.bandId} className="inline-flex items-center gap-1 text-xs text-slate-600">
                              {b.bandName}: <StatusBadge status={b.status} />
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ---------------- Google / SerpApi ---------------- */}
      {(suche.laeuft || suche.fehler || suche.treffer.length > 0) && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            Neue Treffer bei Google
            {!suche.laeuft && suche.treffer.length > 0 && ` (${suche.treffer.length})`}
          </h2>
          {suche.laeuft && <p className="text-sm text-slate-500">Google wird abgefragt…</p>}
          {suche.fehler && <p className="text-sm text-red-600">{suche.fehler}</p>}
          {suche.hinweis && <p className="text-sm text-amber-700">{suche.hinweis}</p>}
          {suche.anfragen && (
            <p className="text-xs text-slate-400">
              {suche.anfragen.gesamt} SerpApi-Anfrage{suche.anfragen.gesamt === 1 ? "" : "n"}
              {suche.anfragen.ausCache > 0 && `, davon ${suche.anfragen.ausCache} aus dem Cache`}
              .
            </p>
          )}
        </section>
      )}

      <div className="flex flex-col gap-3">
        {suche.treffer.map((treffer, index) => {
          const s = status[index];
          const entfernung = formatEntfernung(treffer.entfernungKm);
          return (
            <div
              key={index}
              className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:flex-row sm:items-start sm:justify-between"
            >
              <div>
                <p className="font-medium text-slate-900">
                  {treffer.title}
                  {treffer.vorhandenVenueId && (
                    <Link
                      href={`/venues/${treffer.vorhandenVenueId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-2 rounded-full border border-green-300 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700"
                    >
                      bereits in der Datenbank ↗
                    </Link>
                  )}
                </p>
                {(treffer.datumIso || treffer.datum) && (
                  <p className="text-sm font-medium text-indigo-700">
                    📅 {treffer.datumIso ? formatIsoDatum(treffer.datumIso) : treffer.datum}
                    {treffer.datumIso && treffer.datum && (
                      <span className="ml-1 font-normal text-slate-500">({treffer.datum})</span>
                    )}
                  </p>
                )}
                {treffer.typen && (
                  <p className="text-xs text-slate-500">
                    {treffer.quelleEngine === "events"
                      ? `Venue: ${treffer.typen}`
                      : treffer.typen}
                  </p>
                )}
                {(treffer.adresse || entfernung) && (
                  <p className="text-sm text-slate-600">
                    {treffer.adresse}
                    {entfernung && (
                      <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                        {entfernung}
                      </span>
                    )}
                  </p>
                )}
                {treffer.beschreibung && (
                  <p className="mt-1 max-w-md text-xs text-slate-500 italic">
                    „{treffer.beschreibung}“
                  </p>
                )}
                <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-500">
                  {treffer.rating != null && (
                    <span>
                      ★ {treffer.rating} ({treffer.reviews ?? 0})
                    </span>
                  )}
                  {treffer.telefon && <span>{treffer.telefon}</span>}
                  {treffer.website && (
                    <a
                      href={treffer.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      Website
                    </a>
                  )}
                  {!treffer.website && treffer.infoLink && (
                    <a
                      href={treffer.infoLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      Tickets/Infos
                    </a>
                  )}
                  <a
                    href={`https://www.google.com/search?q=${encodeURIComponent(
                      [treffer.title, treffer.adresse].filter(Boolean).join(" ")
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    Bei Google suchen ↗
                  </a>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                {!kriterien.typ && !s?.venueId && (
                  <label className="flex items-center gap-1 text-xs text-slate-600">
                    Typ:
                    <select
                      value={trefferTyp[index] ?? "Sonstiges"}
                      onChange={(e) =>
                        setTrefferTyp((prev) => ({
                          ...prev,
                          [index]: e.target.value as VenueTyp,
                        }))
                      }
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                    >
                      {VENUE_TYPEN.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {s?.venueId ? (
                  <Link
                    href={`/venues/${s.venueId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-medium text-green-700 underline"
                  >
                    {s.bereitsVorhanden
                      ? "Bereits vorhanden – öffnen ↗"
                      : "✓ Angelegt – öffnen ↗"}
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={s?.laeuft}
                    onClick={() => handleAnlegen(index, treffer)}
                    className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    {s?.laeuft ? "Wird angelegt…" : "Als Veranstalter anlegen"}
                  </button>
                )}
                {s?.sperrhinweis && (
                  <p className="mt-1 max-w-xs text-right text-xs text-amber-700">{s.sperrhinweis}</p>
                )}
                {s?.fehler && <p className="mt-1 text-xs text-red-600">{s.fehler}</p>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
