# BuildPro — Property Measurement & Takeoff Implementation Roadmap

**Status:** Proposed phases only; no implementation authorized
**Prepared:** 2026-11-19
**Scope:** A planning sequence for the architecture described in `property-measurement-takeoff-architecture.md`. Every schema, provider, and application change remains approval-gated. Development environment only; no production changes.

## Guardrails for every phase

- Extend the existing `properties`, `property_measurement_revisions`, Aerial Quote, pricing-profile, `estimates`, and quote-event systems. Do not create a second property, measurement, pricing, estimate, or quote subsystem.
- Do not add or alter a database table until its exact need and alternatives are documented and approved under the BuildPro Architecture Constitution.
- Keep every prior measurement revision immutable and every historical estimate/quote snapshot unchanged.
- Keep geometry and price calculations server-authoritative. Client calculations are display previews only.
- Preserve business isolation, property access grants, prospect conversion history, private draft boundaries, Quote Center, customer-decision semantics, and explicit work authorization.
- Do not modify map providers or credentials, or purchase a service. Verify existing source terms before saving derived geometry; retain manual/on-site fallback.
- Develop and validate in development only. Do not read, write, migrate, or deploy production data.

## Phase 0 — Approval and source-rights review

**Purpose:** Resolve gates before enabling map-derived data.

1. Reconcile current `AerialQuoteMap` provider behavior with ADR-035 and the current System Registry entry.
2. Verify the exact terms, attribution, coverage, commercial drawing/storage rights, and usage limits for the currently configured imagery, geocoding, and boundary sources.
3. Decide how provider/method provenance is recorded and what happens where rights or imagery quality are unknown.
4. Approve the structured measurement contract and choose whether property reference metadata uses one new child table or an existing property field.

**Exit criteria:** Written approvals identify allowed sources, fallback behavior, the chosen document-association design, and any narrowly scoped schema changes. No code or schema work starts while these remain unresolved.

## Phase 1 — Property and measurement contract

**Purpose:** Establish one durable property inventory without a parallel measurement ledger.

1. Extend the existing revision-entry contract to represent a non-billable property boundary and individually named area/linear features, including category, geometry, quantity/unit, color, notes, method/date, and calculation version.
2. Maintain compatibility for current entries and geometry strings stored in notes. Provide explicit read/normalization behavior; do not silently discard old revisions.
3. Define server geometry validation and canonical calculations for area, perimeter, and linear length. Define valid rings, unsupported geometries, coordinate order, units, precision, and error responses.
4. Ensure pricing filters out the whole-property boundary and only uses eligible service-region entries.

**Testing:** Legacy numeric revisions still load and quote; malformed, self-intersecting, out-of-range, wrong-kind, or unsupported geometry is rejected; server values override client-supplied quantities; concurrent saves create unique revision numbers; prior revisions remain byte-for-byte unchanged.

**Schema decision:** Prefer extending JSONB entries and API contracts without a new measurement table. Any revision-source constraint change needs a separate approved migration.

## Phase 2 — Property reference documents

**Purpose:** Attach plans and photos to the durable property record and enforce property permissions.

1. Implement only the document-association design approved in Phase 0. If approved, keep bytes in existing private Object Storage and store only metadata plus object path in the property relation.
2. Add property-scoped upload/list/rename/archive/download operations with file size/type validation and business/property authorization on every operation.
3. Preserve files when a prospect converts to a client; never make private files public by moving them to a public object namespace.
4. Show reference type, filename, uploader/date, and an explicit note that uploaded drawings are not geospatially verified.

**Testing:** Owner and valid property-grant access; unrelated business denial; direct object-path guessing denial; unsupported/oversized file rejection; conversion preserves one association; removed/archive records do not leave exposed blobs.

## Phase 3 — Reusable property workspace and layers

**Purpose:** Make the property inventory accessible from Client and Prospect Profiles and Aerial Quote.

1. Add a Properties section on prospect and client profiles using the existing property list/detail routes.
2. Provide one property workspace with address, last-measured date, revision history, documents, inventory, and quote history.
3. Separate the property boundary from service features; add category colors, category and per-feature visibility toggles, map selection/highlighting, and category totals.
4. Support multiple distinct features in the same category and both polygon areas and linear paths. Visibility controls are non-destructive and cannot remove data.
5. Provide desktop side-by-side map and inventory; on mobile use a map-first layout, compact layer controls, collapsible inventory/bottom sheet, and list-based editing alternatives.

**Testing:** Multiple properties for one client and one prospect; empty/loading/error states; desktop/tablet/mobile layout; accessible controls; hide/show does not change saved geometry; map and inventory selection stay synchronized.

## Phase 4 — Revision-safe measurement and quote integration

**Purpose:** Make each new takeoff revision reusable and safe for server pricing.

1. Integrate drawing edits with the existing append-only revision API. A saved revision is read-only; edits create a new revision.
2. On save and quote calculation, validate property permission, selected revision, feature roles/categories, geometry, business, and selected profile versions on the server.
3. Reuse the existing Aerial Quote Work in Progress estimate row and multi-service server calculation flow. Keep one saved profile version per selected service.
4. Preserve the exact property, measurement revision, service profile versions, computed line items, and calculation snapshot on the estimate. Do not silently update a sent/finalized quote or quote event.
5. Prepare the same WIP row as a normal Quote Center draft only through the existing explicit completion action.

**Testing:** Reuse one revision in multiple estimates; each estimate retains its exact source revision/profile versions; selected categories produce expected lines and totals; property-boundary area is never priced; newer revisions do not alter old quotes; WIP is not customer-visible until prepared; quote decision and authorization states remain separate and intact.

## Phase 5 — Release hardening and development-only validation

1. Run schema/API contract checks, server and frontend typechecks, focused API tests, and full relevant test suites.
2. Run authenticated browser tests for client/prospect property navigation, boundary/features/revisions, document access, multi-service estimates, WIP resume/complete, and authorization denials.
3. Test the map and inventory at representative desktop, tablet, and mobile viewports, including keyboard use, touch controls, unavailable imagery, denied-source saving, network interruption, and unsaved edits.
4. Confirm only development data is involved and that no production request, migration, provider credential change, or deployment occurred.
5. Update architecture governance documents only after implementation is approved and completed; planned work does not belong in the architecture changelog.

**Release gate:** No production rollout is included in this roadmap. Any later production work requires a separate explicit approval and deployment/data plan.

## Dependency order

```text
Phase 0: rights + architecture decisions
  └─ Phase 1: revision data contract + server geometry
       ├─ Phase 2: property references (after storage design approval)
       ├─ Phase 3: profile/property workspace + map layers
       └─ Phase 4: quote/revision integration
            └─ Phase 5: development-only release validation
```

Phases 2 and 3 may be developed independently once Phase 0 is approved. Phase 4 depends on the geometry contract from Phase 1. Phase 5 validates the complete approved implementation; it does not authorize production deployment.

## Deferred / not included

- New imagery, geocoding, parcel, or measurement providers; paid services; API keys or credential changes.
- Public/customer-facing access to property documents or unfinished quote work.
- Property-wide measurements being treated as service quantities.
- Automated AI extraction of measurements from plans or imagery.
- Accounting, reports, tax, payroll, inventory, job-cost, or invoice calculation changes.
- Migration or backfill of historical property coordinates, measurement values, or attachments without separately approved provenance and recovery plans.
