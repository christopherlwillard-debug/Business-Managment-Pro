import { randomUUID } from "node:crypto";
import { measurementEntrySchema, type MeasurementEntry } from "./aerial-quote-engine.js";

const EARTH_RADIUS_METERS = 6_371_008.8;
const SQUARE_FEET_PER_SQUARE_METER = 10.763910416709722;
const FEET_PER_METER = 3.280839895013123;
const INDIANA_IMAGE_SERVER =
  "https://di-ingov.img.arcgis.com/arcgis/rest/services/DynamicWebMercator/Indiana_Current_Imagery/ImageServer";
const INDIANA_COVERAGE_TTL_MS = 5 * 60 * 1000;
const KENTUCKY_COVERAGE_TTL_MS = 5 * 60 * 1000;
const KENTUCKY_FOOTPRINT_QUERY =
  "https://kygisserver.ky.gov/arcgis/rest/services/WGS84WM_Services/Ky_Imagery_Phase3_3IN_WGS84WM/MapServer/2/query";
const MAX_POLYGON_COORDINATES = 101;
const MAX_LINE_COORDINATES = 256;
const MAX_FEATURE_AREA_SQUARE_FEET = 50_000_000;
const MAX_FEATURE_PERIMETER_FEET = 500_000;
const MAX_FEATURE_LENGTH_FEET = 500_000;

const VERIFIED_SOURCE_DETAILS = {
  ky_phase3: {
    provider: "Commonwealth of Kentucky, KyFromAbove",
    layer: "https://kygisserver.ky.gov/arcgis/rest/services/WGS84WM_Services/Ky_Imagery_Phase3_3IN_WGS84WM/MapServer/tile/{z}/{y}/{x}",
    collectionPeriod: "2022–2024",
  },
  indiana_current_cc0: {
    provider: "Indiana Geographic Information Office",
    layer: "https://di-ingov.img.arcgis.com/arcgis/rest/services/DynamicWebMercator/Indiana_Current_Imagery/ImageServer",
    collectionPeriod: "2022–2025",
  },
} as const;

export type Coordinate = [number, number];
type PolygonGeometry = { type: "Polygon"; coordinates: Coordinate[][] };
type LineStringGeometry = { type: "LineString"; coordinates: Coordinate[] };
export type MeasurementGeometry = PolygonGeometry | LineStringGeometry;

export type PropertyMeasurementEntry = MeasurementEntry & {
  id?: string;
  role?: "property_boundary" | "service_region";
  geometry?: MeasurementGeometry;
  color?: string;
  measurementMethod?: "manual" | "on_site" | "map_trace";
  geometryMethod?: "map_drawn" | "manual" | "uploaded_reference";
  referenceDocumentId?: string;
  geometrySource?: "ky_phase3" | "indiana_current_cc0";
  geometryProvider?: string;
  geometryLayer?: string;
  imageryCaptureDates?: string[];
  imageryCaptureDateStatus?: "known" | "unknown";
  imageryCaptureYears?: string[];
  sourceResolution?: string;
  imageryCollectionPeriod?: string;
  sourceEligibility?: "verified_for_geometry" | "reference_only";
  sourceVerifiedAt?: string;
  measuredAt?: string;
  perimeterQuantity?: number;
  perimeterUnit?: "ft";
};

type PropertyAddress = {
  state?: string | null;
  referenceDocuments?: Array<{ id: string; status: string }> | null;
} | null | undefined;

type IndianaPointProvenance = {
  verifiedAt: number;
  captureDates: string[];
  captureYears: string[];
  resolutions: string[];
};
const indianaCoverageCache = new Map<string, IndianaPointProvenance>();
const kentuckyCoverageCache = new Map<string, IndianaPointProvenance>();

export class MeasurementGeometryError extends Error {
  constructor(message: string, public readonly status: 400 | 503 = 400) {
    super(message);
    this.name = "MeasurementGeometryError";
  }
}

function coordinateList(geometry: MeasurementGeometry): Coordinate[] {
  return geometry.type === "Polygon"
    ? geometry.coordinates[0] ?? []
    : geometry.coordinates;
}

function validCoordinate(point: unknown): point is Coordinate {
  return Array.isArray(point)
    && point.length === 2
    && Number.isFinite(point[0])
    && Number.isFinite(point[1])
    && point[0] >= -180 && point[0] <= 180
    && point[1] >= -90 && point[1] <= 90;
}

