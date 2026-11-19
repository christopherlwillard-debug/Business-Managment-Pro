# BuildPro Navigation Implementation Roadmap

**Audit date:** 2026-11-19  
**Status:** Recommendations only; implementation requires the user's approval.  
**Development-only boundary:** No production access, writes, deployment, migrations, or configuration changes are part of this audit.

## Priority summary

The six navigation labels are already present in current source, so do not spend a phase re-creating them. The highest-value remaining work is to unify Quotes as one primary entry point and implement the separately approved server-side draft and multi-service behavior in the existing estimate architecture. Follow with Dashboard/Toolbox improvements and additional workspace grouping only after the route, permission and business-scope tests are defined.

| Priority | Recommendation | Current issue / evidence | User benefit | Technical impact | Data risk | Permission risk | Dependencies |
|---|---|---|---|---|---|---|---|
| P1 | Present Quotes as one primary destination | `/estimates` and `/aerial-quote` are separate sidebar items; Aerial WIP is already displayed separately in Estimates | Fewer decisions and one path for building or managing quotes | AppLayout, Estimates, Aerial Quote entry points, Quote Center navigation | Medium: preserve existing estimate/measurement/version data and draft privacy | Medium: Aerial is owner-only; preserve route guards and business scope | Audit approval; exact information architecture; test cases for draft vs customer quote |
| P1 | Preserve server-side Work in Progress drafts and multi-service estimates | Approved requirement: save progress without duplicate drafts; the WIP row uses estimate architecture; multi-service calculations must be server-side | Resume without loss and create a combined estimate safely | Existing estimate/Aerial APIs, persisted estimate state, pricing profiles and UI; no new quote system or unnecessary tables | High: revisions, profile versions, totals, privacy and duplicate prevention | High: ensure no public/customer exposure and business isolation | Separate engineering spec and schema/source audit; no production changes |
| P2 | Reorder Dashboard as command center | Dashboard already has attention/tasks/Continue Working/Today/Quick Actions and business health; no Toolbox section in main render | See urgent work and next action before secondary metrics | Dashboard page and existing destination links | Low–medium: summary labels/periods must stay accurate | Medium: owner/staff access and business scope | User approval of hierarchy; preserve errors, loading and empty states |
| P2 | Add compact, grouped Toolbox | Specialized destinations spread through Tools; Dashboard has no toolbox | Find infrequent tools without adding primary sidebar choices | Dashboard links only at first; no new route or data model | Low | Medium: filter each link using current access rules | Confirm which tools should appear and avoid duplicating Aerial Quote |
| P3 | Shorten visible sidebar while retaining all links | Six labels exist, but 23 owner destinations may remain visible | Reduce scanning and choice overload | AppLayout only if collapsible/visibility behavior changes; preserve route aliases | Low if routing only; medium if grouping changes context | Medium–high: sidebar and direct-route permissions must match | Owner review, keyboard/mobile checks, route/permission matrix |
| P3 | Clarify People, Money, Tools and Manage placements | People is unified; Money pages are grouped; tool and admin links still need clearer hierarchy | Easier discovery while keeping records separate | Navigation organization and contextual links | Low if no calculations/records change | Medium | Role and selected-business test matrix; no new workspace backends |
| P4 | Improve high-value handoffs across workflows | Quote/job/finance/field actions cross canonical pages | Reduce backtracking and clarify next steps | Contextual links on People, Quotes, Jobs, Expenses and Dashboard | Medium–high around conversion, invoice/payment and bank filing | High across staff and owner contexts | Workflow-specific approval and current API/idempotency tracing |

## Phases

### Phase 0 — Approval and requirements lock

**Scope:** Confirm the proposed navigation, Quotes entry points, Dashboard hierarchy and boundaries.  
**Routes/components:** No code changes.  
**Dependencies:** User review of these documents and canvas mockups.  
**Risks:** Implementing the old five-group recommendation would duplicate work; current source already has six groups.  
**Acceptance criteria:**
- User approves the final six-area grouping and quote-entry model.
- Existing direct routes, owner/staff behavior and business context remain explicit.
- Quote draft privacy, authorization, multi-service and server-side calculation requirements remain in the implementation brief.
**Testing:** Document review only.  
**Rollback:** None; no application changes.

### Phase 1 — Navigation foundation and route mapping

**Scope:** Baseline current routes and visibility; keep the six groups already present; identify the small set of primary links and accessible secondary items.  
**Routes/components:** `AppLayout.tsx`, `App.tsx`; existing redirect and contextual routes.  
**Dependencies:** Phase 0; current route and permission inventory.  
**Risks:** Hiding a route or exposing a page by mistake; breaking direct links or active-item highlighting.  
**Acceptance criteria:**
- All existing routes and aliases remain reachable at the same URLs.
- Owner feature gates, staff section permissions, route guards and server authorization are unchanged.
- All Business read-only context and selected-business filters remain visible and unchanged.
- Six labels are used consistently; Quotes is the single primary quote destination.
**Testing:** Route smoke tests; owner/staff permissions matrix; aliases; selected feature configurations; desktop keyboard navigation and mobile More drawer.
**Rollback:** Revert navigation presentation while retaining old URLs and route handlers.

### Phase 2 — Unified Quotes workspace and approved estimate behavior

