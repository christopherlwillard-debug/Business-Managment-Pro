# BuildPro System Registry

**This file is READ-ONLY except through architectural review.**

It may only be updated when:
- A new core system is added
- A source of truth changes
- A database table is renamed
- An API route ownership changes
- An architecture review explicitly approves the modification

Do **not** modify this file as part of normal feature development.

Before implementing any financial, schema, or business logic feature — consult this registry to verify the authoritative source of truth for every concept you will touch.

---

## Owner Withdrawals

- **Table:** `owner_capital_entries`
- **Schema:** `lib/db/src/schema/owner-capital.ts`
- **API:** `artifacts/api-server/src/routes/owner-capital.ts`
- **UI:** Accounting, Dashboard, Jobs, and Job Payroll → Owner Withdrawals
- **Reports:** Yes — `artifacts/api-server/src/routes/reports.ts` (ownerCapitalEntriesTable)
- **Source of truth:** `owner_capital_entries`. Job-linked withdrawals carry a nullable `job_id`. Historical positive contribution rows remain preserved internally.
- **Rule:** New user-created owner transactions are withdrawals only, stored as canonical negative rows. No expense or parallel ledger may store them. (ADR-001, ADR-014)

---

## Authentication / Sessions

- **Tables:** `users`, `sessions`
- **Schema:** `lib/db/src/schema/auth.ts`
- **API:** `artifacts/api-server/src/routes/auth.ts`, `index.ts` authentication middleware
- **UI:** shared authenticated application shell and login flow
- **Reports:** None.
- **Source of truth:** `users` owns application identities; `sessions` owns active authenticated sessions.
- **Rule:** Authentication records are infrastructure, not business ownership or accounting records.

---

## Expenses

- **Table:** `expenses`
- **Schema:** `lib/db/src/schema/expenses.ts`
- **API:** `artifacts/api-server/src/routes/expenses.ts`
- **UI:** `artifacts/contractor-app/src/pages/Expenses.tsx`
- **Reports:** Yes — heavily used across P&L, tax, and job profit calculations
- **Source of truth:** `expenses`. All business operating costs (materials purchases, fuel, tools, supplies, etc.) live here. Subcontractor payroll and owner pay do NOT go here.
- **Rule:** Do not write payroll, owner draws, or capital transactions to this table.
- **Correction policy:** Posted expenses use `POST /:id/void` with required `void_reason`; DELETE is not permitted.

---

## Job Expense Allocations

- **Table:** `job_expense_allocations`
- **Schema:** `lib/db/src/schema/job-expense-allocations.ts`
- **API:** `artifacts/api-server/src/routes/jobs.ts`, `expenses.ts`
- **UI:** Jobs financial views and expense allocation controls
- **Reports:** Derived job-cost attribution only; the source expense remains the accounting ledger row.
- **Source of truth:** `expenses` owns the transaction; this table owns a business-scoped distribution of an existing expense across jobs.
- **Rule:** Never treat an allocation as a second expense or duplicate it in cash-basis reports.

---

## Shared Expense Division Allocations

- **Table:** `expense_division_allocations`
- **Schema:** `lib/db/src/schema/expense-division-allocations.ts`
- **API:** `artifacts/api-server/src/routes/expenses.ts`
- **UI:** Expenses allocation editor; Accounting → Profit & Loss division detail
- **Reports:** Division-scoped P&L only
- **Source of truth:** `expenses` owns the financial transaction and full legal-owner amount; `expense_division_allocations` owns management-only portions attributed to same-legal-owner divisions.
- **Rule:** Allocations require a shared-overhead expense, must target a division under the same legal owner, and may not exceed the source amount. They are never additional expenses; legal-owner and tax reports continue to count the source row once.

---

## Mileage

- **Tables:** `mileage_logs`, `mileage_imports`
- **Schema:** `lib/db/src/schema/mileage.ts`
- **API:** `artifacts/api-server/src/routes/mileage.ts`
- **UI:** `artifacts/contractor-app/src/pages/Mileage.tsx`
- **Reports:** Yes — mileage deduction in tax reports (`mileageLogsTable`)
- **Source of truth:** `mileage_logs` for individual trips; `mileage_imports` tracks import batches. Imported trips create one expense per month via `expenses.mileage_import_id`. Deduction calculation is owned by the effective-date engine in `artifacts/api-server/src/lib/irs-rates.ts`; stored rate/deduction fields are snapshots.
- **Rule:** Do not store mileage costs directly in expenses as line items — use the mileage engine.
- **Import identity:** New provider imports retain a provider-specific drive key. Active imported trips are unique per business, source, and drive key; voided history remains re-importable.
- **Correction policy:** Mileage logs and generated expense rows are voided together; import rollback preserves source rows.
- **Recalculation policy:** `GET /imports/:id/recalculate/preview` is read-only; `POST /imports/:id/recalculate` requires `{ confirm: true }`.

## Job Mileage Reimbursement

- **Table:** `job_mileage_reimbursements`
- **Schema:** `lib/db/src/schema/job-mileage-reimbursements.ts`
- **API:** `artifacts/api-server/src/routes/jobs.ts` (`/:id/mileage-reimbursement`)
- **UI:** `artifacts/contractor-app/src/pages/Jobs.tsx` → Job Financials
- **Reports:** No — job-card operational deduction only
- **Source of truth:** `job_mileage_reimbursements` for the editable route-estimate reimbursement amount and recipient
- **Rule:** This table must never receive MileIQ imports, IRS mileage deductions, or company expense rows. When included in Job Costs, its amount reduces job profit and the percentage split pool once; an owner-directed amount is then shown as a separate reimbursement after the owner's tax-adjusted take-home.

