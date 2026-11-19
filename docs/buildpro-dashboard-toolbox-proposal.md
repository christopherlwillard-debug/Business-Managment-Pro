# BuildPro Dashboard and Toolbox Proposal

**Audit date:** 2026-11-19  
**Status:** Design proposal only; no application UI or behavior changed.  
**Design artifact:** Responsive Dashboard mockup is available on the workspace canvas.

## Current Dashboard

The current Dashboard source already includes:

- Business/date header and business-context scoping.
- Needs Attention, including overdue invoices, compliance/tax alerts, prospect follow-ups, and subcontractor payables.
- Dashboard tasks/reminders.
- Continue Working.
- Today’s Schedule / route stops.
- Quick Actions (Scan Receipt, New Job, Route Plan, Owner Withdrawal, Open Jobs).
- Business Health with Revenue, Expenses, Net Profit, Outstanding, date basis details, trend and business-line context.
- Cash Flow where the current business selection permits it.
- Owner Withdrawals and Recent Activity.

The Dashboard does not currently render a dedicated Toolbox section in its primary component. The main page already provides many links, so adding a large directory would duplicate navigation rather than simplify it.

## Proposed command-center hierarchy

### 1. Business context and next action

At the top, keep the selected business and read-only All Businesses state visible, alongside the current date. Use the existing period and business selectors; do not introduce a separate scope that could disagree with the application context.

### 2. Needs Attention

Keep actionable issues near the top. Each row should identify the source, impact/urgency and one safe next step. For financial, tax, compliance or payroll issues, preserve the current record and action semantics; a dashboard shortcut must not silently record a payment, reconcile a transaction or authorize work.

Retain explicit loading, retry, empty and unavailable states. An unavailable number must not look like a valid zero.

### 3. Tasks and Continue Working

Keep the existing tasks/reminders surface. Continue Working should prioritize resumable, source-backed work (active jobs, open job workflows, and server-persisted Work in Progress quote drafts when present). Do not build a second task system, create duplicate estimates, or imply that an unpersisted edit is safe to resume.

Quote draft entries should use the label **Work in Progress**, remain private, and deep-link to the existing estimate-based resume flow. Drafts must not appear as sent/customer-ready quotes.

### 4. Today / next

Keep Today’s Schedule and useful route context. Surface the next job and the route-planning entry point, but do not imply that Route Planner itself owns job schedule or attendance records. From a job row, link back to the canonical Job workspace.

### 5. Compact Quick Actions

Keep a small group of high-frequency, safe actions:

- Build Quote → unified Quotes (`/estimates`).
- New Job → existing job creation flow.
- Scan Receipt / Add Expense → existing expense workflow.
- Route Plan → `/route-planner`.
- Record Owner Withdrawal → existing Owner Withdrawals flow, never a new ledger.
- Open Jobs → `/jobs`.

Use one Build Quote entry rather than separate Aerial Quote and Quote Center shortcuts. The Quotes workspace owns those related entry points. Do not add Quick Charge: it is intentionally not in the primary navigation and has a separate record model.

### 6. Toolbox

Add a compact, grouped launcher for specialized tools that do not need a permanent top-level quick action. Suggested groups:

| Group | Links | Notes |
|---|---|---|
| Plan & resources | Route Planner, Materials | Route Planner is also reachable from Jobs; Materials remains its own page and job-linked capability |
| Equipment | Find Equipment, My Equipment, Assets | Keep discovery, owned inventory and accounting asset records distinct |
| Opportunities | Bids & Contracts, Grants | Keep separate sources and pipelines |
| Catalogs | Trim-Out Catalog | Aerial Quote is deliberately absent; it belongs in Quotes |
| Administration | Website and Integrations & APIs | These remain primarily in Manage; only show if users frequently need a direct return link |

Prefer grouped links and a search field only if a real use pattern warrants it. Avoid user-configurable pins as a first release; they add persistence, empty-state and permission complexity without evidence that fixed groups are insufficient. Aerial Quote is not in this Toolbox.

### 7. Business Health and financial snapshots

Keep Business Health, revenue date-basis disclosure, expenses, net profit, outstanding amounts, cash-flow context, Owner Withdrawals and Recent Activity. Use clear date ranges and business scope. Each number should link to its existing source or report. Keep all calculations server-owned and preserve current business-line/legal-entity semantics.

On smaller screens, order the Dashboard as: attention, tasks/Continue Working, Today’s Schedule, quick actions, a compact business snapshot, then Toolbox and secondary activity. Keep the five-item owner bottom bar and use the available content width; do not turn the Dashboard into a new navigation drawer.

## Out of scope

- New task, recent-history, pinning or cross-system search backends.
- Moving calculations to the browser or consolidating financial summaries.
- Changes to owner pay, tax, reconciliation, job schedule, payroll or quote lifecycle logic.
- New shortcut behavior that performs an irreversible or financial action without the existing confirmation.
- Adding a separate Dashboard or Toolbox route.

## Validation if approved

Test Dashboard in owner and permitted staff contexts; each business and read-only All Businesses selection; empty/loading/error states; mobile widths; all shortcuts and deep links; quote draft resume/rename/discard behavior; and that no draft appears on customer-facing quote routes or in sent/finalized counts.
