# Uncollectible Invoice Write-Off and Recovery

## Status

Design approved by the user for review. No application code, database records, or production resources have been changed.

## Problem

A valid issued invoice can become permanently uncollectible after work stops. The current invoice workflow can void an invoice, but voiding means the invoice itself was invalid or cancelled. It cannot represent a valid debt that the business no longer expects to collect.

There is also a difference between cash-basis reporting and operational job profitability:

- Cash-basis revenue helpers and tax reports count paid invoices, so an unpaid sent invoice is not counted as money received.
- The shared Job Profit calculation currently includes all non-voided invoice totals in gross invoiced revenue. An unpaid invoice can therefore increase operational job profit.

The system needs a traceable write-off and recovery workflow that corrects operational Job Profit without creating a tax deduction or duplicate expense.

## Goals

1. Add a distinct **Written Off** invoice lifecycle state for a valid, uncollectible invoice.
2. Preserve the invoice, original total, line items, recorded payments, and complete new write-off/recovery event history.
3. Set the collectible balance to zero when the remaining balance is written off.
4. Remove the net uncollectible balance from operational Job Profit revenue and show the written-off and recovered amounts separately.
5. Count actual post-write-off recoveries as receipts on their receipt dates for cash-basis reporting.
6. Never treat a write-off as cash received or as an additional tax expense.
7. Keep existing invoice, Job Profit, business ownership, authorization, and reporting sources of truth; add one append-only financial-events table because invoice snapshots cannot preserve dated write-off/recovery history.

## Non-goals

- Changing the business's tax method or tax assumptions.
- Automatically deciding that an overdue invoice is uncollectible.
- Reusing invoice void/cancellation for bad debt.
- Creating an expense to represent the write-off.
- Reconstructing exact historical payment events when the existing record contains only an aggregate.
- Changing unrelated invoice, payment-provider, accounting, payroll, or tax behavior.
- Publishing or applying production schema/data changes.

## Architecture review

### 1. Existing overlapping systems

- Invoice lifecycle and payment capture are in the existing Invoicing module.
- Shared server-side Job Profit is the operational profitability calculation.
- Cash-revenue helpers and report routes own cash-basis revenue.
- Expenses represent operating costs and are not an invoice-adjustment ledger.
- `invoice_communication_events` records delivery attempts only; it has no payment or accounting authority.

### 2. Existing tables

- `invoices` owns the invoice identity, original billed amount, status, aggregate `amountPaid`, and existing payment timestamps.
- `other_income` owns non-invoice cash receipts; it must not be used for an invoice recovery.
- `expenses` owns operating expenses; no expense row will be created for an invoice write-off.
- `invoice_communication_events` owns communication history only.
- `payments` is the legacy subcontractor-payment source and cannot be repurposed for customer invoice receipts.
- Provider mirror tables remain provider/reconciliation evidence, not a second invoice source of truth.

### 3. Existing APIs

- `artifacts/api-server/src/routes/invoices.ts` owns invoice status transitions, voiding, and manual payment recording.
- `artifacts/api-server/src/routes/jobs.ts` serves per-job profit and batch profit inputs.
- `artifacts/api-server/src/routes/reports.ts` owns P&L, dashboard, and other report consumers.
- `artifacts/api-server/src/routes/tax-reports.ts` owns cash-basis tax revenue.
- Provider and bank-reconciliation routes that apply invoice payments must append the same canonical receipt event.

### 4. Existing UI

- `artifacts/contractor-app/src/pages/Invoices.tsx` owns invoice lists, status actions, and invoice detail.
- `artifacts/contractor-app/src/pages/Jobs.tsx` displays Job Profit and invoice balance/summary information.
- Customer-facing invoice surfaces must not expose internal write-off reasons or internal recovery notes.

### 5. Existing calculations

- `artifacts/api-server/src/lib/cash-revenue.ts` currently requires `status === "paid"` to include invoice revenue and derives a payment date from available invoice timestamps.
- `artifacts/api-server/src/lib/job-profit.ts` sums all loaded invoice totals into gross invoiced revenue, but separately reports paid invoice totals as collected.
- The per-job profit route loads all invoices for a job where `voidedAt IS NULL`, so an issued unpaid invoice reaches the shared calculation.
- All job-profit consumers must continue using the shared engine; the UI must not calculate write-off arithmetic.

### 6. Existing reports

- `reports.ts` keeps paid receipts separate from sent/overdue pending amounts and uses cash-basis receipts for revenue totals.
- `tax-reports.ts` selects paid invoices and sums cash receipts.
- Write-offs are not receipts and do not become expenses or tax deductions.
- A recovery is a new actual receipt and must be counted once on its event date.

### 7. Source of truth

