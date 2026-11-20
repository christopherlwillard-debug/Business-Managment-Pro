# BuildPro — Property Measurement & Takeoff Architecture

**Status:** Implemented in Development; signed-in desktop/mobile verification passed; production excluded
**Prepared:** 2026-11-19
**Scope:** Repository-verified review of the existing CRM, property, measurement, Aerial Quote, estimate, file-storage, and map paths. The implementation reuses those systems and adds one nullable field to the existing Development `properties` table. Signed-in desktop/mobile verification used a temporary Development property and manual measurement, both removed afterward. Production remains untouched.

## 1. Executive summary

BuildPro already has the right central property record and reusable measurement/estimate path. A property belongs to a business and may be linked to a client, a prospect, or both. `property_measurement_revisions` is the existing append-only history; `estimates` and its quote-event system own quotes and customer authorization. Client and prospect profiles already surface property and quote information. Aerial Quote has server-persisted Work in Progress estimates and multi-service selection, with each service calculated from its saved pricing-profile version on the server.

The approved implementation extends the existing JSONB revision entries with structured polygon/line geometry, a non-billable property-boundary role, per-feature labels/categories/colors, and server-authored imagery provenance: provider, exact source/layer, explicit capture-date status, capture years, source resolution when available, measurement date, geometry method, eligibility, and verification time. The server validates and recalculates geometry-derived quantities. A permission-checked server preflight verifies the exact active layer before drawing; finished outlines and revision saves are checked again. Unverified imagery stays view-only with no automatic fallback. Client and prospect property surfaces reuse the saved revisions and render a read-only map inventory. No new measurement, document, property, estimate, or quote system is introduced.

**Decision:** Keep `properties` and `property_measurement_revisions` as the sources of truth for properties and measurement history. Revision JSONB entries are the backward-compatible, validated takeoff snapshot for the whole-property boundary and separate area/linear features. The server validates geometry and derives its quantities before revision storage; only server-saved revision entries and saved pricing-profile versions feed estimate calculations. Continue to use the existing estimate/WIP/Quote Center lifecycle and preserve exact profile versions and revision identity.

Property reference files already use `properties.reference_documents` for metadata and private Object Storage for bytes. The shared profile panel lists, renames, archives, and opens those files after property-scoped permission checks. Archived metadata and bytes are retained; prospect conversion keeps the same property and document manifest. No document table or new storage subsystem is needed.

No map provider, endpoint, credential, or subscription was changed. Official source terms were checked for the exact configured Kentucky and Indiana imagery layers. The Kentucky Phase 3 layer is eligible only for Kentucky properties whose sampled geometry points intersect the exact imagery footprint layer; Indiana geometry is eligible only after the active ImageServer confirms every sampled point and records its visible catalog capture years. Server outages or uncovered samples block saving. Esri current imagery, OpenStreetMap imagery/detected outlines, and Illinois imagery remain view-only for saving geometry. A failed state layer never falls back to another provider. Google restrictions and ADR-035 remain in force; no Google imagery is introduced. Manual/on-site numeric measurements remain available regardless of imagery eligibility.

## 2. Verified current architecture

### 2.1 Core records and source of truth

