# BuildPro Navigation Redesign Proposal

**Audit date:** 2026-11-19  
**Status:** Proposal only; requires user approval before implementation.  
**Design artifacts:** Desktop and mobile sidebar, Dashboard, and Quotes mockups are available on the workspace canvas.

## Executive recommendation

Keep the existing six navigation areas—**Home, Work, People, Money, Tools, Manage**—because they are already implemented in the current sidebar and fit the contractor workflow. The main unresolved navigation issue is not the six labels: it is that Quotes remains split between **Quote Center** in Money and **Aerial Quote** in Tools. Make **Quotes** one visible Work destination and organize the existing quote-building and quote-management responsibilities inside that workspace.

Do not add a new estimating system or duplicate a route. Use `/estimates` as the canonical Quotes/Quote Center destination, with the existing Aerial Quote at `/aerial-quote` linked from it and retained as a compatible direct route. Keep client/prospect/property entry points. All quote records, measurement revisions, pricing profiles, server-side calculations, history, customer decisions, and work authorization remain in their existing systems.

The current six navigation categories are already in source. Therefore, implementation should focus on shortening the visible decision list and unifying the Quotes entry point—not re-implementing the category labels.

## Proposed desktop sidebar

### Primary structure

1. **Home** — Dashboard.
2. **Work** — Jobs, Quotes, Materials.
3. **People** — People, Field Crew.
4. **Money** — Invoices, Expenses, Mileage, Banking, Square Transactions, Accounting & Tax.
5. **Tools** — Route Planner, Equipment & Assets, Bids & Contracts, Grants, Catalogs.
6. **Manage** — Settings, Integrations & APIs, Website.

Keep the current business selector in the sidebar/header, including the visible **Read-only** indicator for All Businesses. Keep the account/settings shortcut. Show the active destination, preserve the current route prefix behavior, and ensure direct URLs continue to work.

### Shorter visible menu

Use six stable group headings, but do not show every low-frequency leaf as a permanently expanded equal-weight choice:

- Keep **Jobs**, **Quotes**, **People**, **Invoices**, **Expenses**, and **Accounting & Tax** immediately visible as high-use destinations.
- Keep all other existing destinations accessible under their logical group, using a predictable expand/collapse treatment. The Tools and Money areas are the longest and benefit most from this; do not create an undifferentiated “More” drawer for all secondary links on desktop.
- The group heading itself should not imply a new data workspace. Unless approved separately, it is a navigation organizer, not a new `/money` or `/tools` route.
- Preserve route aliases and context links, and do not remove capabilities to make the sidebar appear shorter.

### Destination decisions

| Capability | Recommendation | Why / boundary |
|---|---|---|
| Quote Center + Aerial Quote | One visible **Quotes** destination; Build Quote, Measure & Quote, and Quote Center remain separate entry points/sections | They are one business activity but different existing responsibilities |
| Jobs + schedule/work/checklist actions | Jobs remains the canonical Work workspace; provide contextual links to Route Planner and payroll | Avoid a second job system or new work scheduler |
| People + Field Crew | Keep People as the main people destination; Field Crew remains a distinct administrative/crew page | Do not merge employees/crew, clients, prospects, and subcontractor payees into one record type |
| Money | Keep separate canonical pages under one group | Banking, Square history, Expenses, Mileage, payroll and Accounting have different source records and meanings |
| Equipment + Assets | Provide one **Equipment & Assets** parent/entry point or grouped menu; retain current search, inventory and asset pages | Discovery, owned equipment and accounting assets are not the same data |
| Materials + Trim-Out Catalog | Keep Materials in Work and Trim-Out Catalog under Tools/catalogs; link from Jobs | Catalog/reference maintenance differs from using materials on a job |
| Route Planner | Keep as a Tool with a shortcut from Jobs and Dashboard where useful | Do not rename it Scheduling or imply retired tracking behavior |
| Bids & Contracts + Grants | Group under Tools/Opportunities | Related discovery workflows, but preserve their distinct sources and pipelines |
| Website | Keep under Manage | Website editing/publishing is configuration, not a daily job or quote workflow |
| Quick Charge | Keep out of primary navigation and preserve its existing route | A previous owner-approved nav decision and separate record model exist; revisit only with business-scope requirements |

## Proposed mobile navigation

Keep the current owner five-item bottom bar: **Home, Jobs, Routes, Accounting, More**. This preserves the present high-frequency path and avoids a second mobile navigation architecture. In the existing More drawer, use the same six group names and put **Quotes** under Work; do not show Quote Center and Aerial Quote as separate first-level choices.

