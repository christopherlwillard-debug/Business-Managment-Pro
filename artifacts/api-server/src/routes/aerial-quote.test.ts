import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { Readable } from "node:stream";

const h = vi.hoisted(() => ({
  tables: {} as Record<string, unknown>,
  businessId: 0,
  sameLegalBusiness: true,
  clientOwnerBusinessId: 11,
  client: { id: 501, name: "Client Fixture", businessId: 11 },
  property: {
    id: 101,
    businessId: 11,
    clientId: null,
    prospectId: null as number | null,
    label: "Permission Fixture",
    street: "100 Test Road",
    city: "Testville",
    state: "KY",
    zip: "40000",
    notes: null,
    referenceDocuments: [] as any[],
  },
  prospect: {
    id: 601,
    businessId: 11,
    businessLine: "business-11",
    clientId: null,
    status: "needs_measurements",
  },
  grants: [] as Array<{ businessId: number; permission: string; revokedAt: Date | null }>,
  revision: {
    id: 201,
    propertyId: 101,
    revision: 1,
    source: "manual",
    entries: [{ label: "Parking area", category: "Parking", kind: "area", quantity: 1000, unit: "sq_ft" }],
    notes: null,
    createdAt: new Date("2026-11-12T12:00:00.000Z"),
  },
  pricingProfile: {
    id: 301,
    businessId: 11,
    serviceKey: "snow_removal",
    version: 1,
    displayName: "Snow removal",
    rules: {
      components: [{
        label: "Parking lot clearing",
        category: "Snow",
        basis: "customer_rate",
        chargeType: "per_unit",
        amount: 0.1,
        measurementCategory: "Parking",
        kind: "area",
        unit: "sq_ft",
      }],
      marginMode: "none",
      marginPercent: 0,
      minimumCharge: 0,
      quantityRounding: { mode: "none", increment: 1 },
    },
    createdAt: new Date("2026-11-12T12:00:00.000Z"),
  },
  pricingProfileQueue: [] as Array<Record<string, any>>,
  requestPath: "",
  selectedTables: [] as unknown[],
  inserts: [] as unknown[],
  updates: [] as Array<{ table: unknown; values: Record<string, unknown> }>,
  activeEstimate: null as Record<string, any> | null,
  quoteEvents: [] as Array<{ id: number }>,
  objectMetadata: { size: 512, contentType: "application/pdf" } as Record<string, any>,
}));

vi.mock("@workspace/db", () => {
  const rowsFor = (table: unknown) => {
    if (table === h.tables.properties) return [h.property];
    if (table === h.tables.clients) return [h.client];
    if (table === h.tables.prospects) return [h.prospect];
    if (table === h.tables.access) {
      return h.grants.filter(grant => grant.businessId === h.businessId && grant.revokedAt === null);
    }
    if (table === h.tables.revisions) return [h.revision];
    if (table === h.tables.pricingProfiles) {
      return h.pricingProfileQueue.length ? [h.pricingProfileQueue.shift()] : [h.pricingProfile];
    }
    if (table === h.tables.estimates) {
      if (!h.activeEstimate) return [];
      if (h.requestPath.includes("/work-in-progress")
        && h.activeEstimate.template !== "Aerial Quote Work in Progress") return [];
      return [h.activeEstimate];
    }
    if (table === h.tables.quoteEvents) return h.quoteEvents;
    return [];
  };
  const db = {
    select: () => {
      let selectedTable: unknown;
      const query: any = {
        from(table: unknown) {
          selectedTable = table;
          h.selectedTables.push(table);
          return query;
        },
        where: () => query,
        orderBy: () => query,
        limit: async () => rowsFor(selectedTable),
        for: () => query,
        then: (resolve: (rows: unknown[]) => unknown, reject: (error: unknown) => unknown) =>
          Promise.resolve(rowsFor(selectedTable)).then(resolve, reject),
      };
      return query;
    },
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        h.inserts.push({ table, values });
        if (table === h.tables.estimates && (values as any).template === "Aerial Quote Work in Progress") {
          h.activeEstimate = {
            id: 701,
            createdAt: new Date("2026-11-12T12:00:00.000Z"),
            ...(values as Record<string, unknown>),
          };
        }
        return {
          returning: async () => [h.activeEstimate ?? {
              id: 701,
              createdAt: new Date("2026-11-12T12:00:00.000Z"),
              ...(values as Record<string, unknown>),
            }],
        };
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        const query: any = {
          where: () => {
            h.updates.push({ table, values });
            if (table === h.tables.access) {
              for (const grant of h.grants) {
                if (grant.businessId === 22 && grant.revokedAt === null) {
                  grant.revokedAt = values.revokedAt as Date;
                }
              }
            }
            if (table === h.tables.properties) Object.assign(h.property, values);
            if (table === h.tables.estimates && h.activeEstimate) Object.assign(h.activeEstimate, values);
            return query;
          },
          returning: async () => [table === h.tables.estimates ? h.activeEstimate : h.property],
          then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
            Promise.resolve(undefined).then(resolve, reject),
        };
        return query;
      },
    }),
    transaction: async (callback: (tx: any) => unknown) => callback(db),
  };
  return { db };
});