| Concept | Current source | Verified behavior and limitation |
|---|---|---|
| Property | `properties` | Business-owned row with optional `client_id` and `prospect_id`, nullable `property_type`, label, postal address, notes, timestamps, and the existing reference-document manifest. It has no dedicated boundary or coordinate columns. `properties.ts`. |
| Saved measurement history | `property_measurement_revisions` | One property reference, positive sequential revision, source (`manual` or `on_site`), JSONB `entries`, notes, author and timestamp. Unique by property/revision. `property-measurement-revisions.ts:7-21`. |
| Measurement entry contract | `MeasurementEntry` and generated API Zod contract | Backward-compatible JSONB entries carry optional feature ID/role, Polygon or LineString geometry, color, geometry method, measurement date, exact imagery provenance/resolution/date status, reference-document ID, and perimeter quantity/unit. Legacy numeric entries remain readable and unchanged. |
| Pricing | `service_pricing_profile_versions` | Business/service/version keyed rules; each version is retained. `service-pricing-profile-versions.ts:6-19`. |
| Estimate / quote | `estimates` plus `estimate_quote_events` | Estimate owns line items, customer/property/business links and calculation snapshot. Quote events own frozen quote revisions, delivery, customer decisions and separate work-authorization history. `estimates.ts:10-42`; System Registry → Estimates. |
| Aerial Quote Work in Progress | Existing `estimates` rows with the WIP template | Server saves and updates one existing WIP row by ID, rejects rows with quote history, and prepares that same row as a standard Aerial Quote draft. It is separated from customer-ready quote states until completion. `aerial-quote.ts:800-852,854-914`; System Registry → Aerial Quote. |
| Client | `clients` | Customer record. Multiple properties are queried by client ID from the shared property list route. |
| Prospect | `prospects` | CRM record. Prospect detail returns its associated properties and estimates. The current prospect drawer displays saved properties and quote history. `prospects.ts:335-365`; `ProspectDrawer.tsx:1060-1097`. |
| Property files | `properties.reference_documents` plus private Object Storage | Property-scoped metadata and access are reused. Bytes remain private, reads recheck property view access, management requires manage permission, and archive retains the records and files. No separate document table exists. |
| Map and geometry | `AerialQuoteMap.tsx`, map utilities, API geometry engine | Structured geometry is stored inside immutable revision entries. The map displays categories/layers and keeps view-only sources from being saved. The server validates geometry and recalculates area, perimeter, and length. |

### 2.2 Current relationships

```text
businesses
  ├── clients
  ├── prospects ── optional converted client_id
  └── properties
       ├── optional client_id
       ├── optional prospect_id
       ├── property_business_access (same-legal-business grants)
       ├── property_measurement_revisions (append-only)
        │    └── JSONB entries (legacy numeric and new structured features)
       └── estimates (property_id; exact measurement/profile references in snapshot)
            └── estimate_quote_events (frozen quote decisions and authorization)

service_pricing_profile_versions
  └── business + service key + version
       └── selected by server-side Aerial Quote estimate calculation
```

`properties.ts:11-13` supports both optional customer links. Prospect conversion is transactional: it assigns the client ID to properties already linked to the prospect and retains the prospect relationship; it refuses conversion if a prospect property is linked to another client. `prospects.ts:939-945,982-1014`. This is the existing no-duplicate path to preserve. Do not create a second property when a prospect becomes a client.

An estimate can link to a property, client and prospect. Aerial Quote stores the property and measurement revision in the calculation snapshot. That measurement reference is currently a snapshot value rather than a relational foreign key (`estimates.ts:28-31`; `aerial-quote.ts:481-502`). Keep the snapshot traceable and immutable through quote delivery and decision events.

### 2.3 Existing UI and workflows

**Client Profile**

- `ClientProfileDrawer.tsx:29-30,580-587` exposes Properties and Quotes tabs.
- `ClientPropertiesQuotes.tsx:57-70` obtains properties and their measurement revisions through the Aerial Quote APIs.
- The Properties tab supports multiple properties, immutable revision history, a map/inventory preview, property quote history, and separate Measure Property / Build Quote actions.
- Quote history is linked back to a property when an estimate has `propertyId` (`ClientPropertiesQuotes.tsx:398-464`).

**Prospect Profile**

- `prospects.ts:348-365` returns property and estimate lists in prospect detail.
- `ProspectDrawer.tsx:1060-1097` renders the property and quote history, with a route back to Aerial Quote for a property.
- The property section now opens a reusable saved-revision map/inventory preview alongside property documents and property-specific quote history.

**Aerial Quote**

- The live entry page `AerialQuote.tsx` re-exports `AerialQuoteManual.tsx`. The manual page imports and renders `AerialQuoteMap` (`AerialQuote.tsx:1`; `AerialQuoteManual.tsx:1-17,1132-1149`).
- `AerialQuoteMap` draws named polygon/line features, separates the whole-property boundary, toggles category layers, selects features, supports vertex edits, and displays an OSM boundary result only as a view-only candidate.
- Map saving is enabled only for the configured Kentucky Phase 3 layer and the Indiana Current Imagery layer. Other sources remain visible but view-only.
- The form stores map features in the existing measurement revision entries and keeps manual/on-site numeric rows available.
- Measurement saves append a revision through the existing API (`AerialQuoteManual.tsx:644-663`; `aerial-quote.ts:319-355`).
- The current UI supports multiple selected services with a saved profile version per selection (`AerialQuoteManual.tsx:154,183,493,797`). The WIP server calculates each selected service from the matching business/service/version profile and aggregates line items and totals (`aerial-quote.ts:700-765`). Preserve this server-side path.

