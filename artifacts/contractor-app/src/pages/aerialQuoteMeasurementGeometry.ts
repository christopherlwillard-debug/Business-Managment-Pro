import * as turf from "@turf/turf";
import type { LatLng } from "./aerialQuoteMapUtils";

export function squareFeet(points: LatLng[]): number {
  if (points.length < 3) return 0;
  if (!points.every(([lat, lng]) =>
    Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
  )) return 0;
  if (new Set(points.map(([lat, lng]) => `${lat},${lng}`)).size !== points.length) return 0;

  const ring = points.map(([lat, lng]) => [lng, lat] as [number, number]);
  ring.push(ring[0]);
  try {
    const polygon = turf.polygon([ring]);
    if (turf.kinks(polygon).features.length > 0) return 0;
    const area = turf.area(polygon) * 10.764;
    return Number.isFinite(area) && area > 0 ? area : 0;
  } catch {
    return 0;
  }
}

export function lengthFeet(points: LatLng[], close = false): number {
  if (points.length < 2) return 0;
  const coordinates = points.map(([lat, lng]) => [lng, lat] as [number, number]);
  if (close) coordinates.push(coordinates[0]);
  try {
    return turf.length(turf.lineString(coordinates), { units: "kilometers" }) * 3280.84;
  } catch {
    return 0;
  }
}