vi.mock("../lib/business-scope.js", () => ({
  requestedBusiness: async (req: any) => {
    const value = Number(req.query?.businessId ?? req.body?.businessId ?? 0);
    h.businessId = value;
    return value > 0 ? { id: value, slug: `business-${value}` } : null;
  },
  resolveMutationBusiness: async (req: any) => {
    const value = Number(req.body?.businessId ?? req.query?.businessId ?? 0);
    h.businessId = value;
    return value > 0
      ? { ok: true, business: { id: value, slug: `business-${value}` } }
      : { ok: false, error: "A valid businessId is required" };
  },
  sameLegalBusiness: async () => h.sameLegalBusiness,
  canonicalRecordBusiness: async () => ({
    state: "resolved",
    business: { id: h.clientOwnerBusinessId },
  }),
  invalidBusinessScope: () => false,
  hasRequestedBusiness: () => true,
  requestedBusinessReadScope: async () => null,
}));

vi.mock("./guards.js", () => ({
  getRequestUserId: () => "test-user",
}));

vi.mock("../lib/objectStorage.js", () => ({
  ObjectNotFoundError: class ObjectNotFoundError extends Error {},
  ObjectStorageService: class {
    async getObjectEntityUploadURLForSubPath() {
      return {
        uploadURL: "https://upload.test/property-document",
        objectPath: "/objects/property-reference-documents/test-document",
      };
    }
    async getObjectEntityFile() {
      return {
        getMetadata: async () => [h.objectMetadata],
        createReadStream: () => Readable.from([Buffer.alloc(512, 0x61)]),
      };
    }
  },
}));

import {
  clientsTable,
  estimatesTable,
  prospectsTable,
  prospectEventsTable,
  propertiesTable,
  propertyBusinessAccessTable,
  propertyMeasurementRevisionsTable,
  servicePricingProfileVersionsTable,
  estimateQuoteEventsTable,
} from "@workspace/db/schema";
const { default: aerialQuoteRouter } = await import("./aerial-quote");

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  h.requestPath = req.path;
  next();
});
app.use("/aerial-quote", aerialQuoteRouter);

function expectSelects(...tables: unknown[]) {
  expect(h.selectedTables).toEqual(tables);
  h.selectedTables.length = 0;
}

beforeEach(() => {
  h.tables = {
    properties: propertiesTable,
    clients: clientsTable,
    prospects: prospectsTable,
    prospectEvents: prospectEventsTable,
    access: propertyBusinessAccessTable,
    revisions: propertyMeasurementRevisionsTable,
    pricingProfiles: servicePricingProfileVersionsTable,
    estimates: estimatesTable,
    quoteEvents: estimateQuoteEventsTable,
  };
  h.businessId = 0;
  h.sameLegalBusiness = true;
  h.clientOwnerBusinessId = 11;
  h.client = { id: 501, name: "Client Fixture", businessId: 11 };
  Object.assign(h.property, {
    id: 101,
    businessId: 11,
    clientId: null,
    prospectId: null,
    label: "Permission Fixture",
    street: "100 Test Road",
    city: "Testville",
    state: "KY",
    zip: "40000",
    notes: null,
    propertyType: null,
    referenceDocuments: [],
  });
  Object.assign(h.revision, {
    id: 201,
    propertyId: 101,
    revision: 1,
    source: "manual",
    entries: [{ label: "Parking area", category: "Parking", kind: "area", quantity: 1000, unit: "sq_ft" }],
    notes: null,
    createdAt: new Date("2026-11-12T12:00:00.000Z"),
  });
  h.objectMetadata = { size: 512, contentType: "application/pdf" };
  h.grants = [];
  h.pricingProfileQueue = [];
  h.requestPath = "";
  h.selectedTables.length = 0;
  h.inserts.length = 0;
  h.updates.length = 0;
  h.activeEstimate = null;
  h.quoteEvents = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
  expect(h.selectedTables).toHaveLength(0);
});