### 2.4 Gaps identified in the audit and implementation response

1. **Boundary and billable feature roles are now distinct.** `property_boundary` remains separate from `service_region`; the calculation engine excludes the boundary from every service's eligible quantities. OSM detections are view-only candidates and cannot be saved directly.
2. **Category layers and feature selection are now present.** Named features are grouped by category, visibility toggles do not remove data, and selecting a map feature opens its metadata/vertices when the active source is approved.
3. **New geometry uses structured JSON.** Existing `aerial-map-geometry:` notes remain readable for historical revisions; new revisions use typed Polygon/LineString fields in the existing entries JSONB.
4. **The server owns saved geometry quantities.** Map previews may show provisional values, but revision saves recalculate quantities and perimeters in the API. Quote calculations use immutable saved revisions and versioned profiles.
5. **Property metrics and inventory are visible.** Boundary area, acreage, perimeter, separate features, category totals, and revision history appear in the map inventory and Client/Prospect profile workspace.
6. **Revision history stays immutable.** Editing a saved revision changes the next revision only; previous geometry and values are not overwritten.

These findings supersede source-level statements in the 2026-11-18 Aerial Quote audit that the active page has no map. Use the earlier audit for provider and pricing history, but validate future changes against the current source.

### 2.5 Existing map sources and boundary lookup

The current map code uses:

- Esri World Imagery as the current aerial layer, with its attribution string in `AerialQuoteMap.tsx:27-31`.
- Kentucky KyFromAbove, Indiana Geographic Information Office, and partial Illinois State Geological Survey imagery endpoints, with labels/attribution in `aerialQuoteImagery.ts:21-54`.
- OpenStreetMap raster tiles for the street-map mode (`AerialQuoteMap.tsx:30-31,325-345`).
- `/api/geocode` to center from an address (`AerialQuoteMap.tsx:178-205`).
- `/api/aerial/detect`, which queries the public Overpass endpoint for OSM-tagged paved/parking/commercial ways and relations (`aerial.ts:45-99`).

The implementation uses the existing endpoints without changing providers:

| Active layer | Eligibility | Evidence and runtime gate |
|---|---|---|
| Kentucky KyFromAbove Phase 3, 3-inch | Save geometry for Kentucky properties only after server state/extent and exact footprint-layer checks | Exact configured tile endpoint: `https://kygisserver.ky.gov/arcgis/rest/services/WGS84WM_Services/Ky_Imagery_Phase3_3IN_WGS84WM/MapServer/tile/{z}/{y}/{x}`; coverage query uses its `MapServer/2` footprint layer. Official KyFromAbove Phase 3 material describes statewide coverage; the distribution policy says acquired data is public domain: `https://kygeonet.ky.gov/kyfromabove/pdfs/KyFromAboveDistributionPolicy.pdf`. The revision records 3-inch resolution and 2022–2024 collection period. Exact capture date is explicitly `unknown` because the service does not expose one per footprint. |
| Indiana Current Imagery ImageServer | Save geometry for Indiana properties only where runtime samples are covered | Exact configured service: `https://di-ingov.img.arcgis.com/arcgis/rest/services/DynamicWebMercator/Indiana_Current_Imagery/ImageServer`. Service metadata/catalog identifies CC0 data; the API checks actual `/identify` responses at outline vertices, edge midpoints, and interior samples. Visible catalog-item `Name` / `Image_Year` values are retained as capture years and source resolution when named; exact dates are retained only if exposed, otherwise explicitly marked `unknown`. NoData, unavailable service, or failed checks block drawing/saving. |
| Esri World Imagery, OSM tiles/Overpass outlines, Illinois imagery | View-only | Saved commercial derived-measurement rights were not established for these exact configured layers. The map does not fall back to Esri underneath state imagery and does not save OSM-detected outlines directly. |