function toLocalMeters(point: Coordinate, latitudeOrigin: number): Coordinate {
  const [longitude, latitude] = point;
  const latitudeRadians = latitude * Math.PI / 180;
  const originRadians = latitudeOrigin * Math.PI / 180;
  return [
    EARTH_RADIUS_METERS * longitude * Math.PI / 180 * Math.cos(originRadians),
    EARTH_RADIUS_METERS * latitudeRadians,
  ];
}

function cross(a: Coordinate, b: Coordinate, c: Coordinate): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function onSegment(a: Coordinate, b: Coordinate, point: Coordinate): boolean {
  const epsilon = 1e-7;
  return Math.abs(cross(a, b, point)) <= epsilon
    && point[0] >= Math.min(a[0], b[0]) - epsilon
    && point[0] <= Math.max(a[0], b[0]) + epsilon
    && point[1] >= Math.min(a[1], b[1]) - epsilon
    && point[1] <= Math.max(a[1], b[1]) + epsilon;
}

function segmentsIntersect(a: Coordinate, b: Coordinate, c: Coordinate, d: Coordinate): boolean {
  const abC = cross(a, b, c);
  const abD = cross(a, b, d);
  const cdA = cross(c, d, a);
  const cdB = cross(c, d, b);
  if (((abC > 0 && abD < 0) || (abC < 0 && abD > 0))
    && ((cdA > 0 && cdB < 0) || (cdA < 0 && cdB > 0))) return true;
  return onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b);
}

function assertSimpleRing(ring: Coordinate[]): void {
  const distinct = new Set(ring.slice(0, -1).map(([longitude, latitude]) =>
    `${longitude.toFixed(10)},${latitude.toFixed(10)}`));
  if (distinct.size < 3) throw new MeasurementGeometryError("An area needs at least three distinct corners.");

  const latitudeOrigin = ring.reduce((sum, point) => sum + point[1], 0) / ring.length;
  const projected = ring.map(point => toLocalMeters(point, latitudeOrigin));
  const edgeCount = projected.length - 1;
  for (let first = 0; first < edgeCount; first++) {
    for (let second = first + 1; second < edgeCount; second++) {
      if (second === first + 1 || (first === 0 && second === edgeCount - 1)) continue;
      if (segmentsIntersect(projected[first], projected[first + 1], projected[second], projected[second + 1])) {
        throw new MeasurementGeometryError("Area outlines cannot cross themselves. Edit the outline and try again.");
      }
    }
  }
}

function validateGeometry(value: unknown, kind: PropertyMeasurementEntry["kind"]): MeasurementGeometry {
  if (!value || typeof value !== "object") throw new MeasurementGeometryError("Measurement geometry is required.");
  const geometry = value as Record<string, unknown>;
  if (kind === "area" && geometry.type === "Polygon") {
    if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length !== 1
      || !Array.isArray(geometry.coordinates[0])) {
      throw new MeasurementGeometryError("Area geometry must contain one closed exterior ring.");
    }
    const ring = geometry.coordinates[0] as unknown[];
    if (ring.length > MAX_POLYGON_COORDINATES) {
      throw new MeasurementGeometryError(`An area outline can have at most ${MAX_POLYGON_COORDINATES - 1} corners.`);
    }
    if (ring.length < 4 || !ring.every(validCoordinate)) {
      throw new MeasurementGeometryError("An area outline needs at least three valid corners and a closing point.");
    }
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      throw new MeasurementGeometryError("The area outline must return to its starting point.");
    }
    assertSimpleRing(ring);
    return geometry as unknown as PolygonGeometry;
  }
  if (kind === "length" && geometry.type === "LineString") {
    if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2
      || !geometry.coordinates.every(validCoordinate)) {
      throw new MeasurementGeometryError("A line needs at least two valid points.");
    }
    if (geometry.coordinates.length > MAX_LINE_COORDINATES) {
      throw new MeasurementGeometryError(`A line can have at most ${MAX_LINE_COORDINATES} points.`);
    }
    const distinct = new Set((geometry.coordinates as Coordinate[]).map(([longitude, latitude]) =>
      `${longitude.toFixed(10)},${latitude.toFixed(10)}`));
    if (distinct.size < 2) throw new MeasurementGeometryError("A line needs two different points.");
    return geometry as unknown as LineStringGeometry;
  }
  throw new MeasurementGeometryError(
    kind === "area"
      ? "Area measurements require Polygon geometry."
      : "Linear measurements require LineString geometry.",
  );
}

