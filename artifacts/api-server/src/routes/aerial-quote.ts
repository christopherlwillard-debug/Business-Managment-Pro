import { Router, type Request, type Response } from "express";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { ObjectNotFoundError, ObjectStorageService } from "../lib/objectStorage.js";
import { db } from "@workspace/db";
import {
  businessesTable,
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
import {
  CalculateAerialQuoteServiceBody,
  CreateAerialQuoteEstimateBody,
  SaveAerialQuoteWorkInProgressBody,
  CreateAerialQuotePricingProfileVersionBody,
  CreateAerialQuotePropertyBody,
  CreatePropertyMeasurementRevisionBody,
  ValidatePropertyMeasurementGeometryBody,
  ValidatePropertyMeasurementGeometryParams,
  ValidatePropertyMeasurementGeometryResponse,
  GrantPropertyBusinessAccessBody,
  UpdateAerialQuotePropertyBody,
  ListPropertyReferenceDocumentsQueryParams,
  ListPropertyReferenceDocumentsResponse,
  RequestPropertyReferenceDocumentUploadParams,
  RequestPropertyReferenceDocumentUploadBody,
  CompletePropertyReferenceDocumentUploadParams,
  CompletePropertyReferenceDocumentUploadBody,
  CompletePropertyReferenceDocumentUploadResponse,
  UpdatePropertyReferenceDocumentParams,
  UpdatePropertyReferenceDocumentBody,
  UpdatePropertyReferenceDocumentResponse,
  DownloadPropertyReferenceDocumentQueryParams,
} from "@workspace/api-zod";
import {
  canonicalRecordBusiness,
  invalidBusinessScope,
  hasRequestedBusiness,
  requestedBusinessReadScope,
  requestedBusiness,
  resolveMutationBusiness,
  sameLegalBusiness,
} from "../lib/business-scope.js";
import { getRequestUserId } from "./guards.js";
import { calculateEstimateTotals } from "../lib/estimate-totals.js";
import { roundCurrency } from "@workspace/api-zod";
import { calculateServiceEstimate, servicePricingRulesSchema } from "../lib/aerial-quote-engine.js";
import {
  canonicalizeMeasurementEntries,
  MeasurementGeometryError,
  measurementEntriesFingerprint,
  verifyMapSourceAtPoint,
} from "../lib/aerial-quote-geometry.js";
import { hasPropertyPermission } from "../lib/property-access.js";
import type { PropertyReferenceDocumentRecord } from "@workspace/db/schema";

const router = Router();
const objectStorage = new ObjectStorageService();
const propertyDocumentCategories = new Set([
  "site_plan",
  "landscape_drawing",
  "engineering_plan",
  "property_sketch",
  "existing_takeoff",
  "photograph",
  "other",
]);
const propertyDocumentContentTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);
const inlinePropertyDocumentTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const MAX_PROPERTY_DOCUMENT_BYTES = 25 * 1024 * 1024;
const serviceKeys = new Set([
  "lawn_mowing",
  "landscaping",
  "parking_lot_cleaning",
  "snow_removal",
  "asphalt_sealing",
  "property_maintenance",
]);

async function loadPropertyInScope(
  propertyId: number,
  businessId: number,
  permission: "view" | "measure" | "estimate" | "manage" = "view",
) {
  const [property] = await db.select().from(propertiesTable).where(eq(propertiesTable.id, propertyId)).limit(1);
  if (!property) return { error: "Property not found" as const };
  if (property.businessId !== businessId) {
    const [grant] = await db.select({ permission: propertyBusinessAccessTable.permission })
      .from(propertyBusinessAccessTable)
      .where(and(
        eq(propertyBusinessAccessTable.propertyId, propertyId),
        eq(propertyBusinessAccessTable.businessId, businessId),
        isNull(propertyBusinessAccessTable.revokedAt),
      )).limit(1);
    if (!hasPropertyPermission(grant?.permission, permission)) return { error: "Property not found" as const };
  }
  return { property };
}

function publicProperty(property: typeof propertiesTable.$inferSelect) {
  const { referenceDocuments: _privateDocuments, ...safeProperty } = property;
  return safeProperty;
}

function publicPropertyDocument(
  propertyId: number,
  businessId: number,
  document: PropertyReferenceDocumentRecord,
) {
  return {
    id: document.id,
    displayName: document.displayName,
    originalFileName: document.originalFileName,
    contentType: document.contentType,
    size: document.size,
    category: document.category,
    status: document.status,
    uploadedBy: document.uploadedBy,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    archivedAt: document.archivedAt,
    contentUrl: document.status === "available"
      ? `/api/aerial-quote/properties/${propertyId}/reference-documents/${document.id}/content?businessId=${businessId}`
      : null,
  };
}

async function mutatePropertyDocuments(
  propertyId: number,
  businessId: number,
  mutation: (documents: PropertyReferenceDocumentRecord[]) => PropertyReferenceDocumentRecord[],
): Promise<
  | { ok: true; property: typeof propertiesTable.$inferSelect; documents: PropertyReferenceDocumentRecord[] }
  | { ok: false; status: 404 | 409; error: string }
> {
  return db.transaction(async (tx) => {
    const [property] = await tx.select().from(propertiesTable)
      .where(eq(propertiesTable.id, propertyId)).for("update").limit(1);
    if (!property) return { ok: false, status: 404, error: "Property not found" };
    if (property.businessId !== businessId) {
      const [grant] = await tx.select({ permission: propertyBusinessAccessTable.permission })
        .from(propertyBusinessAccessTable)
        .where(and(
          eq(propertyBusinessAccessTable.propertyId, propertyId),
          eq(propertyBusinessAccessTable.businessId, businessId),
          isNull(propertyBusinessAccessTable.revokedAt),
        )).limit(1);
      if (!hasPropertyPermission(grant?.permission, "manage")) {
        return { ok: false, status: 404, error: "Property not found" };
      }
    }
    const documents = mutation(property.referenceDocuments ?? []);
    const [updated] = await tx.update(propertiesTable).set({
      referenceDocuments: documents,
      updatedAt: new Date(),
    }).where(eq(propertiesTable.id, propertyId)).returning();
    return { ok: true, property: updated, documents };
  });
}

function findPropertyDocument(
  documents: PropertyReferenceDocumentRecord[],
  documentId: string,
): PropertyReferenceDocumentRecord | undefined {
  return documents.find(document => document.id === documentId);
}

async function validateClient(clientId: number | null | undefined, businessId: number) {
  if (clientId == null) return true;
  const [client] = await db.select().from(clientsTable).where(eq(clientsTable.id, clientId)).limit(1);
  if (!client) return false;
  const owner = await canonicalRecordBusiness(client);
  return owner.state === "resolved" && (owner.business.id === businessId || await sameLegalBusiness(owner.business.id, businessId));
}

async function validateProspect(prospectId: number | null | undefined, businessId: number) {
  if (prospectId == null) return null;
  const [prospect] = await db.select().from(prospectsTable)
    .where(eq(prospectsTable.id, prospectId)).limit(1);
  if (!prospect) return null;
  const owner = await canonicalRecordBusiness(prospect);
  if (owner.state !== "resolved"
    || !(owner.business.id === businessId || await sameLegalBusiness(owner.business.id, businessId))) {
    return null;
  }
  return prospect;
}