No Google provider is used. ADR-035 remains active: Google access restrictions are not bypassed, and all saved map geometry retains its exact approved provider/layer and server eligibility result. A failed layer stays blank and displays an error; the user must explicitly choose a different source, and unverified sources cannot save geometry. Manual/on-site numeric measurements do not require imagery and remain available. Any additional imagery source remains view-only until its exact active layer, coverage, licensing, derived-measurement rights, and server verification are reviewed.

### 2.6 Existing file storage

- `properties.reference_documents` stores property-scoped metadata; file bytes remain in private Object Storage.
- The existing property document API checks active-business access for listing/content reads and requires `manage` for upload, rename, and archive.
- Archived documents retain their manifest entry and private object. Prospect conversion retains the original property and its document manifest.
- The shared Client/Prospect `PropertyReferenceDocuments` panel uses this same system. No new document table or separate catalog is needed.

**Document-storage decision:** keep file bytes in the existing private Object Storage and metadata in the existing `properties.reference_documents` JSONB manifest. Per-property reads recheck `view`; document management requires `manage`; archived metadata and bytes remain retained. A separate child table was evaluated and rejected because the existing property manifest meets the current listing/lifecycle needs without independent cross-property queries. Documents are not geospatial evidence and do not belong in measurement revisions.

## 3. Approved property takeoff model

### 3.1 Ownership and revision invariants

- Keep `properties` as the one property record shared by client/prospect profile surfaces and Aerial Quote.
- Keep `property_measurement_revisions` as the single immutable measurement-history owner.
- Keep each saved revision as a complete snapshot: one optional whole-property boundary plus zero or more independent measurement features. Editing an old revision creates a new revision; never overwrite its geometry or quantities.
- A property may have many revisions and many estimates. A declined, expired, archived, or lost quote does not delete the property, its measurement revisions, or documents.
- Prospect conversion updates relationships on the existing property and estimate rows in the current transaction. Preserve the prospect ID/history and do not duplicate records.
- Keep view/measure/estimate/manage checks from `property-access.ts` / `aerial-quote.ts`; document access must additionally validate the linked property and grant on every metadata and download request.

### 3.2 Structured measurement feature

Represent geometry as structured JSON in each revision entry, rather than a JSON string in `notes`. Maintain backward compatibility with existing entries that have no geometry.

The API shape is an additive extension of the current entry contract:

```json
{
  "id": "stable-feature-id",
  "role": "service_region",
  "label": "Front lawn",
  "category": "lawn",
  "kind": "area",
  "geometry": {
    "type": "Polygon",
    "coordinates": [[[-87.11, 37.77], [-87.10, 37.77], [-87.10, 37.76], [-87.11, 37.77]]]
  },
  "quantity": 4200,
  "unit": "sq_ft",
  "perimeterQuantity": 264,
  "perimeterUnit": "ft",
  "color": "#4f9b64",
  "notes": null,
  "measurementMethod": "map_trace",
  "geometrySource": "ky_phase3",
  "geometryProvider": "Commonwealth of Kentucky, KyFromAbove",
  "geometryLayer": "https://kygisserver.ky.gov/arcgis/rest/services/WGS84WM_Services/Ky_Imagery_Phase3_3IN_WGS84WM/MapServer/tile/{z}/{y}/{x}",
  "imageryCaptureDates": [],
  "imageryCaptureDateStatus": "unknown",
  "imageryCaptureYears": ["2023"],
  "sourceResolution": "3 in",
  "imageryCollectionPeriod": "2022–2024",
  "sourceEligibility": "verified_for_geometry",
  "sourceVerifiedAt": "2026-11-19T12:00:00.000Z",
  "measuredAt": "2026-11-19T12:00:00.000Z",
  "geometryMethod": "map_drawn"
}
```

Use `role: "property_boundary"` for the whole-property outline and mark it non-billable; use `role: "service_region"` for selectable service features. Linear features use `LineString` geometry and length units. Multiple polygons or lines in one category remain separate features. The same category may be summed for a service, but a feature remains individually selectable and inspectable.

Categories should include the requested lawn/yard subareas, buildings/structures, driveways, parking, sidewalks, concrete/pavement, landscape/mulch beds, gravel, fencing, and configurable custom categories. Keep human-facing category/name/color independent from business-specific pricing categories. A category being visible on the map must not make it billable. Price only explicitly selected service-region measurements whose category/kind/unit match a saved pricing profile.

