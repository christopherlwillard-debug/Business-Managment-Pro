# BuildPro — Property Measurement & Takeoff Architecture

**Status:** Architecture proposal; documentation only, not approved for implementation
**Prepared:** 2026-11-19
**Scope:** Repository-verified review of the existing CRM, property, measurement, Aerial Quote, estimate, file-storage, and map paths. No database or production access was used.

## 1. Executive summary

BuildPro already has the right central property record and a reusable measurement/estimate path. A property belongs to a business and may be linked to a client, a prospect, or both. `property_measurement_revisions` is the existing append-only history; `estimates` and its quote-event system own quotes and customer authorization. Client and prospect profiles already surface property and quote information. Aerial Quote now has server-persisted Work in Progress estimates and a multi-service selection path that recalculates each selected service from its saved pricing-profile version on the server.

The live map has advanced since the earlier manual-first Aerial Quote audit. The current page includes Leaflet, area and length drawing, Turf-based client calculations, Esri imagery plus configured Kentucky/Indiana/Illinois layers, an OpenStreetMap street option, address geocoding, and an Overpass boundary lookup. However, the map currently represents every polygon as a generic measured area. It has no distinct, non-billable whole-property boundary, named/category measurement layers, visibility toggles, or map-layer-to-measurement selection. Geometry is serialized into the existing entry `notes` string rather than represented by a typed geometry field. The browser supplies calculated quantities; the server-side quote engine validates and prices those numeric quantities but does not recompute them from coordinates.

**Recommendation:** Keep `properties` and `property_measurement_revisions` as the sources of truth for properties and measurement history. Evolve each revision’s JSONB entries into a backward-compatible, validated, structured takeoff snapshot containing both the whole-property boundary and separate area/linear features. Recalculate geometry on the server before a measurement can be used for a quote. Do not add a second map, property, estimate, quote, or measurement system. Continue to use the existing estimate/WIP/Quote Center lifecycle and preserve exact profile versions and revision identity.

Property reference files are different: object storage exists, but there is no property-document metadata/relationship or property-scoped file authorization path. The proposal is one narrowly scoped `property_reference_documents` table only if independent document listing, metadata, and property-permission checks are required. This is a justified candidate, not approval to add it. Compare it against a property JSONB field during the implementation architecture gate, and obtain explicit approval before any schema change.

The current map providers and map code must not be changed as part of this proposal. The source names and attributions are visible in code, but repository inspection does not verify the legal terms for saved commercial takeoff geometry. Any provider/license review or provider change is a separate approval gate. The existing architecture decision ADR-035 still states that map imagery and geometry require verified access and written measurement/storage rights; the present source code has moved beyond that stated boundary. This proposal records that mismatch rather than silently amending the decision.

## 2. Verified current architecture

### 2.1 Core records and source of truth