describe("Aerial Quote property permission routes", () => {
  it("checks exact imagery eligibility before drawing without writing a revision", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ features: [{ attributes: { Name: "N111E150_2023_Season2_3IN_cog" } }] }),
    })));

    const response = await request(app)
      .post("/aerial-quote/properties/101/measurement-geometry/validate")
      .send({ businessId: 11, geometrySource: "ky_phase3", point: [-87.11, 37.77] });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      geometrySource: "ky_phase3",
      geometryProvider: "Commonwealth of Kentucky, KyFromAbove",
      imageryCaptureDateStatus: "unknown",
      imageryCaptureYears: ["2023"],
      sourceResolution: "3 in",
      sourceEligibility: "verified_for_geometry",
      entry: null,
    });
    expect(h.inserts).toHaveLength(0);
    expect(h.updates).toHaveLength(0);
    expectSelects(propertiesTable);
  });

  it("accepts server-authored provenance timestamps when saving a revision", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ features: [{ attributes: { Name: "N111E150_2023_Season2_3IN_cog" } }] }),
    })));
    const validation = await request(app)
      .post("/aerial-quote/properties/101/measurement-geometry/validate")
      .send({
        businessId: 11,
        geometrySource: "ky_phase3",
        entry: {
          label: "Front lawn",
          category: "lawn",
          kind: "area",
          quantity: 1,
          unit: "sq_ft",
          role: "service_region",
          measurementMethod: "map_trace",
          geometrySource: "ky_phase3",
          geometry: {
            type: "Polygon",
            coordinates: [[
              [-87.11, 37.77],
              [-87.109, 37.77],
              [-87.109, 37.771],
              [-87.11, 37.771],
              [-87.11, 37.77],
            ]],
          },
        },
      });
    expect(validation.status).toBe(200);
    expect(validation.body.entry.measuredAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expectSelects(propertiesTable);

    const saved = await request(app)
      .post("/aerial-quote/properties/101/measurement-revisions")
      .send({ businessId: 11, source: "manual", entries: [validation.body.entry] });

    expect(saved.status).toBe(201);
    expect(h.inserts[0]).toMatchObject({
      table: propertyMeasurementRevisionsTable,
      values: {
        propertyId: 101,
        entries: [{
          geometryMethod: "map_drawn",
          imageryCaptureDateStatus: "unknown",
          sourceResolution: "3 in",
          sourceEligibility: "verified_for_geometry",
        }],
      },
    });
    expectSelects(propertiesTable, propertiesTable, propertyMeasurementRevisionsTable);
  });

  it("denies imagery preflight without the property measure permission", async () => {
    h.grants.push({ businessId: 22, permission: "view", revokedAt: null });
    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);

    const response = await request(app)
      .post("/aerial-quote/properties/101/measurement-geometry/validate")
      .send({ businessId: 22, geometrySource: "ky_phase3", point: [-87.11, 37.77] });

    expect(response.status).toBe(404);
    expect(fetchStub).not.toHaveBeenCalled();
    expectSelects(propertiesTable, propertyBusinessAccessTable);
  });

  it("lets the owning business update property details and same-business client association", async () => {
    const response = await request(app)
      .put("/aerial-quote/properties/101")
      .send({
        businessId: 11,
        clientId: 501,
        label: "Updated Property",
        street: "200 Updated Road",
        city: "Owensboro",
        state: "KY",
        zip: "42301",
        notes: "Updated notes",
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: 101,
      businessId: 11,
      clientId: 501,
      label: "Updated Property",
      street: "200 Updated Road",
      city: "Owensboro",
      state: "KY",
      zip: "42301",
      notes: "Updated notes",
      accessPermission: "manage",
    });
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0]).toMatchObject({
      table: propertiesTable,
      values: { clientId: 501, label: "Updated Property", street: "200 Updated Road" },
    });
    expect(h.updates[0]?.values).not.toHaveProperty("propertyType");
    expectSelects(propertiesTable, clientsTable);
  });

  it("saves an explicit property type without changing legacy untyped records implicitly", async () => {
    const response = await request(app)
      .put("/aerial-quote/properties/101")
      .send({
        businessId: 11,
        clientId: null,
        label: "Commercial Site",
        propertyType: "  Commercial  ",
      });

    expect(response.status).toBe(200);
    expect(response.body.propertyType).toBe("Commercial");
    expect(h.updates[0]).toMatchObject({
      table: propertiesTable,
      values: { propertyType: "Commercial" },
    });
    expectSelects(propertiesTable);
  });

  it("allows a shared division to edit only with an active manage grant", async () => {
    h.grants.push({ businessId: 22, permission: "manage", revokedAt: null });

    const response = await request(app)
      .put("/aerial-quote/properties/101")
      .send({
        businessId: 22,
        clientId: null,
        label: "Managed Property",
        street: null,
        city: null,
        state: null,
        zip: null,
        notes: null,
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: 101, label: "Managed Property", accessPermission: "manage" });
    expect(h.updates).toHaveLength(1);
    expectSelects(propertiesTable, propertyBusinessAccessTable);
  });

  it("denies shared edits without manage and after a manage grant is revoked", async () => {
    h.grants.push({ businessId: 22, permission: "estimate", revokedAt: null });

    const denied = await request(app)
      .put("/aerial-quote/properties/101")
      .send({ businessId: 22, label: "Must Not Save" });
    expect(denied.status).toBe(404);
    expect(h.updates).toHaveLength(0);
    expectSelects(propertiesTable, propertyBusinessAccessTable);

    h.grants[0]!.permission = "manage";
    h.grants[0]!.revokedAt = new Date("2026-11-12T12:00:00.000Z");
    const revoked = await request(app)
      .put("/aerial-quote/properties/101")
      .send({ businessId: 22, label: "Must Still Not Save" });
    expect(revoked.status).toBe(404);
    expect(h.updates).toHaveLength(0);
    expectSelects(propertiesTable, propertyBusinessAccessTable);
  });

  it("rejects linking a client from an unrelated legal business", async () => {
    h.clientOwnerBusinessId = 99;
    h.sameLegalBusiness = false;

    const response = await request(app)
      .put("/aerial-quote/properties/101")
      .send({
        businessId: 11,
        clientId: 501,
        label: "Updated Property",
      });

    expect(response.status).toBe(409);
    expect(h.updates).toHaveLength(0);
    expectSelects(propertiesTable, clientsTable);
  });

  it("denies a cross-business measurement write without the measure grant", async () => {
    h.grants.push({ businessId: 22, permission: "view", revokedAt: null });

    const response = await request(app)
      .post("/aerial-quote/properties/101/measurement-revisions")
      .send({
        businessId: 22,
        source: "manual",
        entries: [{ label: "Parking area", category: "Parking", kind: "area", quantity: 1000, unit: "sq_ft" }],
      });

    expect(response.status).toBe(404);
    expect(h.inserts).toHaveLength(0);
    expectSelects(propertiesTable, propertyBusinessAccessTable);
  });

  it("does not allow a measure-only grant to calculate an estimate", async () => {
    h.grants.push({ businessId: 22, permission: "measure", revokedAt: null });

    const response = await request(app)
      .post("/aerial-quote/calculate")
      .send({
        businessId: 22,
        propertyId: 101,
        measurementRevisionId: 201,
        serviceKey: "lawn_mowing",
        profileVersion: 1,
      });

    expect(response.status).toBe(404);
    expect(h.inserts).toHaveLength(0);
    expectSelects(propertiesTable, propertyBusinessAccessTable);
  });

  it("makes revoked property access fail on the next API request", async () => {
    h.grants.push({ businessId: 22, permission: "estimate", revokedAt: null });

    const beforeRevoke = await request(app)
      .get("/aerial-quote/properties/101/measurement-revisions")
      .query({ businessId: 22 });
    expect(beforeRevoke.status).toBe(200);
    expect(beforeRevoke.body).toHaveLength(1);
    expectSelects(propertiesTable, propertyBusinessAccessTable, propertyMeasurementRevisionsTable);

    const revoke = await request(app)
      .delete("/aerial-quote/properties/101/access/22")
      .query({ businessId: 11 });
    expect(revoke.status).toBe(204);
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0]).toMatchObject({ table: propertyBusinessAccessTable });
    expect(h.grants[0]?.revokedAt).toBeInstanceOf(Date);
    expectSelects(propertiesTable);

    const afterRevoke = await request(app)
      .get("/aerial-quote/properties/101/measurement-revisions")
      .query({ businessId: 22 });
    expect(afterRevoke.status).toBe(404);
    expectSelects(propertiesTable, propertyBusinessAccessTable);
  });

  it("rejects sharing with a business outside the legal entity", async () => {
    h.sameLegalBusiness = false;

    const response = await request(app)
      .post("/aerial-quote/properties/101/access")
      .send({ businessId: 11, targetBusinessId: 99, permission: "view" });

    expect(response.status).toBe(403);
    expect(h.inserts).toHaveLength(0);
    expectSelects(propertiesTable);
  });

  it("creates a standard estimate from a saved property revision and pricing profile", async () => {
    const response = await request(app)
      .post("/aerial-quote/estimates")
      .send({
        businessId: 11,
        propertyId: 101,
        measurementRevisionId: 201,
        serviceKey: "snow_removal",
        profileVersion: 1,
        clientId: null,
        title: "Snow removal — Permission Fixture",
      });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      id: 701,
      title: "Snow removal — Permission Fixture",
      clientId: null,
      propertyId: 101,
      status: "draft",
      subtotal: 100,
      total: 100,
    });
    expect(h.inserts).toHaveLength(1);
    expect(h.inserts[0]).toMatchObject({
      table: estimatesTable,
      values: {
        propertyId: 101,
        status: "draft",
        calculationSnapshot: {
          propertyId: 101,
          measurementRevisionId: 201,
          serviceKey: "snow_removal",
          profileVersion: 1,
        },
      },
    });
    expectSelects(propertiesTable, propertyMeasurementRevisionsTable, servicePricingProfileVersionsTable);
  });

  it("recalculates an eligible Aerial Quote draft in the existing estimate row", async () => {
    h.activeEstimate = {
      id: 701,
      businessId: 11,
      template: "Aerial Quote",
      status: "draft",
      jobId: null,
      propertyId: 101,
      prospectId: null,
      clientId: null,
      title: "Prior quote",
      subtotal: "50",
      total: "50",
      lineItems: [],
      calculationSnapshot: { propertyId: 101, measurementRevisionId: 201, services: [] },
      workAddress: "Old address",
      createdAt: new Date("2026-11-12T12:00:00.000Z"),
    };
    const response = await request(app)
      .put("/aerial-quote/estimates/701")
      .send({
        businessId: 11,
        title: "Updated snow quote",
        propertyId: 101,
        prospectId: null,
        clientId: null,
        measurementRevisionId: 201,
        measurementSource: "manual",
        measurementEntries: h.revision.entries,
        measurementNotes: null,
        services: [{ serviceKey: "snow_removal", profileVersion: 1 }],
        draftState: {},
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: 701,
      title: "Updated snow quote",
      template: "Aerial Quote",
      status: "draft",
      subtotal: "100",
      total: "100",
    });
    expect(h.inserts).toHaveLength(0);
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0]).toMatchObject({
      table: estimatesTable,
      values: {
        template: "Aerial Quote",
        calculationSnapshot: {
          propertyId: 101,
          measurementRevisionId: 201,
          services: [{ serviceKey: "snow_removal", profileVersion: 1 }],
        },
      },
    });
    expectSelects(estimatesTable, estimateQuoteEventsTable, propertyMeasurementRevisionsTable, propertiesTable, servicePricingProfileVersionsTable);
  });

  it("loads editable service selections from an eligible estimate snapshot", async () => {
    h.activeEstimate = {
      id: 701,
      businessId: 11,
      template: "Aerial Quote",
      status: "draft",
      jobId: null,
      propertyId: 101,
      prospectId: null,
      clientId: null,
      title: "Saved snow quote",
      subtotal: "100",
      total: "100",
      lineItems: [{ id: 1, description: "Parking lot clearing", quantity: 1000, unitCost: 0.1 }],
      calculationSnapshot: {
        propertyId: 101,
        measurementRevisionId: 201,
        services: [{ serviceKey: "snow_removal", profileVersion: 1, calculation: {} }],
      },
      createdAt: new Date("2026-11-12T12:00:00.000Z"),
    };

    const response = await request(app)
      .get("/aerial-quote/estimates/701")
      .query({ businessId: 11 });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: 701,
      measurementRevisionId: 201,
      services: [{ serviceKey: "snow_removal", profileVersion: 1 }],
    });
    expectSelects(estimatesTable, estimateQuoteEventsTable);
  });

  it("refuses to update an Aerial Quote draft with quote history", async () => {
    h.activeEstimate = {
      id: 701,
      businessId: 11,
      template: "Aerial Quote",
      status: "draft",
      jobId: null,
      propertyId: 101,
      prospectId: null,
      clientId: null,
      title: "Sent quote",
      subtotal: "50",
      total: "50",
      lineItems: [],
      calculationSnapshot: { propertyId: 101, measurementRevisionId: 201, services: [] },
      createdAt: new Date("2026-11-12T12:00:00.000Z"),
    };
    h.quoteEvents = [{ id: 808 }];

    const response = await request(app)
      .put("/aerial-quote/estimates/701")
      .send({
        businessId: 11,
        title: "Must not change",
        propertyId: 101,
        measurementRevisionId: 201,
        measurementSource: "manual",
        measurementEntries: h.revision.entries,
        services: [{ serviceKey: "snow_removal", profileVersion: 1 }],
        draftState: {},
      });

    expect(response.status).toBe(409);
    expect(h.updates).toHaveLength(0);
    expect(h.inserts).toHaveLength(0);
    expectSelects(estimatesTable, estimateQuoteEventsTable);
  });

  it("keeps a prospect association and quote-stage history on a new estimate", async () => {
    h.property.prospectId = 601;
    const response = await request(app)
      .post("/aerial-quote/estimates")
      .send({
        businessId: 11,
        propertyId: 101,
        prospectId: 601,
        measurementRevisionId: 201,
        serviceKey: "snow_removal",
        profileVersion: 1,
        title: "Prospect snow quote",
      });

    expect(response.status).toBe(201);
    expect(response.body.prospectId).toBe(601);
    expect(h.inserts[0]).toMatchObject({
      table: estimatesTable,
      values: { prospectId: 601, propertyId: 101, clientId: null },
    });
    expect(h.updates[0]).toMatchObject({
      table: prospectsTable,
      values: { status: "quote_in_progress", linkedEstimateId: 701 },
    });
    expect(h.inserts[1]).toMatchObject({
      table: prospectEventsTable,
      values: { prospectId: 601, type: "estimate_linked", newValue: "Prospect snow quote" },
    });
    expectSelects(propertiesTable, propertyMeasurementRevisionsTable, servicePricingProfileVersionsTable, prospectsTable);
  });

  it("resumes one private estimate with each service's pinned pricing version and combines server totals", async () => {
    h.revision.entries = [{
      label: "Front lawn",
      category: "Lawn",
      kind: "area",
      quantity: 4200,
      unit: "sq_ft",
    }];
    const profile = (id: number, serviceKey: string, version: number, label: string, amount: number) => ({
      ...h.pricingProfile,
      id,
      serviceKey,
      version,
      displayName: `${serviceKey} v${version}`,
      rules: {
        ...h.pricingProfile.rules,
        components: [{
          ...h.pricingProfile.rules.components[0],
          label,
          category: serviceKey,
          amount,
          measurementCategory: "Lawn",
          kind: "area",
          unit: "sq_ft",
        }],
      },
    });
    const lawnV2 = profile(302, "lawn_mowing", 2, "Weekly mowing", 0.05);
    const landscapingV1 = profile(303, "landscaping", 1, "Landscape care", 0.03);
    const draft = {
      businessId: 11,
      propertyId: 101,
      prospectId: null,
      clientId: null,
      title: "Seasonal property service",
      measurementRevisionId: 201,
      measurementSource: "manual",
      measurementEntries: h.revision.entries,
      measurementNotes: null,
      services: [
        { serviceKey: "lawn_mowing", profileVersion: 2 },
        { serviceKey: "landscaping", profileVersion: 1 },
      ],
      draftState: { measurementDirty: false },
    };
    h.pricingProfileQueue.push(lawnV2, landscapingV1);
    const first = await request(app).post("/aerial-quote/work-in-progress").send(draft);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      id: 701,
      template: "Aerial Quote Work in Progress",
      status: "draft",
      lineItems: expect.arrayContaining([
        expect.objectContaining({
          description: "lawn mowing — Weekly mowing",
          category: "lawn_mowing",
          quantity: 4200,
          unitCost: 0.05,
          total: 210,
        }),
        expect.objectContaining({
          description: "landscaping — Landscape care",
          category: "landscaping",
          quantity: 4200,
          unitCost: 0.03,
          total: 126,
        }),
      ]),
      subtotal: 336,
      total: 336,
    });
    expect(h.activeEstimate?.calculationSnapshot.serviceCalculations).toMatchObject([
      { serviceKey: "lawn_mowing", profileVersion: 2, calculation: { subtotal: 210 } },
      { serviceKey: "landscaping", profileVersion: 1, calculation: { subtotal: 126 } },
    ]);
    expect(h.inserts.filter((item: any) => item.table === estimatesTable)).toHaveLength(1);
    expectSelects(propertiesTable, propertyMeasurementRevisionsTable, servicePricingProfileVersionsTable, servicePricingProfileVersionsTable);

    const listedDrafts = await request(app).get("/aerial-quote/work-in-progress").query({ businessId: 11 });
    expect(listedDrafts.status).toBe(200);
    expect(listedDrafts.body).toHaveLength(1);
    expect(listedDrafts.body[0]).toMatchObject({
      id: first.body.id,
      draftState: {
        services: [
          { serviceKey: "lawn_mowing", profileVersion: 2 },
          { serviceKey: "landscaping", profileVersion: 1 },
        ],
      },
    });
    const resumed = await request(app)
      .get(`/aerial-quote/work-in-progress/${first.body.id}`)
      .query({ businessId: 11 });
    expect(resumed.status).toBe(200);
    expect(resumed.body.id).toBe(first.body.id);
    expect(resumed.body.total).toBe(336);
    expectSelects(estimatesTable, estimatesTable);

    h.pricingProfileQueue.push(lawnV2, landscapingV1);
    const second = await request(app).post("/aerial-quote/work-in-progress").send({
      ...draft,
      estimateId: first.body.id,
      title: "Seasonal property service — renamed",
    });
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.title).toBe("Seasonal property service — renamed");
    expect(h.inserts.filter((item: any) => item.table === estimatesTable)).toHaveLength(1);
    expect(h.updates.some(update => update.table === estimatesTable)).toBe(true);
    expect(second.body.total).toBe(336);
    expectSelects(
      propertiesTable,
      propertyMeasurementRevisionsTable,
      servicePricingProfileVersionsTable,
      servicePricingProfileVersionsTable,
      estimatesTable,
      estimateQuoteEventsTable,
    );

    h.pricingProfileQueue.push(lawnV2, landscapingV1);
    const completed = await request(app)
      .post(`/aerial-quote/work-in-progress/${first.body.id}/complete`)
      .query({ businessId: 11 });
    expect(completed.status).toBe(200);
    expect(completed.body).toMatchObject({
      id: first.body.id,
      template: "Aerial Quote",
      status: "draft",
      subtotal: "336",
      total: "336",
    });
    expectSelects(
      estimatesTable,
      propertyMeasurementRevisionsTable,
      propertiesTable,
      servicePricingProfileVersionsTable,
      servicePricingProfileVersionsTable,
    );

    const quoteCenterDraft = await request(app)
      .get(`/aerial-quote/estimates/${first.body.id}`)
      .query({ businessId: 11 });
    expect(quoteCenterDraft.status).toBe(200);
    expect(quoteCenterDraft.body).toMatchObject({
      id: first.body.id,
      template: "Aerial Quote",
      status: "draft",
      measurementRevisionId: 201,
      total: 336,
      services: [
        { serviceKey: "lawn_mowing", profileVersion: 2 },
        { serviceKey: "landscaping", profileVersion: 1 },
      ],
    });
    expect(h.quoteEvents).toHaveLength(0);
    expectSelects(estimatesTable, estimateQuoteEventsTable);

    const noLongerResumable = await request(app)
      .get(`/aerial-quote/work-in-progress/${first.body.id}`)
      .query({ businessId: 11 });
    expect(noLongerResumable.status).toBe(404);
    const noLongerListed = await request(app)
      .get("/aerial-quote/work-in-progress")
      .query({ businessId: 11 });
    expect(noLongerListed.status).toBe(200);
    expect(noLongerListed.body).toEqual([]);
    expectSelects(estimatesTable, estimatesTable);
  });
});

