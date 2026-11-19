import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import {
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  TileLayer,
  useMap,
} from "react-leaflet";
import type { DoneCallback, GridLayerOptions } from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  mapFeaturesFromEntries,
  measurementGeometryFromPoints,
  pointsFromMeasurementGeometry,
  type AerialMapFeature,
  type AerialMapResult,
  type LatLng,
  type PropertyMeasurementEntry,
} from "./aerialQuoteMapUtils";
import { lengthFeet, squareFeet } from "./aerialQuoteMeasurementGeometry";
import { validatePropertyMeasurementGeometry } from "@workspace/api-client-react";
import {
  buildArcGisImageTileUrl,
  getStateImagerySource,
  resolveAerialImagerySelection,
  type AerialImageryMode,
  type StateImagerySource,
} from "./aerialQuoteImagery";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const DEFAULT_CENTER: LatLng = [37.7719, -87.1111];
const ESRI_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const ESRI_ATTRIBUTION = "Tiles © Esri, Vantor, Earthstar Geographics, and the GIS User Community";
const OSM_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION = "&copy; OpenStreetMap contributors";
const TRANSPARENT_IMAGE = L.Util.emptyImageUrl;
const AREA_COLORS = ["#f59e0b", "#10b981", "#8b5cf6", "#ec4899"];
const LINE_COLORS = ["#2563eb", "#dc2626", "#0891b2", "#7c3aed"];
const VERTEX_ICON = L.divIcon({
  className: "",
  html: '<span style="display:block;width:14px;height:14px;border:2px solid white;border-radius:50%;background:#f59e0b;box-shadow:0 1px 5px #0008"></span>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
});

function featureSignature(features: AerialMapFeature[]) {
  return JSON.stringify(features.map(feature => ({
    id: feature.id,
    points: feature.points,
    category: feature.category,
    label: feature.label,
    role: feature.role,
  })));
}

function unchangedGeometry(feature: AerialMapFeature): boolean {
  if (!feature.entry.geometry) return false;
  return JSON.stringify(pointsFromMeasurementGeometry(feature.entry.geometry)) === JSON.stringify(feature.points);
}

function featureAreaSquareFeet(feature: AerialMapFeature): number {
  if (unchangedGeometry(feature)) {
    const quantity = Number(feature.entry.quantity);
    if (feature.entry.unit === "acre") return quantity * 43_560;
    if (feature.entry.unit === "sq_yd") return quantity * 9;
    if (feature.entry.unit === "sq_ft") return quantity;
  }
  return squareFeet(feature.points);
}

function featureLengthFeet(feature: AerialMapFeature): number {
  if (unchangedGeometry(feature)) {
    const quantity = Number(feature.entry.quantity);
    if (feature.entry.unit === "mile") return quantity * 5_280;
    if (feature.entry.unit === "yd") return quantity * 3;
    if (feature.entry.unit === "ft") return quantity;
  }
  return lengthFeet(feature.points);
}

function featurePerimeterFeet(feature: AerialMapFeature): number {
  if (unchangedGeometry(feature) && feature.entry.perimeterQuantity != null) {
    return Number(feature.entry.perimeterQuantity);
  }
  return lengthFeet(feature.points, true);
}

type AddressParts = {
  street?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
};

type Props = {
  address: AddressParts;
  propertyLabel: string;
  associationLabel?: string;
  autoLocateKey: string;
  propertyId?: number | null;
  businessId?: number | null;
  entries: PropertyMeasurementEntry[];
  measurementCategories?: string[];
  onApply: (result: AerialMapResult) => void;
  readOnly?: boolean;
  className?: string;
};

function FlyTo({ center, zoom }: { center: LatLng | null; zoom: number }) {
  const map = useMap();
  const previous = useRef<LatLng | null>(null);
  useEffect(() => {
    if (!center || center === previous.current) return;
    previous.current = center;
    map.flyTo(center, zoom, { duration: 0.8 });
  }, [center, map, zoom]);
  return null;
}

function DrawClicks({ active, onPoint }: { active: boolean; onPoint: (point: LatLng) => void }) {
  const map = useMap();
  const drawingRef = useRef({ active, onPoint });
  drawingRef.current = { active, onPoint };

  useEffect(() => {
    const handleMapClick = (event: L.LeafletMouseEvent) => {
      const drawing = drawingRef.current;
      if (drawing.active) drawing.onPoint([event.latlng.lat, event.latlng.lng]);
    };
    map.on("click", handleMapClick);
    return () => {
      map.off("click", handleMapClick);
    };
  }, [map]);

  return null;
}

class ArcGisImageGridLayer extends L.GridLayer {
  private readonly serviceUrl: string;
  private readonly onTileError: () => void;

  constructor(serviceUrl: string, options: GridLayerOptions, onTileError: () => void) {
    super(options);
    this.serviceUrl = serviceUrl;
    this.onTileError = onTileError;
  }

