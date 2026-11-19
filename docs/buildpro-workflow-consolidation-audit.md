# BuildPro Workflow Consolidation Audit

**Audit date:** 2026-11-19  
**Method:** Source-level route and component review. Transition counts below are route-level changes in a typical path, not measured clicks or task durations. A direct page action may avoid a transition; authenticated role-specific walkthroughs were not performed.

## Workflow A — New Business Opportunity

**Flow:** Prospect → Property → Quote → Follow-Up → Customer Conversion → Job.

| Aspect | Audit |
|---|---|
| Current starting point | People workspace, Prospects view; `/prospects` is an alias that redirects into People |
| Current path | People → select or add property → launch quote from the profile/property context or open Quote Center/Aerial Quote → return to Quote Center for follow-up/history → convert the prospect when appropriate → create/open Job |
| Typical route-level transitions | About 2–4, depending on whether the quote starts from the profile and whether conversion is performed in the current context; not a measured click count |
| Unnecessary/confusing steps | Separate Quote Center and Aerial Quote nav choices expose internal implementation structure. Returning from a quote to People for follow-up can lose the user’s workflow context. Conversion timing can be unclear if a prospect is treated as a customer too early. |
| Duplicate functionality | The multiple entry points are not duplicate quote systems: standard estimate building, aerial measurement and Quote Center management have distinct responsibilities. |
| Recommended path | People/Prospect → Property → one Quotes workspace → Build Quote or Measure & Quote → Quote Center for send/follow-up/decision history → explicit customer conversion → Job. Keep an optional contextual “continue quote” route back to the originating profile. |
| Must remain unchanged | Prospect lifecycle, multiple quotes per prospect, property relationships, quote history, customer conversion, estimate records, decision/authorization boundaries, business scope and job creation safeguards. |

## Workflow B — Existing Customer Quote

**Flow:** Client → Property → Build Quote → Save Draft → Send Quote → Customer Decision → Authorization.

| Aspect | Audit |
|---|---|
| Current starting point | Client Profile/property, or Quote Center |
| Current path | People → property → Build Quote/Aerial Quote, or `/estimates` → existing estimate builder → draft → send/review → public customer quote route → Quote Center to review decision and separately authorize work |
| Typical route-level transitions | 1–3 internal page changes plus a customer-side public page; actions such as editing, saving, sending and authorizing can occur inside the same page |
| Unnecessary/confusing steps | The user chooses between separate Quote Center and Aerial Quote destinations. An approved decision can be mistaken for permission to begin work unless authorization is visibly separate. The private Aerial Work in Progress list is a different state from customer-ready drafts and must remain clearly separated. |
| Duplicate functionality | Aerial quote preparation and estimate lifecycle are related but not duplicate: Aerial owns measurements/pricing context; estimates/Quote Center own quote lifecycle and customer communication. |
| Recommended path | One Quotes destination with Build Quote, Aerial Quote, and Quote Center entry points. Automatically save unfinished work to the existing estimate architecture; label it **Work in Progress**, keep it private, resume the same estimate, and keep it out of customer-ready counts and sending. Preserve profile/property start points. |
| Must remain unchanged | Estimate as canonical quote record, measurement records/revisions, saved pricing profile versions, server-side calculations, quote-event history, customer decision, explicit work authorization, and current send/convert behavior. Multi-service work must remain one estimate with service-specific saved profile versions and one combined server-calculated total. |

## Workflow C — Job Management

**Flow:** Authorized Quote → Job → Schedule → Work Tracking → Completion → Invoice.

| Aspect | Audit |
|---|---|
| Current starting point | Quote Center after a quote has been explicitly authorized, or Jobs for a job not sourced from a quote |
| Current path | Quote Center conversion → Jobs workspace → job planning/schedule and route links → job-specific work tracking, checklists, labor, materials, costs and evidence → existing completion/closeout safeguards → invoice from Jobs or Invoices |
| Typical route-level transitions | About 2–4 between the primary workspace pages; many job actions are nested within the Jobs page |
| Unnecessary/confusing steps | Jobs contains many panels and work types; a user may have to determine which control records presence, checklist completion, hours, component status or payroll. Route Planner and Job scheduling can appear to overlap. The invoice entry point exists in more than one context. |
| Duplicate functionality | Job-linked controls and the standalone Invoices page are entry points to related work, but should use one invoice lifecycle. Route Planner is not a substitute for job scheduling, presence or work tracking. |
| Recommended path | Keep one Jobs workspace with relevant job-type-specific controls, explicit next steps and contextual access to Route Planner, materials and invoice review. Keep the existing authorized-quote → job guard and explain the distinction between schedule, attendance, work evidence and payroll. |
| Must remain unchanged | Job record, production/service distinctions, job checklist and completion safeguards, payroll ledger, labor, expense allocations, invoice record, status transitions and business ownership. |

## Workflow D — Financial Management

**Flow:** Customer Payment → Banking → Reconciliation → Income Classification → Financial Reporting.

