// Extrahiert ein Datum aus Freitext-Terminangaben von Google Events (SerpApi
// läuft mit hl=de/gl=de, liefert Termine daher meist im Format
// "12. September 2026" oder "Sa., 12. Sept., 19:00 Uhr" - teils ohne Jahr,
// teils englisch) und aus Websuche-Ausschnitten ("am 12. und 13. Juni 2027",
// "07.08.2027 - 08.08.2027"). Reine Heuristik zur Vorbefüllung; der Rohtext
// bleibt zusätzlich in den Notizen erhalten, falls der Nutzer nachsehen/
// korrigieren muss.

const MONATE: Record<string, number> = {
  jan: 0, januar: 0, january: 0,
  feb: 1, februar: 1, february: 1,
  mrz: 2, mär: 2, märz: 2, maerz: 2, mar: 2, march: 2,
  apr: 3, april: 3,
  mai: 4, may: 4,
  jun: 5, juni: 5, june: 5,
  jul: 6, juli: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  okt: 9, oktober: 9, oct: 9, october: 9,
  nov: 10, november: 10,
  dez: 11, dezember: 11, dec: 11, december: 11,
};

type Kandidat = { index: number; tag: number; monat: number; jahr: number | null };

// Sammelt alle plausiblen Datumsangaben im Text mit ihrer Position. Es wird
// nicht beim ersten Fehlschlag aufgegeben: "am 12. und 13. Juni" liefert beim
// naiven ersten Treffer den "Monat" "und" - erst der Blick auf alle Vorkommen
// findet den echten Termin.
function sammleKandidaten(text: string): Kandidat[] {
  const kandidaten: Kandidat[] = [];

  // Numerisch: "07.08.2027" (Bereich "07.08.2027 - 08.08.2027" -> erster Tag).
  const numerisch = /(\d{1,2})\.(\d{1,2})\.(\d{4})/g;
  let m: RegExpExecArray | null;
  while ((m = numerisch.exec(text))) {
    const tag = Number(m[1]);
    const monat = Number(m[2]) - 1;
    if (tag >= 1 && tag <= 31 && monat >= 0 && monat <= 11) {
      kandidaten.push({ index: m.index, tag, monat, jahr: Number(m[3]) });
    }
  }

  // Deutsch: "12. September 2026" / "12. Sept., 19:00 Uhr". Bei Bereichen
  // ("Fr., 4. – So., 6. Sept.", "12. & 13. Juni", "12. und 13. Juni",
  // "4. bis 6. Juni") wird bewusst der ERSTE Tag genommen (Beginn der
  // Veranstaltung); Trenner, zweiter Tag und Wochentag dazwischen werden
  // überlesen.
  const deutsch =
    /(\d{1,2})\.\s*(?:(?:[–-]|&|und|bis|\+)\s*[^\d]{0,20}?\d{1,2}\.\s*)?([A-Za-zÀ-ÿ]+)\.?\s*(\d{4})?/g;
  while ((m = deutsch.exec(text))) {
    const monat = MONATE[m[2].toLowerCase()];
    const tag = Number(m[1]);
    if (monat === undefined || tag < 1 || tag > 31) continue;
    kandidaten.push({ index: m.index, tag, monat, jahr: m[3] ? Number(m[3]) : null });
  }

  // Englisch: "September 12, 2026" / "Sep 12".
  const englisch = /([A-Za-zÀ-ÿ]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?/g;
  while ((m = englisch.exec(text))) {
    const monat = MONATE[m[1].toLowerCase()];
    const tag = Number(m[2]);
    if (monat === undefined || tag < 1 || tag > 31) continue;
    kandidaten.push({ index: m.index, tag, monat, jahr: m[3] ? Number(m[3]) : null });
  }

  return kandidaten.sort((a, b) => a.index - b.index);
}

export function extrahiereVeranstaltungsdatum(
  text: string | null | undefined,
  // Google Events zeigt nur kommende Termine - liegt der geratene Tag ohne
  // Jahresangabe schon in der Vergangenheit, ist sicher das nächste Jahr
  // gemeint. Bei Freitext-Fallbacks (z. B. eine Google-Websuche-Beschreibung
  // wie "Vom 8. Juli bis zum 2. September ...") gilt das nicht: Der Text kann
  // eine bereits laufende Saison beschreiben, ein Vorrücken aufs nächste Jahr
  // wäre dann falsch. Daher hier standardmäßig aus, nur die Events-Quelle
  // schaltet es explizit ein.
  { naechstesJahrWennVergangen = false }: { naechstesJahrWennVergangen?: boolean } = {}
): string | null {
  if (!text) return null;

  const erster = sammleKandidaten(text)[0];
  if (!erster) return null;
  const { tag, monat, jahr } = erster;

  const heute = new Date();
  heute.setHours(0, 0, 0, 0);
  let datum = new Date(jahr ?? heute.getFullYear(), monat, tag);

  if (!jahr && naechstesJahrWennVergangen && datum < heute) {
    datum = new Date(heute.getFullYear() + 1, monat, tag);
  }

  // Bewusst nicht toISOString() - das würde über UTC konvertieren und je nach
  // Zeitzone (z. B. Deutschland, UTC+1/+2) einen Tag zurückfallen. Der
  // Kalendertag wird stattdessen direkt aus den lokalen Feldern gebaut.
  const jj = datum.getFullYear();
  const mm = String(datum.getMonth() + 1).padStart(2, "0");
  const tt = String(datum.getDate()).padStart(2, "0");
  return `${jj}-${mm}-${tt}`;
}