| Concept | Current source | Verified behavior and limitation |
|---|---|---|
| Property | `properties` | Business-owned row with optional `client_id` and `prospect_id`, label, postal address, notes, timestamps. It has no dedicated boundary or coordinate columns. `properties.ts:9-24`. |
| Saved measurement history | `property_measurement_revisions` | One property reference, positive sequential revision, source (`manual` or `on_site`), JSONB `entries`, notes, author and timestamp. Unique by property/revision. `property-measurement-revisions.ts:7-21`. |
| Measurement entry contract | `MeasurementEntry` and generated API Zod contract | Typed fields are label, category, kind, quantity, unit and notes. There is no typed geometry, layer ID, feature role, color, or measurement-date field. `aerial-quote-engine.ts:4-11`; generated `api.ts:4227-4260`. |
| Pricing | `service_pricing_profile_versions` | Business/service/version keyed rules; each version is retained. `service-pricing-profile-versions.ts:6-19`. |
| Estimate / quote | `estimates` plus `estimate_quote_events` | Estimate owns line items, customer/property/business links and calculation snapshot. Quote events own frozen quote revisions, delivery, customer decisions and separate work-authorization history. `estimates.ts:10-42`; System Registry → Estimates. |
| Aerial Quote Work in Progress | Existing `estimates` rows with the WIP template | Server saves and updates one existing WIP row by ID, rejects rows with quote history, and prepares that same row as a standard Aerial Quote draft. It is separated from customer-ready quote states until completion. `aerial-quote.ts:800-852,854-914`; System Registry → Aerial Quote. |
| Client | `clients` | Customer record. Multiple properties are queried by client ID from the shared property list route. |
| Prospect | `prospects` | CRM record. Prospect detail returns its associated properties and estimates. The current prospect drawer displays saved properties and quote history. `prospects.ts:335-365`; `ProspectDrawer.tsx:1060-1097`. |
| Property files | Object Storage plus upload/download routes | Generic file upload and private object serving exist, but there is no property-specific metadata association or property-permission check for arbitrary document objects. `uploads.ts:8-32`; `storage.ts:43-63,75-98,100-153,162-183,218-220`. |
| Map and geometry | `AerialQuoteMap.tsx`, map utilities, geometry helper | Active map drawing is part of the current Aerial Quote page. Current map state is area/line arrays, not durable named measurement layers. Area/length arithmetic runs in browser Turf helpers. |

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
       │    └── JSONB entries (current numeric entries; map geometry in notes)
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
- The Properties tab supports multiple properties, revision history, reuse for separate service estimates, and a Measure & Quote link (`ClientPropertiesQuotes.tsx:177-249`).
- Quote history is linked back to a property when an estimate has `propertyId` (`ClientPropertiesQuotes.tsx:398-464`).

**Prospect Profile**

- `prospects.ts:348-365` returns property and estimate lists in prospect detail.
- `ProspectDrawer.tsx:1060-1097` renders the property and quote history, with a route back to Aerial Quote for a property.
- The property section is an existing partial surface, not yet the full property inventory workspace requested here.

**Aerial Quote**

- The live entry page `AerialQuote.tsx` re-exports `AerialQuoteManual.tsx`. The manual page imports and renders `AerialQuoteMap` (`AerialQuote.tsx:1`; `AerialQuoteManual.tsx:1-17,1132-1149`).
- `AerialQuoteMap` draws multiple polygons and lines, locates the entered address, offers imagery choices, and can request mapped outlines (`AerialQuoteMap.tsx:138-176,178-235,237-277,280-417`).
- The current form copies map features into measurement entries as generic “Aerial area N” and “Aerial length N”; it selects categories/units from the currently selected pricing profile or existing entry categories (`AerialQuoteManual.tsx:218-259`).
- Measurement saves append a revision through the existing API (`AerialQuoteManual.tsx:644-663`; `aerial-quote.ts:319-355`).
- The current UI supports multiple selected services with a saved profile version per selection (`AerialQuoteManual.tsx:154,183,493,797`). The WIP server calculates each selected service from the matching business/service/version profile and aggregates line items and totals (`aerial-quote.ts:700-765`). Preserve this server-side path.

### 2.4 Current map geometry and calculation gaps

1. **No property-boundary role.** “Detect lot boundary” calls `/api/aerial/detect`, which queries OpenStreetMap Overpass for tagged mapped ways/relations. The returned polygons are appended to the same polygon array as drawn service areas (`aerial.ts:45-95,103-135`; `AerialQuoteMap.tsx:213-235`). The page then adds them to generic measurement entries. There is no saved `property_boundary` versus `service_region` distinction.
2. **No persistent category layers.** Polygon colors are assigned by array index, not measurement category. There are no layer visibility controls, per-feature selection/inspection, or category totals on the map (`AerialQuoteMap.tsx:33-34,349-354,381-402`).
3. **Geometry is encoded in notes.** `aerialQuoteMapUtils.ts:8-44` writes `aerial-map-geometry:` plus JSON into an entry’s `notes`; the revision’s JSONB entry is otherwise the numeric contract.
4. **Geometry quantities are client-calculated.** `aerialQuoteMeasurementGeometry.ts:1-21,23-31` uses Turf.js in the browser for square feet and length. The `/api/aerial-quote` revision schema accepts `quantity` and `notes`, and `calculateServiceEstimate` prices entries by the submitted numeric quantity (`aerial-quote-engine.ts:4-11,80-109`). Server-side pricing is present; server-side recomputation from geometry is not.
5. **Whole-property metrics are absent.** Current map output has per-polygon area/perimeter and per-line length; no separately calculated property acreage/perimeter or non-billable boundary.
6. **Revision UI is not a layer manager.** Saved revisions preserve entry values, including encoded notes, but do not provide an inventory of persistent named geometric features or visibility state.