router.get("/properties", async (req, res): Promise<void> => {
  const business = await requestedBusiness(req);
  if (!business) { res.status(400).json({ error: "A valid businessId is required" }); return; }
  const clientId = req.query.clientId == null ? null : Number(req.query.clientId);
  const prospectId = req.query.prospectId == null ? null : Number(req.query.prospectId);
  if (clientId != null && (!Number.isInteger(clientId) || clientId < 1)) {
    res.status(400).json({ error: "Invalid clientId" });
    return;
  }
  if (prospectId != null && (!Number.isInteger(prospectId) || prospectId < 1)) {
    res.status(400).json({ error: "Invalid prospectId" });
    return;
  }
  const grants = await db.select({
    propertyId: propertyBusinessAccessTable.propertyId,
    permission: propertyBusinessAccessTable.permission,
  })
    .from(propertyBusinessAccessTable).where(and(
      eq(propertyBusinessAccessTable.businessId, business.id),
      isNull(propertyBusinessAccessTable.revokedAt),
    ));
  const permissionsByProperty = new Map(grants.map(grant => [grant.propertyId, grant.permission]));
  const filters = [or(
    eq(propertiesTable.businessId, business.id),
    grants.length ? inArray(propertiesTable.id, grants.map(row => row.propertyId)) : undefined,
  )];
  if (clientId != null) filters.push(eq(propertiesTable.clientId, clientId));
  if (prospectId != null) filters.push(eq(propertiesTable.prospectId, prospectId));
  const rows = await db.select().from(propertiesTable)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(propertiesTable.updatedAt));
  res.json(rows.map(property => ({
    ...publicProperty(property),
    accessPermission: property.businessId === business.id
      ? "manage"
      : permissionsByProperty.get(property.id) ?? "view",
  })));
});

router.post("/properties", async (req, res): Promise<void> => {
  const parsed = CreateAerialQuotePropertyBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const owner = await resolveMutationBusiness(req);
  if (!owner.ok) { res.status(400).json({ error: owner.error }); return; }
  if (!await validateClient(parsed.data.clientId, owner.business.id)) {
    res.status(409).json({ error: "Client is not owned by this legal business" });
    return;
  }
  const prospect = await validateProspect(parsed.data.prospectId, owner.business.id);
  if (parsed.data.prospectId != null && !prospect) {
    res.status(409).json({ error: "Prospect is not owned by this legal business" });
    return;
  }
  if (prospect?.clientId && parsed.data.clientId && prospect.clientId !== parsed.data.clientId) {
    res.status(409).json({ error: "Property client does not match the converted prospect" });
    return;
  }
  const [property] = await db.insert(propertiesTable).values({
    businessId: owner.business.id,
    clientId: parsed.data.clientId ?? prospect?.clientId ?? null,
    prospectId: parsed.data.prospectId ?? null,
    propertyType: parsed.data.propertyType?.trim() || null,
    label: parsed.data.label.trim(),
    street: parsed.data.street?.trim() || null,
    city: parsed.data.city?.trim() || null,
    state: parsed.data.state?.trim() || null,
    zip: parsed.data.zip?.trim() || null,
    notes: parsed.data.notes?.trim() || null,
  }).returning();
  await db.insert(propertyBusinessAccessTable).values({
    propertyId: property.id,
    businessId: owner.business.id,
    permission: "manage",
    grantedBy: getRequestUserId(req) ?? null,
  });
  res.status(201).json({ ...publicProperty(property), accessPermission: "manage" });
});

router.put("/properties/:propertyId", async (req, res): Promise<void> => {
  const propertyId = Number(req.params.propertyId);
  const parsed = UpdateAerialQuotePropertyBody.safeParse(req.body);
  const owner = await resolveMutationBusiness(req);
  if (!Number.isInteger(propertyId) || propertyId < 1 || !parsed.success || !owner.ok) {
    res.status(400).json({
      error: !parsed.success ? parsed.error.message
        : owner.ok ? "Invalid propertyId"
          : owner.error,
    });
    return;
  }
  if (!parsed.data.label.trim()) {
    res.status(400).json({ error: "Property label cannot be empty" });
    return;
  }
  const result = await loadPropertyInScope(propertyId, owner.business.id, "manage");
  if ("error" in result) {
    res.status(404).json({ error: result.error });
    return;
  }
  if (!await validateClient(parsed.data.clientId, result.property.businessId)) {
    res.status(409).json({ error: "Client is not owned by this legal business" });
    return;
  }
  const prospect = await validateProspect(parsed.data.prospectId, result.property.businessId);
  if (parsed.data.prospectId != null && !prospect) {
    res.status(409).json({ error: "Prospect is not owned by this legal business" });
    return;
  }
  if (prospect?.clientId && parsed.data.clientId && prospect.clientId !== parsed.data.clientId) {
    res.status(409).json({ error: "Property client does not match the converted prospect" });
    return;
  }
  const [updated] = await db.update(propertiesTable).set({
    clientId: parsed.data.clientId ?? null,
    prospectId: parsed.data.prospectId ?? null,
    ...(parsed.data.propertyType !== undefined
      ? { propertyType: parsed.data.propertyType?.trim() || null }
      : {}),
    label: parsed.data.label.trim(),
    street: parsed.data.street?.trim() || null,
    city: parsed.data.city?.trim() || null,
    state: parsed.data.state?.trim() || null,
    zip: parsed.data.zip?.trim() || null,
    notes: parsed.data.notes?.trim() || null,
    updatedAt: new Date(),
  }).where(eq(propertiesTable.id, propertyId)).returning();
  if (!updated) {
    res.status(404).json({ error: "Property not found" });
    return;
  }
  res.json({ ...publicProperty(updated), accessPermission: "manage" });
});

router.get("/properties/:propertyId/access", async (req, res): Promise<void> => {
  const propertyId = Number(req.params.propertyId);
  const business = await requestedBusiness(req);
  if (!business || !Number.isInteger(propertyId) || propertyId < 1) {
    res.status(400).json({ error: "Valid businessId and propertyId are required" }); return;
  }
  const [property] = await db.select().from(propertiesTable).where(eq(propertiesTable.id, propertyId)).limit(1);
  if (!property || property.businessId !== business.id) { res.status(404).json({ error: "Property not found" }); return; }
  const grants = await db.select({
    id: propertyBusinessAccessTable.id,
    propertyId: propertyBusinessAccessTable.propertyId,
    businessId: propertyBusinessAccessTable.businessId,
    businessSlug: businessesTable.slug,
    permission: propertyBusinessAccessTable.permission,
    createdAt: propertyBusinessAccessTable.createdAt,
    grantedBy: propertyBusinessAccessTable.grantedBy,
  }).from(propertyBusinessAccessTable)
    .innerJoin(businessesTable, eq(propertyBusinessAccessTable.businessId, businessesTable.id))
    .where(and(eq(propertyBusinessAccessTable.propertyId, propertyId), isNull(propertyBusinessAccessTable.revokedAt)));
  res.json(grants);
});