For any future staff-navigation refinements, keep current permission filtering and test actual permission profiles. This audit does not authorize changing the staff bar, role model, feature gates, or route guards.

On the Quotes page, use mobile-specific layout rather than scaling down a desktop table: quote actions stack, filters collapse into a control, each quote becomes a readable card, and selected-quote details open as a full-width panel or sheet. Keep the business context visible and preserve the read-only All Businesses state.

## Unified Quotes workspace

Use the existing Quote Center as the canonical quote management surface. At its `/estimates` destination, organize the existing responsibilities into clear entry points:

- **Build Quote** — standard service, maintenance and project estimates through the current estimate builder.
- **Aerial Quote** — launch the existing property, measurement, revision and pricing workflow at `/aerial-quote`, preserving property/client/prospect context.
- **Quote Center** — existing estimate list, lifecycle, revisions, history, follow-ups, sending and conversion.
- **Work in Progress** — a visually separate, private draft area for unfinished Aerial Quote work. Keep it out of customer-facing status counts and customer links. Provide Resume/Rename/Discard only through the existing server-side estimate architecture and explicit confirmations where data could be removed.

For the approved follow-on work, unfinished edits must persist server-side without creating a new estimate for every change. Resume must restore property selection, measurements, measurement revisions, selected services, saved pricing-profile versions and selections. Multiple services under one property/estimate use their own saved profile versions, with calculations on the server and one combined estimate. The visual proposal must never blur this work-in-progress state with customer-ready drafts, sent quotes, decisions, or authorization.

Keep customer decision and work authorization as separate events and states. Do not equate an accepted quote with permission to start work. Preserve quote-event history, immutable revisions and existing estimate lifecycle.

## People, Money, Tools and Manage

- **People:** retain one canonical People page and existing Clients, Prospects, Contacts/Properties and Subcontractors tabs/views. Keep employee/crew management visibly distinct. Keep old direct links as redirects to the correct tabs.
- **Money:** retain separate entry points for invoices, expenses, mileage, banking, Square transactions and reports, grouped under a single label. Distinguish recording a cost from reviewing/filing a bank transaction. Do not merge ledgers, histories, reports or calculations.
- **Tools:** group specialized, lower-frequency work logically. Route Planner is accessible from Tools and relevant jobs; Aerial Quote is not duplicated here; equipment search, owned inventory, business assets, catalogs, bids and grants retain their distinct entry and records.
- **Manage:** Settings, Integrations & APIs and Website remain one administrative area. Keep account-wide vs business-specific settings clear, preserve access restrictions and avoid moving credentials or secrets into a general toolbox.

## Dashboard and Toolbox interaction with navigation

The Dashboard should support the day’s work rather than duplicate the sidebar. Keep an actionable attention queue, today/next work and a compact quick-action strip. Add one **Build Quote** shortcut to the unified Quotes workspace; do not add separate dashboard shortcuts for Aerial Quote and Quote Center. A small, grouped Toolbox can link to specialized destinations, but should not become a directory of all features.

Dashboard financial figures must show the date range and selected business scope, link to their canonical source, and retain loading/error/empty states. No displayed summary should silently imply that legal entities, divisions or all-business data have been combined.

## Risks and guardrails

| Risk | Required guardrail |
|---|---|
| Hiding a feature behind a collapsed menu | Preserve all current destinations, route aliases and contextual entry points; test discoverability on desktop and mobile |
| Navigation filtering diverges from route access | Keep existing role/feature/section checks and route/API guards; add route-visibility tests |
| Quote drafts leak into customer-ready lists | Keep a dedicated Work in Progress marker and exclusion rules; test public quote, send and Quote Center queries |
| Customer acceptance is mistaken for authorization | Keep accepted and authorized distinct in all labels, filters and actions |
| Business scope is lost in a grouped workspace | Keep selected business context visible; test each business and All Businesses read-only mode |
| Grouping implies ledger consolidation | State that grouping is navigational only; preserve sources and calculations |
| Mobile table becomes unusable | Use cards/stacked details and test real device-width behavior |

## Final recommendation

Retain the six existing groups, shorten the always-visible leaf list, make **Quotes** one primary Work destination, keep People and Money together without changing their underlying records, group Tools by related purpose, and keep Website and configuration under Manage. Preserve all current URLs, permission behavior and business context. The audit mockups are proposals, not implemented UI. Wait for approval before any application changes.