function distanceMeters(a: Coordinate, b: Coordinate): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(b[1] - a[1]);
  const longitudeDelta = radians(b[0] - a[0]);
  const firstLatitude = radians(a[1]);
  const secondLatitude = radians(b[1]);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(firstLatitude) * Math.cos(secondLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function polygonAreaSquareFeet(ring: Coordinate[]): number {
  let sum = 0;
  for (let index = 0; index < ring.length - 1; index++) {
    const [longitudeA, latitudeA] = ring[index];
    const [longitudeB, latitudeB] = ring[index + 1];
    sum += (longitudeB - longitudeA) * Math.PI / 180
      * (2 + Math.sin(latitudeA * Math.PI / 180) + Math.sin(latitudeB * Math.PI / 180));
  }
  return Math.abs(sum * EARTH_RADIUS_METERS ** 2 / 2) * SQUARE_FEET_PER_SQUARE_METER;
}

function lineLengthFeet(points: Coordinate[]): number {
  let meters = 0;
  for (let index = 0; index < points.length - 1; index++) meters += distanceMeters(points[index], points[index + 1]);
  return meters * FEET_PER_METER;
}

function areaToUnit(squareFeet: number, unit: PropertyMeasurementEntry["unit"]): number {
  if (unit === "sq_ft") return squareFeet;
  if (unit === "acre") return squareFeet / 43_560;
  if (unit === "sq_yd") return squareFeet / 9;
  throw new MeasurementGeometryError(`Area geometry cannot be saved in ${unit}.`);
}

function lengthToUnit(feet: number, unit: PropertyMeasurementEntry["unit"]): number {
  if (unit === "ft") return feet;
  if (unit === "yd") return feet / 3;
  if (unit === "mile") return feet / 5_280;
  throw new MeasurementGeometryError(`Linear geometry cannot be saved in ${unit}.`);
}

function roundQuantity(value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new MeasurementGeometryError("Calculated quantity is invalid.");
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function geometrySamples(geometry: MeasurementGeometry): Coordinate[] {
  const points = coordinateList(geometry);
  if (geometry.type !== "Polygon") return points;
  const openRing = points.slice(0, -1);
  const samples: Coordinate[] = [];
  for (let index = 0; index < openRing.length; index++) {
    const start = openRing[index];
    const end = openRing[(index + 1) % openRing.length];
    samples.push(start, [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2]);
  }
  const west = Math.min(...openRing.map(point => point[0]));
  const east = Math.max(...openRing.map(point => point[0]));
  const south = Math.min(...openRing.map(point => point[1]));
  const north = Math.max(...openRing.map(point => point[1]));
  for (const xRatio of [0.25, 0.5, 0.75]) {
    for (const yRatio of [0.25, 0.5, 0.75]) {
      const candidate: Coordinate = [west + (east - west) * xRatio, south + (north - south) * yRatio];
      if (containsPoint(openRing, candidate)) samples.push(candidate);
    }
  }
  return samples;
}

function containsCoordinate(bounds: { west: number; east: number; south: number; north: number }, point: Coordinate): boolean {
  return point[0] >= bounds.west && point[0] <= bounds.east && point[1] >= bounds.south && point[1] <= bounds.north;
}

function containsPoint(ring: Coordinate[], point: Coordinate): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [x, y] = ring[index];
    const [previousX, previousY] = ring[previous];
    const crosses = (y > point[1]) !== (previousY > point[1])
      && point[0] < ((previousX - x) * (point[1] - y)) / (previousY - y) + x;
    if (crosses) inside = !inside;
  }
  return inside;
}

function propertyStateCode(value: string | null | undefined): string | undefined {
  const normalized = value?.trim().toUpperCase();
  if (normalized === "KY" || normalized === "KENTUCKY") return "KY";
  if (normalized === "IN" || normalized === "INDIANA") return "IN";
  return normalized || undefined;
}

