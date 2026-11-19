import { describe, expect, it } from "vitest";
import type { LatLng } from "./aerialQuoteMapUtils";
import { lengthFeet, squareFeet } from "./aerialQuoteMeasurementGeometry";

const southwest: LatLng = [38.2876, -87.1112];
const southeast: LatLng = [38.287599998674914, -87.11064123493925];
const northwest: LatLng = [38.28858680624871, -87.1112];
const northeast: LatLng = [38.28858680492361, -87.11064123493925];
const goalLineNorth: LatLng = [38.288422338540585, -87.1112];

// Fixed control coordinates generated from a 360-by-160-foot rectangle with
// an independent spherical direct-geodesic calculation at 61.2° north.
const highLatitudeSouthwest: LatLng = [61.2, -149.9];
const highLatitudeSoutheast: LatLng = [61.19999999694665, -149.89908961658514];
const highLatitudeNorthwest: LatLng = [61.20098680624872, -149.89999999999998];
const highLatitudeNortheast: LatLng = [61.20098680319537, -149.89908961658514];
const highLatitudeGoalLineNorth: LatLng = [61.2008223385406, -149.89999999999998];

describe("Aerial Quote measurement conversions", () => {
  it("returns square feet for a standard 360-by-160-foot field within one square foot", () => {
    const measured = squareFeet([southwest, northwest, northeast, southeast]);

    expect(Math.abs(measured - 57_600)).toBeLessThanOrEqual(1);
  });

  it("returns feet for the field length, width, and 300-foot goal-line spacing", () => {
    expect(Math.abs(lengthFeet([southwest, northwest]) - 360)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(lengthFeet([southwest, southeast]) - 160)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(lengthFeet([southwest, goalLineNorth]) - 300)).toBeLessThanOrEqual(0.1);
  });

  it("includes the closing edge when calculating an area's perimeter", () => {
    expect(Math.abs(lengthFeet([southwest, northwest, northeast, southeast], true) - 1_040))
      .toBeLessThanOrEqual(1);
  });

  it("keeps area and length conversions within tolerance at 61.2 degrees north", () => {
    const field = [
      highLatitudeSouthwest,
      highLatitudeNorthwest,
      highLatitudeNortheast,
      highLatitudeSoutheast,
    ];

    expect(Math.abs(squareFeet(field) - 57_600)).toBeLessThanOrEqual(1);
    expect(Math.abs(lengthFeet([highLatitudeSouthwest, highLatitudeNorthwest]) - 360))
      .toBeLessThanOrEqual(0.1);
    expect(Math.abs(lengthFeet([highLatitudeSouthwest, highLatitudeSoutheast]) - 160))
      .toBeLessThanOrEqual(0.1);
    expect(Math.abs(lengthFeet([highLatitudeSouthwest, highLatitudeGoalLineNorth]) - 300))
      .toBeLessThanOrEqual(0.1);
    expect(Math.abs(lengthFeet(field, true) - 1_040)).toBeLessThanOrEqual(1);
  });

  it("returns zero for outlines with fewer than three vertices", () => {
    expect(squareFeet([southwest, northwest])).toBe(0);
    expect(squareFeet([southwest, southwest, southwest])).toBe(0);
  });

  it("returns zero for outlines with repeated vertices", () => {
    expect(squareFeet([southwest, northwest, northwest, southeast])).toBe(0);
  });

  it("returns zero for self-crossing outlines", () => {
    const crossing: LatLng[] = [
      [38.2876, -87.1112],
      [38.2876, -87.1102],
      [38.2886, -87.1112],
      [38.2886, -87.1102],
      [38.2871, -87.1107],
    ];

    expect(squareFeet(crossing)).toBe(0);
  });

  it("returns zero for coordinates outside valid latitude and longitude ranges", () => {
    expect(squareFeet([[91, -87], [90, -86], [89, -87]])).toBe(0);
    expect(squareFeet([[38, 181], [39, 180], [37, 179]])).toBe(0);
    expect(squareFeet([[38, -87], [Number.NaN, -86], [37, -87]])).toBe(0);
  });
});