Keep reference geometry separate from both roles above. An explicitly entered measurement may identify an available property document and use `geometryMethod: "uploaded_reference"`; it remains a numeric measurement and must not be converted into map geometry. The document ID is validated against that same property. Uploaded site plans/photos and manually annotated sketches are never parsed, georeferenced, or treated as imagery-approved. A reference file is not evidence that its outline is geographically accurate.

Every measurement snapshot should retain its user-facing name, category, geometry, canonical quantity/unit, color, notes, geometry method, measurement date, and any geometry-calculation version needed to explain a saved value. Each map-derived snapshot also retains provider, source ID, exact layer URL, capture-date status (`unknown` when no exact date is exposed), available capture years and source resolution, collection period, source eligibility, and verification time. These provenance fields are authored by the server, never trusted from the browser. The server is authoritative for geometry validation and derived values used in pricing; client calculations are previews only. A permission-checked preflight verifies the selected source at the property before drawing; each completed outline and final revision save validate exact coverage again. Validate coordinate order/range, closed polygon rings, minimum distinct vertices, self-intersections, non-finite inputs, allowed geometry type per measurement kind, and unit conversions. Current server limits: no more than 100 polygon corners (plus closing coordinate), 256 line points, 50,000,000 sq ft per polygon, and 500,000 ft per perimeter or line. Recompute area, length, perimeter, and total category values on the server before adding or revising a stored measurement revision.

Keep the existing revision `source` constraint (`manual`, `on_site`). Per-entry `measurementMethod` distinguishes manual, on-site, and map-traced features; additive `geometryMethod` distinguishes manual, map-drawn, and uploaded-reference entries. Old numeric entries remain readable without geometry conversion. No new revision source, table, or schema migration is required.

### 3.3 Layer behavior

- One map feature corresponds to one saved measurement entry.
- Category layers are visual groupings; per-feature visibility and category visibility are view state only. Hiding a layer must never remove, modify, or omit its data when saving a revision.
- Selecting an inventory row highlights/focuses that geometry. Selecting a feature on the map focuses the matching inventory row.
- Saved quantities and perimeter come from the server-canonicalized revision. The live map may show provisional values while editing; the interface labels them as previews until the server saves a new revision.
- The whole-property boundary has its own visibility toggle, area, and perimeter. It is excluded from service pricing.
- Visibility state should not be stored as a change to geometry/revision. If preserving user preferences is useful, persist separately only after deciding whether preferences are user/device-specific; it is not required for the initial feature.

## 4. Workflows and responsive layout

### 4.1 Client and prospect profile

```text
Client or Prospect Profile
  └─ Properties
       ├─ Property address and last-measured date
       ├─ Property workspace
       │    ├─ Map + whole-property boundary
       │    ├─ Measurement inventory and category totals
       │    ├─ Revision history
       │    ├─ Reference documents
       │    └─ Measure Property | Build Quote | Quote History
       └─ Multiple properties, each with independent revisions and quotes
```

Both Client and Prospect Profiles open the same `/properties/:propertyId` workspace. Opening a property does not create another property row. Prospect conversion keeps the same property, document manifest, revisions, and quote history under the converted client. The workspace uses the property access returned by existing APIs for reads and preserves the existing owner-only write gate on the Aerial Quote routes; this implementation does not broaden route-level write access.

### 4.2 Aerial Quote

1. Choose client or prospect, then choose one of that record’s existing properties or create a property through the existing property API.
2. Load the selected property’s saved measurement revisions and current active revision.
3. View the property boundary and category layers; choose an existing revision or start a new measurement revision.
4. Add/edit named area or linear features; use non-destructive layer visibility controls.
5. Save as a new immutable revision; retain previous revision geometry and metrics.
6. Select one or more services. For each service use the exact selected saved business/service profile version.
7. Server validates the property permission, revision, feature categories/geometry, and profile versions; computes measurements and pricing; returns explainable line items and combined totals.
8. Save or resume the existing private Work in Progress estimate. Completing it converts the same estimate row into the standard Quote Center draft; customer quote event, decision, and authorization rules remain unchanged.