function dateFromAttribute(value: unknown): string | undefined {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) {
    const date = value.slice(0, 10);
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date) return date;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 1_000_000_000_000) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  }
  return undefined;
}

function captureMetadataFromCatalogItem(attributes: Record<string, unknown>): {
  dates: string[];
  years: string[];
  resolutions: string[];
} {
  const valuesByNormalizedName = new Map(Object.entries(attributes).map(([key, value]) => [key.replace(/[^a-z]/gi, "").toLowerCase(), value]));
  const dates = new Set<string>();
  const years = new Set<string>();
  const resolutions = new Set<string>();
  for (const key of ["acquisitiondate", "capturedate", "imagedate", "date"]) {
    const date = dateFromAttribute(valuesByNormalizedName.get(key));
    if (date) dates.add(date);
  }
  for (const key of ["imageyear", "year"]) {
    const value = valuesByNormalizedName.get(key);
    const year = typeof value === "string" || typeof value === "number" ? String(value).match(/^(19|20)\d{2}$/)?.[0] : undefined;
    if (year) years.add(year);
  }
  const name = valuesByNormalizedName.get("name");
  if (typeof name === "string") {
    for (const match of name.matchAll(/(?:19|20)\d{2}/g)) years.add(match[0]);
    const resolution = name.match(/(?:^|[_-])(\d+(?:\.\d+)?)(in|ft|m)(?=$|[_-])/i);
    if (resolution) resolutions.add(`${resolution[1]} ${resolution[2].toLowerCase()}`);
  }
  for (const key of ["resolution", "pixelsize", "gsd"]) {
    const value = valuesByNormalizedName.get(key);
    if (typeof value === "string") {
      const match = value.match(/^\s*(\d+(?:\.\d+)?)\s*(in|ft|m)\s*$/i);
      if (match) resolutions.add(`${match[1]} ${match[2].toLowerCase()}`);
    }
  }
  return { dates: [...dates], years: [...years], resolutions: [...resolutions] };
}

async function verifyIndianaPointCoverage(point: Coordinate): Promise<IndianaPointProvenance> {
  const key = `${point[0].toFixed(5)},${point[1].toFixed(5)}`;
  const cached = indianaCoverageCache.get(key);
  if (cached && Date.now() - cached.verifiedAt < INDIANA_COVERAGE_TTL_MS) return cached;

  const params = new URLSearchParams({
    f: "json",
    geometry: JSON.stringify({ x: point[0], y: point[1], spatialReference: { wkid: 4326 } }),
    geometryType: "esriGeometryPoint",
    sr: "4326",
    returnCatalogItems: "true",
    returnGeometry: "false",
    maxItemCount: "5",
  });
  let response: globalThis.Response;
  try {
    response = await fetch(`${INDIANA_IMAGE_SERVER}/identify?${params}`, { signal: AbortSignal.timeout(5000) });
  } catch {
    throw new MeasurementGeometryError("Indiana imagery coverage could not be checked. Keep this as manual/on-site measurement and retry later.", 503);
  }
  if (!response.ok) {
    throw new MeasurementGeometryError("Indiana imagery coverage could not be checked. Keep this as manual/on-site measurement and retry later.", 503);
  }
  let data: {
    value?: string;
    catalogItems?: { features?: Array<{ attributes?: Record<string, unknown> }> };
    catalogItemVisibilities?: number[];
    error?: { message?: string };
  };
  try {
    data = await response.json() as typeof data;
  } catch {
    throw new MeasurementGeometryError("Indiana imagery coverage could not be verified. Keep this as manual/on-site measurement and retry later.", 503);
  }
  if (data.error || !data.value || /nodata/i.test(data.value)
    || !(data.catalogItems?.features?.length)
    || !(data.catalogItemVisibilities ?? []).some(Boolean)) {
    throw new MeasurementGeometryError("Indiana state imagery does not cover every sampled point in this outline. Use on-site/manual measurements or revise the outline.");
  }
  const captureDates = new Set<string>();
  const captureYears = new Set<string>();
  const resolutions = new Set<string>();
  data.catalogItems.features.forEach((feature, index) => {
    if (!(data.catalogItemVisibilities ?? [])[index]) return;
    const metadata = captureMetadataFromCatalogItem(feature.attributes ?? {});
    metadata.dates.forEach(date => captureDates.add(date));
    metadata.years.forEach(year => captureYears.add(year));
    metadata.resolutions.forEach(resolution => resolutions.add(resolution));
  });
  const verified = {
    verifiedAt: Date.now(),
    captureDates: [...captureDates].sort(),
    captureYears: [...captureYears].sort(),
    resolutions: [...resolutions].sort(),
  };
  indianaCoverageCache.set(key, verified);
  return verified;
}

