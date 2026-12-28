import { VenueSucheForm } from "@/components/VenueSucheForm";
import { ALLE_BANDS_PARAM } from "@/lib/constants";
import { requireFreigabeSeite } from "@/lib/authServer";
import { getAnzahlOhneKoordinaten } from "@/lib/queries";

// Die Suche stellt je nach Zeitraum mehrere SerpApi-Anfragen und schlägt
// Treffer-Orte bei Nominatim nach (1 Anfrage/s) - mehr als die Vercel-
// Vorgabe von 10 s. Gilt für alle Server Actions dieser Seite.
export const maxDuration = 60;

export default async function VenueSuchePage({
  searchParams,
}: {
  searchParams: Promise<{ band?: string }>;
}) {
  await requireFreigabeSeite("akquise");
  const { band } = await searchParams;
  const bandFilter = band ?? ALLE_BANDS_PARAM;
  const ohneKoordinaten = await getAnzahlOhneKoordinaten();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          Veranstalter finden
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Durchsucht erst die eigene Datenbank, dann Google (SerpApi) nach
          Locations oder Veranstaltungen. Optional mit Zeitraum und Umkreis -
          Typ optional, ohne Auswahl wird pro Treffer eine Kategorie
          vorgeschlagen.
        </p>
      </div>
      <VenueSucheForm bandFilter={bandFilter} ohneKoordinaten={ohneKoordinaten} />
    </div>
  );
}
