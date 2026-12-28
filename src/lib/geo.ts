// Reine Geo-Helfer ohne Server-Abhängigkeit - werden auch in Client-
// Komponenten gebraucht (Entfernungsanzeige in der Trefferliste).

export type Koordinaten = { lat: number; lng: number };

// Luftlinie in Kilometern (Haversine). Für die Umkreissuche reicht das - die
// Fahrstrecke liegt in Deutschland typischerweise 20–30 % darüber.
export function entfernungKm(a: Koordinaten, b: Koordinaten): number {
  const R = 6371;
  const rad = (grad: number) => (grad * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// "12 km" / "0,8 km" - ohne Nachkommastelle ab 10 km, darunter eine.
export function formatEntfernung(km: number | null | undefined): string | null {
  if (km == null || !Number.isFinite(km)) return null;
  if (km < 10) return `${km.toFixed(1).replace(".", ",")} km`;
  return `${Math.round(km)} km`;
}

// Google-Maps-Zoomstufe, die den gewünschten Radius ungefähr abdeckt. SerpApi
// nimmt für die Maps-Engine keinen Radius, sondern nur Mittelpunkt + Zoom.
export function zoomFuerRadius(radiusKm: number): number {
  if (radiusKm <= 10) return 12;
  if (radiusKm <= 25) return 11;
  if (radiusKm <= 50) return 10;
  if (radiusKm <= 100) return 9;
  return 8;
}

export const UMKREIS_OPTIONEN = [10, 25, 50, 100, 200] as const;