router.post("/properties/:propertyId/access", async (req, res): Promise<void> => {
  const propertyId = Number(req.params.propertyId);
  const parsed = GrantPropertyBusinessAccessBody.safeParse(req.body);
  const owner = await resolveMutationBusiness(req);
  if (!Number.isInteger(propertyId) || propertyId < 1 || !parsed.success || !owner.ok) {
    res.status(400).json({ error: parsed.success ? "Invalid propertyId or business" : parsed.error.message }); return;
  }
  const [property] = await db.select().from(propertiesTable).where(eq(propertiesTable.id, propertyId)).limit(1);
  if (!property || property.businessId !== owner.business.id) { res.status(404).json({ error: "Property not found" }); return; }
  if (!await sameLegalBusiness(property.businessId, parsed.data.targetBusinessId)) {
    res.status(403).json({ error: "Property sharing is limited to the same legal business" }); return;
  }
  const [target] = await db.select({ id: businessesTable.id, slug: businessesTable.slug }).from(businessesTable)
    .where(eq(businessesTable.id, parsed.data.targetBusinessId)).limit(1);
  if (!target) { res.status(400).json({ error: "Unknown target business" }); return; }
  const created = await db.transaction(async tx => {
    await tx.update(propertyBusinessAccessTable).set({
      revokedAt: new Date(),
      revokedBy: getRequestUserId(req) ?? null,
    }).where(and(
      eq(propertyBusinessAccessTable.propertyId, propertyId),
      eq(propertyBusinessAccessTable.businessId, target.id),
      isNull(propertyBusinessAccessTable.revokedAt),
    ));
    const [grant] = await tx.insert(propertyBusinessAccessTable).values({
      propertyId,
      businessId: target.id,
      permission: parsed.data.permission,
      grantedBy: getRequestUserId(req) ?? null,
    }).returning();
    return grant;
  });
  res.status(201).json({
    id: created.id,
    propertyId,
    businessId: target.id,
    businessSlug: target.slug,
    permission: created.permission,
    createdAt: created.createdAt.toISOString(),
    grantedBy: created.grantedBy,
  });
});

router.delete("/properties/:propertyId/access/:businessId", async (req, res): Promise<void> => {
  const propertyId = Number(req.params.propertyId);
  const targetBusinessId = Number(req.params.businessId);
  const owner = await resolveMutationBusiness(req);
  if (!Number.isInteger(propertyId) || propertyId < 1 || !Number.isInteger(targetBusinessId) || !owner.ok) {
    res.status(400).json({ error: "Invalid property or business" }); return;
  }
  const [property] = await db.select().from(propertiesTable).where(eq(propertiesTable.id, propertyId)).limit(1);
  if (!property || property.businessId !== owner.business.id) { res.status(404).json({ error: "Property not found" }); return; }
  await db.update(propertyBusinessAccessTable).set({
    revokedAt: new Date(),
    revokedBy: getRequestUserId(req) ?? null,
  }).where(and(
    eq(propertyBusinessAccessTable.propertyId, propertyId),
    eq(propertyBusinessAccessTable.businessId, targetBusinessId),
    isNull(propertyBusinessAccessTable.revokedAt),
  ));
  res.status(204).end();
});

router.get("/properties/:propertyId/measurement-revisions", async (req, res): Promise<void> => {
  const propertyId = Number(req.params.propertyId);
  if (!Number.isInteger(propertyId) || propertyId < 1) { res.status(400).json({ error: "Invalid propertyId" }); return; }
  const business = await requestedBusiness(req);
  if (!business) { res.status(400).json({ error: "A valid businessId is required" }); return; }
  const result = await loadPropertyInScope(propertyId, business.id, "view");
  if ("error" in result) { res.status(404).json({ error: result.error }); return; }
  const revisions = await db.select().from(propertyMeasurementRevisionsTable)
    .where(eq(propertyMeasurementRevisionsTable.propertyId, propertyId))
    .orderBy(desc(propertyMeasurementRevisionsTable.revision));
  res.json(revisions);
});

router.post("/properties/:propertyId/measurement-geometry/validate", async (req, res): Promise<void> => {
  const parsedParams = ValidatePropertyMeasurementGeometryParams.safeParse(req.params);
  const parsedBody = ValidatePropertyMeasurementGeometryBody.safeParse(req.body);
  if (!parsedParams.success || !parsedBody.success) {
    res.status(400).json({ error: parsedParams.error?.message ?? parsedBody.error?.message ?? "Invalid measurement validation request" });
    return;
  }
  const propertyId = parsedParams.data.propertyId;
  const business = await requestedBusiness(req);
  if (!business || business.id !== parsedBody.data.businessId) {
    res.status(400).json({ error: "A valid active businessId is required" });
    return;
  }
  const propertyResult = await loadPropertyInScope(propertyId, business.id, "measure");
  if ("error" in propertyResult) {
    res.status(404).json({ error: propertyResult.error });
    return;
  }
  const { point, entry, geometrySource } = parsedBody.data;
  if (Boolean(point) === Boolean(entry)) {
    res.status(400).json({ error: "Send exactly one property point or map-drawn measurement to validate." });
    return;
  }

  try {
    const metadata = point
      ? await verifyMapSourceAtPoint(geometrySource, propertyResult.property, point as [number, number])
      : null;
    const canonicalEntry = entry
      ? (await canonicalizeMeasurementEntries([{
        ...entry,
        geometrySource,
        geometryMethod: "map_drawn",
        measurementMethod: "map_trace",
      }], propertyResult.property))[0]
      : null;
    const sourceData = canonicalEntry ?? metadata;
    if (!sourceData) {
      res.status(400).json({ error: "Imagery eligibility could not be verified." });
      return;
    }
    res.json(ValidatePropertyMeasurementGeometryResponse.parse({
      geometrySource,
      geometryProvider: sourceData.geometryProvider,
      geometryLayer: sourceData.geometryLayer,
      imageryCaptureDates: sourceData.imageryCaptureDates ?? [],
      imageryCaptureDateStatus: sourceData.imageryCaptureDateStatus ?? "unknown",
      imageryCaptureYears: sourceData.imageryCaptureYears ?? [],
      sourceResolution: sourceData.sourceResolution ?? null,
      imageryCollectionPeriod: sourceData.imageryCollectionPeriod,
      sourceEligibility: "verified_for_geometry",
      sourceVerifiedAt: sourceData.sourceVerifiedAt,
      entry: canonicalEntry ?? null,
    }));
  } catch (error) {
    const status = error instanceof MeasurementGeometryError ? error.status : 400;
    res.status(status).json({ error: error instanceof Error ? error.message : "Measurement geometry is invalid" });
  }
});

