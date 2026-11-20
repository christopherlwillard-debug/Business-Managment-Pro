# BuildPro — Property Measurement & Takeoff Implementation Roadmap

**Status:** Approved development implementation; production explicitly excluded
**Prepared:** 2026-11-19
**Scope:** Implementation and verification sequence for `property-measurement-takeoff-architecture.md`. One nullable `property_type` column on the existing `properties` table is approved and applied to Development. No new tables, map providers, subscriptions, or production changes are included.

## Guardrails for every phase

- Extend the existing `properties`, `property_measurement_revisions`, Aerial Quote, pricing-profile, `estimates`, and quote-event systems. Do not create a second property, measurement, pricing, estimate, or quote subsystem.
- Do not add a database table. The existing `properties` row has one nullable `property_type` field; legacy rows remain unset, with no guessed backfill.
- Keep every prior measurement revision immutable and every historical estimate/quote snapshot unchanged.
- Keep geometry and price calculations server-authoritative. Client calculations are display previews only.
- Preserve business isolation, property access grants, prospect conversion history, private draft boundaries, Quote Center, customer-decision semantics, and explicit work authorization.
- Do not modify map providers or credentials, or purchase a service. Verify existing source terms before saving derived geometry; retain manual/on-site fallback.
- Develop and validate in development only. Do not read, write, migrate, or deploy production data.

## Phase 0 — Architecture and source-rights gate (complete)

**Purpose:** Approve the existing-system design and source eligibility before enabling saved map geometry.

1. Keep ADR-035 in force; no Google layer is used and no Google restriction is relaxed.
2. Allow saved map geometry only from the existing Kentucky Phase 3 layer or Indiana Current Imagery layer, with server-side state and per-point footprint/coverage checks. Esri, OpenStreetMap, and Illinois layers remain view-only.
3. Keep manual/on-site numeric measurements available when imagery is unverified or unavailable. Failed imagery remains blank, does not trigger an automatic fallback, and blocks map-geometry saving.
4. Reuse the existing measurement JSONB and `properties.reference_documents` manifest. No new table or document system.

**Exit criteria:** The user approved this source gate, existing data model, and development-only scope. No provider, measurement-table, or document-table change is included.

## Phase 1 — Property and measurement contract (implemented)

**Purpose:** Establish one durable property inventory without a parallel measurement ledger.

1. Extend the existing revision-entry contract with a non-billable boundary and individually named area/linear features, including category, geometry, canonical quantity/unit, color, provider, source/layer ID, capture-date status, available capture years and resolution, collection period, eligibility, verification time, measurement date, geometry method, and an optional property document reference.
2. Keep numeric entries and legacy geometry-in-notes readable; never mutate old revisions or silently convert numeric rows to map geometry.
3. Verify the exact active imagery layer through a permission-checked server preflight before drawing, validate each completed outline and revision save, and recompute area, perimeter, and length. Reject invalid rings, unsupported geometry types, out-of-state/uncovered sources, invalid units, more than 100 polygon corners or 256 line points, polygons over 50,000,000 square feet, and perimeters/lines over 500,000 feet.
4. Exclude the property boundary from the shared quote engine.

**Testing:** Legacy numeric revisions still load and quote without geometry conversion; malformed, self-intersecting, wrong-kind, unverified, or uncovered geometry is rejected before drawing/saving; unknown imagery dates stay explicitly unknown; provider/layer/resolution/method metadata is server-authored; uploaded-reference measurements require a same-property available document and remain numeric; server values override client quantities; the boundary is not billable; prior revisions remain unchanged.

**Schema decision:** Prefer extending JSONB entries and API contracts without a new measurement table. Any revision-source constraint change needs a separate approved migration.

## Phase 2 — Property reference documents (implemented in the existing property system)

**Purpose:** Attach plans and photos to the durable property record and enforce property permissions.

1. Reuse `properties.reference_documents` for metadata and private Object Storage for file bytes.
2. Reuse property-scoped upload/list/rename/archive/download with business/property authorization on every operation.
3. Preserve the same property and files through prospect conversion; never move private files to a public namespace.
4. Keep the existing explicit note that reference drawings are not geospatially verified and never auto-import or price reference geometry.

**Testing:** Owner and valid property-grant access; unrelated business denial; direct object-path guessing denial; unsupported/oversized file rejection; conversion preserves one association; removed/archive records do not leave exposed blobs.

