import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canonicalizeMeasurementEntries,
  measurementEntriesFingerprint,
  verifyMapSourceAtPoint,
} from "./aerial-quote-geometry.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const square = {
  type: "Polygon",
  coordinates: [[
    [-87.11, 37.77],
    [-87.109, 37.77],
    [-87.109, 37.771],
    [-87.11, 37.771],
    [-87.11, 37.77],
  ]],
};

describe("canonicalizeMeasurementEntries", () => {
  it("recomputes area, perimeter, and length from server-validated geometry", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ features: [{ attributes: { Name: "N111E150_2023_Season2_3IN_cog" } }] }),
    })));
    const entries = await canonicalizeMeasurementEntries([
      {
        label: "Front lawn",
        category: "lawn",
        kind: "area",
        quantity: 1,
        unit: "sq_ft",
        measurementMethod: "map_trace",
        geometrySource: "ky_phase3",
        geometryProvider: "Untrusted browser value",
        geometryLayer: "https://unverified.example/tiles",
        geometryMethod: "uploaded_reference",
        imageryCaptureYears: ["1900"],
        imageryCaptureDateStatus: "known",
        sourceResolution: "Unknown client source",
        sourceEligibility: "verified_for_geometry",
        geometry: square,
      },
      {
        label: "Fence",
        category: "fencing",
        kind: "length",
        quantity: 1,
        unit: "ft",
        geometry: { type: "LineString", coordinates: [[-87.11, 37.77], [-87.109, 37.77]] },
      },
    ], { state: "KY" });

    expect(entries[0].quantity).toBeGreaterThan(9_000);
    expect(entries[0].perimeterQuantity).toBeGreaterThan(1_000);
    expect(entries[0].role).toBe("service_region");
    expect(entries[0].id).toMatch(/^[\da-f-]{36}$/i);
    expect(entries[0].geometryProvider).toBe("Commonwealth of Kentucky, KyFromAbove");
    expect(entries[0].geometryLayer).toContain("Ky_Imagery_Phase3_3IN_WGS84WM/MapServer/tile");
    expect(entries[0].sourceEligibility).toBe("verified_for_geometry");
    expect(entries[0].sourceVerifiedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(entries[0].imageryCollectionPeriod).toBe("2022–2024");
    expect(entries[0].imageryCaptureYears).toEqual(["2023"]);
    expect(entries[0].imageryCaptureDateStatus).toBe("unknown");
    expect(entries[0].sourceResolution).toBe("3 in");
    expect(entries[0].geometryMethod).toBe("map_drawn");
    expect(entries[1].quantity).toBeGreaterThan(250);
    expect(entries[1].geometry).toBeDefined();
    expect(entries[1].geometryMethod).toBe("manual");
  });

  it("keeps a whole-property boundary non-billable by tagging its role", async () => {
    const [boundary] = await canonicalizeMeasurementEntries([{
      label: "Whole property",
      category: "property boundary",
      kind: "area",
      quantity: 0,
      unit: "acre",
      role: "property_boundary",
      geometry: square,
    }], { state: "KY" });

    expect(boundary.role).toBe("property_boundary");
    expect(boundary.quantity).toBeGreaterThan(0);
    expect(boundary.perimeterUnit).toBe("ft");
  });

  it("rejects crossed outlines and mismatched verified state imagery", async () => {
    await expect(canonicalizeMeasurementEntries([{
      label: "Crossing area",
      category: "lawn",
      kind: "area",
      quantity: 20,
      unit: "sq_ft",
      geometry: {
        type: "Polygon",
        coordinates: [[
          [-87.11, 37.77],
          [-87.109, 37.771],
          [-87.109, 37.77],
          [-87.11, 37.771],
          [-87.11, 37.77],
        ]],
      },
    }], { state: "KY" })).rejects.toThrow("cannot cross");

    await expect(canonicalizeMeasurementEntries([{
      label: "Driveway",
      category: "pavement",
      kind: "area",
      quantity: 1,
      unit: "sq_ft",
      measurementMethod: "map_trace",
      geometrySource: "ky_phase3",
      geometry: square,
    }], { state: "IN" })).rejects.toThrow("Kentucky");
  });

  it("requires actual Indiana imagery at every sampled outline point", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      calls += 1;
      return {
        ok: true,
        json: async () => ({
          value: "NoData",
          catalogItems: { features: [] },
          catalogItemVisibilities: [],
        }),
      };
    }));

    await expect(canonicalizeMeasurementEntries([{
      label: "Parking",
      category: "parking",
      kind: "area",
      quantity: 10,
      unit: "sq_ft",
      measurementMethod: "map_trace",
      geometrySource: "indiana_current_cc0",
      geometry: {
        type: "Polygon",
        coordinates: [[
          [-86.1581, 39.7684],
          [-86.1579, 39.7684],
          [-86.1579, 39.7686],
          [-86.1581, 39.7686],
          [-86.1581, 39.7684],
        ]],
      },
    }], { state: "IN" })).rejects.toThrow("does not cover");
    expect(calls).toBeGreaterThan(0);
  });

  it("blocks Kentucky map saves when the active imagery service is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    await expect(canonicalizeMeasurementEntries([{
      label: "Lawn",
      category: "lawn",
      kind: "area",
      quantity: 1,
      unit: "sq_ft",
      measurementMethod: "map_trace",
      geometrySource: "ky_phase3",
      geometry: {
        type: "Polygon",
        coordinates: [[
          [-88.11, 38.77],
          [-88.109, 38.77],
          [-88.109, 38.771],
          [-88.11, 38.771],
          [-88.11, 38.77],
        ]],
      },
    }], { state: "KY" })).rejects.toThrow("Kentucky imagery coverage could not be checked");
  });

  it("blocks Kentucky map saves outside actual imagery footprints", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ features: [] }),
    })));
    await expect(canonicalizeMeasurementEntries([{
      label: "Lawn",
      category: "lawn",
      kind: "area",
      quantity: 1,
      unit: "sq_ft",
      measurementMethod: "map_trace",
      geometrySource: "ky_phase3",
      geometry: {
        type: "Polygon",
        coordinates: [[
          [-88.12, 38.77],
          [-88.119, 38.77],
          [-88.119, 38.771],
          [-88.12, 38.771],
          [-88.12, 38.77],
        ]],
      },
    }], { state: "KY" })).rejects.toThrow("does not cover every sampled point");
  });

  it("stores Indiana catalog years and exact imagery provenance when available", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        value: "130, 123, 108, 131",
        catalogItems: { features: [{ attributes: { Name: "in2025_18871646_3in", Image_Year: null } }] },
        catalogItemVisibilities: [1],
      }),
    })));
    const [entry] = await canonicalizeMeasurementEntries([{
      label: "Fence",
      category: "fencing",
      kind: "length",
      quantity: 0,
      unit: "ft",
      measurementMethod: "map_trace",
      geometrySource: "indiana_current_cc0",
      geometry: { type: "LineString", coordinates: [[-86.1581, 39.7684], [-86.1579, 39.7684]] },
    }], { state: "IN" });

    expect(entry.geometryProvider).toBe("Indiana Geographic Information Office");
    expect(entry.geometryLayer).toBe("https://di-ingov.img.arcgis.com/arcgis/rest/services/DynamicWebMercator/Indiana_Current_Imagery/ImageServer");
    expect(entry.imageryCaptureYears).toEqual(["2025"]);
    expect(entry.sourceResolution).toBe("3 in");
    expect(entry.imageryCaptureDateStatus).toBe("unknown");
    expect(entry.geometryMethod).toBe("map_drawn");
    expect(entry.sourceEligibility).toBe("verified_for_geometry");
    expect(entry.sourceVerifiedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it("preflights the exact state layer before map drawing starts", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ features: [{ attributes: { Name: "N111E150_2023_Season2_3IN_cog" } }] }),
    })));
    const result = await verifyMapSourceAtPoint("ky_phase3", { state: "KY" }, [-87.11, 37.77]);
    expect(result).toMatchObject({
      geometrySource: "ky_phase3",
      geometryProvider: "Commonwealth of Kentucky, KyFromAbove",
      sourceResolution: "3 in",
      imageryCaptureDateStatus: "unknown",
      sourceEligibility: "verified_for_geometry",
    });

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ features: [] }) })));
    await expect(verifyMapSourceAtPoint("ky_phase3", { state: "KY" }, [-87.12, 37.77]))
      .rejects.toThrow("does not cover every sampled point");
  });

  it("preserves legacy numeric entries and requires an available document for uploaded references", async () => {
    const [legacy] = await canonicalizeMeasurementEntries([{
      label: "Legacy lawn",
      category: "lawn",
      kind: "area",
      quantity: 2500,
      unit: "sq_ft",
    }], { state: "KY" });
    expect(legacy.geometry).toBeUndefined();
    expect(legacy.quantity).toBe(2500);

    const documentId = "bd18a624-53d0-43e7-a530-a8d502d73735";
    const [referenced] = await canonicalizeMeasurementEntries([{
      label: "Plan lawn",
      category: "lawn",
      kind: "area",
      quantity: 2500,
      unit: "sq_ft",
      geometryMethod: "uploaded_reference",
      referenceDocumentId: documentId,
    }], {
      state: "KY",
      referenceDocuments: [{ id: documentId, status: "available" }],
    });
    expect(referenced.geometry).toBeUndefined();
    expect(referenced.geometryMethod).toBe("uploaded_reference");
    expect(referenced.referenceDocumentId).toBe(documentId);
    expect(referenced.sourceEligibility).toBe("reference_only");

    await expect(canonicalizeMeasurementEntries([{
      label: "Plan lawn",
      category: "lawn",
      kind: "area",
      quantity: 2500,
      unit: "sq_ft",
      geometryMethod: "uploaded_reference",
      referenceDocumentId: documentId,
    }], { state: "KY", referenceDocuments: [{ id: documentId, status: "archived" }] }))
      .rejects.toThrow("unavailable");
  });

  it("rejects geometries outside supported coordinate and measurement limits", async () => {
    await expect(canonicalizeMeasurementEntries([{
      label: "Out-of-range area",
      category: "lawn",
      kind: "area",
      quantity: 1,
      unit: "sq_ft",
      geometry: {
        type: "Polygon",
        coordinates: [[[181, 37], [181, 37.001], [181.001, 37.001], [181, 37]]],
      },
    }], null)).rejects.toThrow();

    const tooManyPolygonPoints = Array.from({ length: 102 }, (_, index) => {
      const angle = (2 * Math.PI * index) / 101;
      return [-87.11 + Math.cos(angle) * 0.001, 37.77 + Math.sin(angle) * 0.001];
    });
    tooManyPolygonPoints[tooManyPolygonPoints.length - 1] = tooManyPolygonPoints[0];
    await expect(canonicalizeMeasurementEntries([{
      label: "Overly detailed area",
      category: "lawn",
      kind: "area",
      quantity: 1,
      unit: "sq_ft",
      geometry: { type: "Polygon", coordinates: [tooManyPolygonPoints] },
    }], { state: "KY" })).rejects.toThrow();

    await expect(canonicalizeMeasurementEntries([{
      label: "Oversized area",
      category: "site",
      kind: "area",
      quantity: 1,
      unit: "sq_ft",
      geometry: {
        type: "Polygon",
        coordinates: [[[-10, 0], [10, 0], [10, 10], [-10, 10], [-10, 0]]],
      },
    }], { state: "KY" })).rejects.toThrow("supported size");

    await expect(canonicalizeMeasurementEntries([{
      label: "Oversized line",
      category: "fencing",
      kind: "length",
      quantity: 1,
      unit: "ft",
      geometry: { type: "LineString", coordinates: [[-87, 37], [-80, 37]] },
    }], null)).rejects.toThrow("supported length");
  });

  it("compares revisions without depending on JSON object key order", () => {
    expect(measurementEntriesFingerprint([{ label: "A", geometry: { type: "LineString", coordinates: [] } }]))
      .toBe(measurementEntriesFingerprint([{ geometry: { coordinates: [], type: "LineString" }, label: "A" }]));
  });
});