Each selected profile version is calculated server-side in `buildWorkInProgressValues`, then its line items are combined. A clean saved revision is read from the database when the draft is not dirty; geometry and numeric edits are canonicalized before quote preparation. The WIP row remains the single private draft until the existing explicit preparation action converts it to the ordinary Quote Center draft.

### 4.3 Desktop concept

```text
┌ Client / Prospect / Property identity ──────── Last measured · Quote count ┐
├ Measure Property ───── Build Quote ─────── Quote History ──────────────────┤
├───────────────────────────────────────────┬────────────────────────────────┤
│ Map toolbar + imagery source/attribution   │ Property boundary             │
│                                           │ Area · perimeter · visibility  │
│ [Draw area] [Draw line] [Select] [Undo]   ├────────────────────────────────┤
│                                           │ Layers                         │
│ Whole property and colored features       │ □ Lawn      3 areas  12,100 sf │
│                                           │ □ Structures 2 areas  4,200 sf │
│                                           │ □ Pavement   2 areas  8,900 sf │
│                                           │ [+ Add measurement]             │
├───────────────────────────────────────────┴────────────────────────────────┤
│ Revisions: v5 current · v4 · v3        Reference documents · Quote history │
└───────────────────────────────────────────────────────────────────────────┘
```

### 4.4 Mobile concept

Use a single-column property page with a compact identity/header, clear Measure/Quote/History actions, a responsive map, wrapped touch-sized drawing controls, and a measurement inventory beneath the map. Category visibility remains available without removing measurements; named feature rows support selection, editing, and removal into a new revision, with manual/on-site entry as an alternative. Unsaved changes prompt before a discard or route change. The mobile layout uses a scrollable inventory rather than a separate bottom sheet.

## 5. Schema and API contract

### 5.1 No new measurement table for initial takeoff

Reuse `properties` and append-only `property_measurement_revisions`. The existing `entries` JSONB now carries the geometry fields through the Drizzle/OpenAPI-generated contracts. The shared price engine excludes `property_boundary`, while legacy numeric entries remain readable and quotable.

**No new table is justified for geometry or measurement layers.** Consider normalization only if observed volume, query needs, or revision size makes the existing revision snapshot unsuitable; demonstrate that with measured evidence and a separate architecture review.

### 5.2 Property type — additive property detail

The workspace needs a property-level type, which is distinct from the prospect's current general property classification when a prospect has multiple properties. Add nullable `properties.property_type` to the existing property row and expose it through the existing property API. Existing rows remain `NULL`; no type is guessed or backfilled. This is the only new column for the workspace and does not create a property or classification subsystem. It was applied to Development only.

### 5.3 Property reference documents — implementation decision

Use an additive `properties.reference_documents` JSONB manifest for document metadata and the existing private Object Storage service for file bytes. No document table or general-purpose document system is needed: each file belongs to one property, the current workflow needs property-scoped listing and lifecycle actions, and there is no independent cross-property document query requirement. The manifest is additive and keeps the property as the durable record through prospect conversion.

The manifest stores opaque object paths only on the server. Public API responses omit those paths and return a property-scoped content URL. Every list and content read rechecks the active business and existing property `view` permission; upload, rename, and archive require the existing `manage` permission. Upload bytes go directly to the private signed URL, then the API verifies stored size and MIME metadata before marking the record available. Archived metadata and bytes are retained. Documents are reference materials only: a site plan, sketch, or photo is not treated as geospatially accurate or as a verified measurement source.

The rejected alternative was a new property-document table. It would add schema and lifecycle surface without a demonstrated query or relationship need. Blob bytes remain outside PostgreSQL. The existing property manifest was implemented in development under migration `0094_property_reference_documents.sql`; the workspace adds no document table or production changes.

### 5.4 API extension boundaries