- `invoices` remains authoritative for invoice identity, original invoice content, and original billed total.
- The new append-only `invoice_financial_events` table becomes authoritative for dated customer receipt, write-off, recovery, and reversal events recorded after rollout.
- Existing `amountPaid` and payment timestamp fields remain compatibility snapshots; they are not a substitute for a full event history.
- Job Profit remains owned by the shared `calculateJobProfit` engine.

### 8. Duplication risks

- Writing the bad debt to `expenses` could create a second loss and an incorrect cash-basis deduction.
- Reusing `other_income` would misclassify an invoice receipt.
- Reusing communication events would violate their delivery-only boundary.
- Reusing the subcontractor `payments` table would mix distinct payment concepts.
- An append-only event table must be the single dated-event source for new invoice receipts and adjustments; provider mirrors must not independently create additional revenue.

### 9. Extend or create

Extend the existing invoice lifecycle, routes, shared profit engine, and reports. Add one event table because the current aggregate payment fields cannot preserve multiple dated receipts or auditable write-off/recovery actions. Keep the invoice itself as the canonical billed record; do not create another invoice or expense ledger.

### 10. Recommendation

Add an explicit write-off action and one business-scoped append-only financial-events table. Preserve the original invoice row and its issued amount. Use server-side event arithmetic to show zero collectible balance after write-off, net lost revenue, recoveries, and corrected job profit. Keep cash-basis tax reporting receipt-based and exclude write-offs.

## Proposed data and lifecycle design

### Invoice financial events

Each event is immutable and belongs to one invoice and its canonical business. The event records:

- event type: legacy opening-balance snapshot, receipt, write-off, recovery, or reversal;
- positive amount; receipt/write-off/recovery events require an effective date, while a legacy snapshot may have no event date;
- actor and source/method;
- required reason for write-off and reversal;
- provider/reference identifier and idempotency key where available;
- reference to the event being reversed when applicable;
- date-basis metadata for legacy snapshots, distinguishing an exact payment date, an existing compatibility fallback, and an unknown date;
- created timestamp for audit ordering.

Database constraints and route validation must prevent invalid amounts, cross-business invoice references, duplicate provider events, and recovery beyond the net unrecovered write-off amount.

### Write-off action

- Available only to an authorized administrator for an issued invoice with an outstanding collectible balance.
- Requires a reason and effective write-off date.
- Locks and revalidates the invoice and current receipt balance in a transaction.
- Appends a write-off event for the remaining unpaid balance; keeps original total, line items, payments, and invoice number unchanged.
- Sets the invoice lifecycle status to `written_off` and exposes zero collectible balance as a server-derived value.
- Does not delete, void, or mark the invoice paid.
- Disables automatic reminders and customer payment links for the written-off balance.

### Recovery action

- Available only to an authorized administrator and only after a write-off.
- Records a positive amount, actual receipt date, payment method/source, and optional reference.
- Allows partial and full recoveries up to the net unrecovered write-off amount.
- Appends a recovery event; it does not erase or rewrite the original write-off event.
- Keeps the invoice non-collectible. Summaries identify it as written off and show recovered amount and remaining unrecovered loss.
- A reversal is a separate, reasoned event referencing the original event. No posted event is deleted or edited.

### Legacy invoice transition

- Existing invoice rows are not rewritten to fabricate payment events.
- On the first new receipt, write-off, recovery, or reversal for a legacy invoice, the same transaction records a single `legacy_opening_balance` snapshot of the prior `amountPaid`, prior status, and existing effective-date basis before appending the new event. Omit the snapshot when prior `amountPaid` is zero; no zero-dollar event is written.
- The snapshot is explicitly an aggregate compatibility record, not a claim about individual historical receipts. It preserves the old report behavior: a legacy invoice previously considered paid remains attributed under the existing effective-date rule; an invoice previously not paid is not retroactively counted as cash revenue. Exact historical receipt dates are not inferred.
- Once the snapshot exists, reports use the snapshot's captured legacy treatment plus subsequent event rows and do not also sum the invoice's current aggregate `amountPaid`. This prevents both omission and double counting when the invoice starts receiving events.
- Legacy invoices without event rows continue through the existing cash-revenue compatibility path.

This boundary preserves historical reporting behavior while making every new receipt and adjustment precisely dated. It does not silently repair older partial-payment reporting gaps that cannot be reconstructed from the aggregate.

### Reversal behavior

