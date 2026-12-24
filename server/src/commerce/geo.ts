// Distance + delivery-ETA math.
// ETA = prep_minutes + travel time from the restaurant to the user's address.

export const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export function cityCenter(city: string): { lat: number; lng: number } {
  return CITY_CENTERS[city] ?? CITY_CENTERS.Bengaluru!;
}

/** Great-circle distance in km. */
export function haversineKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const R = 6371;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

// Assume a ~20 km/h effective delivery speed through city traffic, plus a small
// fixed rider-dispatch overhead.
const KMH = 20;
const DISPATCH_MIN = 4;

/** Travel time in whole minutes between two points. */
export function travelMinutes(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const km = haversineKm(aLat, aLng, bLat, bLng);
  return Math.round(DISPATCH_MIN + (km / KMH) * 60);
}

/** Full delivery ETA = kitchen prep + travel. */
export function deliveryEta(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  rLat: number,
  rLng: number,
): number {
  return prepMinutes + travelMinutes(userLat, userLng, rLat, rLng);
}

export const mapUrl = (lat: number, lng: number) =>
  `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;

export const distanceKm = (aLat: number, aLng: number, bLat: number, bLng: number) =>
  Math.round(haversineKm(aLat, aLng, bLat, bLng) * 10) / 10;