router.post("/properties/:propertyId/measurement-revisions", async (req, res): Promise<void> => {
  const propertyId = Number(req.params.propertyId);
  if (!Number.isInteger(propertyId) || propertyId < 1) { res.status(400).json({ error: "Invalid propertyId" }); return; }
  const parsed = CreatePropertyMeasurementRevisionBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const business = await requestedBusiness(req);
  if (!business) { res.status(400).json({ error: "A valid businessId is required" }); return; }
  const result = await loadPropertyInScope(propertyId, business.id, "measure");
  if ("error" in result) { res.status(404).json({ error: result.error }); return; }

  let entries;
  try {
    entries = await canonicalizeMeasurementEntries(parsed.data.entries, result.property, { source: parsed.data.source });
  } catch (error) {
    const status = error instanceof MeasurementGeometryError ? error.status : 400;
    res.status(status).json({ error: error instanceof Error ? error.message : "Measurement geometry is invalid" });
    return;
  }
  for (const entry of entries) {
    if ((entry.kind === "area" && !["sq_ft", "acre", "sq_yd"].includes(entry.unit))
      || (entry.kind === "length" && !["ft", "yd", "mile"].includes(entry.unit))
      || (entry.kind === "count" && !["item", "hour"].includes(entry.unit))) {
      res.status(400).json({ error: `Unit ${entry.unit} does not match measurement type ${entry.kind}` });
      return;
    }
  }
  const revision = await db.transaction(async (tx) => {
    await tx.select({ id: propertiesTable.id }).from(propertiesTable)
      .where(eq(propertiesTable.id, propertyId)).for("update");
    const [latest] = await tx.select({ revision: propertyMeasurementRevisionsTable.revision })
      .from(propertyMeasurementRevisionsTable)
      .where(eq(propertyMeasurementRevisionsTable.propertyId, propertyId))
      .orderBy(desc(propertyMeasurementRevisionsTable.revision)).limit(1);
    const [created] = await tx.insert(propertyMeasurementRevisionsTable).values({
      propertyId,
      revision: (latest?.revision ?? 0) + 1,
      source: parsed.data.source,
      entries,
      notes: parsed.data.notes ?? null,
      createdBy: getRequestUserId(req) ?? null,
    }).returning();
    return created;
  });
  res.status(201).json(revision);
});

router.get("/properties/:propertyId/reference-documents", async (req, res): Promise<void> => {
  const rawPropertyId = Array.isArray(req.params.propertyId) ? req.params.propertyId[0] : req.params.propertyId;
  const propertyId = Number(rawPropertyId);
  const parsedQuery = ListPropertyReferenceDocumentsQueryParams.safeParse(req.query);
  if (!Number.isSafeInteger(propertyId) || propertyId <= 0 || !parsedQuery.success) {
    res.status(400).json({ error: "Valid propertyId and businessId are required" });
    return;
  }
  const business = await requestedBusiness(req);
  if (!business || business.id !== parsedQuery.data.businessId) {
    res.status(400).json({ error: "A valid active businessId is required" });
    return;
  }
  const result = await loadPropertyInScope(propertyId, business.id, "view");
  if ("error" in result) {
    res.status(404).json({ error: result.error });
    return;
  }
  res.json(ListPropertyReferenceDocumentsResponse.parse(
    (result.property.referenceDocuments ?? []).map(document =>
      publicPropertyDocument(propertyId, business.id, document)),
  ));
});

router.post("/properties/:propertyId/reference-documents", async (req, res): Promise<void> => {
  const parsedParams = RequestPropertyReferenceDocumentUploadParams.safeParse(req.params);
  const parsedBody = RequestPropertyReferenceDocumentUploadBody.safeParse(req.body);
  const owner = await resolveMutationBusiness(req);
  if (!parsedParams.success || !parsedBody.success || !owner.ok) {
    res.status(400).json({ error: !parsedBody.success ? parsedBody.error.message : owner.ok ? "Invalid propertyId" : owner.error });
    return;
  }
  const input = parsedBody.data;
  const contentType = input.contentType.split(";")[0].trim().toLowerCase();
  const fileName = input.fileName.trim().replace(/\\/g, "/").split("/").pop() ?? "";
  if (input.businessId !== owner.business.id
    || !Number.isSafeInteger(input.size)
    || input.size <= 0
    || input.size > MAX_PROPERTY_DOCUMENT_BYTES
    || !propertyDocumentContentTypes.has(contentType)
    || !propertyDocumentCategories.has(input.category)
    || !fileName
    || fileName.length > 255
    || !input.displayName.trim()) {
    res.status(400).json({ error: "Choose a supported file up to 25 MB and provide a valid name and category." });
    return;
  }
  try {
    const { uploadURL, objectPath } = await objectStorage.getObjectEntityUploadURLForSubPath("property-reference-documents");
    const document: PropertyReferenceDocumentRecord = {
      id: randomUUID(),
      displayName: input.displayName.trim(),
      originalFileName: fileName,
      contentType,
      size: input.size,
      category: input.category,
      objectPath,
      status: "uploading",
      uploadedBy: getRequestUserId(req) ?? null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      archivedAt: null,
    };
    const result = await mutatePropertyDocuments(parsedParams.data.propertyId, owner.business.id, documents => [
      ...documents,
      document,
    ]);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({
      document: publicPropertyDocument(parsedParams.data.propertyId, owner.business.id, document),
      uploadUrl: uploadURL,
    });
  } catch (error) {
    res.status(500).json({ error: "Could not prepare this property document upload" });
  }
});

router.post("/properties/:propertyId/reference-documents/:documentId/complete", async (req, res): Promise<void> => {
  const parsedParams = CompletePropertyReferenceDocumentUploadParams.safeParse(req.params);
  const parsedBody = CompletePropertyReferenceDocumentUploadBody.safeParse(req.body);
  const owner = await resolveMutationBusiness(req);
  if (!parsedParams.success || !parsedBody.success || !owner.ok || parsedBody.data.businessId !== owner.business.id) {
    res.status(400).json({ error: "Valid property, document, and business identifiers are required" });
    return;
  }
  const propertyResult = await loadPropertyInScope(parsedParams.data.propertyId, owner.business.id, "manage");
  if ("error" in propertyResult) {
    res.status(404).json({ error: propertyResult.error });
    return;
  }
  const pending = findPropertyDocument(propertyResult.property.referenceDocuments ?? [], parsedParams.data.documentId);
  if (!pending || pending.status === "archived") {
    res.status(404).json({ error: "Pending property document not found" });
    return;
  }
  try {
    const file = await objectStorage.getObjectEntityFile(pending.objectPath);
    const [metadata] = await file.getMetadata();
    const uploadedSize = Number(metadata.size);
    const uploadedType = String(metadata.contentType ?? "").split(";")[0].trim().toLowerCase();
    if (uploadedSize !== pending.size || uploadedType !== pending.contentType) {
      res.status(409).json({ error: "The uploaded file does not match the reserved document details." });
      return;
    }
    const result = await mutatePropertyDocuments(parsedParams.data.propertyId, owner.business.id, documents =>
      documents.map(document => document.id === pending.id && document.status === "uploading"
        ? { ...document, status: "available", updatedAt: new Date().toISOString() }
        : document),
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    const completed = findPropertyDocument(result.documents, pending.id);
    if (!completed || completed.status !== "available") {
      res.status(409).json({ error: "This property document is no longer awaiting upload completion." });
      return;
    }
    res.json(CompletePropertyReferenceDocumentUploadResponse.parse(
      publicPropertyDocument(parsedParams.data.propertyId, owner.business.id, completed),
    ));
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(409).json({ error: "The file has not finished uploading. Please retry the upload." });
      return;
    }
    res.status(500).json({ error: "Could not confirm this property document upload" });
  }
});