### Tax assumptions

- **Owner:** `tax-estimate.ts` is the calculation engine; `settings.tax_assumptions` holds business overrides.
- **Tax ownership:** a business with `parentBusinessId` inherits the parent as its tax owner. Tax reports include the parent and DBA children.
- **Audit context:** Schedule C and estimated-tax responses include `assumptionsUsed` and the tax owner context.

### Derived financial values

- **Invoice totals:** line items are the source of truth; API formatting and accounting/tax report paths recompute subtotal, tax, and total and expose `calculationStatus`.
- **MFH knowledge records:** stored profit fields are historical learning snapshots. `/knowledge-record` also returns live source-derived calculations and identifies stale fields and snapshot time.

---

## Subcontractor Payroll

- **Tables:** `sub_payment_records` (ledger), `subcontractors` (profiles), `job_subcontractors` (job assignments), `job_sub_hours` (hourly time logs), `sub_advances` (advance payments)
- **Schemas:** `lib/db/src/schema/sub-payment-records.ts`, `subcontractors.ts`, `job-subcontractors.ts`, `job-sub-hours.ts`, `sub-advances.ts`
- **API:** `artifacts/api-server/src/routes/subcontractors.ts`, `artifacts/api-server/src/routes/jobs.ts`
- **UI:** `artifacts/contractor-app/src/pages/Subcontractors.tsx`, `artifacts/contractor-app/src/pages/JobPayroll.tsx`
- **Reports:** Indirect — job-subcontractor joins used in P&L and labor cost calculations
- **Source of truth:** `sub_payment_records` is the sole payroll ledger. Pay recorded here; advances in `sub_advances`. (ADR-002)
- **Rule:** Never write subcontractor pay to the `expenses` table. `sub_payment_records` is the authoritative payroll ledger.
- **Correction policy:** Posted payments use `is_reversal` plus `reversal_reason`; hard delete is not permitted.

---

## Invoices

- **Table:** `invoices`
- **Schema:** `lib/db/src/schema/invoices.ts`
- **API:** `artifacts/api-server/src/routes/invoices.ts`
- **UI:** `artifacts/contractor-app/src/pages/Invoices.tsx`
- **Reports:** Yes — revenue, collected, outstanding calculations in reports.ts
- **Source of truth:** `invoices` for invoice revenue, plus `other_income` for explicitly recorded non-invoice cash receipts. Each report must apply the source’s approved accounting treatment exactly once.
- **Communication history:** `invoice_communication_events` records append-only invoice delivery attempts and provider outcomes; it has no accounting or payment authority.
- **Rule:** Invoice revenue and non-invoice cash receipts must not be duplicated. Job profit includes only `other_income` rows explicitly linked to that job; unmatched rows remain aggregate/tax revenue only.
- **Communication rule:** Preserve `sentAt`, `sentMethod`, and `remindersSentAt` for compatibility, but use the communication event timeline for complete history. SENT and reminder eligibility require a verified Gmail invoice send with a provider message ID; manual status changes and payment-link creation cannot set SENT. Provider acceptance is not inbox delivery. Interrupted browser sends may recover the provider message ID only by matching the stored recipient, exact subject, bounded send time, SENT label, and BuildPro delivery header through Gmail metadata.

---

## Other Income

- **Table:** `other_income`
- **Schema:** `lib/db/src/schema/other-income.ts`
- **API:** `artifacts/api-server/src/routes/other-income.ts`; Square ingestion in `artifacts/api-server/src/routes/square-webhook.ts`
- **UI:** Accounting/other-income entry surfaces
- **Reports:** Aggregate revenue, accounting, P&L, tax, year-end, and monthly revenue reports
- **Source of truth:** `other_income` for non-invoice cash receipts. `business_id` is canonical ownership, with `business_line` as a legacy fallback; `job_id` is the only authority for job attribution.
- **Rule:** A row with `job_id` contributes to that job’s operational revenue/profit and aggregate revenue once. An unmatched row contributes to aggregate/tax revenue but never to a job’s profit.

---

## Estimates

- **Table:** `estimates`
- **Schema:** `lib/db/src/schema/estimates.ts`
- **API:** `artifacts/api-server/src/routes/estimates.ts`
- **UI:** `artifacts/contractor-app/src/pages/Estimates.tsx` (Quote Center), `artifacts/contractor-app/src/pages/Jobs.tsx`
- **Reports:** Not directly used in reports
- **Source of truth:** `estimates` owns estimate content/pricing; `estimate_quote_events` owns frozen revisions, quote delivery/view/response, manual decision history, explicit work authorization, follow-up, and archive/restore events.
- **Boundary:** Quotes remain pre-sale documents and do not affect revenue until converted to invoices. Existing estimate status/conversion semantics remain intact. An online approval records a decision only; work authorization must be separately recorded against the exact frozen revision and never transfers to a newer revision. Keep customer-safe preview fields separate from internal notes, markup, contingency, and unit rates.

---

## Materials / Inventory