**Scope:** Put Build Quote, Aerial Quote and Quote Center together under `/estimates`; keep Aerial Quote as a compatible route and property-context launch. Separately implement approved server-side autosave/resume, rename/discard, per-service saved pricing profile versions, multi-service estimate totals and private Work in Progress separation using existing estimate architecture.
**Routes/components:** `/estimates`, `/aerial-quote`, client/prospect/property quote entry points, Quote Center and existing estimate/Aerial APIs.
**Dependencies:** User approval of this audit; detailed data contract and current architecture review before schema changes.
**Risks:** Duplicate drafts, lost edits, server/client total mismatch, customer exposure, stale measurement revisions, authorization confusion, wrong business ownership.
**Acceptance criteria:**
- One draft record is reused across autosaves; failed saves are clearly reported and local unsaved changes are not silently discarded.
- Resume restores property, measurement and immutable revision selection, selected services, saved pricing-profile versions and selections.
- Work in Progress is separate from sendable and finalized quote states and is not exposed to public quote/customer views.
- A single property/estimate can contain multiple services with their own saved profile versions; totals and line items are server-calculated.
- Customer acceptance and work authorization remain distinct; existing quote history, follow-ups, send and convert workflows continue.
- Discard is explicit and destructive only after user confirmation.
**Testing:** API and UI unit tests; idempotent autosave tests; service/profile version tests; line-item/total server parity; authorization and public-route privacy tests; interruption/offline/error tests; responsive desktop/mobile E2E in development only.
**Rollback:** Keep legacy direct routes and existing estimate/quote fields readable; disable new UI entry point without deleting WIP rows or rewriting quote history. Any data migration requires a separate approved rollback/data-recovery plan.

### Phase 3 — Dashboard command center and Toolbox

**Scope:** Make attention, tasks/Continue Working and Today/Next primary; add one Build Quote shortcut to unified Quotes; add a small Toolbox of specialized links.
**Routes/components:** `/`, Dashboard data hooks, existing `/jobs`, `/estimates`, `/expenses`, `/route-planner`, catalog/equipment/opportunity routes.
**Dependencies:** Phase 2 for resuming server-persisted quote drafts; confirmed list of Toolbox links.
**Risks:** Summary values with missing business/date context; duplicates between Toolbox, Quick Actions and sidebar; unsafe side-effect shortcuts.
**Acceptance criteria:**
- Existing useful Dashboard functions remain available, including financial snapshot, Owner Withdrawals and activity.
- Quick Actions stay compact and use canonical routes; no duplicate Aerial Quote or Quote Center shortcut.
- Toolbox is grouped and small; it does not become a second navigation directory.
- Each action respects current visibility rules; amounts show correct period and business scope.
- Loading/error/unavailable/empty states are distinct from valid zero.
**Testing:** Owner/staff, business/legal scope, All Businesses read-only, API errors, mobile viewport, deep-link and action-confirmation checks.
**Rollback:** Restore the previous Dashboard component while preserving routes and all underlying records.

### Phase 4 — People, Money, Tools and Manage presentation

**Scope:** Improve group labels, subnavigation and contextual access. Consider an Equipment & Assets parent label without combining search, inventory and accounting records.
**Routes/components:** Existing People, Accounting, Invoices, Expenses, Mileage, Banking, Square, Route Planner, equipment, assets, catalogs, Settings, Integrations and Website routes.
**Dependencies:** Phase 1; role and business-context verification.
**Risks:** Navigation could imply systems are merged; page access may differ by owner/staff; contextual actions can cross business scope.
**Acceptance criteria:**
- Existing People views and legacy redirects remain.
- Money destinations stay separately named and the expense-vs-bank-filing distinction is clear.
- Equipment, assets, materials, catalogs, bids, grants and website remain individually accessible.
- Administrative credentials/settings stay within the existing restricted pages.
**Testing:** Permission visibility and direct-route guard coverage; route aliases; feature toggles; mobile drawer; business scope.
**Rollback:** Revert labels/grouping only; no data/system rollback is needed if no workflow behavior changed.

### Phase 5 — Workflow handoffs and complexity reduction

**Scope:** After source and role walkthroughs, improve high-value transitions across opportunity→quote, authorized quote→job, job→invoice, expense→bank match and job→field evidence.
**Routes/components:** People, Quotes, Jobs, Invoices, Expenses, Banking, Route Planner and related permissions/APIs.
**Dependencies:** Workflow audit; authenticated owner/staff testing; data and authorization review for each handoff.
**Risks:** Automatic conversion, duplicate financial writes, confused payroll/work completion, or changes to financial/quote lifecycles.
**Acceptance criteria:** Contextual links lead to the single canonical page, preserve source attribution and business scope, and never bypass an explicit decision/authorization/confirmation.
**Testing:** Route-level E2E per workflow; API authorization/idempotency checks; full regression on financial, quote and job lifecycle tests.
**Rollback:** Revert only new handoff controls; do not undo or delete source records.

## Global release gates

- Development environment only unless the user separately authorizes a production step.
- No database table or migration unless a separate architecture review demonstrates it is necessary; prefer current estimate architecture.
- No new quote system or client-side financial calculation.
- No weakening of routes, permissions, role guards, API authorization, business isolation or public/customer privacy.
- Verify that direct URLs, redirects, sidebar active states, mobile navigation, and contextual links all remain correct.
- For any financial or quote changes, run existing targeted tests plus new regression tests before considering a release.

## Recommended implementation order

1. User reviews and approves this audit and mockups.
2. Build the unified Quotes workspace and separately approved draft/multi-service behavior in the existing estimate architecture.
3. Reorder the Dashboard and add a compact Toolbox, reusing the new Quotes destination.
4. Refine secondary navigation and People/Money/Tools/Manage groupings.
5. Consider workflow handoff changes only after role-specific walkthroughs and source-system tests.

The audit itself makes no code or production changes and waits for the user's approval before implementation.