## Phase 3 — Shared property workspace and layers (implementation and responsive QA complete)

**Purpose:** Make the property inventory accessible from Client and Prospect Profiles and Aerial Quote.

1. Add one shared `/properties/:propertyId` workspace and open it from both Client and Prospect property records.
2. Show address, last-measured revision, boundary area/perimeter, features, category totals, revision history, existing property documents, and property-specific quote history where available.
3. Separate the boundary from billable service features; provide category visibility, feature selection, vertex editing, and non-destructive removal into the next revision.
4. Support multiple same-category areas, named linear features, and editable custom categories.
5. Keep the map responsive; on mobile the toolbar wraps, the map remains first, the inventory stays in the scrollable page, and unsaved edits prompt before discard or navigation.

**Testing:** Signed-in Development desktop and mobile views verified using a temporary property and manual measurement. The map and measurement inventory rendered at both sizes with no horizontal overflow; mobile measurement editing was opened, a row was added, and Cancel displayed the unsaved-change confirmation. No browser writes were allowed during those interactions, and the fixture was removed. Other permission and layer edge cases remain in Phase 5.

## Phase 4 — Revision-safe measurement and quote integration (implemented)

**Purpose:** Make each new takeoff revision reusable and safe for server pricing.

1. Save edits through the existing append-only revision API; edits never update an older revision.
2. Read a selected clean revision from the server; canonicalize dirty entries on the server.
3. Reuse the existing private WIP estimate and multi-service calculation flow. Each selected service retains its saved profile version.
4. Preserve exact property/revision/profile references and calculation snapshots. Sent/finalized quotes and quote events remain untouched.
5. Convert the same WIP estimate to an ordinary Quote Center draft only through the existing explicit completion action.

**Testing:** Reuse one revision in multiple estimates; verify exact source revision/profile versions; verify categories and totals; never price the boundary; preserve old quotes; keep WIP private until explicitly prepared; maintain quote decision and authorization boundaries.

## Phase 5 — Development-only validation (in progress)

1. Run schema/API contract checks, server and frontend typechecks, focused API tests, and full relevant test suites.
2. Run authenticated browser tests for client/prospect property navigation, boundary/features/revisions, document access, multi-service estimates, WIP resume/complete, and authorization denials.
3. Verify desktop and mobile map/inventory behavior, including touch controls, unavailable imagery, denied-source saving, network interruption, layer visibility, and unsaved edits.
4. Confirm only development data is involved and that no production request, migration, provider credential change, or deployment occurred.
5. Update architecture governance documents after the completed implementation and test results are recorded.

**Completed checks:** Contractor app suite passed (53 files, 263 tests); app and API typechecks passed; contractor app production build passed; schema-contract live check passed; focused Aerial Quote API suite passed (23 tests). Signed-in desktop/mobile captures and the mobile unsaved-edit check passed. The temporary property/revision fixture was removed and verified absent afterward.

**Outstanding test result:** The full API suite reported 12 failures in two unchanged suites (`accrued-bonus-profit.test.ts` and `estimate-quote-delivery.integration.test.ts`); both suites reproduced their failures when run individually. The focused Aerial Quote API suite passed. Authenticated browser coverage for cross-profile links, document permissions, and the complete multi-service/WIP lifecycle remains outstanding.

**Release gate:** No production rollout is included in this roadmap. Any later production work requires a separate explicit approval and deployment/data plan.

## Dependency order

```text
Phase 0: approved rights + existing-system decision
  └─ Phase 1: revision data contract + server geometry (implemented)
       ├─ Phase 2: existing property reference documents (already implemented)
        ├─ Phase 3: shared property workspace + map layers (implemented)
       └─ Phase 4: quote/revision integration (implemented)
            └─ Phase 5: typechecks, tests, and desktop/mobile verification
```

Phase 5 remains the development validation gate for the outstanding browser scenarios and unrelated API test failures; it does not authorize production deployment.

## Deferred / not included

- New imagery, geocoding, parcel, or measurement providers; paid services; API keys or credential changes.
- Public/customer-facing access to property documents or unfinished quote work.
- Property-wide measurements being treated as service quantities.
- Automated AI extraction of measurements from plans or imagery.
- Accounting, reports, tax, payroll, inventory, job-cost, or invoice calculation changes.
- Migration or backfill of historical property coordinates, measurement values, or attachments without separately approved provenance and recovery plans.
