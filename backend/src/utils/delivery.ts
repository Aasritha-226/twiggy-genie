
/**
 * Twiggy Genie
 * Reusable distance and delivery ETA utilities.
 */

const EARTH_RADIUS_KM = 6371;

const DELIVERY_SPEED_KMH = 20;

const MIN_TRAVEL_MINUTES = 5;

export interface Coordinates {
  lat: number;
  lng: number;
}

function toRadians(degrees: number): number {
  return degrees * (Math.PI / 180);
}

function validateCoordinates(
  coordinates: Coordinates
): void {
  const { lat, lng } = coordinates;

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    throw new Error("Invalid geographical coordinates");
  }
}

/**
 * Calculate straight-line geographical distance
 * using the Haversine formula.
 */
export function calculateDistanceKm(
  origin: Coordinates,
  destination: Coordinates
): number {
  validateCoordinates(origin);
  validateCoordinates(destination);

  const lat1 = toRadians(origin.lat);
  const lat2 = toRadians(destination.lat);

  const deltaLat = toRadians(
    destination.lat - origin.lat
  );

  const deltaLng = toRadians(
    destination.lng - origin.lng
  );

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(deltaLng / 2) ** 2;

  const safeA = Math.min(1, Math.max(0, a));

  const c = 2 * Math.asin(Math.sqrt(safeA));

  return EARTH_RADIUS_KM * c;
}

/**
 * Estimate travel time in minutes.
 */
export function calculateTravelMinutes(
  distanceKm: number
): number {
  if (
    !Number.isFinite(distanceKm) ||
    distanceKm < 0
  ) {
    throw new Error("Invalid delivery distance");
  }

  const travelMinutes =
    (distanceKm / DELIVERY_SPEED_KMH) * 60;

  return Math.max(
    MIN_TRAVEL_MINUTES,
    Math.ceil(travelMinutes)
  );
}

/**
 * Calculate delivery ETA using preparation
 * time and restaurant-to-customer distance.
 */
export function calculateDeliveryETA(
  restaurant: Coordinates,
  customer: Coordinates,
  prepMinutes: number
) {
  if (
    !Number.isFinite(prepMinutes) ||
    prepMinutes <= 0
  ) {
    throw new Error("Invalid preparation time");
  }

  const distanceKm = calculateDistanceKm(
    restaurant,
    customer
  );

  const travelMinutes =
    calculateTravelMinutes(distanceKm);

  const preparationMinutes = Math.ceil(prepMinutes);

  return {
    distance_km: Number(distanceKm.toFixed(2)),
    prep_minutes: preparationMinutes,
    travel_minutes: travelMinutes,
    eta_minutes: preparationMinutes + travelMinutes
  };
}