- **Tables:** `materials` (catalog), `material_lists` (per-job lists and current invoice assignment), `material_list_items` (line items), `material_list_invoice_events` (append-only assignment history)
- **Schemas:** `lib/db/src/schema/materials.ts`, `lib/db/src/schema/material-lists.ts`, `lib/db/src/schema/material-list-invoice-events.ts`
- **API:** `artifacts/api-server/src/routes/materials.ts`, `artifacts/api-server/src/routes/material-lists.ts`
- **UI:** `artifacts/contractor-app/src/pages/Materials.tsx`
- **Reports:** Not directly in reports.ts
- **Source of truth:** `materials` for the catalog; `material_list_items` for job-level material consumption; invoice line items for billed revenue.
- **Invoice assignment rule:** One material list is assigned to one invoice at a time. Any draft for the same client and business is eligible, including a different job. Reassignment from a sent/paid invoice requires explicit confirmation; finalized invoices are never rewritten. The list and its expense rows remain on their original job.
- **Audit rule:** `material_list_invoice_events` records assignment transitions and confirmation state only; it is not an accounting or payment ledger.

---

## Jobs

- **Table:** `jobs`
- **Schema:** `lib/db/src/schema/jobs.ts`
- **API:** `artifacts/api-server/src/routes/jobs.ts`
- **UI:** `artifacts/contractor-app/src/pages/Jobs.tsx` → unified expandable Job Workspace for creation follow-through and existing-job management; existing job financials, materials, payroll, invoices, and closeout components remain authoritative.
- **Reports:** Yes — central to all P&L, job profit, and labor calculations
- **Source of truth:** `jobs`. The central entity linking invoices, expenses, mileage, payroll, materials, owner pay, and an optional customer property. `jobs.property_id` references `properties`; it does not replace job address fields or change calculations.
- **Active financial visibility:** unavailable worker, subcontractor, and Owner Pay balances remain `null` and include server-derived missing-input reasons; clients must not invent fallback amounts or explanations.
- **Planning:** `jobs.planning_state`, `priority`, `resource_demand`, and `queue_position` hold raw planning inputs. `job_readiness_conditions` owns immutable internal blocker history; active conditions are returned with job list/detail responses. Checklist section completion uses the existing applied checklist tables and status log.

## Contract Client Programs and Work Orders

- **Tables:** `contract_client_programs` (provider-business program and payer client, plus invoice submission settings); `contract_client_work_types` (program-owned work type and checklist template); `contract_work_orders` (pre-job external order, selected work type, separate homeowner/property, decision history, and linked job)
- **Schema:** `lib/db/src/schema/contract-work-orders.ts`
- **Checklist schema:** `lib/db/src/schema/job-checklists.ts`; template requirements carry stable keys, evidence type, and required/recommended/conditional metadata; accepted jobs store immutable requirement and invoice-setting snapshots in the existing checklist tables
- **API:** `artifacts/api-server/src/routes/contract-work-orders.ts`, `checklist-templates.ts`, and `job-checklists.ts`, mounted under the Jobs/checklist APIs
- **UI:** `artifacts/contractor-app/src/components/ContractWorkOrdersPanel.tsx` on the Jobs page and the existing `ChecklistTemplates` editor; accepted work orders appear in the normal Job Workspace
- **Reports:** No direct report use. Accepted jobs use the existing job, invoice, and financial sources.
- **Source of truth:** The existing client record remains the payer. The program owns invoice submission settings and configured work types; the selected work type/template owns current requirements; acceptance copies requirements/settings into the ordinary job's existing checklist rows. Homeowner contact and job-site property remain separate.
- **Rule:** Acceptance is transactional and retry-safe. Decline creates no job. Cancellation preserves the accepted job and records a reason. The work-order property exception is limited to the exact accepted order property; ordinary job/property client validation remains unchanged. No client/profile system, pricing rules, invoice generation, accounting, or payment logic is replaced. The SageHome compatibility branch remains until the actual program configuration is available and validated.

## Production Intelligence / Daily Presence

- **Table:** `job_daily_presence`
- **Schema:** `lib/db/src/schema/job-daily-presence.ts`
- **API:** `artifacts/api-server/src/routes/job-presence.ts`
- **UI:** `artifacts/contractor-app/src/components/planner/JobPresencePanel.tsx` within Active Schedule and Schedule History
- **Reports:** No independent presence report; distinct confirmed Here dates are the sole workday input for the informational route-based estimated fuel cost in Job Financials and batch profit summaries.
- **Source of truth:** `job_daily_presence` owns explicitly recorded per-job/per-day presence state, not-here reason, optional notes, source, and provenance. Timing concepts are calculated live from this table plus existing job dates and expected-duration input.
- **Rule:** `unrecorded`, `here`, and `not_here` remain distinct. Only distinct dates with state `here` and provenance `confirmed` contribute to estimated fuel days; no confirmed Here dates means the estimate is unavailable. Scheduled dates, Expected Days, Daily Logs, Sub Hours, component sessions, inferred presence, and unrecorded presence are not fallbacks. This informational estimate never creates or updates actual expenses, reimbursements, payroll, mileage, invoices, payments, stored profit, checklists, daily logs, or labor-hour rows; presence timestamps are operational state, not hours.

## Production Intelligence / Benchmark Review

- **Tables:** `job_type_benchmarks` (active benchmark), `job_type_benchmark_revisions` (append-only review history), `mfh_custom_production_profiles` and `mfh_custom_production_profile_services` (business-scoped custom-service learning names)
- **Schemas:** `lib/db/src/schema/job-type-benchmarks.ts`, `lib/db/src/schema/job-type-benchmark-revisions.ts`, `lib/db/src/schema/mfh.ts`
- **API:** `artifacts/api-server/src/routes/mfh.ts` (`/knowledge-base/:modelId/production-observations`, `/production-reviews`, and `/custom-production-profiles`)
- **UI:** The Knowledge Base review page was retired in Phase 3A. Historical observations and review APIs/data remain; no active user-facing review page is registered.
- **Reports:** None; approved hours remain the existing benchmark input for future consumers.
- **Source of truth:** `job_type_benchmarks.estimated_hours` remains the active benchmark. Revision rows preserve the proposed change, observed evidence, reviewer, and decision history.
- **Rule:** Reviews require a sufficient all-business observation, never convert production days to hours automatically, and approval must compare the captured prior value before updating the existing benchmark. Business-scoped observations cannot update a shared global benchmark. Custom services are excluded unless explicitly mapped to an active business-scoped named profile; free-text names never infer learning categories. Component production-day observations remain separate from this model-level benchmark and never update it.