router.patch("/properties/:propertyId/reference-documents/:documentId", async (req, res): Promise<void> => {
  const parsedParams = UpdatePropertyReferenceDocumentParams.safeParse(req.params);
  const parsedBody = UpdatePropertyReferenceDocumentBody.safeParse(req.body);
  const owner = await resolveMutationBusiness(req);
  if (!parsedParams.success || !parsedBody.success || !owner.ok || parsedBody.data.businessId !== owner.business.id) {
    res.status(400).json({ error: "Valid property, document, and business identifiers are required" });
    return;
  }
  const { displayName, archive } = parsedBody.data;
  if ((!displayName || !displayName.trim()) && archive !== true) {
    res.status(400).json({ error: "Provide a new name or archive the document." });
    return;
  }
  let missingDocument = false;
  let archivedDocument = false;
  const result = await mutatePropertyDocuments(parsedParams.data.propertyId, owner.business.id, documents =>
    documents.map(document => {
      if (document.id !== parsedParams.data.documentId) return document;
      if (document.status === "archived") {
        archivedDocument = true;
        return document;
      }
      if (archive === true) {
        return { ...document, status: "archived", archivedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      }
      return { ...document, displayName: displayName!.trim(), updatedAt: new Date().toISOString() };
    }),
  );
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  const updated = findPropertyDocument(result.documents, parsedParams.data.documentId);
  if (!updated) missingDocument = true;
  if (missingDocument) {
    res.status(404).json({ error: "Property document not found" });
    return;
  }
  if (archivedDocument && displayName) {
    res.status(409).json({ error: "Archived property documents cannot be renamed." });
    return;
  }
  res.json(UpdatePropertyReferenceDocumentResponse.parse(
    publicPropertyDocument(parsedParams.data.propertyId, owner.business.id, updated!),
  ));
});

router.get("/properties/:propertyId/reference-documents/:documentId/content", async (req, res): Promise<void> => {
  const rawPropertyId = Array.isArray(req.params.propertyId) ? req.params.propertyId[0] : req.params.propertyId;
  const propertyId = Number(rawPropertyId);
  const documentId = Array.isArray(req.params.documentId) ? req.params.documentId[0] : req.params.documentId;
  const parsedQuery = DownloadPropertyReferenceDocumentQueryParams.safeParse(req.query);
  if (!Number.isSafeInteger(propertyId) || propertyId <= 0 || !documentId || !parsedQuery.success) {
    res.status(400).json({ error: "Valid propertyId, documentId, and businessId are required" });
    return;
  }
  const business = await requestedBusiness(req);
  if (!business || business.id !== parsedQuery.data.businessId) {
    res.status(400).json({ error: "A valid active businessId is required" });
    return;
  }
  const result = await loadPropertyInScope(propertyId, business.id, "view");
  if ("error" in result) {
    res.status(404).json({ error: result.error });
    return;
  }
  const document = findPropertyDocument(result.property.referenceDocuments ?? [], documentId);
  if (!document || document.status !== "available") {
    res.status(404).json({ error: "Property document not found" });
    return;
  }
  try {
    const file = await objectStorage.getObjectEntityFile(document.objectPath);
    const extension = document.originalFileName.includes(".")
      ? document.originalFileName.slice(document.originalFileName.lastIndexOf("."))
      : "";
    const downloadName = (document.displayName.includes(".") || !extension
      ? document.displayName
      : `${document.displayName}${extension}`).replace(/[\r\n"]/g, "_");
    res.setHeader("Content-Type", document.contentType);
    res.setHeader("Content-Length", String(document.size));
    const disposition = inlinePropertyDocumentTypes.has(document.contentType) ? "inline" : "attachment";
    res.setHeader("Content-Disposition", `${disposition}; filename*=UTF-8''${encodeURIComponent(downloadName)}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const stream = file.createReadStream();
    stream.on("error", error => {
      if (res.headersSent) res.destroy(error);
      else res.status(500).json({ error: "Could not open this property document" });
    });
    stream.pipe(res);
    return;
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Property document not found" });
      return;
    }
    res.status(500).json({ error: "Could not open this property document" });
  }
});

router.get("/pricing-profiles", async (req, res): Promise<void> => {
  const business = await requestedBusiness(req);
  if (!business) { res.status(400).json({ error: "A valid businessId is required" }); return; }
  const rows = await db.select().from(servicePricingProfileVersionsTable)
    .where(eq(servicePricingProfileVersionsTable.businessId, business.id))
    .orderBy(desc(servicePricingProfileVersionsTable.version));
  const latest = new Map<string, typeof rows[number]>();
  for (const row of rows) {
    const key = `${row.businessId}:${row.serviceKey}`;
    if (!latest.has(key)) latest.set(key, row);
  }
  res.json([...latest.values()]);
});

router.post("/pricing-profiles", async (req, res): Promise<void> => {
  const parsed = CreateAerialQuotePricingProfileVersionBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const owner = await resolveMutationBusiness(req);
  if (!owner.ok) { res.status(400).json({ error: owner.error }); return; }
  if (!serviceKeys.has(parsed.data.serviceKey)) { res.status(400).json({ error: "Unsupported service profile" }); return; }
  const rules = servicePricingRulesSchema.safeParse(parsed.data.rules);
  if (!rules.success) { res.status(400).json({ error: rules.error.message }); return; }
  const created = await db.transaction(async (tx) => {
    await tx.select({ id: businessesTable.id }).from(businessesTable)
      .where(eq(businessesTable.id, owner.business.id)).for("update");
    const [latest] = await tx.select({ version: servicePricingProfileVersionsTable.version })
      .from(servicePricingProfileVersionsTable)
      .where(and(
        eq(servicePricingProfileVersionsTable.businessId, owner.business.id),
        eq(servicePricingProfileVersionsTable.serviceKey, parsed.data.serviceKey),
      ))
      .orderBy(desc(servicePricingProfileVersionsTable.version)).limit(1);
    const [profile] = await tx.insert(servicePricingProfileVersionsTable).values({
      businessId: owner.business.id,
      serviceKey: parsed.data.serviceKey,
      version: (latest?.version ?? 0) + 1,
      displayName: parsed.data.displayName.trim(),
      rules: rules.data,
      createdBy: getRequestUserId(req) ?? null,
    }).returning();
    return profile;
  });
  res.status(201).json(created);
});

async function calculateForRequest(input: {
  businessId: number;
  propertyId: number;
  measurementRevisionId: number;
  serviceKey: string;
  profileVersion: number;
}, businessId: number) {
  const propertyResult = await loadPropertyInScope(input.propertyId, businessId, "estimate");
  if ("error" in propertyResult) throw new Error(propertyResult.error);
  const [revision] = await db.select().from(propertyMeasurementRevisionsTable).where(and(
    eq(propertyMeasurementRevisionsTable.id, input.measurementRevisionId),
    eq(propertyMeasurementRevisionsTable.propertyId, input.propertyId),
  )).limit(1);
  if (!revision) throw new Error("Measurement revision not found");
  const [profile] = await db.select().from(servicePricingProfileVersionsTable).where(and(
    eq(servicePricingProfileVersionsTable.businessId, businessId),
    eq(servicePricingProfileVersionsTable.serviceKey, input.serviceKey),
    eq(servicePricingProfileVersionsTable.version, input.profileVersion),
  )).limit(1);
  if (!profile) throw new Error("Pricing profile version not found");
  return {
    property: propertyResult.property,
    revision,
    profile,
    result: calculateServiceEstimate({
      serviceKey: input.serviceKey,
      profileVersion: input.profileVersion,
      rules: profile.rules,
      entries: revision.entries,
    }),
  };
}

router.post("/calculate", async (req, res): Promise<void> => {
  const parsed = CalculateAerialQuoteServiceBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const business = await requestedBusiness(req);
  if (!business) { res.status(400).json({ error: "A valid businessId is required" }); return; }
  try {
    const { result } = await calculateForRequest(parsed.data, business.id);
    res.json({
      ...result,
      lineItems: result.lineItems.map((line, index) => ({
        id: index + 1,
        ...line,
        total: roundCurrency(line.quantity * line.unitCost),
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Calculation failed";
    res.status(message.includes("not found") ? 404 : 400).json({ error: message });
  }
});

router.post("/estimates", async (req, res): Promise<void> => {
  const parsed = CreateAerialQuoteEstimateBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const owner = await resolveMutationBusiness(req);
  if (!owner.ok) { res.status(400).json({ error: owner.error }); return; }
  try {
    const { property, result } = await calculateForRequest(parsed.data, owner.business.id);
    const prospect = await validateProspect(parsed.data.prospectId, owner.business.id);
    if (parsed.data.prospectId != null && !prospect) {
      res.status(409).json({ error: "Prospect is not owned by this legal business" });
      return;
    }
    if (property.prospectId && parsed.data.prospectId != null && parsed.data.prospectId !== property.prospectId) {
      res.status(409).json({ error: "Property is linked to a different prospect" });
      return;
    }
    const linkedProspectId = parsed.data.prospectId ?? property.prospectId ?? null;
    const clientId = parsed.data.clientId ?? property.clientId ?? prospect?.clientId ?? null;
    if (!await validateClient(clientId, owner.business.id)) {
      res.status(409).json({ error: "Client is not owned by this legal business" });
      return;
    }
    const workAddress = [property.street, property.city, property.state, property.zip].filter(Boolean).join(", ") || null;
    const { subtotal, total } = calculateEstimateTotals(result.lineItems, null, null);
    const [estimate] = await db.insert(estimatesTable).values({
      title: parsed.data.title.trim(),
      clientId: clientId ?? null,
      propertyId: property.id,
      prospectId: linkedProspectId,
      template: "Aerial Quote",
      status: "draft",
      subtotal: subtotal.toString(),
      total: total.toString(),
      workAddress,
      notes: parsed.data.notes ?? null,
      lineItems: result.lineItems.map((line, index) => ({ ...line, id: index + 1 })),
      calculationSnapshot: {
        propertyId: property.id,
        measurementRevisionId: parsed.data.measurementRevisionId,
        serviceKey: result.serviceKey,
        profileVersion: result.profileVersion,
        calculation: result.calculationSnapshot,
      },
      businessId: owner.business.id,
      businessLine: owner.business.slug,
    }).returning();
    if (linkedProspectId) {
      await db.update(prospectsTable).set({
        linkedEstimateId: estimate.id,
        status: "quote_in_progress",
        updatedAt: new Date(),
      }).where(eq(prospectsTable.id, linkedProspectId));
      await db.insert(prospectEventsTable).values({
        prospectId: linkedProspectId,
        type: "estimate_linked",
        newValue: estimate.title,
      });
    }
    res.status(201).json({
      id: estimate.id,
      title: estimate.title,
      clientId: estimate.clientId,
      propertyId: estimate.propertyId,
      prospectId: estimate.prospectId,
      status: estimate.status,
      subtotal: Number(estimate.subtotal),
      total: Number(estimate.total),
      workAddress: estimate.workAddress,
      lineItems: result.lineItems.map((line, index) => ({
        id: index + 1,
        ...line,
        total: roundCurrency(line.quantity * line.unitCost),
      })),
      createdAt: estimate.createdAt.toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Estimate creation failed";
    res.status(message.includes("not found") ? 404 : 400).json({ error: message });
  }
});

router.get("/estimates/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const business = await requestedBusiness(req);
  if (!business || !Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "A valid business and estimate are required" });
    return;
  }
  const [estimate] = await db.select().from(estimatesTable).where(and(
    eq(estimatesTable.id, id),
    eq(estimatesTable.businessId, business.id),
    eq(estimatesTable.template, "Aerial Quote"),
    eq(estimatesTable.status, "draft"),
  )).limit(1);
  if (!estimate || estimate.jobId != null) {
    res.status(404).json({ error: "Editable Aerial Quote draft not found" });
    return;
  }
  const events = await db.select({ id: estimateQuoteEventsTable.id })
    .from(estimateQuoteEventsTable)
    .where(eq(estimateQuoteEventsTable.estimateId, id))
    .limit(1);
  if (events.length) {
    res.status(409).json({ error: "This estimate has quote history and can no longer be edited in Aerial Quote." });
    return;
  }
  const snapshot = estimate.calculationSnapshot as any;
  const services = Array.isArray(snapshot?.services)
    ? snapshot.services.map((service: any) => ({
      serviceKey: service.serviceKey,
      profileVersion: service.profileVersion,
    }))
    : snapshot?.serviceKey && Number.isSafeInteger(snapshot?.profileVersion)
      ? [{ serviceKey: snapshot.serviceKey, profileVersion: snapshot.profileVersion }]
      : [];
  res.json({
    id: estimate.id,
    title: estimate.title,
    template: estimate.template,
    status: estimate.status,
    propertyId: estimate.propertyId,
    prospectId: estimate.prospectId,
    clientId: estimate.clientId,
    subtotal: Number(estimate.subtotal ?? 0),
    total: Number(estimate.total ?? 0),
    workAddress: estimate.workAddress,
    lineItems: estimate.lineItems,
    notes: estimate.notes,
    measurementRevisionId: snapshot?.measurementRevisionId ?? null,
    services,
  });
});

router.put("/estimates/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const parsed = SaveAerialQuoteWorkInProgressBody.safeParse(req.body);
  const owner = await resolveMutationBusiness(req);
  if (!Number.isSafeInteger(id) || id <= 0 || !parsed.success || !owner.ok) {
    res.status(400).json({
      error: !parsed.success ? parsed.error.message
        : owner.ok ? "Invalid estimate ID" : owner.error,
    });
    return;
  }
  const [existing] = await db.select().from(estimatesTable).where(and(
    eq(estimatesTable.id, id),
    eq(estimatesTable.businessId, owner.business.id),
    eq(estimatesTable.template, "Aerial Quote"),
    eq(estimatesTable.status, "draft"),
  )).limit(1);
  if (!existing || existing.jobId != null) {
    res.status(404).json({ error: "Editable Aerial Quote draft not found" });
    return;
  }
  const events = await db.select({ id: estimateQuoteEventsTable.id })
    .from(estimateQuoteEventsTable)
    .where(eq(estimateQuoteEventsTable.estimateId, id))
    .limit(1);
  if (events.length) {
    res.status(409).json({ error: "This estimate has quote history and can no longer be edited in Aerial Quote." });
    return;
  }
  if (parsed.data.propertyId !== existing.propertyId
    || (parsed.data.prospectId ?? null) !== (existing.prospectId ?? null)
    || (parsed.data.clientId ?? null) !== (existing.clientId ?? null)) {
    res.status(409).json({ error: "Changing an estimate's property or customer requires a new estimate." });
    return;
  }
  if (!parsed.data.propertyId || !parsed.data.measurementRevisionId || !parsed.data.services.length) {
    res.status(409).json({ error: "Choose a property, save a measurement revision, and add at least one priced service." });
    return;
  }
  const [revision] = await db.select().from(propertyMeasurementRevisionsTable).where(and(
    eq(propertyMeasurementRevisionsTable.id, parsed.data.measurementRevisionId),
    eq(propertyMeasurementRevisionsTable.propertyId, parsed.data.propertyId),
  )).limit(1);
  if (!revision || measurementEntriesFingerprint(revision.entries)
    !== measurementEntriesFingerprint(parsed.data.measurementEntries)) {
    res.status(409).json({ error: "Save the current measurements as a new revision before updating this estimate." });
    return;
  }
  try {
    const values = await buildWorkInProgressValues(parsed.data, owner.business.id, revision.entries);
    const [updated] = await db.update(estimatesTable).set({
      title: parsed.data.title.trim(),
      ...values,
      template: "Aerial Quote",
      subtotal: String(values.subtotal),
      total: String(values.total),
      calculationSnapshot: {
        propertyId: parsed.data.propertyId,
        measurementRevisionId: parsed.data.measurementRevisionId,
        services: (values.calculationSnapshot as any).serviceCalculations,
      },
    }).where(and(
      eq(estimatesTable.id, id),
      eq(estimatesTable.businessId, owner.business.id),
      eq(estimatesTable.template, "Aerial Quote"),
      eq(estimatesTable.status, "draft"),
    )).returning();
    if (!updated) {
      res.status(409).json({ error: "This estimate changed while it was being updated. Reload it before continuing." });
      return;
    }
    res.json(updated);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update this estimate";
    res.status(message.includes("not found") ? 404 : 409).json({ error: message });
  }
});

const workInProgressTemplate = "Aerial Quote Work in Progress";

function workInProgressResponse(estimate: any, draftState: Record<string, unknown>) {
  return {
    id: estimate.id,
    title: estimate.title,
    template: estimate.template,
    status: estimate.status,
    propertyId: estimate.propertyId ?? null,
    prospectId: estimate.prospectId ?? null,
    clientId: estimate.clientId ?? null,
    subtotal: Number(estimate.subtotal ?? 0),
    total: Number(estimate.total ?? 0),
    lineItems: Array.isArray(estimate.lineItems) ? estimate.lineItems.map((line: any, index: number) => ({
      ...line,
      id: line.id ?? index + 1,
      total: roundCurrency(Number(line.quantity ?? 0) * Number(line.unitCost ?? 0)),
    })) : [],
    draftState,
    savedAt: (estimate.calculationSnapshot as any)?.savedAt
      ?? (estimate.createdAt instanceof Date ? estimate.createdAt.toISOString() : String(estimate.createdAt)),
  };
}

async function buildWorkInProgressValues(
  input: typeof SaveAerialQuoteWorkInProgressBody._type,
  businessId: number,
  trustedRevisionEntries?: unknown,
) {
  let property: any = null;
  if (input.propertyId != null) {
    const result = await loadPropertyInScope(input.propertyId, businessId, "estimate");
    if ("error" in result) throw new Error(result.error);
    property = result.property;
  }
  const prospect = await validateProspect(input.prospectId, businessId);
  if (input.prospectId != null && !prospect) throw new Error("Prospect is not owned by this legal business");
  const linkedProspectId = input.prospectId ?? property?.prospectId ?? null;
  const clientId = input.clientId ?? property?.clientId ?? prospect?.clientId ?? null;
  if (!await validateClient(clientId, businessId)) throw new Error("Client is not owned by this legal business");
  if (property?.prospectId && input.prospectId != null && input.prospectId !== property.prospectId) {
    throw new Error("Property is linked to a different prospect");
  }

  const rawEntries = input.measurementEntries as any[];
  let entries: any[];
  if (input.measurementRevisionId != null && input.draftState.measurementDirty !== true) {
    if (!property) throw new Error("Property not found for measurement revision");
    if (Array.isArray(trustedRevisionEntries)) {
      entries = trustedRevisionEntries as any[];
    } else {
      const [savedRevision] = await db.select().from(propertyMeasurementRevisionsTable).where(and(
        eq(propertyMeasurementRevisionsTable.id, input.measurementRevisionId),
        eq(propertyMeasurementRevisionsTable.propertyId, property.id),
      )).limit(1);
      if (!savedRevision) throw new Error("Measurement revision not found");
      entries = savedRevision.entries as any[];
    }
  } else {
    entries = await canonicalizeMeasurementEntries(rawEntries, property, {
      allowIncomplete: true,
      source: input.measurementSource,
    });
  }
  const entriesReady = entries.length > 0
    && entries.some(entry => entry.role !== "property_boundary")
    && entries.every(entry =>
    typeof entry.label === "string" && entry.label.trim()
    && typeof entry.category === "string" && entry.category.trim()
    && Number.isFinite(Number(entry.quantity)) && Number(entry.quantity) >= 0
    && typeof entry.kind === "string" && typeof entry.unit === "string",
  );
  const serviceResults: Array<{ serviceKey: string; profileVersion: number; calculation: any }> = [];
  if (entriesReady) {
    for (const selection of input.services) {
      const [profile] = await db.select().from(servicePricingProfileVersionsTable).where(and(
        eq(servicePricingProfileVersionsTable.businessId, businessId),
        eq(servicePricingProfileVersionsTable.serviceKey, selection.serviceKey),
        eq(servicePricingProfileVersionsTable.version, selection.profileVersion),
      )).limit(1);
      if (!profile) throw new Error(`Pricing profile version not found for ${selection.serviceKey}`);
      const calculation = calculateServiceEstimate({
        serviceKey: selection.serviceKey,
        profileVersion: selection.profileVersion,
        rules: profile.rules,
        entries,
      });
      serviceResults.push({ serviceKey: selection.serviceKey, profileVersion: selection.profileVersion, calculation });
    }
  }
  const lineItems = serviceResults.flatMap(({ serviceKey, calculation }) =>
    calculation.lineItems.map((line: any) => ({
      ...line,
      category: serviceKey,
      description: `${serviceKey.replaceAll("_", " ")} — ${line.description}`,
    })),
  );
  const totals = calculateEstimateTotals(lineItems, null, null);
  const workAddress = property
    ? [property.street, property.city, property.state, property.zip].filter(Boolean).join(", ") || null
    : null;
  return {
    propertyId: property?.id ?? null,
    prospectId: linkedProspectId,
    clientId,
    workAddress,
    lineItems: lineItems.map((line: any, index: number) => ({ ...line, id: index + 1 })),
    subtotal: totals.subtotal,
    total: totals.total,
    calculationSnapshot: {
      kind: "aerial_quote_work_in_progress",
      draft: { ...input, measurementEntries: entries },
      serviceCalculations: serviceResults,
      savedAt: new Date().toISOString(),
    },
  };
}

router.get("/work-in-progress", async (req, res): Promise<void> => {
  const business = await requestedBusiness(req);
  if (!business) { res.status(400).json({ error: "A valid businessId is required" }); return; }
  const drafts = await db.select().from(estimatesTable).where(and(
    eq(estimatesTable.businessId, business.id),
    eq(estimatesTable.template, workInProgressTemplate),
    eq(estimatesTable.status, "draft"),
  )).orderBy(desc(estimatesTable.createdAt));
  res.json(drafts.map(estimate => {
    const snapshot = estimate.calculationSnapshot as any;
    return workInProgressResponse(estimate, snapshot?.draft ?? {});
  }));
});

router.get("/work-in-progress/:id", async (req, res): Promise<void> => {
  const business = await requestedBusiness(req);
  const id = Number(req.params.id);
  if (!business || !Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "A valid business and estimate are required" }); return;
  }
  const [estimate] = await db.select().from(estimatesTable).where(and(
    eq(estimatesTable.id, id),
    eq(estimatesTable.businessId, business.id),
    eq(estimatesTable.template, workInProgressTemplate),
    eq(estimatesTable.status, "draft"),
  )).limit(1);
  if (!estimate) { res.status(404).json({ error: "Work-in-progress estimate not found" }); return; }
  const snapshot = estimate.calculationSnapshot as any;
  res.json(workInProgressResponse(estimate, snapshot?.draft ?? {}));
});

router.post("/work-in-progress", async (req, res): Promise<void> => {
  const parsed = SaveAerialQuoteWorkInProgressBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const owner = await resolveMutationBusiness(req);
  if (!owner.ok) { res.status(400).json({ error: owner.error }); return; }
  try {
    const values = await buildWorkInProgressValues(parsed.data, owner.business.id);
    let estimate: any;
    if (parsed.data.estimateId != null) {
      const [existing] = await db.select().from(estimatesTable).where(and(
        eq(estimatesTable.id, parsed.data.estimateId),
        eq(estimatesTable.businessId, owner.business.id),
      )).limit(1);
      if (!existing || existing.template !== workInProgressTemplate || existing.status !== "draft") {
        res.status(409).json({ error: "This work-in-progress estimate is no longer editable." }); return;
      }
      const events = await db.select({ id: estimateQuoteEventsTable.id }).from(estimateQuoteEventsTable)
        .where(eq(estimateQuoteEventsTable.estimateId, existing.id)).limit(1);
      if (events.length) { res.status(409).json({ error: "This estimate has quote history and can no longer be edited here." }); return; }
      [estimate] = await db.update(estimatesTable).set({
        title: parsed.data.title.trim(),
        ...values,
        subtotal: String(values.subtotal),
        total: String(values.total),
        calculationSnapshot: values.calculationSnapshot,
      }).where(and(
        eq(estimatesTable.id, existing.id),
        eq(estimatesTable.template, workInProgressTemplate),
        eq(estimatesTable.status, "draft"),
      )).returning();
      if (!estimate) {
        res.status(409).json({ error: "This work-in-progress estimate changed while it was being saved. Reload it before continuing." });
        return;
      }
    } else {
      [estimate] = await db.insert(estimatesTable).values({
        title: parsed.data.title.trim(),
        template: workInProgressTemplate,
        status: "draft",
        ...values,
        subtotal: String(values.subtotal),
        total: String(values.total),
        businessId: owner.business.id,
        businessLine: owner.business.slug,
      }).returning();
    }
    res.status(parsed.data.estimateId == null ? 201 : 200)
      .json(workInProgressResponse(
        estimate,
        (values.calculationSnapshot as any).draft as Record<string, unknown>,
      ));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save work in progress";
    const status = error instanceof MeasurementGeometryError
      ? error.status
      : message.includes("not found") ? 404 : 409;
    res.status(status).json({ error: message });
  }
});

router.post("/work-in-progress/:id/complete", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const owner = await resolveMutationBusiness(req);
  if (!owner.ok || !Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: owner.ok ? "Invalid estimate ID" : owner.error }); return;
  }
  const [estimate] = await db.select().from(estimatesTable).where(and(
    eq(estimatesTable.id, id),
    eq(estimatesTable.businessId, owner.business.id),
    eq(estimatesTable.template, workInProgressTemplate),
    eq(estimatesTable.status, "draft"),
  )).limit(1);
  if (!estimate) { res.status(404).json({ error: "Work-in-progress estimate not found" }); return; }
  const snapshot = estimate.calculationSnapshot as any;
  const saved = snapshot?.draft;
  if (!saved?.propertyId || !saved?.measurementRevisionId || !saved?.services?.length) {
    res.status(409).json({ error: "Choose a property, save a measurement revision, and add at least one priced service." }); return;
  }
  const revision = await db.select().from(propertyMeasurementRevisionsTable).where(and(
    eq(propertyMeasurementRevisionsTable.id, saved.measurementRevisionId),
    eq(propertyMeasurementRevisionsTable.propertyId, saved.propertyId),
  )).limit(1);
      if (!revision[0] || measurementEntriesFingerprint(revision[0].entries)
        !== measurementEntriesFingerprint(saved.measurementEntries)) {
    res.status(409).json({ error: "Save the current measurements as a new revision before preparing the quote." }); return;
  }
  try {
    const values = await buildWorkInProgressValues(saved, owner.business.id, revision[0].entries);
    const [completed] = await db.update(estimatesTable).set({
      template: "Aerial Quote",
      ...values,
      subtotal: String(values.subtotal),
      total: String(values.total),
      calculationSnapshot: {
        propertyId: saved.propertyId,
        measurementRevisionId: saved.measurementRevisionId,
        services: snapshot.serviceCalculations,
      },
    }).where(and(
      eq(estimatesTable.id, id),
      eq(estimatesTable.template, workInProgressTemplate),
      eq(estimatesTable.status, "draft"),
    )).returning();
    if (!completed) {
      res.status(409).json({ error: "This work-in-progress estimate changed while it was being prepared. Reload it before continuing." });
      return;
    }
    res.json(completed);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not prepare this estimate";
    res.status(message.includes("not found") ? 404 : 409).json({ error: message });
  }
});

export default router;
