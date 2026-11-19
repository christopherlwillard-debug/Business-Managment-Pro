import { describe, expect, it } from "vitest";
import { buildArcGisImageTileUrl, getStateImagerySource, resolveAerialImagerySelection } from "./aerialQuoteImagery";

describe("Aerial Quote imagery sources", () => {
  it("matches supported state names and abbreviations", () => {
    expect(getStateImagerySource("Kentucky")?.stateCode).toBe("KY");
    expect(getStateImagerySource(" in ")?.stateCode).toBe("IN");
    expect(getStateImagerySource("Ill.")?.stateCode).toBe("IL");
    expect(getStateImagerySource("Ohio")).toBeNull();
    expect(getStateImagerySource(null)).toBeNull();
  });

  it("only marks the verified Kentucky and Indiana imagery eligible for saved geometry", () => {
    expect(getStateImagerySource("KY")?.geometrySource).toBe("ky_phase3");
    expect(getStateImagerySource("KY")?.coverageVerification).toBe("statewide");
    expect(getStateImagerySource("KY")?.provider).toBe("Commonwealth of Kentucky, KyFromAbove");
    expect(getStateImagerySource("KY")?.layer).toContain("Ky_Imagery_Phase3_3IN_WGS84WM/MapServer/tile");
    expect(getStateImagerySource("KY")?.coverageNote).toContain("no automatic imagery fallback");
    expect(getStateImagerySource("IN")?.geometrySource).toBe("indiana_current_cc0");
    expect(getStateImagerySource("IN")?.coverageVerification).toBe("per_geometry");
    expect(getStateImagerySource("IN")?.provider).toBe("Indiana Geographic Information Office");
    expect(getStateImagerySource("IN")?.collectionPeriod).toBe("2022–2025");
    expect(getStateImagerySource("IL")?.geometrySource).toBeUndefined();
    expect(getStateImagerySource("IL")?.coverageVerification).toBe("unverified");
    expect(getStateImagerySource("IL")?.coverageNote).toContain("no automatic imagery fallback");
  });

  it("does not substitute current imagery when the selected state layer is unavailable", () => {
    expect(resolveAerialImagerySelection("state", null)).toEqual({
      mode: "state",
      stateSource: null,
    });
    expect(resolveAerialImagerySelection("street", getStateImagerySource("KY"))).toEqual({
      mode: "street",
      stateSource: null,
    });
  });

  it("builds a Web Mercator image request for one 256px map tile", () => {
    const url = new URL(buildArcGisImageTileUrl(
      "https://example.test/ImageServer",
      { x: 0, y: 0, z: 0 },
    ));

    expect(url.pathname).toBe("/ImageServer/exportImage");
    expect(url.searchParams.get("bbox")).toBe("-20037508.343,-20037508.343,20037508.343,20037508.343");
    expect(url.searchParams.get("bboxSR")).toBe("3857");
    expect(url.searchParams.get("imageSR")).toBe("3857");
    expect(url.searchParams.get("size")).toBe("256,256");
    expect(url.searchParams.get("format")).toBe("png32");
  });
});