## Production Intelligence / Component Baseline Review

- **Table:** `mfh_component_baseline_revisions`
- **Schema:** `lib/db/src/schema/mfh-component-baseline-revisions.ts`
- **API:** `artifacts/api-server/src/routes/mfh.ts` (`/knowledge-base/:modelId/component-baseline-reviews`)
- **UI:** The Knowledge Base review page was retired in Phase 3A. Component-baseline history and APIs/data remain without an active user-facing review page.
- **Reports:** None; approved component baselines are Knowledge Center production-intelligence inputs only.
- **Source of truth:** `mfh_component_baseline_revisions` owns business-scoped, model/component-learning-key review history. Its approved row is the current reviewed baseline; source evidence is an immutable review-time reference, not a recalculated cache.
- **Rule:** Proposals require five distinct eligible jobs, while Phase 6 observation visibility remains three jobs. Approval re-reads the Phase 6 engine, verifies the source-evidence fingerprint and prior approved revision, then transactionally supersedes the prior approved row. No client, manufacturer, cross-business, labor-hour, pricing, payroll, scheduling, checklist, or financial baseline is created.

## Production Intelligence / Job Components

- **Tables:** `jobs` (selected production services) and `job_production_components` (versioned job-specific snapshots)
- **Schemas:** `lib/db/src/schema/jobs.ts`, `lib/db/src/schema/job-production-components.ts`
- **API:** `artifacts/api-server/src/routes/jobs.ts` (`/:id/production-components` and `/:id/production-components/status`)
- **UI:** `artifacts/contractor-app/src/pages/Jobs.tsx` → Production components
- **Reports:** None; component snapshots are operational context only and never enter financial, payroll, mileage, invoice, or benchmark calculations.
- **Source of truth:** `jobs.mh_production_services` remains the selected-service source; `job_production_components` owns versioned component context and independent component status.
- **Rule:** The classifier exposes only Interior Finish (VOG/Hybrid/Drywall), Siding, Plumbing, Skirting, and Custom. Service-only and travel-surcharge catalog rows are excluded. Historical snapshots are superseded rather than rewritten. Custom snapshots capture named-profile identity in `knowledge_context` when available; missing historical profile context is not reconstructed from the live catalog.

## Production Intelligence / Component Work Sessions

- **Table:** `job_component_work_sessions`
- **Schema:** `lib/db/src/schema/job-component-work-sessions.ts`
- **API:** `artifacts/api-server/src/routes/jobs.ts` (`/:id/component-work-sessions` and `/:id/component-work-sessions/:sessionId`)
- **UI:** `artifacts/contractor-app/src/pages/Jobs.tsx` → Component work sessions beneath Production components
- **Reports:** None; sessions are raw operational evidence only.
- **Source of truth:** `job_component_work_sessions` owns job/component snapshot/work-date/worker/actual-hours/notes records. Each row references the exact `job_production_components` snapshot used at creation.
- **Rule:** Sessions require a current, applicable component on create, allow assigned subcontractors or explicitly named outside workers, support corrections without deletion, and never create or update payroll, expenses, profit, invoices, mileage, checklists, or presence. Knowledge Center may consume sessions as read-only component work-date evidence, but session writes never create learning records or benchmarks. Closed jobs are read-only.

---

## Clients / Customers

- **Tables:** `clients`, `client_billing_profiles`
- **Schema:** `lib/db/src/schema/clients.ts`
- **API:** `artifacts/api-server/src/routes/clients.ts`, `client-billing-profiles.ts`
- **UI:** `artifacts/contractor-app/src/pages/Clients.tsx`
- **Reports:** Yes — joined to jobs and invoices in reports
- **Source of truth:** `clients` owns the customer; `client_billing_profiles` owns payment-provider/billing metadata. One record per customer. Prospects live elsewhere (CRM/prospect system).

---

## Bank Transactions

- **Tables:** `bank_transactions`, `bank_import_batches`, `bank_transaction_invoice_links`, `bank_transaction_expense_links`
- **Schema:** `lib/db/src/schema/bank-reconciliation.ts`
- **API:** `artifacts/api-server/src/routes/plaid.ts`
- **UI:** `artifacts/contractor-app/src/pages/Banking.tsx`
- **Reports:** Not directly queried in reports.ts
- **Source of truth:** `bank_transactions`. Plaid-synced transaction feed. Reconciliation links connect bank rows to invoices and expenses.
- **Rule:** Bank transactions are informational reconciliation anchors. An explicit owner filing action may atomically create the canonical `expenses` or `other_income` row and mark the bank transaction matched; background sync never creates ledger rows directly.

---

## Recurring Expenses

- **Table:** `recurring_expenses`
- **Schema:** `lib/db/src/schema/recurring-expenses.ts`
- **API:** `artifacts/api-server/src/routes/recurring-expenses.ts`
- **UI:** `artifacts/contractor-app/src/pages/Expenses.tsx`
- **Reports:** Yes — included in P&L and tax expense calculations
- **Source of truth:** `recurring_expenses`. Subscription and regular business costs that auto-generate expense entries.
- **Rule:** Recurring expenses generate rows in `expenses` — never create a parallel recurring ledger.

