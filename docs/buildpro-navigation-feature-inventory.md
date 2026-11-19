# BuildPro Navigation and Feature Inventory

**Audit date:** 2026-11-19  
**Scope:** Read-only source review of the current contractor app. No application, database, permission, integration, or production changes were made.  
**Source basis:** Current `AppLayout.tsx`, `App.tsx`, Dashboard, Estimates, Quote Center, People/property quote entry points, and the prior BuildPro simplification audit and navigation map. The current application source takes precedence over older documents.

## Findings at a glance

- The six proposed groups—**Home, Work, People, Money, Tools, Manage**—are already present in the current desktop sidebar. The older audit’s description of five groups plus ungrouped Settings/Integrations is stale.
- The sidebar currently exposes 23 owner destinations before business-feature filtering. The current owner mobile bar remains Home, Jobs, Routes, Accounting, More.
- Quote Center (`/estimates`) and Aerial Quote (`/aerial-quote`) are still separate sidebar items. Aerial Quote is a tool; Quote Center owns estimates, decisions, authorization, history, and conversion. They can share one entry point without merging responsibilities.
- The app already separates many older paths into one People workspace, while retaining redirects. Direct routes, feature gates, role checks, business scope, and customer/public routes must remain intact.
- The Dashboard already has Needs Attention, tasks, Continue Working, Today’s Schedule, Quick Actions, Business Health, cash flow, Owner Withdrawals, and recent activity. A Toolbox section does not currently appear in the main Dashboard render.

## Current sidebar inventory

“Owner” and “staff” refer to current UI/route restrictions, not proposed permission changes. All owner items may also be filtered by the selected business’s enabled features. `App.tsx` route guards remain authoritative independently of menu visibility.

| Group today | Current item | Route | Capability and key relationship | Access / feature gate |
|---|---|---|---|---|
| Home | Dashboard | `/` | Business snapshot, attention queue, tasks, recent work and quick actions | Owner; staff without a selected business are sent to the first section they can view |
| Work | Jobs | `/jobs` | Shared job workspace: job details, planning, work tracking, materials, labor, costs, invoices, checklists and closeout | Job-section permission; `jobs` feature |
| Work | Materials | `/materials` | Materials catalog and job-related material workflows | Owner |
| People | People | `/people` | Clients, prospects, contacts, properties and subcontractor views | Clients or subcontractors feature plus matching section permission |
| People | Field Crew | `/crew` | Crew and certification management; distinct from subcontractor payment records | Owner |
| Money | Quote Center | `/estimates` | Standard quotes, estimates, customer decisions, sending, quote history, authorization and job conversion; includes a separate private Aerial WIP list | Owner; `estimates` feature for menu visibility |
| Money | Invoices | `/invoices` | Invoice lifecycle, delivery and payment collection | Owner; `invoices` feature |
| Money | Expenses | `/expenses` | Expense entry/review, imports and recurring expense workflows | Expense-section permission; `expenses` feature |
| Money | Mileage | `/mileage` | Manual trips, imports, trip history and mileage-linked expense behavior | Mileage-section permission; `mileage` feature |
| Money | Banking | `/banking` | Bank feed, reconciliation and deliberate filing of transactions into canonical records | Owner |
| Money | Square Transactions | `/square-transactions` | Provider transaction history and reconciliation context | Owner |
| Money | Accounting & Tax | `/accounting` | Overview, revenue, P&L, Schedule C, tax, business trips, investments, benchmarks and year-end | Invoice-section permission; `invoices` feature; selected report is owner-only |
| Tools | Route Planner | `/route-planner` | Route planning and job/client associations; separate from job planning and mileage records | Owner |
| Tools | Aerial Quote | `/aerial-quote` | Property selection, measurements/revisions, saved pricing and measurement-based quote preparation | Owner |
| Tools | Assets | `/assets` | Business asset records and depreciation context | Owner |
| Tools | Trim-Out Catalog | `/trim-out-catalog` | Production trim-out reference catalog | Owner |
| Tools | Bids & Contracts | `/bids` | Opportunity discovery, qualification, sources and pipeline | Owner |
| Tools | Grants | `/grants` | Grant discovery and source management | Owner |
| Tools | Find Equipment | `/equipment` | Equipment discovery | Owner; exact route match |
| Tools | My Equipment | `/equipment/inventory` | Owned equipment inventory, separate from search results | Owner |
| Manage | Settings | `/settings` | Business profile, invoice/financial defaults, production billing, mileage, modules, notifications, payments, team, Google and Wix settings | Owner |
| Manage | Integrations & APIs | `/integrations` | Provider connections, integration health and API-related controls | Owner |
| Manage | Website | `/website` | Website Studio, content editing, media and publishing | Owner |

