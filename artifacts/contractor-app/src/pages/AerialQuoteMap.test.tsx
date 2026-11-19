import { describe, expect, it } from "vitest";
import {
  aerialMapGeometryNote,
  getAerialMapGeometryJson,
  mapFeaturesFromEntries,
  measurementGeometryFromPoints,
  pointsFromMeasurementGeometry,
} from "./aerialQuoteMapUtils";

describe("aerial map measurement geometry", () => {
  it("keeps polygon and line outlines with their saved measurement entries", () => {
    const polygon = [[37.77, -87.11], [37.771, -87.11], [37.771, -87.109]] as [number, number][];
    const line = [[37.77, -87.11], [37.771, -87.109]] as [number, number][];

    const restored = JSON.parse(getAerialMapGeometryJson([
      { notes: aerialMapGeometryNote("area", polygon) },
      { notes: aerialMapGeometryNote("length", line) },
    ]));

    expect(restored).toEqual({ polygons: [polygon], lines: [line] });
  });

  it("ignores malformed or unrelated entry notes", () => {
    const restored = JSON.parse(getAerialMapGeometryJson([
      { notes: "ordinary measurement note" },
      { notes: "aerial-map-geometry:{not-json" },
    ]));

    expect(restored).toEqual({ polygons: [], lines: [] });
  });

  it("round-trips saved polygon and line geometry using GeoJSON coordinates", () => {
    const area = [[37.77, -87.11], [37.771, -87.11], [37.771, -87.109]] as [number, number][];
    const line = [[37.77, -87.11], [37.771, -87.109]] as [number, number][];
    const areaGeometry = measurementGeometryFromPoints("area", area);
    const lineGeometry = measurementGeometryFromPoints("length", line);

    expect(areaGeometry.type).toBe("Polygon");
    expect(pointsFromMeasurementGeometry(areaGeometry)).toEqual(area);
    expect(lineGeometry.type).toBe("LineString");
    expect(pointsFromMeasurementGeometry(lineGeometry)).toEqual(line);
  });

  it("keeps multiple service areas separate from the whole-property boundary", () => {
    const entries = [
      {
        id: "boundary",
        label: "Whole property",
        category: "property_boundary",
        kind: "area" as const,
        quantity: 10_000,
        unit: "sq_ft" as const,
        role: "property_boundary" as const,
        geometry: measurementGeometryFromPoints("area", [[37.77, -87.11], [37.771, -87.11], [37.771, -87.109]]),
      },
      ...["Front lawn", "Back lawn"].map((label, index) => ({
        id: `lawn-${index}`,
        label,
        category: "mowable_area",
        kind: "area" as const,
        quantity: 2_000,
        unit: "sq_ft" as const,
        role: "service_region" as const,
        geometry: measurementGeometryFromPoints("area", [
          [37.77 + index * 0.001, -87.11],
          [37.7705 + index * 0.001, -87.11],
          [37.7705 + index * 0.001, -87.1095],
        ]),
      })),
    ];
    const features = mapFeaturesFromEntries(entries);

    expect(features).toHaveLength(3);
    expect(features.filter(feature => feature.role === "property_boundary")).toHaveLength(1);
    expect(features.filter(feature => feature.category === "mowable_area")).toHaveLength(2);
  });
});