---

## Assets

- **Tables:** `assets`, `asset_business_use`
- **Schema:** `lib/db/src/schema/assets.ts`
- **API:** `artifacts/api-server/src/routes/assets.ts`
- **UI:** `artifacts/contractor-app/src/pages/Assets.tsx`
- **Reports:** Yes — depreciation and business-use calculations in reports
- **Source of truth:** `assets`. Capital equipment and vehicles tracked for depreciation and Section 179.

---

## Growth Reserve / Fund

- **Table:** `growth_fund_deployments`
- **Schema:** `lib/db/src/schema/growth-fund-deployments.ts`
- **API:** `artifacts/api-server/src/routes/reports.ts` (GET/POST/DELETE `/growth-fund-deployments`)
- **UI:** `artifacts/contractor-app/src/pages/Accounting.tsx`
- **Reports:** Yes — reserve balance and deployment calculations in reports.ts
- **Source of truth:** `growth_fund_deployments`. Tracks how the growth reserve has been spent. The reserve amount itself is calculated live from job profit × growth %.

---

## Businesses / Entity Types

- **Table:** `businesses`
- **Schema:** `lib/db/src/schema/businesses.ts`
- **API:** `artifacts/api-server/src/routes/businesses.ts`
- **UI:** `artifacts/contractor-app/src/pages/BusinessSelector.tsx`, `src/contexts/BusinessContext.tsx`
- **Reports:** Yes — multi-business filtering in reports

### Financial mutation ownership contract

- **Canonical owner:** Every financial create/update route resolves `businessId` through `business-scope.ts`; an omitted selector defaults by the stable `general_contracting` slug.
- **Inheritance:** Job-linked rows inherit the job's canonical owner and reject a conflicting explicit selector. Recurring-generated expenses inherit the recurring template owner. Portal and provider-import rows use their linked job/client owner or General Contracting.
- **Compatibility:** `businessLine` is retained as a read-only compatibility/fallback value for legacy rows. It never overrides a non-null `businessId`, and new writes populate both values.
- **Scope:** All Businesses is a read-only reporting scope. It is never an owner value for a mutation; update, void, rollback, receipt, reversal, and delete boundaries use the resolved owner predicate.
- **Covered ledgers:** expenses, mileage, other income, recurring expenses, subcontractor payments/advances/hours, owner capital, estimated tax payments, assets, growth fund deployments, bank-filed rows, portal rows, Square mirrors, and legacy payments.
- **Source of truth:** `businesses`. `legalBusinessId` identifies legal-entity ownership independently of the existing parent/child structure; `businessLine` continues to identify operating division.
- **Availability:** `is_active` hides a division from new job and financial entry choices without removing it from historical selectors, linked records, or reports. Legal-owner roots remain active.

### Business ownership policy

- **Canonical ownership:** `business_id` on core records; `business_line` is a compatibility fallback for legacy rows and the operating-division key for legal-entity rollups.
- **Enforcement:** `artifacts/api-server/src/lib/business-scope.ts` resolves requested read scope and canonical mutation ownership. Mutation writes use a valid explicit selector or the stable `general_contracting` default; job-linked invoices inherit the job owner and reject conflicting explicit ownership. DBA ownership is preserved.
- **Migration:** `lib/db/migrations/0047_business_ownership_backfill.sql` backfills known slugs and emits an inventory of intentionally unassigned rows.
- **Legal roll-up:** Willard's General Contracting, LLC owns the General Contracting and Asphalt Sealing business contexts. The dashboard defaults to the combined legal owner when the LLC is selected and offers division-only filters; Kinora is not a member. Division totals do not infer a division for owner-level rows without a reliable division key.

---

## Settings

- **Table:** `settings`
- **Schema:** `lib/db/src/schema/settings.ts`
- **API:** `artifacts/api-server/src/routes/settings.ts`
- **UI:** `artifacts/contractor-app/src/pages/Settings.tsx`
- **Reports:** Yes — reserve %, tax %, growth % read from settings
- **Source of truth:** `settings`. Global business configuration. Rates and percentages must come from here — never hardcoded (Rule 16).

---

## Vehicles

- **Table:** `vehicles`
- **Schema:** `lib/db/src/schema/vehicles.ts`
- **API:** `artifacts/api-server/src/routes/vehicles.ts`
- **UI:** `artifacts/contractor-app/src/pages/Settings.tsx` (vehicle management in settings)
- **Reports:** Not directly queried
- **Source of truth:** `vehicles`. Fleet list used for mileage tracking and fuel cost calculations.

---

## Sub Advances

- **Table:** `sub_advances`
- **Schema:** `lib/db/src/schema/sub-advances.ts`
- **API:** `artifacts/api-server/src/routes/jobs.ts`
- **UI:** `artifacts/contractor-app/src/pages/JobPayroll.tsx`
- **Reports:** Not directly queried
- **Source of truth:** `sub_advances`. Advances against future wages; deducted from net pay in `sub_payment_records`.
- **Rule:** Advances are not expenses. They live in `sub_advances` and are settled through payroll.

---

## Estimated Tax Payments

- **Table:** `estimated_tax_payments`
- **Schema:** `lib/db/src/schema/estimated-tax-payments.ts`
- **API:** `artifacts/api-server/src/routes/estimated-tax-payments.ts`
- **UI:** `artifacts/contractor-app/src/pages/accounting/TaxCalendarTab.tsx`
- **Reports:** Yes — used in tax reserve and estimated tax calculations
- **Source of truth:** `estimated_tax_payments`. Quarterly IRS/state payments recorded here.