describe("Aerial Quote property reference documents", () => {
  it("reserves uploads before transfer, finalizes verified bytes, and supports rename and archive", async () => {
    const reserved = await request(app)
      .post("/aerial-quote/properties/101/reference-documents")
      .send({
        businessId: 11,
        displayName: "Site plan",
        fileName: "site-plan.pdf",
        size: 512,
        contentType: "application/pdf",
        category: "site_plan",
      });

    expect(reserved.status).toBe(201);
    expect(reserved.body.document).toMatchObject({
      displayName: "Site plan",
      category: "site_plan",
      status: "uploading",
      contentUrl: null,
    });
    expect(reserved.body.document.objectPath).toBeUndefined();
    expect(h.property.referenceDocuments).toHaveLength(1);
    expect(h.property.referenceDocuments[0].objectPath).toBe("/objects/property-reference-documents/test-document");
    expectSelects(propertiesTable);

    const completed = await request(app)
      .post(`/aerial-quote/properties/101/reference-documents/${reserved.body.document.id}/complete`)
      .send({ businessId: 11 });
    expect(completed.status).toBe(200);
    expect(completed.body.status).toBe("available");
    expect(completed.body.contentUrl).toContain("/reference-documents/");
    expect(completed.body.objectPath).toBeUndefined();
    expectSelects(propertiesTable, propertiesTable);

    const renamed = await request(app)
      .patch(`/aerial-quote/properties/101/reference-documents/${reserved.body.document.id}`)
      .send({ businessId: 11, displayName: "Updated site plan" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.displayName).toBe("Updated site plan");
    expectSelects(propertiesTable);

    const archived = await request(app)
      .patch(`/aerial-quote/properties/101/reference-documents/${reserved.body.document.id}`)
      .send({ businessId: 11, archive: true });
    expect(archived.status).toBe(200);
    expect(archived.body.status).toBe("archived");
    expect(archived.body.archivedAt).toBeTruthy();
    expect(archived.body.contentUrl).toBeNull();
    expect(h.property.referenceDocuments).toHaveLength(1);
    expectSelects(propertiesTable);
  });

  it("keeps property document metadata hidden from ordinary property and prospect responses", async () => {
    h.property.referenceDocuments = [{
      id: "doc-private",
      displayName: "Plan",
      originalFileName: "plan.pdf",
      contentType: "application/pdf",
      size: 512,
      category: "site_plan",
      objectPath: "/objects/property-reference-documents/private",
      status: "available",
      uploadedBy: "test-user",
      createdAt: "2026-11-19T12:00:00.000Z",
      updatedAt: "2026-11-19T12:00:00.000Z",
      archivedAt: null,
    }];
    const response = await request(app).get("/aerial-quote/properties?businessId=11");
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain("objectPath");
    expect(JSON.stringify(response.body)).not.toContain("/objects/property-reference-documents");
    expectSelects(propertyBusinessAccessTable, propertiesTable);
  });

  it("blocks access to documents from a business without a property view grant", async () => {
    const response = await request(app)
      .get("/aerial-quote/properties/101/reference-documents")
      .query({ businessId: 22 });
    expect(response.status).toBe(404);
    expectSelects(propertiesTable, propertyBusinessAccessTable);
  });

  it("opens only an available document through a permission-checked private content route", async () => {
    h.property.referenceDocuments = [{
      id: "doc-private",
      displayName: "Plan",
      originalFileName: "plan.pdf",
      contentType: "application/pdf",
      size: 512,
      category: "site_plan",
      objectPath: "/objects/property-reference-documents/private",
      status: "available",
      uploadedBy: "test-user",
      createdAt: "2026-11-19T12:00:00.000Z",
      updatedAt: "2026-11-19T12:00:00.000Z",
      archivedAt: null,
    }];
    const response = await request(app)
      .get("/aerial-quote/properties/101/reference-documents/doc-private/content")
      .query({ businessId: 11 });
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("application/pdf");
    expect(response.headers["content-disposition"]).toMatch(/^inline;/);
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expectSelects(propertiesTable);
  });

  it("rejects unsupported file types and mismatched upload content", async () => {
    const unsupported = await request(app)
      .post("/aerial-quote/properties/101/reference-documents")
      .send({
        businessId: 11,
        displayName: "Archive",
        fileName: "archive.zip",
        size: 512,
        contentType: "application/zip",
        category: "other",
      });
    expect(unsupported.status).toBe(400);
    expect(h.property.referenceDocuments).toHaveLength(0);

    const reserved = await request(app)
      .post("/aerial-quote/properties/101/reference-documents")
      .send({
        businessId: 11,
        displayName: "Plan",
        fileName: "plan.pdf",
        size: 512,
        contentType: "application/pdf",
        category: "site_plan",
      });
    expect(reserved.status).toBe(201);
    expectSelects(propertiesTable);

    h.objectMetadata = { size: 512, contentType: "image/png" };
    const complete = await request(app)
      .post(`/aerial-quote/properties/101/reference-documents/${reserved.body.document.id}/complete`)
      .send({ businessId: 11 });
    expect(complete.status).toBe(409);
    expect(h.property.referenceDocuments[0].status).toBe("uploading");
    expectSelects(propertiesTable);
  });
});
