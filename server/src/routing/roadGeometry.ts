import type { Coordinate } from "../types";

const cache = new Map<string, Coordinate[]>();

export async function snapRouteWithFallback(
  coordinates: Coordinate[],
  fallback: Coordinate[] = coordinates,
): Promise<Coordinate[]> {
  if (coordinates.length < 2) return fallback;
  const key = coordinates.map((point) => `${point.longitude.toFixed(5)},${point.latitude.toFixed(5)}`).join(";");
  const cached = cache.get(key);
  if (cached) return cached;
  try {
    const path = coordinates.map((point) => `${point.longitude},${point.latitude}`).join(";");
    const url = `https://router.project-osrm.org/route/v1/driving/${path}?overview=full&geometries=geojson`;
    const response = await fetch(url, { signal: AbortSignal.timeout(4_000) });
    if (!response.ok) return fallback;
    const payload = await response.json() as {
      code?: string;
      routes?: Array<{ geometry?: { coordinates?: Array<[number, number]> } }>;
    };
    const snapped = payload.routes?.[0]?.geometry?.coordinates?.map(([longitude, latitude]) => ({ latitude, longitude }));
    if (payload.code === "Ok" && snapped?.length) {
      cache.set(key, snapped);
      return snapped;
    }
  } catch {
    return fallback;
  }
  return fallback;
}