---

## Vendor / 1099 Tracking

- **Tables:** `vendors`, `generated_1099s`, `subcontractors`
- **Schemas:** `lib/db/src/schema/vendors.ts`, `lib/db/src/schema/generated-1099s.ts`, `lib/db/src/schema/subcontractors.ts`
- **API:** `artifacts/api-server/src/routes/vendors.ts`, `artifacts/api-server/src/routes/form-1099s.ts`
- **UI:** `artifacts/contractor-app/src/pages/Subcontractors.tsx`, `Settings.tsx`
- **Reports:** Not directly queried in reports.ts
- **Source of truth:** `subcontractors` for worker profiles; `vendors` for non-payroll vendors; `generated_1099s` for filed forms.

---

## CRM / Prospects / Contacts

- **Tables:** `prospects`, `contacts`, `contact_business_links`, `prospect_events`, `prospect_service_visits`, `inquiries`, `featured_clients`, `client_errors`
- **Schemas:** `lib/db/src/schema/prospects.ts`, `contacts.ts`, `contact-business-links.ts`, `prospect-events.ts`, `prospect-service-visits.ts`, `inquiries.ts`, `featured-clients.ts`, `client-errors.ts`
- **API:** `artifacts/api-server/src/routes/prospects.ts`, `contacts.ts`, `clients.ts`, `website.ts`
- **UI:** `artifacts/contractor-app/src/pages/Prospects.tsx`, `AddressBook.tsx`, `Clients.tsx`, `ProspectDrawer.tsx`
- **Reports:** Not a financial ledger; prospect pipeline and service-visit activity may feed dashboard views.
- **Source of truth:** `prospects` owns leads and pipeline state; `contacts` owns reusable people/contact methods; `clients` owns converted customers; event and visit tables own CRM history.
- **Rule:** Do not use `clients` as a prospect staging table or duplicate prospect activity in jobs. Conversion must preserve the prospect-to-client relationship.
- **Contact/business association:** Contacts remain one global identity; `contact_business_links` associates a contact with a legal business and optionally an existing client. Do not create duplicate contacts or clients to represent the same person in multiple businesses.

## Communications

- **Tables:** `conversations`, `messages`
- **Schema:** `lib/db/src/schema/conversations.ts`, `messages.ts`
- **API:** `artifacts/api-server/src/routes/portal.ts`, `team.ts`, `website.ts`
- **UI:** customer portal and website communication surfaces; no separate accounting UI
- **Reports:** No direct financial impact.
- **Source of truth:** conversation/message records are the communication history; email/SMS/provider delivery state is external integration state.
- **Rule:** Messages are not authoritative customer, invoice, or payment records. Do not create financial ledger rows from a message without an explicit domain action.

## Compliance / Kentucky Filings / Registered Agent

- **Tables:** `compliance_items`, `ky_filing_settings`, `registered_agents`, `registered_agent_tasks`, `access_requests`
- **Schemas:** `lib/db/src/schema/compliance.ts`, `registered-agent.ts`, `access-requests.ts`
- **API:** `artifacts/api-server/src/routes/compliance-items.ts`, `ky-filing-settings.ts`, `registered-agent.ts`, `index.ts` access middleware
- **UI:** `Settings.tsx`, compliance and registered-agent panels
- **Reports:** Compliance status is operational; filing/payment records may be referenced by tax-calendar views but are not expense ledger rows unless explicitly recorded in `expenses`.
- **Source of truth:** compliance tables own obligations, filing configuration, agent details, and access workflow state.
- **Rule:** Compliance completion is not proof of payment. Keep filing status, uploaded documents, and accounting transactions separate.

## Daily Operations / Routing / Trips

- **Tables:** `daily_logs`, `route_stops`, `business_trips`, `quick_charges`, `job_type_benchmarks`
- **Schemas:** `lib/db/src/schema/daily-logs.ts`, `route-stops.ts`, `business-trips.ts`, `quick-charges.ts`, `job-type-benchmarks.ts`
- **API:** `artifacts/api-server/src/routes/daily-logs.ts`, `route-stops.ts`, `trips.ts`, `quick-charges.ts`
- **UI:** `DailyLogs.tsx`, `RoutePlanner.tsx`, `TripPacket.tsx`, `QuickCharge.tsx`
- **Reports:** Route and daily-log activity is operational. `business_trips` is a trip-context system; tax mileage deductions remain owned by `mileage_logs` and the IRS-rate engine.
- **Source of truth:** route stops own planned/visited routing; daily logs own field activity; business trips own trip packets/context; quick charges own small charge records until converted to the applicable invoice/payment flow; `job_type_benchmarks` owns operational estimating benchmarks.
- **Classification:** `business_trips` is compatibility/context-only relative to canonical mileage; it must not become a second mileage ledger.

## Square Payments / External Payment Mirrors