These findings supersede source-level statements in the 2026-11-18 Aerial Quote audit that the active page has no map. Use the earlier audit for provider and pricing history, but validate every claim against current source before implementation.

### 2.5 Existing map sources and boundary lookup

The current map code uses:

- Esri World Imagery as the current aerial layer, with its attribution string in `AerialQuoteMap.tsx:27-31`.
- Kentucky KyFromAbove, Indiana Geographic Information Office, and partial Illinois State Geological Survey imagery endpoints, with labels/attribution in `aerialQuoteImagery.ts:21-54`.
- OpenStreetMap raster tiles for the street-map mode (`AerialQuoteMap.tsx:30-31,325-345`).
- `/api/geocode` to center from an address (`AerialQuoteMap.tsx:178-205`).
- `/api/aerial/detect`, which queries the public Overpass endpoint for OSM-tagged paved/parking/commercial ways and relations (`aerial.ts:45-99`).

Code presence and attribution strings do not establish all current terms, permitted commercial tracing, reuse/storage rights, uptime, or accuracy. Do not add or replace imagery, map, geocoding, or boundary providers in this plan. Before enabling each current source for persisted takeoff, verify the exact service terms, attribution, coverage, derived-data rights, and limits. Keep provider provenance with any map-derived measurement. If rights are not confirmed, preserve manual/on-site entry and disable save-from-map for that source rather than assuming permission.

### 2.6 Existing file storage

- `uploads.ts:8-32` uploads a file to object storage and returns an object path, filename, size, and URL. It does not create a property attachment record.
- `storage.ts:16-41,43-63` validates metadata for direct-upload requests; `POST /storage/uploads/request-url` is owner-only (`storage.ts:162-183`).
- Private-object download policy defaults unrecognized object paths to owner-only (`storage.ts:75-98,100-153`). This does not implement property `view`/`manage` grants for document downloads.
- Other modules have their own attachment representations, but none is a property-document catalog with property-level authorization and lifecycle.

**Document-storage recommendation:** keep file bytes in the existing private Object Storage. Add a narrow property-reference metadata association only after approval. A child row is the recommended candidate because each file needs its own property foreign key, name/type/size/object path, uploader/date, and scoped download authorization. Evaluated alternative: store a document array on `properties`; this avoids a table but makes concurrent per-file edits, referential integrity, and per-object lifecycle less reliable. No existing client, prospect, invoice, or job attachment relation is an equivalent property reference system. If implementation proves a small property JSONB list can meet concurrency and authorization requirements, it remains a valid no-new-table alternative. Do not store documents in measurement revision entries: documents belong to the enduring property, not a single measurement revision.

## 3. Proposed property takeoff model

### 3.1 Ownership and revision invariants

- Keep `properties` as the one property record shared by client/prospect profile surfaces and Aerial Quote.
- Keep `property_measurement_revisions` as the single immutable measurement-history owner.
- Keep each saved revision as a complete snapshot: one optional whole-property boundary plus zero or more independent measurement features. Editing an old revision creates a new revision; never overwrite its geometry or quantities.
- A property may have many revisions and many estimates. A declined, expired, archived, or lost quote does not delete the property, its measurement revisions, or documents.
- Prospect conversion updates relationships on the existing property and estimate rows in the current transaction. Preserve the prospect ID/history and do not duplicate records.
- Keep view/measure/estimate/manage checks from `property-access.ts` / `aerial-quote.ts`; document access must additionally validate the linked property and grant on every metadata and download request.

### 3.2 Proposed structured measurement feature

Represent geometry as structured JSON in each revision entry, rather than a JSON string in `notes`. Maintain backward compatibility with existing entries that have no geometry.