async function verifyKentuckyPointCoverage(point: Coordinate): Promise<IndianaPointProvenance> {
  const key = `${point[0].toFixed(5)},${point[1].toFixed(5)}`;
  const cached = kentuckyCoverageCache.get(key);
  if (cached && Date.now() - cached.verifiedAt < KENTUCKY_COVERAGE_TTL_MS) return cached;
  const params = new URLSearchParams({
    f: "json",
    geometry: JSON.stringify({ x: point[0], y: point[1], spatialReference: { wkid: 4326 } }),
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    where: "Category=1",
    returnCountOnly: "false",
    outFields: "Name",
    returnGeometry: "false",
    resultRecordCount: "10",
  });
  let response: globalThis.Response;
  try {
    response = await fetch(`${KENTUCKY_FOOTPRINT_QUERY}?${params}`, { signal: AbortSignal.timeout(5000) });
  } catch {
    throw new MeasurementGeometryError("Kentucky imagery coverage could not be checked. Keep this as manual/on-site measurement and retry later.", 503);
  }
  if (!response.ok) {
    throw new MeasurementGeometryError("Kentucky imagery coverage could not be checked. Keep this as manual/on-site measurement and retry later.", 503);
  }
  let data: { features?: Array<{ attributes?: Record<string, unknown> }>; error?: { message?: string } };
  try {
    data = await response.json() as typeof data;
  } catch {
    throw new MeasurementGeometryError("Kentucky imagery coverage could not be verified. Keep this as manual/on-site measurement and retry later.", 503);
  }
  if (data.error) {
    throw new MeasurementGeometryError("Kentucky imagery coverage could not be checked. Keep this as manual/on-site measurement and retry later.", 503);
  }
  if (!data.features?.length) {
    throw new MeasurementGeometryError("Kentucky Phase 3 imagery does not cover every sampled point in this outline. Use on-site/manual measurements or revise the outline.");
  }
  const captureDates = new Set<string>();
  const captureYears = new Set<string>();
  const resolutions = new Set<string>();
  data.features.forEach(feature => {
    const metadata = captureMetadataFromCatalogItem(feature.attributes ?? {});
    metadata.dates.forEach(date => captureDates.add(date));
    metadata.years.forEach(year => captureYears.add(year));
    metadata.resolutions.forEach(resolution => resolutions.add(resolution));
  });
  const verified = {
    verifiedAt: Date.now(),
    captureDates: [...captureDates].sort(),
    captureYears: [...captureYears].sort(),
    resolutions: [...resolutions].sort(),
  };
  kentuckyCoverageCache.set(key, verified);
  return verified;
}