- **Tables:** `square_payments`, `other_income`, `invoices`, `payments`
- **Schemas:** `lib/db/src/schema/square-payments.ts`, `other-income.ts`, `invoices.ts`, `payments.ts`
- **API:** `artifacts/api-server/src/routes/square-webhook.ts`, `square-payments.ts`, `square-transactions.ts`, `square-invoice.ts`, `square-deposit.ts`, `payments.ts`
- **UI:** `SquareTransactions.tsx`, `Invoices.tsx`, `Accounting.tsx`
- **Reports:** `other_income` and paid `invoices` feed revenue reports; `square_payments` is a provider-history mirror and reconciliation source.
- **Source of truth:** invoices own invoice revenue; `other_income` owns explicitly recorded non-invoice cash receipts; Square tables own provider IDs/statuses and must reconcile to one of those records.
- **Classification:** `square_payments` is an external-provider mirror, not a third revenue ledger. `payments` is legacy/compatibility-only for 1099 lookup until its relationship to `sub_payment_records` is resolved.
- **Rule:** A Square webhook must be idempotent and must not create duplicate revenue when an invoice or other-income row already represents the receipt.

## MFH Production / Labor Learning

- **Tables:** `mfh_manufacturers`, `mfh_models`, `mfh_construction_types`, `mfh_pricing_guides`, `mfh_guide_items`, `mfh_guide_addons`, `mfh_client_pricing`, `job_knowledge_records`, `job_knowledge_record_versions`, `job_labor_entries`, `production_service_types`, `production_price_overrides`, `service_addon_prompts`
- **Schemas:** `lib/db/src/schema/mfh.ts`, `jobs.ts`
- **API:** `artifacts/api-server/src/routes/mfh.ts`, `mfh-labor.ts`, `production-service-types.ts`, `service-addon-prompts.ts`
- **UI:** `MfhPanel.tsx`, Job Builder manufacturer/model selection, job pricing and labor panels; `MfhKnowledgeBase.tsx` and `/mfh-homes` were retired in Phase 3A. Production-learning records and APIs remain historical/backend capabilities.
- **Reports:** MFH pricing and labor influence job estimates/profit; historical knowledge records are not the accounting ledger.
- **Source of truth:** guide/catalog tables own manufacturer pricing; job records and invoices/expenses own posted job financials; knowledge records own intentionally preserved learning snapshots and versions.
- **Rule:** Do not treat stored MFH gross/net profit as current accounting truth. Use live source-derived calculations and retain snapshot timestamps/drift metadata.

## Bids / Grants / Procurement Sources

- **Tables:** `bid_opportunities`, `bid_capability_profiles`, `bid_business_settings`, `bid_source_catalog`, `bid_source_connections`, `grant_opportunities`, `grant_source_catalog`, `grant_source_connections`
- **Schemas:** `lib/db/src/schema/bid-opportunities.ts`, `bid-profiles.ts`, `bid-sources.ts`, `grants.ts`
- **API:** `artifacts/api-server/src/routes/bids.ts`, `grants.ts`, `integrations.ts`
- **UI:** `BidOpportunities.tsx`, `bids/*`, `Grants.tsx`, `grants/*`
- **Reports:** Pipeline, qualification, and grant activity are operational; awards do not become revenue until an approved invoice/other-income transaction exists.
- **Source of truth:** opportunity tables own imported and scored opportunities; source catalog/connection tables own source configuration and sync status.
- **Rule:** External source data is a prospecting cache, not a contract or revenue ledger. Preserve source IDs and sync timestamps. AI deep-read evidence is stored inside the existing `ai_summary` JSON as sanitized, short-lived audit context; it does not create a parallel source record.

## Job Checklists / Field Evidence

- **Tables:** `job_checklists`, `job_checklist_sections`, `job_checklist_items`, `job_checklist_item_parts`, `job_checklist_item_photos`, `job_checklist_section_notes`, `job_checklist_status_log`, `job_start_photos`, `job_finished_photos`, `checklist_templates`, `checklist_template_sections`, `checklist_template_items`
- **Schemas:** `lib/db/src/schema/job-checklists.ts`
- **API:** `artifacts/api-server/src/routes/checklist-templates.ts`, `job-checklists.ts`
- **UI:** `ChecklistTemplates.tsx`, `JobChecklistPanel.tsx`, job detail pages
- **Reports:** Operational completion and evidence; checklist parts do not replace materials or expenses.
- **Source of truth:** templates own reusable definitions; job checklist tables own the applied job instance, status history, notes, parts, and photos.
- **Rule:** Copying a template creates a job-specific snapshot. Later template edits must not rewrite completed job evidence.

## Website / Marketing / Media

- **Tables:** `website_configs` (published snapshot), `website_config_drafts` (latest private draft), `marketing_content`, `website_form_submissions`, `website_media`, `website_media_folders`, `website_page_views`, `portfolio_photos`, `saved_sections`, `deposit_submissions`
- **Schemas:** `lib/db/src/schema/website.ts`, `portfolio-photos.ts`
- **API:** `artifacts/api-server/src/routes/website.ts`, `wix-integration.ts`, `storage.ts`
- **UI:** `website/*`, `PublicSite.tsx`
- **Reports:** Website analytics and form submissions are operational; a submitted inquiry belongs to CRM only after explicit conversion/linking.
- **Source of truth:** `website_configs` owns published configuration; `website_config_drafts` owns the latest private editor snapshot and revision markers; `website_media` owns media metadata; object storage owns file bytes. `deposit_submissions` owns website deposit-request records.
- **Rule:** Only explicit Publish promotes a draft into `website_configs`. Public handlers read published rows only; draft-only media remains private until promotion. Database guards stay enabled through code rollback. Public-site content is not a customer or invoice record. Preserve submission IDs when promoting inquiries into prospects.

## Investments