- Extend `GET/POST /api/aerial-quote/properties/:propertyId/measurement-revisions` to read and append validated structured geometry; never update prior revisions.
- Reuse the existing property list/detail/update and access-grant endpoints. Profile routes should call the same property access helpers rather than reimplement ownership.
- Reuse the existing WIP save/list/resume/complete endpoints in `aerial-quote.ts`; preserve single-row updates and optimistic conflict behavior.
- Reuse the versioned service profile table and the server calculation engine; do not trust browser-supplied quantities, totals, line items, or profile rules.
- Property reference-document routes use the `properties.reference_documents` manifest and private object storage; enforce property permissions for both metadata and every content fetch.
- Keep property documents and map geometry separate from quote delivery/customer endpoints. Unfinished WIP remains private and not customer-visible; documents stay private unless a future explicit customer-sharing feature is approved.

## 6. Security, business scope, and integrity

- All property search, revision reads/writes, pricing, WIP, and estimate operations must use the explicit active business and existing same-legal-business property grants. `All Businesses` is not mutation scope.
- Use existing property access checks for reads and retain the current owner-only write gate applied to Aerial Quote routes. The workspace does not alter or expand role assignments.
- Revalidate the property, selected revision, business, client/prospect association, and every pricing-profile version server-side at save/calculate/complete time.
- Documents remain private. A file path from the browser must never authorize a fetch; resolve it from the approved property association and check permissions on every read.
- Store the approved source ID and measurement date with map-derived features. The API rechecks source/state/coverage and recalculates geometry quantities. Unsupported and unknown imagery layers remain view-only; manual/on-site measurements remain available.
- Preserve immutable measurement revisions, saved estimates, quote event history, customer decisions, and explicit work authorization tied to a frozen quote revision. Updating a property revision must not rewrite any estimate or customer quote.
- Keep accounting, reports, financial ledgers, job ownership, tax calculations, and invoice flows out of scope.

## 7. Remaining decisions / follow-up gates

1. Additional sources (including Illinois imagery, Esri imagery, and OSM-derived outlines) require a separate rights/coverage review before geometry saving.
2. Current geometry supports one Polygon exterior ring or one LineString per feature; holes and multipolygons are not yet supported.
3. Mobile vertex editing currently uses touch-draggable points; a non-drag editing alternative remains a usability follow-up.

## 8. Evidence index

- Property schema and nullable property type: `lib/db/src/schema/properties.ts`
- Revision schema: `lib/db/src/schema/property-measurement-revisions.ts:7-21`
- Pricing-profile schema: `lib/db/src/schema/service-pricing-profile-versions.ts:6-19`
- Estimate schema: `lib/db/src/schema/estimates.ts:10-42`
- Property CRUD, revisions, access, calculation, estimate, WIP: `artifacts/api-server/src/routes/aerial-quote.ts:51-68,115-215,306-355,403-530,700-914`
- Geometry/API contracts: `artifacts/api-server/src/lib/aerial-quote-engine.ts:4-11,80-129`; `lib/api-zod/src/generated/api.ts:4227-4260,4484-4509`
- Current Aerial Quote map and geometry storage: `artifacts/contractor-app/src/pages/AerialQuoteMap.tsx`; `aerialQuoteMapUtils.ts`; `aerialQuoteMeasurementGeometry.ts`; `AerialQuoteManual.tsx`
- Prospect profile and conversion: `artifacts/api-server/src/routes/prospects.ts:335-365,939-1018`; `artifacts/contractor-app/src/components/ProspectDrawer.tsx:1060-1097`
- Client property and quote tabs: `artifacts/contractor-app/src/components/ClientProfileDrawer.tsx:29-30,580-587`; `ClientPropertiesQuotes.tsx:57-70,177-249,398-464`
- Upload and private object policy: `artifacts/api-server/src/routes/uploads.ts:8-32`; `storage.ts:43-63,75-98,100-153,162-183`
- Property reference documents: `properties.reference_documents` in `lib/db/src/schema/properties.ts`; migration `lib/db/migrations/0094_property_reference_documents.sql`; property-scoped routes in `artifacts/api-server/src/routes/aerial-quote.ts`; shared client/prospect panel `artifacts/contractor-app/src/components/PropertyReferenceDocuments.tsx`
- Existing architecture baseline: `.agents/architecture/CONSTITUTION.md`; `.agents/architecture/SYSTEM_REGISTRY.md:525-534`; `.agents/architecture/DECISIONS.md:805-833`; `docs/aerial-quote-existing-capability-audit-2026-11-18.md`; `docs/aerial-quote-phase-1-technical-design.md`