async function verifyMapSource(
  source: PropertyMeasurementEntry["geometrySource"],
  property: PropertyAddress,
  geometry: MeasurementGeometry,
): Promise<{
  provider: string;
  layer: string;
  captureDates: string[];
  captureYears: string[];
  sourceResolution: string;
  collectionPeriod: string;
  verifiedAt: string;
}> {
  const state = propertyStateCode(property?.state);
  const samples = geometrySamples(geometry);

  if (source === "ky_phase3") {
    if (state !== "KY") throw new MeasurementGeometryError("Kentucky state imagery can only be saved to a Kentucky property.");
    const kentuckyExtent = { west: -89.7199, east: -81.9085, south: 36.1777, north: 39.2706 };
    if (samples.some(point => !containsCoordinate(kentuckyExtent, point))) {
      throw new MeasurementGeometryError("This outline extends beyond the verified Kentucky imagery coverage.");
    }
    const uniqueSamples = [...new Map(samples.map(point => [
      `${point[0].toFixed(5)},${point[1].toFixed(5)}`,
      point,
    ])).values()];
    const captureDates = new Set<string>();
    const captureYears = new Set<string>();
    const resolutions = new Set<string>(["3 in"]);
    for (let index = 0; index < uniqueSamples.length; index += 8) {
      const results = await Promise.all(uniqueSamples.slice(index, index + 8).map(verifyKentuckyPointCoverage));
      results.forEach(result => {
        result.captureDates.forEach(date => captureDates.add(date));
        result.captureYears.forEach(year => captureYears.add(year));
        result.resolutions.forEach(resolution => resolutions.add(resolution));
      });
    }
    return {
      ...VERIFIED_SOURCE_DETAILS.ky_phase3,
      captureDates: [...captureDates].sort(),
      captureYears: [...captureYears].sort(),
      sourceResolution: [...resolutions].sort().join("; "),
      verifiedAt: new Date().toISOString(),
    };
  }
  if (source === "indiana_current_cc0") {
    if (state !== "IN") throw new MeasurementGeometryError("Indiana state imagery can only be saved to an Indiana property.");
    const indianaExtent = { west: -88.3, east: -84.6, south: 37.2, north: 41.9 };
    if (samples.some(point => !containsCoordinate(indianaExtent, point))) {
      throw new MeasurementGeometryError("This outline extends beyond the Indiana imagery service coverage.");
    }
    const uniqueSamples = [...new Map(samples.map(point => [
      `${point[0].toFixed(5)},${point[1].toFixed(5)}`,
      point,
    ])).values()];
    if (uniqueSamples.length > 256) {
      throw new MeasurementGeometryError("This outline has too many points for a reliable imagery coverage check. Simplify it and try again.");
    }
    const captureDates = new Set<string>();
    const captureYears = new Set<string>();
    const resolutions = new Set<string>();
    for (let index = 0; index < uniqueSamples.length; index += 8) {
      const results = await Promise.all(uniqueSamples.slice(index, index + 8).map(verifyIndianaPointCoverage));
      results.forEach(result => {
        result.captureDates.forEach(date => captureDates.add(date));
        result.captureYears.forEach(year => captureYears.add(year));
        result.resolutions.forEach(resolution => resolutions.add(resolution));
      });
    }
    return {
      ...VERIFIED_SOURCE_DETAILS.indiana_current_cc0,
      captureDates: [...captureDates].sort(),
      captureYears: [...captureYears].sort(),
      sourceResolution: [...resolutions].sort().join("; "),
      verifiedAt: new Date().toISOString(),
    };
  }
  throw new MeasurementGeometryError("This imagery source is not approved for saved geometry.");
}

export async function verifyMapSourceAtPoint(
  source: PropertyMeasurementEntry["geometrySource"],
  property: PropertyAddress,
  point: Coordinate,
) {
  if (!validCoordinate(point)) throw new MeasurementGeometryError("Choose a valid property location before drawing.");
  const state = propertyStateCode(property?.state);
  if (source === "ky_phase3") {
    if (state !== "KY") throw new MeasurementGeometryError("Kentucky state imagery can only be saved to a Kentucky property.");
    const extent = { west: -89.7199, east: -81.9085, south: 36.1777, north: 39.2706 };
    if (!containsCoordinate(extent, point)) throw new MeasurementGeometryError("This property location is outside the verified Kentucky imagery coverage.");
    const result = await verifyKentuckyPointCoverage(point);
    return {
      geometrySource: source,
      geometryProvider: VERIFIED_SOURCE_DETAILS.ky_phase3.provider,
      geometryLayer: VERIFIED_SOURCE_DETAILS.ky_phase3.layer,
      imageryCaptureDates: result.captureDates,
      imageryCaptureDateStatus: result.captureDates.length ? "known" as const : "unknown" as const,
      imageryCaptureYears: result.captureYears,
      sourceResolution: result.resolutions.length
        ? [...new Set(["3 in", ...result.resolutions])].sort().join("; ")
        : "3 in",
      imageryCollectionPeriod: VERIFIED_SOURCE_DETAILS.ky_phase3.collectionPeriod,
      sourceEligibility: "verified_for_geometry" as const,
      sourceVerifiedAt: new Date(result.verifiedAt).toISOString(),
    };
  }
  if (source === "indiana_current_cc0") {
    if (state !== "IN") throw new MeasurementGeometryError("Indiana state imagery can only be saved to an Indiana property.");
    const extent = { west: -88.3, east: -84.6, south: 37.2, north: 41.9 };
    if (!containsCoordinate(extent, point)) throw new MeasurementGeometryError("This property location is outside the Indiana imagery service coverage.");
    const result = await verifyIndianaPointCoverage(point);
    return {
      geometrySource: source,
      geometryProvider: VERIFIED_SOURCE_DETAILS.indiana_current_cc0.provider,
      geometryLayer: VERIFIED_SOURCE_DETAILS.indiana_current_cc0.layer,
      imageryCaptureDates: result.captureDates,
      imageryCaptureDateStatus: result.captureDates.length ? "known" as const : "unknown" as const,
      imageryCaptureYears: result.captureYears,
      sourceResolution: result.resolutions.length ? result.resolutions.join("; ") : undefined,
      imageryCollectionPeriod: VERIFIED_SOURCE_DETAILS.indiana_current_cc0.collectionPeriod,
      sourceEligibility: "verified_for_geometry" as const,
      sourceVerifiedAt: new Date(result.verifiedAt).toISOString(),
    };
  }
  throw new MeasurementGeometryError("This imagery source is not approved for saved geometry.");
}