- **Tables:** `investments`, `investment_accounts`, `investment_transfers`, `investment_account_valuations`, `investment_tax_documents`
- **Schema:** `lib/db/src/schema/investments.ts`
- **API:** `artifacts/api-server/src/routes/investments.ts`
- **UI:** `Accounting.tsx` → `InvestmentsTab.tsx`, `InvestmentAccountDetail.tsx`
- **Reports:** Investment balances and valuations are separate from operating P&L; transfers must not be treated as revenue or expense without explicit classification.
- **Source of truth:** investment account, transfer, valuation, and tax-document tables own the investment subsystem.
- **Rule:** Investment classifications are not owner pay or operating expenses by default; preserve provider transaction references and correction history.

## Integrations / Equipment / Crew

- **Tables:** `integration_credentials`, `plaid_connections`, `equipment_inventory`, `equipment_opportunities`, `equipment_sources`, `crew_members`, `crew_certifications`, `dashboard_tasks`
- **Schemas:** `lib/db/src/schema/integration-credentials.ts`, `plaid-connections.ts`, `equipment.ts`, `crew.ts`, `dashboard-tasks.ts`
- **API:** `artifacts/api-server/src/routes/integrations.ts`, `plaid.ts`, `equipment.ts`, `crew.ts`, `dashboard-tasks.ts`
- **UI:** `IntegrationsPage.tsx`, `Banking.tsx`, `FindEquipment.tsx`, `MyEquipment.tsx`, `CrewManagement.tsx`, dashboard task widget
- **Reports:** Plaid transactions are reconciliation inputs only; equipment/crew/task data is operational unless explicitly linked to a ledger record.
- **Source of truth:** each subsystem owns its connection/configuration or operational records; provider APIs remain authoritative for external status.
- **Rule:** Integration caches and opportunity feeds must never silently become a second accounting ledger.

## Registry Review / Unresolved Ownership

- `payments` versus `sub_payment_records`: `sub_payment_records` is canonical payroll; `payments` remains compatibility-only for legacy 1099 reads. Retirement and backfill require a separate approved migration. Follow-up task #1991 tracks aligning 1099 totals.
- `record-owner-draw` and hourly sub auto-expense paths remain documented exceptions to the canonical owner-pay/payroll rules; do not add new callers. Their retirement is tracked separately rather than hidden in this registry.
- `business_trips` versus `mileage_logs`: trips provide context, while mileage owns deductions. Any future shared import must preserve that boundary.
- High-risk unresolved ledger work should be addressed through the existing project task queue before changing source-of-truth rules.

---

## Registry Validation

- **Repeatable check:** run `pnpm run system-registry:check`.
- **Guard:** the check extracts every `pgTable("...")` table from `lib/db/src/schema` and fails if its exact table name is absent from this registry.
- **Review rule:** a failing check requires an architecture-review update before the schema change is considered complete; the script verifies coverage, not ownership decisions.

---

*Last updated: 2026-11-19*
*To update this file, an architecture review must explicitly approve the change.*

## Aerial Quote / Property Measurements

- **Tables:** `properties` (including `reference_documents` JSONB), `property_business_access`, `property_measurement_revisions`, `service_pricing_profile_versions`, and the property/calculation snapshot fields on `estimates`
- **API:** `artifacts/api-server/src/routes/aerial-quote.ts` (property updates and document lifecycle require ownership or active `manage`; document reads and private content fetches recheck active business and property `view` permission; client links must resolve to the property's legal business; eligible unsent Aerial Quote drafts recalculate in place)
- **UI:** Contractor App Aerial Quote page, shared `/properties/:propertyId` Property Workspace, Client Profile, and Prospect Profile
- **Source of truth:** immutable measurement revisions and versioned, business-scoped service pricing profiles; saved estimates retain a private calculation snapshot and use the existing estimate/quote lifecycle. Work in Progress is stored in the existing `estimates` row and remains separate from customer-ready quote stages until explicitly prepared. Property reference metadata stays on the property; file bytes stay in private Object Storage. Archived documents remain retained, and documents are not verified measurement geometry. Eligible existing Aerial Quote drafts update in place only when no quote history or linked job exists.
- **Property detail rule:** `properties` remains authoritative for label, nullable `property_type`, address, notes, and client/prospect association. `view`, `measure`, and `estimate` grants do not authorize detail edits. Existing property types remain unset when unknown; no classification is inferred. The additive `property_type` column is approved for this workspace and was applied to Development only.
- **Rule:** keep ADR-035 in force and do not use Google imagery. Manual/on-site numeric measurements remain available. Persisted map geometry is enabled only for the exact configured Kentucky Phase 3 layer or Indiana Current Imagery layer after server state, footprint/coverage, licensing, derived-measurement, and measurement-limit validation. A permission-checked server preflight runs before drawing, and completed outlines and saved revisions are checked again. Revision entries retain provider, source/layer ID, explicit capture-date status, available capture years and resolution, measurement date, geometry method, and eligibility. A failed layer stops drawing and saving and never silently falls back; every other unverified source is view-only. Uploaded-reference entries remain numeric and link an existing property document; they are not auto-georeferenced. Legacy numeric entries remain readable and are never silently converted. The property boundary is non-billable, and structured geometry stays in immutable revision entries. No provider, table, or subscription is added.

*Aerial Quote registry entry reviewed: 2026-11-12; verified-source geometry and provenance gate reviewed: 2026-11-19*
*Work-in-progress and multi-service estimate flow added: 2026-11-19; no map imagery or measurement licensing behavior changed.*
*Property reference-document storage added: 2026-11-19; see ADR-039.*
*Source resolution, explicit unknown dates, method links, and draw preflight added: 2026-11-19; see ADR-040.*
*Shared property workspace linked from Client and Prospect Profiles; nullable property type added to the existing property record: 2026-11-19.*