### Other authenticated and contextual routes

| Route | Current handling | Proposed destination / treatment |
|---|---|---|
| `/clients` | Redirects into People → Clients | Keep redirect; preserve tab destination and access checks |
| `/prospects` | Redirects into People → Prospects | Keep redirect; preserve prospect lifecycle and follow-up history |
| `/subcontractors` | Section-guarded redirect into People → Subcontractors | Keep redirect and subcontractor permission |
| `/address-book` | Redirects into People → Contacts | Keep compatibility route; retain its current owner restriction |
| `/trip-packet/:jobId` | Contextual job packet | Keep available from job/field workflows; do not promote as a global destination |
| `/jobs/:id/payroll` | Owner-only job-level subcontractor settlement | Preserve owner guard and existing ledger relationships |
| `/quick-charge` | Owner-only standalone payment-link page; intentionally absent from the sidebar | Preserve route and records. Do not add to Money without explicit review of its separate, unscoped record model |
| `/checklist-templates` | Owner-only reusable templates | Manage → Admin/Operations setup, linked from the job workflow |
| `/admin/errors` | Owner-only application diagnostics | Manage → Diagnostics, not daily business navigation |
| `/sub-login` | Public-facing subcontractor login | Outside authenticated sidebar |
| `/portal/:token` | Tokenized subcontractor portal | Outside authenticated sidebar |
| `/status/:token` | Tokenized customer job status | Outside authenticated sidebar |
| `/quote/:token` | Customer-facing quote/decision route | Outside authenticated sidebar; preserve decision and authorization semantics |
| `/pay/:payToken` | Public invoice or payment-link route | Outside authenticated sidebar; keep existing links valid |
| `/site/:slug` and `/site/:slug/:page` | Published business website | Public route; separate from Website Studio |
| Custom-domain website routes | Public site routing | Keep isolated from internal application navigation |

The root route is role-sensitive: owners choose or open a business context before the Dashboard; staff are directed to an accessible section when they cannot access the owner Dashboard.

## Navigation and permission behavior to preserve

- The owner mobile navigation is five items: **Home, Jobs, Routes, Accounting, More**. More opens the existing drawer. Staff see a different bottom bar filtered by section access.
- Sidebar filtering combines owner-only restrictions, enabled features, and (for staff) section permissions. Moving an item is not permission to expose it.
- `App.tsx` applies route guards independently of sidebar rendering. Server-side authorization must remain in force even when a page is hidden from navigation.
- The selected business affects enabled-feature visibility. “All Businesses” is a read-only context; a category heading cannot imply that all data is combined or writable.
- Legal businesses and business lines/divisions are not interchangeable. Navigation work must not change ownership, scoping, or report calculations.
- The selected quote can have a customer decision without work authorization. Accepted and authorized states must remain visibly distinct.

## Route-to-destination recommendation

| Proposed area | Destinations | Keep as contextual or secondary |
|---|---|---|
| **Home** | Dashboard | Dashboard links are shortcuts, not replacements for canonical pages |
| **Work** | Jobs, **Quotes**, Materials | Checklist templates and job payroll remain contextual; Route Planner may also be linked from a job |
| **People** | People, Field Crew | People remains one workspace with separate client/prospect/contact/subcontractor views |
| **Money** | Invoices, Expenses, Mileage, Banking, Square Transactions, Accounting & Tax | Job payroll is entered contextually; Quick Charge remains route-only pending a separate business-scope decision |
| **Tools** | Route Planner, Equipment & Assets entry point, Bids & Contracts, Grants, catalogs | Keep owned assets, equipment inventory and equipment discovery as different pages and data |
| **Manage** | Settings, Integrations & APIs, Website | Checklist templates and diagnostics can be secondary administrative destinations |

The proposed Equipment & Assets grouping is an entry point, not a combined inventory or ledger. Materials and Trim-Out Catalog remain distinct capabilities, with contextual links from Jobs. Do not move Aerial Quote into a Dashboard toolbox; it belongs within the unified Quotes destination.

## Known audit limitations

This is a source-level inventory, not an authenticated owner/staff usability study. It does not claim measured task duration or tested click counts. It does not inspect every modal, API query, data row, provider connection, or role-specific state. No production data was read or changed. See the workflow audit and roadmap for implementation boundaries and test requirements.