export async function canonicalizeMeasurementEntries(
  entries: unknown,
  property: PropertyAddress,
  options: { allowIncomplete?: boolean; source?: "manual" | "on_site" } = {},
): Promise<PropertyMeasurementEntry[]> {
  if (!Array.isArray(entries) || entries.length === 0) {
    if (options.allowIncomplete) return [];
    throw new MeasurementGeometryError("Add at least one measurement before saving.");
  }
  const result: PropertyMeasurementEntry[] = [];
  for (const rawEntry of entries) {
    const hasGeometry = Boolean(rawEntry && typeof rawEntry === "object" && "geometry" in rawEntry);
    if (options.allowIncomplete && !hasGeometry) {
      const row = rawEntry as Record<string, unknown>;
      if (!String(row.label ?? "").trim() || !String(row.category ?? "").trim()) {
        result.push(rawEntry as PropertyMeasurementEntry);
        continue;
      }
    }
    const parsed = measurementEntrySchema.safeParse(rawEntry);
    if (!parsed.success) throw new MeasurementGeometryError(parsed.error.issues[0]?.message ?? "Measurement details are invalid.");
    const entry: PropertyMeasurementEntry = { ...parsed.data };
    if (entry.role === "property_boundary" && entry.kind !== "area") {
      throw new MeasurementGeometryError("The whole-property boundary must be an area measurement.");
    }
    if (!hasGeometry) {
      if (options.allowIncomplete && entry.geometryMethod === "uploaded_reference" && !entry.referenceDocumentId) {
        if (entry.geometrySource || entry.geometryProvider || entry.geometryLayer || entry.sourceVerifiedAt
          || entry.imageryCaptureDates != null || entry.imageryCaptureDateStatus || entry.imageryCaptureYears != null
          || entry.sourceResolution || entry.imageryCollectionPeriod) {
          throw new MeasurementGeometryError("Uploaded reference entries cannot claim imagery provenance.");
        }
        result.push({
          ...entry,
          measurementMethod: "manual",
          sourceEligibility: "reference_only",
        });
        continue;
      }
      const uploadedReference = entry.geometryMethod === "uploaded_reference";
      if (entry.geometrySource || entry.geometryProvider || entry.geometryLayer
        || (entry.sourceEligibility && !(uploadedReference && entry.sourceEligibility === "reference_only"))
        || entry.sourceVerifiedAt || entry.measurementMethod === "map_trace"
        || entry.imageryCaptureDates != null || entry.imageryCaptureDateStatus
        || entry.imageryCaptureYears != null || entry.sourceResolution || entry.imageryCollectionPeriod
        || entry.geometryMethod === "map_drawn") {
        throw new MeasurementGeometryError("A map source requires saved geometry.");
      }
      entry.id ??= randomUUID();
      entry.role ??= "service_region";
      entry.color ??= "#0f766e";
      entry.measurementMethod ??= options.source ?? "manual";
      if (entry.geometryMethod === "uploaded_reference") {
        if (!entry.referenceDocumentId) {
          throw new MeasurementGeometryError("Select an available property document for an uploaded-reference measurement.");
        }
        const reference = property?.referenceDocuments?.find(document =>
          document.id === entry.referenceDocumentId
          && (document.status === "available" || (options.allowIncomplete && document.status === "archived")));
        if (!reference) throw new MeasurementGeometryError("The selected reference document is unavailable or does not belong to this property.");
        entry.sourceEligibility = "reference_only";
        entry.measurementMethod = "manual";
      } else {
        if (entry.referenceDocumentId) {
          throw new MeasurementGeometryError("A reference document can only be attached to an uploaded-reference measurement.");
        }
        entry.geometryMethod = "manual";
        entry.sourceEligibility = undefined;
      }
      entry.measuredAt ??= new Date().toISOString();
      result.push(entry);
      continue;
    }

    if (entry.referenceDocumentId
      || (entry.geometryMethod === "uploaded_reference" && entry.measurementMethod !== "map_trace")) {
      throw new MeasurementGeometryError("Uploaded reference documents are not geographic geometry. Enter a reviewed quantity or draw against an approved imagery layer.");
    }
    const geometry = validateGeometry(entry.geometry, entry.kind);
    if (entry.measurementMethod === "map_trace") {
      if (!entry.geometrySource) throw new MeasurementGeometryError("Choose an approved state imagery layer before saving map geometry.");
      const provenance = await verifyMapSource(entry.geometrySource, property, geometry);
      entry.geometryProvider = provenance.provider;
      entry.geometryLayer = provenance.layer;
      entry.imageryCaptureDates = provenance.captureDates;
      entry.imageryCaptureDateStatus = provenance.captureDates.length ? "known" : "unknown";
      entry.imageryCaptureYears = provenance.captureYears;
      entry.sourceResolution = provenance.sourceResolution || undefined;
      entry.imageryCollectionPeriod = provenance.collectionPeriod;
      entry.sourceEligibility = "verified_for_geometry";
      entry.sourceVerifiedAt = provenance.verifiedAt;
      entry.geometryMethod = "map_drawn";
    } else if (entry.geometrySource || entry.geometryProvider || entry.geometryLayer
      || entry.sourceEligibility || entry.sourceVerifiedAt || entry.imageryCaptureDates != null
      || entry.imageryCaptureDateStatus || entry.imageryCaptureYears != null || entry.sourceResolution
      || entry.imageryCollectionPeriod || entry.geometryMethod === "map_drawn") {
      throw new MeasurementGeometryError("Map imagery provenance is only allowed for verified map-traced measurements.");
    } else {
      entry.geometryMethod = "manual";
    }

    if (entry.kind === "area") {
      const ring = (geometry as PolygonGeometry).coordinates[0];
      const squareFeet = polygonAreaSquareFeet(ring);
      const perimeterFeet = lineLengthFeet(ring);
      if (squareFeet <= 0 || perimeterFeet <= 0) throw new MeasurementGeometryError("Area geometry must have a positive area and perimeter.");
      if (squareFeet > MAX_FEATURE_AREA_SQUARE_FEET || perimeterFeet > MAX_FEATURE_PERIMETER_FEET) {
        throw new MeasurementGeometryError("Area geometry exceeds the supported size or perimeter limit.");
      }
      entry.quantity = roundQuantity(areaToUnit(squareFeet, entry.unit));
      entry.perimeterQuantity = roundQuantity(perimeterFeet);
      entry.perimeterUnit = "ft";
    } else if (entry.kind === "length") {
      const feet = lineLengthFeet((geometry as LineStringGeometry).coordinates);
      if (feet <= 0) throw new MeasurementGeometryError("Linear geometry must have a positive length.");
      if (feet > MAX_FEATURE_LENGTH_FEET) {
        throw new MeasurementGeometryError("Linear geometry exceeds the supported length limit.");
      }
      entry.quantity = roundQuantity(lengthToUnit(feet, entry.unit));
    } else {
      throw new MeasurementGeometryError("Count measurements cannot contain area or line geometry.");
    }

    entry.id ??= randomUUID();
    entry.role ??= "service_region";
    entry.color ??= "#0f766e";
    entry.measurementMethod ??= "manual";
    entry.measuredAt ??= new Date().toISOString();
    entry.geometry = geometry;
    result.push(entry);
  }
  return result;
}

function sortObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortObject);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, sortObject(child)]),
  );
}

export function measurementEntriesFingerprint(entries: unknown): string {
  return JSON.stringify(sortObject(entries));
}
