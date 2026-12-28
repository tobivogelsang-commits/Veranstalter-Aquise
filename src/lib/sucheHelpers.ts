// Reine Helfer für die Zeitraum-/Umkreissuche - ohne Server-Abhängigkeit,
// damit sie auch in der Client-Komponente (Anzeige) nutzbar sind.

import { EVENT_TYPEN } from "@/lib/constants";
import type { VenueTyp } from "@/lib/database.types";

export const MONATSNAMEN = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
];

// Höchstens so viele Monate je Suche an SerpApi schicken - jeder Monat ist
// ein eigener API-Aufruf (begrenztes Monatskontingent).
export const MAX_MONATE_JE_SUCHE = 3;

export type Zeitraum = { von: string; bis: string };

// Prüft/normalisiert die Eingabe: nur "von" -> ein Tag; nur "bis" -> ab heute.
export function normalisiereZeitraum(
  von: string | null | undefined,
  bis: string | null | undefined
): Zeitraum | null {
  const v = von?.trim() || null;
  const b = bis?.trim() || null;
  if (!v && !b) return null;
  const start = v ?? heuteIso();
  const ende = b ?? start;
  return ende < start ? { von: ende, bis: start } : { von: start, bis: ende };
}

export function heuteIso(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const tt = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${tt}`;
}

// Alle Monate, die der Zeitraum berührt, als "Juli 2027"-Texte für den
// Suchbegriff. Google Events kennt keine exakten Datumsfilter - der Monat im
// Suchtext ist die zuverlässigste Eingrenzung.
export function monateImZeitraum(zeitraum: Zeitraum): { jahr: number; monat: number }[] {
  const [vj, vm] = zeitraum.von.split("-").map(Number);
  const [bj, bm] = zeitraum.bis.split("-").map(Number);
  const liste: { jahr: number; monat: number }[] = [];
  let jahr = vj;
  let monat = vm;
  while (jahr < bj || (jahr === bj && monat <= bm)) {
    liste.push({ jahr, monat });
    monat += 1;
    if (monat > 12) {
      monat = 1;
      jahr += 1;
    }
    if (liste.length > 36) break;
  }
  return liste;
}

export function monatText(m: { jahr: number; monat: number }): string {
  return `${MONATSNAMEN[m.monat - 1]} ${m.jahr}`;
}

export function imZeitraum(datumIso: string, zeitraum: Zeitraum): boolean {
  return datumIso >= zeitraum.von && datumIso <= zeitraum.bis;
}

// Festivals und Stadtfeste finden jedes Jahr etwa am selben Tag statt. Ein
// vergangener Termin (z. B. 12.07.2026) wird deshalb auf die Jahre des
// Suchzeitraums projiziert: Liegt "12.07." in einem dieser Jahre im Zeitraum,
// kommt der Termin zurück - sonst null. Zukünftige Termine werden nicht
// projiziert, da sie konkret bekannt sind.
export function projiziereWiederkehrendenTermin(
  datumIso: string,
  zeitraum: Zeitraum,
  heute: string = heuteIso()
): string | null {
  if (imZeitraum(datumIso, zeitraum)) return datumIso;
  if (datumIso >= heute) return null;
  const monatTag = datumIso.slice(4); // "-07-12"
  const vonJahr = Number(zeitraum.von.slice(0, 4));
  const bisJahr = Number(zeitraum.bis.slice(0, 4));
  for (let jahr = vonJahr; jahr <= bisJahr; jahr += 1) {
    const kandidat = `${jahr}${monatTag}`;
    if (imZeitraum(kandidat, zeitraum)) return kandidat;
  }
  return null;
}

export function istEventTyp(typ: VenueTyp | string | null | undefined): boolean {
  return Boolean(typ) && EVENT_TYPEN.has(typ as string);
}

// "2027-07-12" -> "12.07.2027"
export function formatIsoDatum(iso: string | null | undefined): string {
  if (!iso) return "";
  const [j, m, t] = iso.split("-");
  if (!j || !m || !t) return iso;
  return `${t}.${m}.${j}`;
}

// Treffer aus Google Events kommen mit einer Adress-Liste wie
// ["Stadthalle, Musterstraße 1", "Köln"] - das letzte Element ist der Ort.
export function ortAusAdresse(adresse: string | null | undefined): string | null {
  if (!adresse) return null;
  const teile = adresse.split(",").map((t) => t.trim()).filter(Boolean);
  if (teile.length === 0) return null;
  const letzter = teile[teile.length - 1];
  // "50667 Köln" -> "Köln"; "Deutschland" als letztes Element überspringen.
  const ohneLand = /^(deutschland|germany|österreich|schweiz)$/i.test(letzter)
    ? teile[teile.length - 2] ?? null
    : letzter;
  if (!ohneLand) return null;
  return ohneLand.replace(/^\d{4,5}\s+/, "").trim() || null;
}
