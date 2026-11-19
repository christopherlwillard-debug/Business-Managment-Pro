import { describe, expect, it } from "vitest";
import type { LatLng } from "./aerialQuoteMapUtils";
import { lengthFeet, squareFeet } from "./aerialQuoteMeasurementGeometry";

const southwest: LatLng = [38.2876, -87.1112];
const southeast: LatLng = [38.287599998674914, -87.11064123493925];
const northwest: LatLng = [38.28858680624871, -87.1112];
const northeast: LatLng = [38.28858680492361, -87.11064123493925];
const goalLineNorth: LatLng = [38.288422338540585, -87.1112];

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
});