  createTile(coords: L.Coords, done: DoneCallback): HTMLElement {
    const tile = L.DomUtil.create("img", "leaflet-tile") as HTMLImageElement;
    tile.alt = "";
    tile.setAttribute("role", "presentation");
    tile.decoding = "async";
    tile.onload = () => done(undefined, tile);
    tile.onerror = () => {
      tile.onload = null;
      tile.onerror = null;
      this.onTileError();
      tile.src = TRANSPARENT_IMAGE;
      done(undefined, tile);
    };
    tile.src = buildArcGisImageTileUrl(this.serviceUrl, coords, this.getTileSize().x);
    return tile;
  }
}

function ArcGisImageLayer({ source, onTileError }: { source: StateImagerySource; onTileError: () => void }) {
  const map = useMap();

  useEffect(() => {
    const layer = new ArcGisImageGridLayer(source.url, {
      tileSize: 256,
      maxZoom: 20,
      maxNativeZoom: source.maxNativeZoom,
      attribution: source.attribution,
      zIndex: 2,
    }, onTileError);
    layer.addTo(map);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, onTileError, source]);

  return null;
}

function addressString(address: AddressParts) {
  return [address.street, address.city, address.state, address.zip].filter(Boolean).join(", ");
}

export default function AerialQuoteMap({
  address,
  propertyLabel,
  associationLabel,
  autoLocateKey,
  propertyId = null,
  businessId = null,
  entries,
  measurementCategories = [],
  onApply,
  readOnly = false,
  className = "",
}: Props) {
  const initialFeatures = mapFeaturesFromEntries(entries);
  const [features, setFeatures] = useState<AerialMapFeature[]>(initialFeatures);
  const [activePoints, setActivePoints] = useState<LatLng[]>([]);
  const [drawMode, setDrawMode] = useState<"area" | "length" | "boundary">("area");
  const [isDrawing, setIsDrawing] = useState(false);
  const [imageryMode, setImageryMode] = useState<AerialImageryMode>("current");
  const [center, setCenter] = useState<LatLng | null>(null);
  const [searching, setSearching] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [imageryError, setImageryError] = useState(false);
  const [checkingImagery, setCheckingImagery] = useState(false);
  const [coverageVerifiedSource, setCoverageVerifiedSource] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [featureLabel, setFeatureLabel] = useState("");
  const [featureCategory, setFeatureCategory] = useState("lawn");
  const [editFeatureLabel, setEditFeatureLabel] = useState("");
  const [editFeatureCategory, setEditFeatureCategory] = useState("");
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null);
  const [hiddenCategories, setHiddenCategories] = useState<string[]>([]);
  const [detectedPolygons, setDetectedPolygons] = useState<LatLng[][]>([]);
  const propertyAddress = addressString(address);
  const stateImagery = getStateImagerySource(address.state);
  const imagerySelection = resolveAerialImagerySelection(imageryMode, stateImagery);
  const selectedImageryMode = imagerySelection.mode;
  const selectedStateImagery = imagerySelection.stateSource;
  const verifiedGeometrySource = selectedImageryMode === "state"
    ? selectedStateImagery?.geometrySource ?? null
    : null;
  const canStartMapGeometry = !readOnly && verifiedGeometrySource != null && propertyId != null && businessId != null;
  const canSaveMapGeometry = canStartMapGeometry
    && coverageVerifiedSource === verifiedGeometrySource
    && !imageryError;
  const reportImageryError = useCallback(() => {
    setImageryError(true);
    setCoverageVerifiedSource(null);
    setIsDrawing(false);
    setMessage("Verified imagery tiles are unavailable. Map drawing and saving are stopped; manual measurements remain available.");
  }, []);
  const lastAutoLocateKey = useRef("");
  const savedEntriesSignature = JSON.stringify(entries.map(entry => ({
    id: entry.id,
    geometry: entry.geometry,
    notes: entry.notes,
    label: entry.label,
    category: entry.category,
    kind: entry.kind,
  })));
  const [appliedSignature, setAppliedSignature] = useState(() => featureSignature(initialFeatures));

  useEffect(() => {
    setImageryError(false);
    setCoverageVerifiedSource(null);
  }, [imageryMode]);

  useEffect(() => {
    setCoverageVerifiedSource(null);
    setImageryError(false);
  }, [businessId, propertyId]);

  useEffect(() => {
    const restored = mapFeaturesFromEntries(entries);
    setFeatures(restored);
    setAppliedSignature(featureSignature(restored));
    setActivePoints([]);
    setIsDrawing(false);
    setSelectedFeatureId(null);
  }, [savedEntriesSignature]);

  const mapSignature = useMemo(() => featureSignature(features), [features]);
  const categories = useMemo(() => [...new Set([
    ...measurementCategories,
    ...features.map(feature => feature.category),
    "lawn",
    "driveway",
    "parking",
    "sidewalk",
    "building",
    "landscaping",
    "mulch",
    "gravel",
    "fence",
  ].filter(Boolean))].sort((left, right) => left.localeCompare(right)), [features, measurementCategories]);
  const visibleFeatures = features.filter(feature => !hiddenCategories.includes(feature.category));
  const selectedFeature = features.find(feature => feature.id === selectedFeatureId);
  useEffect(() => {
    setEditFeatureLabel(selectedFeature?.label ?? "");
    setEditFeatureCategory(selectedFeature?.category ?? "");
  }, [selectedFeatureId, selectedFeature?.label, selectedFeature?.category]);

  const locateProperty = useCallback(async () => {
    if (!propertyAddress) {
      setMessage("Enter the property address above before locating it on the map.");
      return;
    }
    setSearching(true);
    setMessage("");
    try {
      const params = new URLSearchParams();
      if (address.street) params.set("street", address.street);
      if (address.city) params.set("city", address.city);
      if (address.state) params.set("state", address.state);
      if (address.zip) params.set("postalcode", address.zip);
      const response = await fetch(`${BASE}/api/geocode?${params}`);
      if (!response.ok) throw new Error(`Address search failed (${response.status}).`);
      const results = await response.json() as Array<{ lat: string; lon: string }>;
      const first = results[0];
      if (!first || !Number.isFinite(Number(first.lat)) || !Number.isFinite(Number(first.lon))) {
        throw new Error("Address not found. Check the property address and try again.");
      }
      setCenter([Number(first.lat), Number(first.lon)]);
      setMessage("Map centered on the property. Check the imagery date and outline before saving.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not locate the property.");
    } finally {
      setSearching(false);
    }
  }, [address, propertyAddress]);

  useEffect(() => {
    if (!autoLocateKey || autoLocateKey === lastAutoLocateKey.current || !address.street || (!address.city && !address.zip)) return;
    lastAutoLocateKey.current = autoLocateKey;
    void locateProperty();
  }, [address.city, address.street, address.zip, autoLocateKey, locateProperty]);

  async function detectLot() {
    if (!center) {
      setMessage("Locate the property on the map first.");
      return;
    }
    setDetecting(true);
    setMessage("");
    try {
      const response = await fetch(`${BASE}/api/aerial/detect?lat=${center[0]}&lng=${center[1]}`);
      if (!response.ok) throw new Error(`Boundary lookup failed (${response.status}).`);
      const data = await response.json() as { polygons?: LatLng[][] };
      if (!data.polygons?.length) {
        setMessage("No mapped lot boundary was found. Draw the area manually instead.");
        return;
      }
      setDetectedPolygons(data.polygons);
      setMessage("OpenStreetMap found a boundary candidate. It is view-only; draw the verified outline before saving measurements.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Boundary lookup failed. Draw the area manually.");
    } finally {
      setDetecting(false);
    }
  }

  async function startDrawing(mode: "area" | "length" | "boundary") {
    if (!canStartMapGeometry || !verifiedGeometrySource || !propertyId || !businessId) {
      setMessage("Select a saved property and an eligible state imagery layer first. Manual measurements remain available.");
      return;
    }
    if (imageryError) {
      setMessage("This imagery layer failed to load. Explicitly select a working layer before drawing; no fallback is used.");
      return;
    }
    if (!center) {
      setMessage("Locate the property on the map before checking imagery coverage.");
      return;
    }
    setCheckingImagery(true);
    setCoverageVerifiedSource(null);
    setMessage("Checking the exact imagery layer and property coverage…");
    try {
      await validatePropertyMeasurementGeometry(propertyId, {
        businessId,
        geometrySource: verifiedGeometrySource,
        point: [center[1], center[0]],
      });
      setImageryError(false);
      setCoverageVerifiedSource(verifiedGeometrySource);
      setDrawMode(mode);
      setActivePoints([]);
      setIsDrawing(true);
      setMessage(mode === "length"
        ? "Coverage verified. Click along the line, then finish with at least two points."
        : mode === "boundary"
          ? "Coverage verified. Click around the whole property, then finish with at least three points."
          : "Coverage verified. Click around the service area, then finish with at least three points.");
    } catch (error) {
      setCoverageVerifiedSource(null);
      setMessage(error instanceof Error
        ? error.message
        : "The selected imagery layer could not be verified. Drawing and saving are stopped; use manual measurements.");
    } finally {
      setCheckingImagery(false);
    }
  }

  async function finishDrawing() {
    const minimum = drawMode === "length" ? 2 : 3;
    if (activePoints.length < minimum) {
      setMessage(`Add at least ${minimum} points before finishing this ${drawMode === "length" ? "line" : "area"}.`);
      return;
    }
    const kind = drawMode === "length" ? "length" : "area";
    if (kind === "area") {
      if (squareFeet(activePoints) <= 0) {
        setMessage("This area outline is invalid. Remove repeated points and avoid crossing the boundary, then try again.");
        return;
      }
    }
    const isBoundary = drawMode === "boundary";
    const category = isBoundary ? "property_boundary" : featureCategory.trim();
    if (!isBoundary && !category) {
      setMessage("Enter a measurement category before saving this feature.");
      return;
    }
    const index = features.filter(feature => feature.category === category).length;
    const label = isBoundary
      ? "Whole property"
      : featureLabel.trim() || `${category.replaceAll("_", " ")} ${index + 1}`;
    const colorIndex = Math.max(0, categories.indexOf(category));
    const color = isBoundary ? "#facc15" : AREA_COLORS[colorIndex % AREA_COLORS.length];
    const id = globalThis.crypto.randomUUID();
    const entry: PropertyMeasurementEntry = {
      id,
      label,
      category,
      kind,
      quantity: kind === "area" ? squareFeet(activePoints) : lengthFeet(activePoints),
      unit: kind === "area" ? "sq_ft" : "ft",
      role: isBoundary ? "property_boundary" : "service_region",
      geometry: measurementGeometryFromPoints(kind, activePoints),
      color,
      measurementMethod: "map_trace",
      geometryMethod: "map_drawn",
      geometrySource: verifiedGeometrySource ?? undefined,
    };
    if (!propertyId || !businessId || !verifiedGeometrySource) {
      setCoverageVerifiedSource(null);
      setMessage("A saved property and verified imagery layer are required. This outline was not saved.");
      return;
    }
    setCheckingImagery(true);
    setMessage("Checking coverage and validating the drawn outline…");
    let canonicalEntry: PropertyMeasurementEntry;
    try {
      const validation = await validatePropertyMeasurementGeometry(propertyId, {
        businessId,
        geometrySource: verifiedGeometrySource,
        entry,
      });
      if (!validation.entry) throw new Error("The server did not return a validated measurement.");
      canonicalEntry = validation.entry;
    } catch (error) {
      setCoverageVerifiedSource(null);
      setIsDrawing(false);
      setMessage(error instanceof Error
        ? `${error.message} The outline was not added. Manual measurements remain available.`
        : "Imagery coverage or geometry validation failed. The outline was not added.");
      setCheckingImagery(false);
      return;
    }
    setCheckingImagery(false);
    const feature: AerialMapFeature = {
      id,
      label,
      category,
      kind,
      role: isBoundary ? "property_boundary" : "service_region",
      color,
      points: activePoints,
      entry: canonicalEntry,
    };
    setFeatures(current => [...current, feature]);
    setSelectedFeatureId(id);
    setActivePoints([]);
    setIsDrawing(false);
    setFeatureLabel("");
    setMessage(isBoundary
      ? "Whole-property boundary added separately from billable service areas."
      : "Feature validated by the server and added. Add more areas or lines, then save a new revision.");
  }

  function applyMeasurements() {
    if (!canSaveMapGeometry) {
      setMessage("Map geometry cannot be saved from this imagery layer.");
      return;
    }
    if (features.some(feature => feature.kind === "area" && squareFeet(feature.points) <= 0)) {
      setMessage("One or more area outlines are invalid. Clear or redraw them before adding measurements.");
      return;
    }
    const result: AerialMapResult = features.map(feature => {
      const currentPoints = feature.entry.geometry
        ? pointsFromMeasurementGeometry(feature.entry.geometry)
        : null;
      const geometryChanged = currentPoints != null && JSON.stringify(currentPoints) !== JSON.stringify(feature.points);
      const legacyGeometry = feature.entry.notes?.startsWith("aerial-map-geometry:");
      if (!geometryChanged && legacyGeometry) return feature.entry;
      if (!geometryChanged && feature.entry.geometry) return feature.entry;
      const geometry = measurementGeometryFromPoints(feature.kind, feature.points);
      return {
        ...feature.entry,
        id: feature.entry.id ?? feature.id,
        label: feature.label,
        category: feature.category,
        kind: feature.kind,
        quantity: feature.kind === "area" ? squareFeet(feature.points) : lengthFeet(feature.points),
        unit: feature.entry.unit || (feature.kind === "area" ? "sq_ft" : "ft"),
        role: feature.role,
        geometry,
        color: feature.color,
        measurementMethod: "map_trace",
        geometryMethod: "map_drawn",
        measuredAt: geometryChanged ? undefined : feature.entry.measuredAt,
        geometrySource: verifiedGeometrySource ?? undefined,
      };
    });
    onApply(result);
    setAppliedSignature(mapSignature);
    setMessage("Map features added to this revision. Server-validated quantities are applied when you save.");
  }

  return (
    <section className={`overflow-hidden rounded-xl border bg-card shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3 sm:gap-3 sm:p-5">
        <div>
          <h2 className="text-lg font-semibold">Map measurements</h2>
          <p data-testid="text-map-property" className="mt-1 truncate text-sm font-medium">{propertyLabel}</p>
          <p data-testid="text-map-address" className="truncate text-xs text-muted-foreground sm:text-sm">{propertyAddress || "Enter or select a property address to locate it."}</p>
          {associationLabel && <p data-testid="text-map-association" className="mt-1 hidden text-xs text-muted-foreground sm:block">{associationLabel}</p>}
          <p className="mt-2 hidden text-sm text-muted-foreground sm:block">
            {readOnly
              ? "Saved property features and layers. Viewing does not change a measurement revision."
              : "Add named features to the next immutable property measurement revision."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm font-medium">
            <span>Map imagery</span>
            <select
              aria-label="Map imagery"
              data-testid="select-map-imagery"
              className="min-h-9 max-w-[230px] rounded border bg-background px-2 font-normal"
              value={selectedImageryMode}
              onChange={event => {
                setImageryError(false);
                setImageryMode(event.target.value as AerialImageryMode);
              }}
            >
              <option value="current">Current aerial imagery</option>
              <option value="state" disabled={!stateImagery}>{stateImagery?.optionLabel ?? "State imagery unavailable"}</option>
              <option value="street">Street map</option>
            </select>
          </label>
          <button type="button" disabled={searching || !propertyAddress} className="min-h-11 rounded-md border px-3 text-sm font-medium disabled:opacity-50" onClick={() => void locateProperty()}>
            {searching ? "Finding property…" : "Find property"}
          </button>
          {!readOnly && <button type="button" disabled={!center || detecting} className="min-h-11 rounded-md border px-3 text-sm font-medium disabled:opacity-50" onClick={() => void detectLot()}>
            {detecting ? "Looking for boundary…" : "Detect lot boundary"}
          </button>}
          {!readOnly && (
            <>
              <label className="flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm font-medium">
                <span>Category</span>
                <input
                  data-testid="input-measurement-category"
                  className="min-h-9 w-32 rounded border bg-background px-2 font-normal"
                  value={featureCategory}
                  list={`measurement-categories-${stateImagery?.stateCode ?? "none"}`}
                  onChange={event => setFeatureCategory(event.target.value)}
                  placeholder="e.g. lawn"
                />
                <datalist id={`measurement-categories-${stateImagery?.stateCode ?? "none"}`}>
                  {categories.map(category => <option key={category} value={category} />)}
                </datalist>
              </label>
              <label className="flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm font-medium">
                <span>Name</span>
                <input
                  data-testid="input-measurement-name"
                  className="min-h-9 w-36 rounded border bg-background px-2 font-normal"
                  value={featureLabel}
                  onChange={event => setFeatureLabel(event.target.value)}
                  placeholder="Optional"
                />
              </label>
            </>
          )}
          {!readOnly && <button type="button" disabled={!canStartMapGeometry || isDrawing || checkingImagery} className="min-h-11 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50" onClick={() => void startDrawing("area")}>
            {checkingImagery ? "Checking…" : "Draw area"}
          </button>}
          {!readOnly && <button type="button" disabled={!canStartMapGeometry || isDrawing || checkingImagery} className="min-h-11 rounded-md border px-3 text-sm font-medium disabled:opacity-50" onClick={() => void startDrawing("length")}>
            Measure length
          </button>}
          {!readOnly && <button type="button" disabled={!canStartMapGeometry || isDrawing || checkingImagery} className="min-h-11 rounded-md border border-amber-500/60 px-3 text-sm font-medium disabled:opacity-50" onClick={() => void startDrawing("boundary")}>
            Draw property boundary
          </button>}
        </div>
        {selectedImageryMode === "state" && stateImagery && (
          <p role="status" data-testid="status-state-imagery" className="basis-full rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            <strong>{stateImagery.name}:</strong> {stateImagery.details}. {stateImagery.coverageNote}
            {checkingImagery
              ? " The server is checking this exact layer before drawing."
              : canSaveMapGeometry
              ? " Coverage was checked; each completed outline is checked again by the server before it can be added."
              : imageryError
                ? " Imagery verification failed, so drawing and saving are stopped. Retry explicitly or use manual measurements."
                : canStartMapGeometry
                  ? " Verify this exact layer and property coverage before drawing."
                  : " Save map geometry only after selecting a saved property and approved layer."}
          </p>
        )}
        {selectedImageryMode === "state" && !stateImagery && (
          <p role="alert" data-testid="status-state-imagery-unavailable" className="basis-full rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            No approved state imagery layer is configured for this property. No other imagery is loaded automatically; choose a viewing layer or use manual/on-site measurements.
          </p>
        )}
        {selectedImageryMode !== "state" && !readOnly && (
          <p role="status" data-testid="status-view-only-imagery" className="basis-full rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            This imagery is view-only for saved measurements. Choose verified Kentucky or Indiana imagery to draw, or enter manual/on-site measurements below.
          </p>
        )}
      </div>

      <div className="relative">
        {imageryError && (
          <p role="alert" data-testid="status-imagery-load-error" className="absolute left-3 right-3 top-3 z-[1000] rounded-md border border-amber-500/60 bg-background/95 px-3 py-2 text-xs shadow">
            This imagery did not load. No alternate provider was selected. Retry or choose another layer explicitly; map-derived geometry remains disabled unless the selected source is verified.
          </p>
        )}
        <MapContainer center={DEFAULT_CENTER} zoom={14} style={{ width: "100%", height: "min(70vh, 680px)", minHeight: "320px" }} zoomControl>
          {selectedImageryMode === "street" ? (
            <TileLayer url={OSM_URL} attribution={OSM_ATTRIBUTION} maxZoom={20} eventHandlers={{ tileerror: reportImageryError }} />
          ) : selectedImageryMode === "state" && selectedStateImagery ? (
            selectedStateImagery.kind === "tiled" ? (
              <TileLayer
                url={selectedStateImagery.url}
                attribution={selectedStateImagery.attribution}
                maxZoom={20}
                maxNativeZoom={selectedStateImagery.maxNativeZoom}
                zIndex={2}
                eventHandlers={{ tileerror: reportImageryError }}
              />
            ) : (
              <ArcGisImageLayer source={selectedStateImagery} onTileError={reportImageryError} />
            )
          ) : selectedImageryMode === "state" ? null : (
            <TileLayer url={ESRI_URL} attribution={ESRI_ATTRIBUTION} maxZoom={20} eventHandlers={{ tileerror: reportImageryError }} />
          )}
          <FlyTo center={center} zoom={19} />
          <DrawClicks active={isDrawing && canSaveMapGeometry && !checkingImagery} onPoint={point => setActivePoints(current => [...current, point])} />
          {visibleFeatures.map(feature => {
            const selected = feature.id === selectedFeatureId;
            const style = {
              color: feature.color,
              fillColor: feature.color,
              fillOpacity: feature.role === "property_boundary" ? 0.05 : selected ? 0.38 : 0.2,
              weight: selected ? 4 : 2,
              dashArray: feature.role === "property_boundary" ? "7 5" : undefined,
            };
            return feature.kind === "area" ? (
              <Polygon
                key={feature.id}
                positions={feature.points}
                pathOptions={style}
                eventHandlers={{ click: () => setSelectedFeatureId(feature.id) }}
              />
            ) : (
              <Polyline
                key={feature.id}
                positions={feature.points}
                pathOptions={{ color: feature.color, weight: selected ? 6 : 4 }}
                eventHandlers={{ click: () => setSelectedFeatureId(feature.id) }}
              />
            );
          })}
          {detectedPolygons.map((points, index) => (
            <Polygon
              key={`detected-${index}`}
              positions={points}
              pathOptions={{ color: "#facc15", fillOpacity: 0.04, weight: 2, dashArray: "5 5" }}
            />
          ))}
          {activePoints.length > 1 && <Polyline positions={activePoints} pathOptions={{ color: "#f59e0b", weight: 3, dashArray: "6 5" }} />}
          {selectedFeature && selectedFeature.points.map((point, index) => (
            <Marker
              key={`selected-vertex-${selectedFeature.id}-${index}`}
              position={point}
              icon={VERTEX_ICON}
              draggable={canSaveMapGeometry}
              eventHandlers={{
                dragend(event) {
                  const { lat, lng } = (event.target as L.Marker).getLatLng();
                  setFeatures(current => current.map(feature => feature.id === selectedFeature.id
                    ? { ...feature, points: feature.points.map((item, pointIndex) => pointIndex === index ? [lat, lng] : item) }
                    : feature));
                },
              }}
            />
          ))}
          {activePoints.map((point, index) => (
            <Marker
              key={`point-${index}`}
              position={point}
              icon={VERTEX_ICON}
              draggable={canSaveMapGeometry && !checkingImagery}
              eventHandlers={{
                dragend(event) {
                  const { lat, lng } = (event.target as L.Marker).getLatLng();
                  setActivePoints(current => current.map((item, pointIndex) => pointIndex === index ? [lat, lng] : item));
                },
              }}
            />
          ))}
        </MapContainer>
        {isDrawing && (
          <div className="absolute bottom-3 left-1/2 z-[1000] flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-lg bg-background/95 p-2 shadow-lg">
            <span className="px-2 text-sm">{drawMode === "area" ? `${activePoints.length} points · need 3` : `${activePoints.length} points · need 2`}</span>
            <button type="button" disabled={checkingImagery || !activePoints.length} className="min-h-10 rounded-md border px-3 text-sm disabled:opacity-50" onClick={() => setActivePoints(points => points.slice(0, -1))}>Undo point</button>
            <button type="button" disabled={checkingImagery} className="min-h-10 rounded-md border px-3 text-sm disabled:opacity-50" onClick={() => { setActivePoints([]); setIsDrawing(false); setMessage("Drawing cancelled."); }}>Cancel</button>
            <button type="button" disabled={checkingImagery || activePoints.length < (drawMode === "area" ? 3 : 2)} className="min-h-10 rounded-md bg-primary px-3 text-sm text-primary-foreground disabled:opacity-50" onClick={() => void finishDrawing}>{checkingImagery ? "Verifying…" : "Finish drawing"}</button>
          </div>
        )}
      </div>

      <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="min-w-0">
          {message && <p role="status" className="mb-3 rounded-md bg-muted/50 px-3 py-2 text-sm">{message}</p>}
          <section aria-label="Layers and measurements" className="rounded-lg border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
              <div>
                <h3 className="text-sm font-semibold">Layers &amp; measurements</h3>
                <p className="text-xs text-muted-foreground">{features.length} saved feature{features.length === 1 ? "" : "s"}</p>
              </div>
              {categories.some(category => hiddenCategories.includes(category)) && (
                <button type="button" className="min-h-9 rounded-md border px-3 text-xs font-medium" onClick={() => setHiddenCategories([])}>
                  Show all layers
                </button>
              )}
            </div>
            {features.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">
                {readOnly ? "No geometry is saved in this revision." : "Choose a verified state imagery layer to draw the property boundary and service areas."}
              </p>
            ) : (
              <div className="divide-y">
                {categories.filter(category => features.some(feature => feature.category === category)).map(category => {
                  const categoryFeatures = features.filter(feature => feature.category === category);
                  const isVisible = !hiddenCategories.includes(category);
                  const squareFeetTotal = categoryFeatures
                    .filter(feature => feature.kind === "area" && feature.role !== "property_boundary")
                    .reduce((total, feature) => total + featureAreaSquareFeet(feature), 0);
                  const propertyBoundarySquareFeet = categoryFeatures
                    .filter(feature => feature.kind === "area" && feature.role === "property_boundary")
                    .reduce((total, feature) => total + featureAreaSquareFeet(feature), 0);
                  const feetTotal = categoryFeatures
                    .filter(feature => feature.kind === "length")
                    .reduce((total, feature) => total + featureLengthFeet(feature), 0);
                  const isBoundary = categoryFeatures.every(feature => feature.role === "property_boundary");
                  return (
                    <div key={category} className="p-3">
                      <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
                        <input
                          type="checkbox"
                          aria-label={`Show ${category} layer`}
                          checked={isVisible}
                          onChange={() => setHiddenCategories(current => isVisible
                            ? [...current, category]
                            : current.filter(item => item !== category))}
                        />
                        <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: categoryFeatures[0]?.color }} />
                        <span className="min-w-0 flex-1 truncate">{category.replaceAll("_", " ")}</span>
                        <span className="text-xs font-normal text-muted-foreground">{categoryFeatures.length} feature{categoryFeatures.length === 1 ? "" : "s"}</span>
                        {squareFeetTotal > 0 && <span className="text-xs text-muted-foreground">{Math.round(squareFeetTotal).toLocaleString()} sq ft</span>}
                        {propertyBoundarySquareFeet > 0 && (
                          <span className="text-xs text-muted-foreground">
                            {(propertyBoundarySquareFeet / 43_560).toFixed(2)} acres · {Math.round(propertyBoundarySquareFeet).toLocaleString()} sq ft
                          </span>
                        )}
                        {feetTotal > 0 && <span className="text-xs text-muted-foreground">{Math.round(feetTotal).toLocaleString()} ft</span>}
                        {isBoundary && categoryFeatures[0]?.kind === "area" && (
                          <span className="text-xs font-medium text-amber-700 dark:text-amber-300">Non-billable boundary</span>
                        )}
                      </label>
                      <div className="mt-1 space-y-1 pl-6">
                        {categoryFeatures.map(feature => {
                          const quantity = feature.kind === "area"
                            ? featureAreaSquareFeet(feature)
                            : featureLengthFeet(feature);
                          const perimeter = feature.kind === "area" ? featurePerimeterFeet(feature) : null;
                          return (
                            <div key={feature.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs ${selectedFeatureId === feature.id ? "bg-primary/10" : "hover:bg-muted/50"}`}>
                              <button type="button" className="min-h-9 min-w-0 flex-1 truncate text-left font-medium" onClick={() => setSelectedFeatureId(feature.id)}>
                                {feature.label}
                                <span className="ml-2 font-normal text-muted-foreground">
                                  {Math.round(quantity).toLocaleString()} {feature.kind === "area" ? "sq ft" : "ft"}
                                  {perimeter != null ? ` · ${Math.round(perimeter).toLocaleString()} ft perimeter` : ""}
                                </span>
                              </button>
                              {feature.entry.measurementMethod === "map_trace" && (
                                <details className="basis-full pl-2 text-[11px] text-muted-foreground">
                                  <summary className="min-h-8 cursor-pointer pt-1">
                                    Imagery provenance
                                    {feature.entry.sourceEligibility === "verified_for_geometry"
                                      ? " · verified"
                                      : feature.entry.measuredAt ? " · legacy details not recorded" : " · pending verification"}
                                  </summary>
                                  <dl className="grid gap-1 break-all pb-2 pl-2">
                                    <div><dt className="inline font-semibold">Provider: </dt><dd className="inline">{feature.entry.geometryProvider ?? "Not recorded on this revision"}</dd></div>
                                    <div><dt className="inline font-semibold">Source ID: </dt><dd className="inline">{feature.entry.geometrySource ?? "Not recorded on this revision"}</dd></div>
                                    <div><dt className="inline font-semibold">Exact layer: </dt><dd className="inline">{feature.entry.geometryLayer ?? "Not recorded on this revision"}</dd></div>
                                    <div><dt className="inline font-semibold">Capture date: </dt><dd className="inline">{feature.entry.imageryCaptureDateStatus === "unknown"
                                      ? "Unknown — not provided by the imagery source"
                                      : feature.entry.imageryCaptureDates?.length
                                        ? feature.entry.imageryCaptureDates.join(", ")
                                        : "Not recorded on this revision"}</dd></div>
                                    <div><dt className="inline font-semibold">Capture year / period: </dt><dd className="inline">{feature.entry.imageryCaptureYears?.length
                                      ? feature.entry.imageryCaptureYears.join(", ")
                                      : feature.entry.imageryCollectionPeriod ?? "Not recorded on this revision"}</dd></div>
                                    <div><dt className="inline font-semibold">Source resolution: </dt><dd className="inline">{feature.entry.sourceResolution ?? "Not provided by the imagery source"}</dd></div>
                                    <div><dt className="inline font-semibold">Measurement date: </dt><dd className="inline">{feature.entry.measuredAt ? new Date(feature.entry.measuredAt).toLocaleString() : "Not recorded on this revision"}</dd></div>
                                    <div><dt className="inline font-semibold">Geometry method: </dt><dd className="inline">{feature.entry.geometryMethod === "map_drawn" || feature.entry.measurementMethod === "map_trace" ? "Map-drawn" : "Not recorded on this revision"}</dd></div>
                                    <div><dt className="inline font-semibold">Eligibility: </dt><dd className="inline">{feature.entry.sourceEligibility === "verified_for_geometry"
                                      ? `Approved for saved geometry${feature.entry.sourceVerifiedAt ? ` · checked ${new Date(feature.entry.sourceVerifiedAt).toLocaleString()}` : ""}`
                                      : feature.entry.measuredAt ? "Not recorded on this revision" : "Server verification pending"}</dd></div>
                                  </dl>
                                </details>
                              )}
                              {!readOnly && (
                                <button
                                  type="button"
                                  className="min-h-9 rounded-md border px-2 text-xs"
                                  aria-label={`Remove ${feature.label} from this revision`}
                                  onClick={() => {
                                    setFeatures(current => current.filter(item => item.id !== feature.id));
                                    if (selectedFeatureId === feature.id) setSelectedFeatureId(null);
                                  }}
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          {!readOnly && selectedFeature && (
            <section aria-label="Edit selected measurement" className="mt-3 grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto]">
              <label className="text-xs font-medium">
                Feature name
                <input className="mt-1 min-h-10 w-full rounded-md border bg-background px-3 text-sm" value={editFeatureLabel} onChange={event => setEditFeatureLabel(event.target.value)} />
              </label>
              <label className="text-xs font-medium">
                Category
                <input
                  className="mt-1 min-h-10 w-full rounded-md border bg-background px-3 text-sm"
                  value={editFeatureCategory}
                  onChange={event => setEditFeatureCategory(event.target.value)}
                  disabled={selectedFeature.role === "property_boundary"}
                />
              </label>
              <button
                type="button"
                className="min-h-10 self-end rounded-md border px-3 text-sm font-medium"
                onClick={() => {
                  if (!editFeatureLabel.trim() || !editFeatureCategory.trim()) {
                    setMessage("Enter both a feature name and category.");
                    return;
                  }
                  setFeatures(current => current.map(feature => feature.id === selectedFeature.id
                    ? {
                      ...feature,
                      label: editFeatureLabel.trim(),
                      category: selectedFeature.role === "property_boundary" ? "property_boundary" : editFeatureCategory.trim(),
                    }
                    : feature));
                }}
              >
                Update feature
              </button>
            </section>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Map-derived geometry is saved only from verified Kentucky or Indiana imagery. Current aerial, street imagery, and detected OSM outlines are view-only. Manual/on-site quantities remain available.
          </p>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <button
              type="button"
              disabled={!canSaveMapGeometry || mapSignature === appliedSignature}
              className="min-h-11 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              onClick={applyMeasurements}
            >
              {mapSignature === appliedSignature ? "Map features up to date" : "Add features to revision"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