| Aspect | Audit |
|---|---|
| Current starting point | Invoice/customer payment flow, Banking, or Square Transactions depending on source |
| Current path | Invoice/payment link or provider transaction → Banking/Square history for review and match → deliberate classification into the existing canonical record → Accounting & Tax report |
| Typical route-level transitions | About 2–3 internal pages; public payment/customer surfaces may add an external step |
| Unnecessary/confusing steps | Banking, Square Transactions, Invoices and Accounting are adjacent but not interchangeable. The user may not know whether they are recording income, matching a payment, or viewing a provider mirror. |
| Duplicate functionality | Square history is not a separate revenue ledger. Bank transactions are reconciliation anchors; invoice and other-income records retain their own meaning. |
| Recommended path | Group the pages under Money and label actions as “review/match bank transaction,” “review Square activity,” or “record/view income.” Provide contextual links to the canonical invoice/other-income record and reporting destination. |
| Must remain unchanged | Invoice revenue, other income, Square provider mirrors, bank transactions/reconciliation history, tax and accounting calculations, business IDs and report scopes. No navigation proposal can authorize a ledger merge. |

## Workflow E — Expense Management

**Flow:** Receipt → Expense → Job/Business Classification → Banking Match → Accounting.

| Aspect | Audit |
|---|---|
| Current starting point | Expense entry/receipt capture, or an imported bank transaction |
| Current path | Receipt/expense capture → Expenses form and classification → optional job/business context → Banking reconciliation/match → Accounting & Tax reporting |
| Typical route-level transitions | About 2–3 internal pages; the source can start on Expenses or Banking |
| Unnecessary/confusing steps | Users may confuse adding a new expense with filing an existing bank transaction. Similar category labels do not mean the records can be combined. A job context can complicate whether a cost is operational, reimbursable or an audit-only record. |
| Duplicate functionality | Receipt scanning and bank filing can be alternate entry points, but should resolve to the same canonical Expense workflow where appropriate. Mileage has its own trip records and import semantics. |
| Recommended path | Make “Add expense” and “Review bank transaction” visually distinct, reuse the existing expense entry flow for deliberate filing, and show the destination/source record after match. Keep Mileage separate with an explicit manual-trip/import distinction. |
| Must remain unchanged | Expense ledger and category logic, mileage trip records/import matching, job allocations, reimbursement opt-outs, business scope, reconciliation idempotency and accounting treatment. |

## Workflow F — Field Operations

**Flow:** Job → Route Planning → Field Crew → Work Completion → Documentation.

| Aspect | Audit |
|---|---|
| Current starting point | Job detail or Route Planner |
| Current path | Jobs → Route Planner for route stops → People/Field Crew for crew management and job staffing context → Jobs for daily work, components, checklist, hours and evidence → job closeout and trip packet where relevant |
| Typical route-level transitions | About 2–4, depending on whether crew assignment and route setup are already complete |
| Unnecessary/confusing steps | Route planning is a separate destination from Jobs. Field Crew and subcontractor records are separate surfaces. Work completion evidence, schedule, presence and payroll can be mistaken for one status. |
| Duplicate functionality | Route Planner and job-level work tracking are complementary, not duplicate. Crew management and subcontractor profiles/payments are distinct entities. |
| Recommended path | Link route planning and crew actions from the job; keep the job as the field-work source. In each context label the outcome being recorded (route, assignment, presence, checklist, hours, component status or documentation). |
| Must remain unchanged | Job scheduling/readiness boundaries, workday/presence actions, checklist records, evidence, crew and subcontractor identity separation, payroll, route data and closeout safeguards. |

## Cross-workflow consolidation boundaries

### Safe to group in navigation

- The six existing areas can organize existing routes.
- Build Quote, Aerial Quote and Quote Center can be presented together at one Quotes destination while retaining their routes and responsibilities.
- Banking, Square history, Expenses, Mileage, Invoices and Accounting can appear under Money without merging source records.
- Equipment search, owned equipment and business assets can share an expandable Equipment & Assets heading while remaining distinct pages.
- Settings, Integrations & APIs, Website and low-frequency administration can be consistently grouped under Manage.

### Must stay separate

- Customer acceptance vs. work authorization.
- Private Work in Progress estimates vs. customer-ready drafts, sent quotes and finalized states.
- Estimate/quote records vs. measurement records/revisions vs. pricing-profile versions.
- Invoices, other income, expenses, subcontractor payments, mileage, bank transactions, Square provider history, owner withdrawals and tax payments.
- Legal business ownership vs. service divisions/business lines.
- Crew/employee, subcontractor, prospect and client records.
- Route planning, job schedule, attendance/presence, checklist completion, work hours, component status and payroll.

## Audit limits

These findings describe route and component boundaries. No authenticated owner, staff, subcontractor or customer walkthrough was performed, and no interaction count or user friction score is claimed. The recommended route transition counts are estimates only. No production data, customer records, or live integrations were accessed.
