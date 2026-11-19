import * as turf from "@turf/turf";
import type { LatLng } from "./aerialQuoteMapUtils";

export function squareFeet(points: LatLng[]): number {
  if (points.length < 3) return 0;
  const ring = points.map(([lat, lng]) => [lng, lat] as [number, number]);
  ring.push(ring[0]);
  try {
    return turf.area(turf.polygon([ring])) * 10.764;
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
