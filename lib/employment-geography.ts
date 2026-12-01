import { origin } from "./employment-search.ts";

// PostgreSQL's native polygon type does not require the PostGIS extension.
// Keep each outer ring with its holes, including for disconnected areas.
export type RoadPolygon = { boundary: string; holes: string[] };

function postgresRing(ring: unknown): string {
  if (!Array.isArray(ring) || ring.length < 4) throw new Error("Contour IGN invalide");
  const points = ring.map((point: unknown) => {
    if (!Array.isArray(point) || point.length < 2) throw new Error("Point IGN invalide");
    const [lon, lat] = point;
    if (!Number.isFinite(lon) || Math.abs(lon) > 180 || !Number.isFinite(lat) || Math.abs(lat) > 90) {
      throw new Error("Coordonnées IGN invalides");
    }
    return `(${lon},${lat})`;
  });
  if (points[0] !== points[points.length - 1]) throw new Error("Contour IGN ouvert");
  return `(${points.join(",")})`;
}

export function roadPolygons(geometry: { type?: string; coordinates?: unknown } | null): RoadPolygon[] {
  const polygons = geometry?.type === "Polygon" ? [geometry.coordinates]
    : geometry?.type === "MultiPolygon" ? geometry.coordinates : null;
  if (!Array.isArray(polygons) || !polygons.length) throw new Error("Zone IGN vide");
  return polygons.map(polygon => {
    if (!Array.isArray(polygon) || !polygon.length) throw new Error("Contour IGN vide");
    const [boundary, ...holes] = polygon.map(postgresRing);
    return { boundary, holes };
  });
}

export async function getRoadArea(kilometers: number): Promise<RoadPolygon[]> {
  const params = new URLSearchParams({ resource: "bdtopo-valhalla", point: `${origin.longitude},${origin.latitude}`,
    direction: "departure", costType: "distance", costValue: String(kilometers * 1000), profile: "car",
    distanceUnit: "meter", geometryFormat: "geojson" });
  const response = await fetch(`https://data.geopf.fr/navigation/isochrone?${params}`, {
    headers: { Accept: "application/json" }, next: { revalidate: 604800 }, signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Zone routière IGN indisponible");
  return roadPolygons((await response.json()).geometry);
}
