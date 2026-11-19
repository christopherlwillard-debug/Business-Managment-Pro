export type LatLng = [number, number];
export type AerialMapGeometry = { polygons: LatLng[][]; lines: LatLng[][] };
export type MeasurementGeometry =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "LineString"; coordinates: number[][] };
export type MeasurementUnit = "sq_ft" | "acre" | "sq_yd" | "ft" | "yd" | "mile" | "item" | "hour";
export type PropertyMeasurementEntry = {
  id?: string;
  label: string;
  category: string;
  kind: "area" | "length" | "count";
  quantity: number;
  unit: MeasurementUnit;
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
  notes?: string | null;
};
export type AerialMapFeature = {
  id: string;
  label: string;
  category: string;
  kind: "area" | "length";
  role: "property_boundary" | "service_region";
  color: string;
  points: LatLng[];
  entry: PropertyMeasurementEntry;
};
export type AerialMapResult = PropertyMeasurementEntry[];

const GEOMETRY_PREFIX = "aerial-map-geometry:";
const DEFAULT_COLOR = "#0f766e";

function legacyGeometryFromEntry(entry: PropertyMeasurementEntry): { kind: "area" | "length"; points: LatLng[] } | null {
  if (!entry.notes?.startsWith(GEOMETRY_PREFIX)) return null;
  try {
    const geometry = JSON.parse(entry.notes.slice(GEOMETRY_PREFIX.length)) as {
      kind?: string;
      points?: LatLng[];
    };
    if (!Array.isArray(geometry.points)) return null;
    if (geometry.kind !== "area" && geometry.kind !== "length") return null;
    return { kind: geometry.kind, points: geometry.points };
  } catch {
    return null;
  }
}

export function pointsFromMeasurementGeometry(geometry: MeasurementGeometry): LatLng[] {
  if (geometry.type === "Polygon") {
    const ring = (geometry.coordinates as number[][][])[0] ?? [];
    return ring.slice(0, -1).map(([longitude, latitude]) => [latitude, longitude]);
  }
  return (geometry.coordinates as number[][]).map(([longitude, latitude]) => [latitude, longitude]);
}

export function measurementGeometryFromPoints(kind: "area" | "length", points: LatLng[]): MeasurementGeometry {
  const coordinates = points.map(([latitude, longitude]) => [longitude, latitude]);
  if (kind === "area") {
    const ring = coordinates.length && (
      coordinates[0][0] !== coordinates.at(-1)?.[0]
      || coordinates[0][1] !== coordinates.at(-1)?.[1]
    ) ? [...coordinates, coordinates[0]] : coordinates;
    return { type: "Polygon", coordinates: [ring] };
  }
  return { type: "LineString", coordinates };
}

export function mapFeaturesFromEntries(entries: PropertyMeasurementEntry[]): AerialMapFeature[] {
  return entries.flatMap((entry, index) => {
    if (entry.geometry?.type === "Polygon" && entry.kind === "area") {
      return [{
        id: entry.id ?? `saved-area-${index}`,
        label: entry.label,
        category: entry.category,
        kind: "area" as const,
        role: entry.role ?? "service_region",
        color: entry.color ?? DEFAULT_COLOR,
        points: pointsFromMeasurementGeometry(entry.geometry),
        entry,
      }];
    }
    if (entry.geometry?.type === "LineString" && entry.kind === "length") {
      return [{
        id: entry.id ?? `saved-line-${index}`,
        label: entry.label,
        category: entry.category,
        kind: "length" as const,
        role: entry.role ?? "service_region",
        color: entry.color ?? DEFAULT_COLOR,
        points: pointsFromMeasurementGeometry(entry.geometry),
        entry,
      }];
    }
    const legacy = legacyGeometryFromEntry(entry);
    if (!legacy) return [];
    return [{
      id: entry.id ?? `legacy-${index}`,
      label: entry.label,
      category: entry.category,
      kind: legacy.kind,
      role: entry.role ?? "service_region",
      color: entry.color ?? DEFAULT_COLOR,
      points: legacy.points,
      entry,
    }];
  });
}

export function parseAerialMapGeometry(json: string): AerialMapGeometry {
  try {
    const parsed = JSON.parse(json) as Partial<AerialMapGeometry>;
    return {
      polygons: Array.isArray(parsed.polygons) ? parsed.polygons : [],
      lines: Array.isArray(parsed.lines) ? parsed.lines : [],
    };
  } catch {
    return { polygons: [], lines: [] };
  }
}

export function getAerialMapGeometryJson(entries: Array<{ notes?: string | null }>): string {
  const polygons: LatLng[][] = [];
  const lines: LatLng[][] = [];
  for (const entry of entries) {
    if (!entry.notes?.startsWith(GEOMETRY_PREFIX)) continue;
    try {
      const geometry = JSON.parse(entry.notes.slice(GEOMETRY_PREFIX.length)) as {
        kind?: string;
        points?: LatLng[];
      };
      if (!Array.isArray(geometry.points)) continue;
      if (geometry.kind === "area") polygons.push(geometry.points);
      if (geometry.kind === "length") lines.push(geometry.points);
    } catch {
      // Ignore malformed notes so older revisions remain readable.
    }
  }
  return JSON.stringify({ polygons, lines });
}

export function aerialMapGeometryNote(kind: "area" | "length", points: LatLng[]): string {
  return `${GEOMETRY_PREFIX}${JSON.stringify({ kind, points })}`;
}