Illustrative shape (not a final API contract):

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
  "perimeter": 264,
  "perimeterUnit": "ft",
  "color": "#4f9b64",
  "notes": null,
  "measurementMethod": "human_map_trace"
}
```

Use `role: "property_boundary"` for the whole-property outline and mark it non-billable; use `role: "service_region"` for selectable service features. Linear features use `LineString` geometry and length units. Multiple polygons or lines in one category remain separate features. The same category may be summed for a service, but a feature remains individually selectable and inspectable.

Categories should include the requested lawn/yard subareas, buildings/structures, driveways, parking, sidewalks, concrete/pavement, landscape/mulch beds, gravel, fencing, and configurable custom categories. Keep human-facing category/name/color independent from business-specific pricing categories. A category being visible on the map must not make it billable. Price only explicitly selected service-region measurements whose category/kind/unit match a saved pricing profile.

Every measurement snapshot should retain its user-facing name, category, geometry, canonical quantity/unit, color, notes, measurement method/date, and any geometry-calculation version needed to explain a saved value. The server is authoritative for geometry validation and derived values used in pricing; client calculations are previews only. Validate coordinate order/range, closed polygon rings, minimum distinct vertices, self-intersections, non-finite inputs, allowed geometry type per measurement kind, and unit conversions. Recompute area, length, perimeter, and total category values on the server before adding or revising a stored measurement revision.

Keep the existing revision `source` constraint (`manual`, `on_site`) unless product review determines map measurement is a distinct source. Prefer an explicit per-feature `measurementMethod` and accurate provenance over mislabeling a field visit. A new revision source requires an explicitly approved, narrowly scoped migration.

### 3.3 Layer behavior

- One map feature corresponds to one saved measurement entry.
- Category layers are visual groupings; per-feature visibility and category visibility are view state only. Hiding a layer must never remove, modify, or omit its data when saving a revision.
- Selecting an inventory row highlights/focuses that geometry. Selecting a feature on the map focuses the matching inventory row.
- Category totals must be server-derived or recomputed from validated features; display units and conversion logic consistently.
- The whole-property boundary has its own visibility toggle, area, and perimeter. It is excluded from service pricing.
- Visibility state should not be stored as a change to geometry/revision. If preserving user preferences is useful, persist separately only after deciding whether preferences are user/device-specific; it is not required for the initial feature.

## 4. Proposed workflows and layouts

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

The profile list should reuse existing property queries and show a clear empty state. Opening a property should not create another property row. Prospect conversion should keep this same property workspace and its history available under the converted client.

### 4.2 Aerial Quote

1. Choose client or prospect, then choose one of that record’s existing properties or create a property through the existing property API.
2. Load the selected property’s saved measurement revisions and current active revision.
3. View the property boundary and category layers; choose an existing revision or start a new measurement revision.
4. Add/edit named area or linear features; use non-destructive layer visibility controls.
5. Save as a new immutable revision; retain previous revision geometry and metrics.
6. Select one or more services. For each service use the exact selected saved business/service profile version.
7. Server validates the property permission, revision, feature categories/geometry, and profile versions; computes measurements and pricing; returns explainable line items and combined totals.
8. Save or resume the existing private Work in Progress estimate. Completing it converts the same estimate row into the standard Quote Center draft; customer quote event, decision, and authorization rules remain unchanged.

Current multi-service WIP already follows steps 6–8 for numeric entries: each selected profile version is calculated server-side in `buildWorkInProgressValues`, then its lines are combined (`aerial-quote.ts:700-765`). The future geometry extension must replace the browser’s authority over quantities without creating a new quote flow.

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

Use a single-column property page with a compact identity/header, clear Measure/Quote/History actions, map-first drawing controls, and a collapsible measurement inventory beneath or in a bottom sheet. Provide large touch targets and non-drag alternatives for editing vertices and entering quantities. Category visibility must remain available without obscuring map controls. Keep a readable list and explicit save/revision status; map drawing must not be the only way to create or edit a feature.

## 5. Schema and API recommendation

### 5.1 No new measurement table for initial takeoff

Reuse `properties` and append-only `property_measurement_revisions`. The existing `entries` JSONB can carry geometry fields, but current Drizzle/API types and validations must be expanded before relying on that capability. The existing price engine needs a clear feature-role filter so the property boundary cannot be billed. Current measurements remain readable and quotable as legacy numeric entries.

**No new table is justified for geometry or measurement layers at this stage.** Consider normalization only if observed volume, query needs, or revision size makes the existing revision snapshot unsuitable; demonstrate that with measured evidence and a separate architecture review.

### 5.2 Property reference documents — implementation decision

Use an additive `properties.reference_documents` JSONB manifest for document metadata and the existing private Object Storage service for file bytes. No document table or general-purpose document system is needed: each file belongs to one property, the current workflow needs property-scoped listing and lifecycle actions, and there is no independent cross-property document query requirement. The manifest is additive and keeps the property as the durable record through prospect conversion.

The manifest stores opaque object paths only on the server. Public API responses omit those paths and return a property-scoped content URL. Every list and content read rechecks the active business and existing property `view` permission; upload, rename, and archive require the existing `manage` permission. Upload bytes go directly to the private signed URL, then the API verifies stored size and MIME metadata before marking the record available. Archived metadata and bytes are retained. Documents are reference materials only: a site plan, sketch, or photo is not treated as geospatially accurate or as a verified measurement source.

The rejected alternative was a new property-document table. It would add schema and lifecycle surface without a demonstrated query or relationship need. Blob bytes remain outside PostgreSQL. The approved implementation uses migration `0094_property_reference_documents.sql` in development only and does not alter existing quote, measurement, or customer-authorization records.

### 5.3 API extension boundaries

- Extend `GET/POST /api/aerial-quote/properties/:propertyId/measurement-revisions` to read and append validated structured geometry; never update prior revisions.
- Reuse the existing property list/detail/update and access-grant endpoints. Profile routes should call the same property access helpers rather than reimplement ownership.
- Reuse the existing WIP save/list/resume/complete endpoints in `aerial-quote.ts`; preserve single-row updates and optimistic conflict behavior.
- Reuse the versioned service profile table and the server calculation engine; do not trust browser-supplied quantities, totals, line items, or profile rules.
- Property reference-document routes use the `properties.reference_documents` manifest and private object storage; enforce property permissions for both metadata and every content fetch.
- Keep the property-document API and map geometry separate from quote delivery/customer endpoints. Unfinished WIP and property documents are internal-only unless a future explicit customer-sharing feature is approved.

## 6. Security, business scope, and integrity

- All property search, revision reads/writes, pricing, WIP, and estimate operations must use the explicit active business and existing same-legal-business property grants. `All Businesses` is not mutation scope.
- Require `view` for inventory/revision reads, `measure` for creating revisions, `estimate` for quote calculation/creation, and `manage` for property details/document lifecycle, consistent with current access helpers.
- Revalidate the property, selected revision, business, client/prospect association, and every pricing-profile version server-side at save/calculate/complete time.
- Documents remain private. A file path from the browser must never authorize a fetch; resolve it from the approved property association and check permissions on every read.
- A source/imagery result is not proof that its derived geometry may be stored or commercially reused. Keep provider, layer, available acquisition date, attribution, and measurement method with relevant features. Treat an unsupported/unknown source as unavailable for saving map-derived geometry.
- Preserve immutable measurement revisions, saved estimates, quote event history, customer decisions, and explicit work authorization tied to a frozen quote revision. Updating a property revision must not rewrite any estimate or customer quote.
- Keep accounting, reports, financial ledgers, job ownership, tax calculations, and invoice flows out of scope.

## 7. Unresolved decisions / approval gates

1. Confirm terms, attribution, commercial measurement/storage rights, coverage, and service limits for each imagery/geocoding/boundary source already present in the current code. No provider change is proposed.
2. Approve the structured geometry entry contract, legacy-entry normalization, and how the saved revision source describes user-drawn measurements.
3. Confirm measurement tolerances, supported polygon constraints (holes/multipolygons), acreage/perimeter display precision, and custom category behavior.
4. Reconcile the current map implementation with ADR-035’s map/licensing precondition before any further map-enabled development. This document does not amend ADR-035 or the System Registry.

## 8. Evidence index

- Property schema: `lib/db/src/schema/properties.ts:9-24`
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