- Reversing a receipt or recovery requires a reason, references the original event, and cannot exceed that event's unreversed amount. It reduces cash-basis receipts in the actual reversal period.
- Before write-off, a receipt reversal reduces net receipts and increases the derived collectible balance. If a write-off follows, its amount is calculated from that updated balance.
- After write-off, a receipt or recovery reversal increases the net unrecovered loss and reduces operational Job Profit revenue, but does not reopen collectibility; the invoice remains non-collectible with a `$0` balance.
- Reversing a write-off requires an administrator and a reason. The reversal amount must equal the net unrecovered write-off amount (original write-off less recoveries plus reversed recoveries); it cannot exceed that amount. Thus, if `$500` of a `$4,000` write-off was recovered, a write-off reversal reopens `$3,500`, not `$4,000`. It returns the invoice to its pre-write-off sent/overdue state, has no cash or tax effect, and does not automatically restore payment links or reminders.
- The write-off reversal amount also accounts for receipt/recovery reversals after the write-off; it can never exceed the remaining net unrecovered amount.
- A write-off reversal is all-or-nothing for the remaining net unrecovered amount. An invoice can only be written off for its entire remaining collectible balance.

## Calculations and reporting

### Derived balances

All values are computed server-side:

- collectible balance is zero after write-off;
- net unrecovered amount is write-offs minus recoveries, plus post-write-off receipt/recovery reversals, minus write-off reversals;
- reported Job Profit revenue is the existing invoice revenue less the net unrecovered amount;
- written-off and recovered amounts are separate explainable breakdowns, not expenses.

For example, a `$4,000` unpaid invoice written off in full contributes `$0` to Job Profit revenue and `$4,000` to the written-off summary. If `$500` is later recovered, operational Job Profit revenue becomes `$500`, the recovery is shown separately, and `$3,500` remains unrecovered.

Gross billed amount may remain available as an explicitly labeled reference value, but it must not be displayed or consumed as recognized Job Profit revenue after applying the write-off.

### Cash-basis reporting

- A write-off event contributes zero cash revenue and zero tax deduction.
- A recovery event contributes cash revenue only for the amount actually received, on its actual receipt date, exactly once.
- Existing historical invoices retain their current data and compatibility behavior. The first event on a legacy invoice snapshots its prior aggregate and the previous report treatment; that snapshot is never treated as an individual dated receipt. No synthetic event dates are created from incomplete payment snapshots. New receipts after that point are recorded and reported by their actual event dates.
- New invoice receipts must append financial events through every applicable manual/provider/bank path. Report consumers must prefer the event source for event-tracked invoices and use the existing compatibility path for legacy invoices without financial events, without double-counting.

## Permissions and business scoping

- Mutations require the existing invoice-management permission and canonical business ownership.
- A request in All Businesses/read-only scope cannot write off or recover an invoice.
- Job-linked invoices inherit their job business; conflicting business selectors are rejected.
- The API rechecks invoice status, balance, and ownership inside the transaction.
- Internal write-off reasons and recovery notes remain internal.

## Desktop and mobile workflow

### Invoice details

- Add a visible **Write off as uncollectible** action for eligible issued invoices.
- Confirmation shows the exact remaining amount, requires a reason, and states that the invoice will remain in history but become non-collectible.
- The invoice detail history shows issue, payment, write-off, recovery, and reversal events in date order.
- After write-off, the balance reads `$0 collectible`; the invoice is not shown as Paid or Voided.
- Authorized users can record later partial or full recovery from the internal invoice detail view.

### Jobs and financial summaries

- Job cards, Job Financials, batch/Closed Jobs summaries, and financial breakdowns display corrected revenue plus separate written-off and recovered values.
- The explanation path identifies the invoice and events behind each value.
- Desktop uses the existing invoice details and Job Financials surfaces; mobile uses the same actions in responsive layouts without hiding the zero balance or history.

## Testing requirements

- State-transition tests: eligible issued invoice, draft, paid, voided, and already-written-off cases.
- Write-off tests: zero and legacy aggregate prior payments, exact remaining balance, required reason/date, concurrent changes, immutable event history, legacy snapshot/report no-double-count behavior, and pre-/post-write-off receipt reversals.
- Recovery tests: partial/full, over-recovery rejection, actual date, idempotency, recovery reversal, write-off reversal, no customer payment link, and zero collectible balance.
- Business authorization tests: owner/admin, restricted user, unrelated business, and read-only All Businesses scope.
- Calculation tests: shared per-job and batch Job Profit, owner/split consumers, separate write-off and recovery breakdowns, and no duplicate expense.
- Cash-basis tests: write-off excluded, recovery counted once in the receipt period, provider/manual duplicate prevention, and legacy compatibility behavior.
- UI tests: invoice list/detail, Job Financials, internal reason privacy, and desktop/mobile behavior.
- Verify all fixture/event cleanup and that existing invoices remain unchanged.

## Rollout boundary

Implementation and schema verification are Development-only. No production database changes, production data repair, or publishing are included. A separate explicit user approval is required before any production action.
