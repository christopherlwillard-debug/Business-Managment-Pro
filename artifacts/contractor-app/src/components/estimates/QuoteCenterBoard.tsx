import { useMemo, useState } from "react";
import {
  Archive, CalendarDays, Check, CheckCircle2, FileText, History,
  RotateCcw, Search, ShieldCheck, X, MapPin, Pencil, Send,
} from "lucide-react";
import {
  useArchiveEstimateQuote,
  useCompleteEstimateQuoteFollowUp,
  useRecordEstimateWorkAuthorization,
  useRecordManualEstimateQuoteResponse,
  useRestoreEstimateQuote,
  useScheduleEstimateQuoteFollowUp,
  type Estimate,
  type EstimateQuoteCenterItem,
  type EstimateQuoteCenterSummary,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { formatCurrency, formatDate } from "@/lib/utils";
import { getGetEstimateQuoteCenterQueryKey } from "@workspace/api-client-react";

type DialogKind = "response" | "authorize" | "schedule" | "complete" | null;
type QuoteItemFollowUp = EstimateQuoteCenterItem & {
  nextFollowUpEventId?: number | null;
  nextFollowUpSource?: "scheduled" | "three_day" | "seven_day" | null;
};
type Props = {
  items: EstimateQuoteCenterItem[];
  summary: EstimateQuoteCenterSummary | undefined;
  estimates: Estimate[];
  centerParams?: { businessId?: number; businessLine?: string };
  canEdit: boolean;
  onEdit: (estimate: Estimate) => void;
  onPreview: (estimate: Estimate) => void;
  onSend: (estimate: Estimate) => void;
  onHistory: (estimate: Estimate) => void;
  onConvert: (estimate: Estimate) => void;
  onDeposit: (estimate: Estimate) => void;
  onDeleteDraft: (estimate: Estimate) => void;
};

const fieldClass = "mt-1 w-full rounded-lg border border-slate-700 bg-[#0b1b29] px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/15";
const buttonClass = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50";
const makeKey = () => crypto.randomUUID();
const decisionLabel = (decision?: string | null) => ({
  approved: "Accepted online",
  declined: "Declined",
  changes_requested: "Changes requested",
}[decision ?? ""] ?? "Awaiting response");
const acceptanceMethodLabel = (method?: string | null) => ({
  online: "online",
  phone: "by phone",
  text: "by text",
  email: "by email",
  in_person: "in person",
  purchase_order: "by purchase order",
  other: "by documented communication",
}[method ?? ""] ?? "manually recorded");
const documentLabel = (status: string) => ({
  draft: "Draft",
  sent: "Sent",
  viewed: "Viewed",
  expired: "Expired",
  archived: "Archived",
}[status] ?? status);

export function QuoteCenterBoard({
  items, summary, estimates, centerParams, canEdit, onEdit, onPreview, onSend,
  onHistory, onConvert, onDeposit, onDeleteDraft,
}: Props) {
  const qc = useQueryClient();
  const manualResponse = useRecordManualEstimateQuoteResponse();
  const authorization = useRecordEstimateWorkAuthorization();
  const scheduleFollowUp = useScheduleEstimateQuoteFollowUp();
  const completeFollowUp = useCompleteEstimateQuoteFollowUp();
  const archiveQuote = useArchiveEstimateQuote();
  const restoreQuote = useRestoreEstimateQuote();
  const mutationsPending = manualResponse.isPending || authorization.isPending
    || scheduleFollowUp.isPending || completeFollowUp.isPending
    || archiveQuote.isPending || restoreQuote.isPending;
  const [search, setSearch] = useState("");
  const [workspaceStatus, setWorkspaceStatus] = useState("all");
  const [customerFilter, setCustomerFilter] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [businessFilter, setBusinessFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selected, setSelected] = useState<EstimateQuoteCenterItem | null>(null);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [method, setMethod] = useState("phone");
  const [outcome, setOutcome] = useState("approved");
  const [contactName, setContactName] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [authorizedConfirmed, setAuthorizedConfirmed] = useState(false);
  const [error, setError] = useState("");
  const estimatesById = useMemo(() => new Map(estimates.map(estimate => [estimate.id, estimate])), [estimates]);
  const customers = useMemo(() => [...new Map(estimates.filter(item => item.clientId != null).map(item => [String(item.clientId), item.clientName ?? `Customer ${item.clientId}`])).entries()], [estimates]);
  const services = useMemo(() => [...new Set(estimates.flatMap(estimate => [
    estimate.jobType,
    ...(estimate.lineItems ?? []).flatMap(line => [line.category, line.description]),
  ]).filter((value): value is string => Boolean(value?.trim())))].sort((a, b) => a.localeCompare(b)), [estimates]);
  const counts = useMemo(() => ({
    all: items.filter(item => item.documentStatus !== "archived").length,
    drafts: items.filter(item => item.documentStatus === "draft").length,
    sent: items.filter(item => ["sent", "viewed", "expired"].includes(item.documentStatus)).length,
    accepted: items.filter(item => item.decision === "approved").length,
    authorized: items.filter(item => item.authorizationStatus === "authorized").length,
    archived: items.filter(item => item.documentStatus === "archived").length,
  }), [items]);
  const visibleItems = useMemo(() => items.filter(item => {
    const estimate = estimatesById.get(item.estimateId);
    if (estimate?.template === "Aerial Quote Work in Progress") return false;
    const archived = item.documentStatus === "archived";
    if (workspaceStatus === "archived" ? !archived : archived) return false;
    if (workspaceStatus === "drafts" && item.documentStatus !== "draft") return false;
    if (workspaceStatus === "sent" && !["sent", "viewed", "expired"].includes(item.documentStatus)) return false;
    if (workspaceStatus === "accepted" && item.decision !== "approved") return false;
    if (workspaceStatus === "authorized" && item.authorizationStatus !== "authorized") return false;
    if (customerFilter !== "all" && String(estimate?.clientId ?? "") !== customerFilter) return false;
    if (serviceFilter !== "all") {
      const service = serviceFilter.toLowerCase();
      const hasService = [estimate?.jobType, ...(estimate?.lineItems ?? []).flatMap(line => [line.category, line.description])]
        .some(value => value?.toLowerCase().includes(service));
      if (!hasService) return false;
    }
    if (businessFilter !== "all" && estimate?.businessLine !== businessFilter) return false;
    const created = estimate?.createdAt ? estimate.createdAt.slice(0, 10) : "";
    if (dateFrom && (!created || created < dateFrom)) return false;
    if (dateTo && (!created || created > dateTo)) return false;
    const query = search.trim().toLowerCase();
    return !query || `${item.title} ${item.clientName ?? ""} ${item.workAddress ?? ""} ${item.estimateId} ${estimate?.jobType ?? ""}`.toLowerCase().includes(query);
  }), [items, estimatesById, workspaceStatus, customerFilter, serviceFilter, businessFilter, dateFrom, dateTo, search]);
  const selectedItem = visibleItems.find(item => item.estimateId === selected?.estimateId) ?? visibleItems[0] ?? null;
  const selectedEstimate = selectedItem ? estimatesById.get(selectedItem.estimateId) : undefined;

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: getGetEstimateQuoteCenterQueryKey(centerParams) }),
      qc.invalidateQueries({ queryKey: ["/api/estimates"] }),
      qc.invalidateQueries({ predicate: query => String(query.queryKey[0] ?? "").startsWith("/api/estimates/") && String(query.queryKey[0]).endsWith("/quote-events") }),
    ]);
  }

  function open(kind: DialogKind, item: EstimateQuoteCenterItem) {
    setSelected(item);
    setDialog(kind);
    setError("");
    setMethod("phone");
    setOutcome("approved");
    setContactName("");
    setReference("");
    setNote("");
    setFollowUpDate("");
    setAuthorizedConfirmed(false);
  }

  async function saveAction() {
    if (!selected) return;
    const followUpItem = selected as QuoteItemFollowUp;
    if (selected.revisionSnapshotId == null) {
      setError("This quote revision is not available for an update yet.");
      return;
    }
    setError("");
    try {
      if (dialog === "response") {
        await manualResponse.mutateAsync({
          id: selected.estimateId,
          data: {
            ...centerParams,
            revisionSnapshotId: selected.revisionSnapshotId,
            responseType: outcome as "approved" | "declined" | "changes_requested",
            method: method as "phone" | "text" | "email" | "in_person" | "other",
            contactName: contactName.trim() || null,
            responseText: note.trim() || null,
            reference: reference.trim() || null,
            idempotencyKey: makeKey(),
          },
        });
      } else if (dialog === "authorize") {
        if (!authorizedConfirmed) return;
        await authorization.mutateAsync({
          id: selected.estimateId,
          data: {
            ...centerParams,
            revisionSnapshotId: selected.revisionSnapshotId,
            confirmed: true,
            note: note.trim() || null,
            idempotencyKey: makeKey(),
          },
        });
      } else if (dialog === "schedule") {
        if (!followUpDate) return;
        await scheduleFollowUp.mutateAsync({
          id: selected.estimateId,
          data: {
            ...centerParams,
            revisionSnapshotId: selected.revisionSnapshotId,
            dueAt: new Date(followUpDate).toISOString(),
            method: method as "phone" | "text" | "email" | "in_person" | "other",
            note: note.trim() || null,
            idempotencyKey: makeKey(),
          },
        });
      } else if (dialog === "complete") {
        if (followUpItem.nextFollowUpEventId == null || followUpItem.nextFollowUpSource == null) {
          setError("This reminder cannot be completed because its event is unavailable.");
          return;
        }
        await completeFollowUp.mutateAsync({
          id: selected.estimateId,
          eventId: followUpItem.nextFollowUpEventId,
          data: {
            ...centerParams,
            source: followUpItem.nextFollowUpSource,
            method: method as "phone" | "text" | "email" | "in_person" | "other",
            note: note.trim() || null,
            idempotencyKey: makeKey(),
          },
        });
      }
      await refresh();
      setDialog(null);
      setSelected(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this quote update.");
    }
  }

  async function toggleArchive(item: EstimateQuoteCenterItem) {
    try {
      if (item.documentStatus === "archived") {
        await restoreQuote.mutateAsync({ id: item.estimateId, data: centerParams ?? {} });
      } else {
        await archiveQuote.mutateAsync({ id: item.estimateId, data: centerParams ?? {} });
      }
      await refresh();
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update archive state.");
    }
  }

  return (
    <section className="space-y-4" aria-label="Quote Center">
      {summary && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[["Potential", summary.potentialValue], ["Accepted", summary.acceptedValue], ["Authorized", summary.authorizedValue], ["Converted", summary.convertedValue]].map(([label, value]) =>
          <article key={String(label)} className="rounded-xl border border-slate-700 bg-[#0b1b29] p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p><p className="mt-1 text-lg font-bold text-white">{formatCurrency(Number(value))}</p></article>)}
      </div>}
      <div className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 text-xs leading-relaxed text-amber-100">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Accepted ≠ authorized.</strong> Customer approval records the decision only. Confirm permission separately before work begins.</span>
      </div>
      {error && !dialog && <p role="alert" className="rounded-lg border border-red-400/30 bg-red-950/30 px-3 py-2 text-xs text-red-200">{error}</p>}

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-700 bg-[#0b1b29] p-1" aria-label="Quote status filters">
        {([
          ["all", "All Quotes", counts.all], ["drafts", "Drafts", counts.drafts], ["sent", "Sent", counts.sent],
          ["accepted", "Accepted", counts.accepted], ["authorized", "Authorized", counts.authorized], ["archived", "Archived", counts.archived],
        ] as const).map(([value, label, count]) =>
          <button key={value} data-testid={`tab-quotes-${value}`} onClick={() => setWorkspaceStatus(value)}
            className={`shrink-0 rounded-lg px-3 py-2 text-xs font-bold transition ${workspaceStatus === value ? "bg-amber-400 text-slate-950" : "text-slate-300 hover:bg-slate-800"}`}>
            {label} <span className="ml-1 opacity-70">{count}</span>
          </button>)}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <label className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-700 bg-[#0b1b29] px-3 py-2 sm:col-span-2 xl:col-span-2">
          <Search className="h-4 w-4 shrink-0 text-slate-400" /><input data-testid="input-quotes-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search quotes, customers, or properties" className="w-full bg-transparent text-xs text-white outline-none placeholder:text-slate-500" />
        </label>
        <select data-testid="select-quotes-customer" aria-label="Filter by customer" value={customerFilter} onChange={event => setCustomerFilter(event.target.value)} className={fieldClass}><option value="all">All Customers</option>{customers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        <select data-testid="select-quotes-service" aria-label="Filter by service" value={serviceFilter} onChange={event => setServiceFilter(event.target.value)} className={fieldClass}><option value="all">All Services</option>{services.map(service => <option key={service} value={service}>{service}</option>)}</select>
        <select data-testid="select-quotes-business" aria-label="Filter by business line" value={businessFilter} onChange={event => setBusinessFilter(event.target.value)} className={fieldClass}><option value="all">All Business Lines</option>{[...new Set(estimates.map(estimate => estimate.businessLine).filter((value): value is string => Boolean(value)))].sort().map(line => <option key={line} value={line}>{line.replaceAll("_", " ")}</option>)}</select>
        <label className="text-[10px] font-semibold text-slate-400">From<input data-testid="input-quotes-date-from" type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} className={fieldClass} /></label>
        <label className="text-[10px] font-semibold text-slate-400">To<input data-testid="input-quotes-date-to" type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} className={fieldClass} /></label>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(280px,.8fr)]">
        <div className="overflow-hidden rounded-xl border border-slate-700 bg-[#0b1b29]">
          <div className="hidden grid-cols-[minmax(0,1fr)_100px_110px] gap-3 border-b border-slate-700 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 sm:grid"><span>Quote / Customer / Property</span><span>Status</span><span className="text-right">Value</span></div>
          {visibleItems.map(item => {
            const estimate = estimatesById.get(item.estimateId);
            const active = selectedItem?.estimateId === item.estimateId;
            const date = estimate?.createdAt ? formatDate(estimate.createdAt) : "—";
            return <button type="button" key={item.estimateId} data-testid={`row-quote-${item.estimateId}`} onClick={() => setSelected(item)}
              className={`grid w-full gap-2 border-b border-slate-800 px-4 py-3 text-left transition last:border-0 sm:grid-cols-[minmax(0,1fr)_100px_110px] sm:items-center ${active ? "bg-cyan-400/10" : "hover:bg-slate-800/60"}`}>
              <span className="min-w-0"><span className="flex items-center gap-2 text-[10px] font-bold text-slate-500">Q-{item.estimateId}<span>{date}</span></span><span className="mt-1 block truncate text-sm font-bold text-white">{item.title}</span><span className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-400"><MapPin className="h-3 w-3 shrink-0" />{item.clientName || "No customer linked"}{item.workAddress ? ` · ${item.workAddress}` : ""}</span></span>
              <span className="flex flex-wrap items-center gap-1"><span className="rounded-md bg-slate-700 px-2 py-1 text-[10px] font-semibold text-slate-200">{documentLabel(item.documentStatus)}</span>{item.decision === "approved" && <span className="rounded-md bg-emerald-400/15 px-2 py-1 text-[10px] font-semibold text-emerald-300">Accepted</span>}</span>
              <span className="text-right text-sm font-bold text-amber-300">{formatCurrency(item.total)}</span>
            </button>;
          })}
          {visibleItems.length === 0 && <div className="px-6 py-12 text-center"><Search className="mx-auto h-6 w-6 text-slate-500" /><h3 className="mt-3 text-sm font-bold text-white">{search || customerFilter !== "all" || serviceFilter !== "all" || businessFilter !== "all" || dateFrom || dateTo || workspaceStatus !== "all" ? "No quotes match these filters" : "No quotes yet"}</h3><p className="mt-1 text-xs text-slate-400">Adjust filters or create a quote to see it here.</p></div>}
        </div>

        <aside className="min-w-0 rounded-xl border border-slate-700 bg-[#0b1b29] p-4 sm:p-5" aria-label="Selected quote details">
          {selectedItem && selectedEstimate ? (() => {
            const followUpItem = selectedItem as QuoteItemFollowUp;
            const isDraft = selectedItem.documentStatus === "draft";
            const pendingSchedule = followUpItem.nextFollowUpEventId != null && followUpItem.nextFollowUpSource != null && (selectedItem.followUpDue || selectedItem.nextFollowUpAt);
            const aerialServiceCount = new Set((selectedEstimate.lineItems ?? [])
              .map(line => line.category?.trim())
              .filter((category): category is string => Boolean(category))).size;
            const serviceCount = selectedEstimate.template === "Aerial Quote" && aerialServiceCount > 0
              ? aerialServiceCount
              : selectedItem.acceptedScope?.length ?? selectedEstimate.lineItems?.length ?? 0;
            return <>
              <div className="flex items-start justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Selected Quote · Q-{selectedItem.estimateId}</p><h2 className="mt-1 text-lg font-bold leading-tight text-white">{selectedItem.title}</h2></div><span className="rounded-md bg-slate-700 px-2 py-1 text-[10px] font-semibold text-slate-200">{documentLabel(selectedItem.documentStatus)}</span></div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedItem.decision === "approved" && <span className="rounded-md bg-emerald-400/15 px-2 py-1 text-[10px] font-semibold text-emerald-300">Customer accepted</span>}
                {selectedItem.decision === "declined" && <span className="rounded-md bg-red-400/15 px-2 py-1 text-[10px] font-semibold text-red-300">Customer declined</span>}
                {selectedItem.decision === "changes_requested" && <span className="rounded-md bg-amber-400/15 px-2 py-1 text-[10px] font-semibold text-amber-200">Changes requested</span>}
                {!selectedItem.decision && ["sent", "viewed"].includes(selectedItem.documentStatus) && <span className="rounded-md bg-slate-700 px-2 py-1 text-[10px] font-semibold text-slate-300">Awaiting customer decision</span>}
                {selectedItem.authorizationStatus === "authorized" && <span className="rounded-md bg-emerald-400/15 px-2 py-1 text-[10px] font-semibold text-emerald-300">Work authorized</span>}
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-200">{selectedItem.clientName || "No customer linked"}</p><p className="mt-1 flex items-start gap-1 text-xs text-slate-400"><MapPin className="mt-0.5 h-3 w-3 shrink-0" />{selectedItem.workAddress || "No property address recorded"}</p>
              <div className="my-4 space-y-2 border-y border-slate-700 py-3 text-xs text-slate-300">
                <div className="flex justify-between gap-3"><span>Revision</span><span>v{selectedItem.revision}</span></div>
                <div className="flex justify-between gap-3"><span>Services</span><span data-testid="selected-quote-service-count">{serviceCount}</span></div>
                <div className="flex justify-between gap-3"><span>Business line</span><span className="capitalize">{selectedEstimate.businessLine?.replaceAll("_", " ") || selectedEstimate.jobType || "—"}</span></div>
              </div>
              <div className="space-y-2">
                {(selectedItem.acceptedScope?.length ? selectedItem.acceptedScope.map((line, index) => ({ id: `scope-${index}`, description: line.description, total: line.amount }))
                  : selectedItem.documentStatus === "draft" ? selectedEstimate.lineItems?.map(line => ({ id: String(line.id), description: line.description, total: line.total })) ?? [] : []).map(line =>
                  <div key={line.id} className="flex items-start justify-between gap-3 text-xs"><span className="min-w-0 text-slate-300">{line.description}</span><span className="shrink-0 font-semibold text-slate-200">{formatCurrency(line.total)}</span></div>)}
              </div>
              <div className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3">
                {(selectedItem.subtotal != null || selectedItem.documentStatus === "draft") && <div className="flex justify-between text-xs text-slate-300"><span>Subtotal</span><span>{formatCurrency(selectedItem.subtotal ?? selectedEstimate.subtotal)}</span></div>}
                {selectedItem.adjustment != null && selectedItem.adjustment !== 0 && <div className="mt-2 flex justify-between text-xs text-slate-300"><span>Adjustment</span><span>{formatCurrency(selectedItem.adjustment)}</span></div>}
                {selectedItem.tax != null && <div className="mt-2 flex justify-between text-xs text-slate-300"><span>Tax</span><span>{formatCurrency(selectedItem.tax)}</span></div>}
                <div className="mt-2 flex items-center justify-between border-t border-amber-400/20 pt-2"><span className="font-semibold text-amber-100">{selectedItem.documentStatus === "draft" ? "Estimated total" : "Frozen quote total"}</span><span className="text-lg font-bold text-amber-300">{formatCurrency(selectedItem.total)}</span></div>
                <p className="mt-1 text-[10px] text-slate-400">Server-saved amounts from the quote revision; no browser recalculation.</p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button onClick={() => onPreview(selectedEstimate)} className={`${buttonClass} flex-1`}><FileText className="h-3.5 w-3.5" />Preview</button>
                {canEdit && <button onClick={() => onEdit(selectedEstimate)} className={`${buttonClass} flex-1 border-amber-300/40 text-amber-200`}><Pencil className="h-3.5 w-3.5" />Edit</button>}
                {canEdit && selectedItem.documentStatus !== "archived" && <button onClick={() => onSend(selectedEstimate)} className={`${buttonClass} flex-1`}><Send className="h-3.5 w-3.5" />Send</button>}
                {canEdit && selectedItem.decision === "approved" && selectedItem.authorizationStatus !== "authorized" && selectedItem.revisionSnapshotId != null && <button onClick={() => open("authorize", selectedItem)} className={buttonClass}>Authorize</button>}
                {canEdit && selectedItem.jobId == null && selectedItem.authorizationStatus === "authorized" && <button onClick={() => onConvert(selectedEstimate)} className={buttonClass}>Create Job</button>}
                {canEdit && selectedItem.documentStatus !== "archived" && !isDraft && selectedItem.revisionSnapshotId != null && <button onClick={() => open("response", selectedItem)} className={buttonClass}>Record response</button>}
                {canEdit && selectedItem.documentStatus !== "archived" && !isDraft && !selectedItem.decision && selectedItem.revisionSnapshotId != null && <button onClick={() => open("schedule", selectedItem)} className={buttonClass} title="Schedule internal follow-up"><CalendarDays className="h-3.5 w-3.5" />Follow up</button>}
                {canEdit && selectedItem.followUpDue && pendingSchedule && <button onClick={() => open("complete", selectedItem)} className={buttonClass}><Check className="h-3.5 w-3.5" />Complete follow-up</button>}
                {(selectedEstimate.businessLine === "asphalt_sealing" || selectedEstimate.jobType === "Asphalt Sealing") && ["sent", "won"].includes(selectedEstimate.status) && Number(selectedEstimate.total) > 0 && (selectedEstimate.depositPaidAt
                  ? <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-2 text-[10px] font-bold text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />Deposit received</span>
                  : canEdit && selectedItem.documentStatus !== "archived" && <button onClick={() => onDeposit(selectedEstimate)} className={buttonClass}>{selectedEstimate.squarePaymentLinkUrl || selectedEstimate.stripePaymentLinkUrl ? "Deposit link" : "Request deposit"}</button>)}
                {canEdit && <button onClick={() => onHistory(selectedEstimate)} className={buttonClass}><History className="h-3.5 w-3.5" />History</button>}
                {canEdit && isDraft && <button onClick={() => onDeleteDraft(selectedEstimate)} className={`${buttonClass} text-red-300`}>Delete draft</button>}
                {canEdit && !isDraft && <button onClick={() => void toggleArchive(selectedItem)} disabled={mutationsPending} className={buttonClass}>{selectedItem.documentStatus === "archived" ? <RotateCcw className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}{selectedItem.documentStatus === "archived" ? "Restore" : "Archive"}</button>}
              </div>
              {selectedItem.authorizationStatus === "authorized" && <p className="mt-3 flex items-center gap-1 text-xs font-semibold text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />Work authorized separately</p>}
            </>;
          })() : <div className="py-10 text-center text-sm text-slate-400"><FileText className="mx-auto mb-3 h-7 w-7 text-slate-600" />Select a quote to review its details.</div>}
        </aside>
      </div>
      <p className="text-[10px] leading-relaxed text-slate-500">Quotes use saved server totals and frozen revision values. Follow-up reminders are internal only; customer approval never authorizes work.</p>
      {dialog && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#172633]/45 p-4" onMouseDown={event => { if (event.target === event.currentTarget) setDialog(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="quote-action-title" className="w-full max-w-md overflow-hidden rounded-xl border border-[#dce2e4] bg-white shadow-xl">
            <header className="flex items-start justify-between border-b border-[#e5e9e7] px-5 py-4">
              <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#aa741d]">Quote · Q-{selected?.estimateId}</p><h2 id="quote-action-title" className="mt-1 text-lg font-bold text-[#203244]">{dialog === "response" ? "Record customer response" : dialog === "authorize" ? "Confirm work authorization" : dialog === "schedule" ? "Schedule internal follow-up" : "Complete follow-up"}</h2><p className="mt-0.5 text-xs text-[#78868f]">{selected?.title}</p></div>
              <button onClick={() => setDialog(null)} aria-label="Close dialog" className="rounded-md p-1.5 text-[#71808a] hover:bg-[#f1f3f1]"><X className="h-4 w-4" /></button>
            </header>
            <div className="space-y-4 px-5 py-4">
              {dialog === "response" && <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-[11px] font-semibold text-[#667680]">Method<select value={method} onChange={event => setMethod(event.target.value)} className={fieldClass}><option value="phone">Phone</option><option value="text">Text</option><option value="email">Email</option><option value="in_person">In person</option><option value="purchase_order">Purchase order</option><option value="other">Other</option></select></label>
                  <label className="text-[11px] font-semibold text-[#667680]">Decision<select value={outcome} onChange={event => setOutcome(event.target.value)} className={fieldClass}><option value="approved">Approved</option><option value="declined">Declined</option><option value="changes_requested">Changes requested</option></select></label>
                </div>
                <label className="block text-[11px] font-semibold text-[#667680]">Customer contact<input value={contactName} onChange={event => setContactName(event.target.value)} maxLength={200} placeholder="Name or role" className={fieldClass} /></label>
                <label className="block text-[11px] font-semibold text-[#667680]">Reference<input value={reference} onChange={event => setReference(event.target.value)} maxLength={500} placeholder="Email subject, message ID, or reference" className={fieldClass} /></label>
                <label className="block text-[11px] font-semibold text-[#667680]">Notes<textarea value={note} onChange={event => setNote(event.target.value)} rows={3} maxLength={4000} placeholder="What did the customer say?" className={fieldClass} /></label>
                <p className="rounded-md bg-[#f5f6f3] p-2.5 text-[10px] leading-relaxed text-[#73818a]">This records a response received outside the quote page. Online responses are preserved and are not rewritten.</p>
              </>}
              {dialog === "authorize" && <>
                <div className="rounded-lg border border-[#e1eadf] bg-[#f3f7f2] p-3 text-xs leading-relaxed text-[#4c6652]">
                  <strong>Review the accepted revision before authorizing work.</strong> Customer acceptance does not authorize work or create a job.
                </div>
                {selected && (() => {
                  const estimate = estimatesById.get(selected.estimateId);
                  return (
                    <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-[#dce2e4] bg-[#fafbf9] p-3 text-xs text-[#425666]">
                      <p><strong>Customer:</strong> {selected.clientName ?? "Not linked"}</p>
                      <p><strong>Work location:</strong> {selected.workAddress ?? "Not recorded"}</p>
                      <p><strong>Accepted revision:</strong> {selected.revision} · <strong>Total:</strong> {formatCurrency(selected.total)}</p>
                      <p><strong>Acceptance:</strong> {acceptanceMethodLabel(selected.decisionMethod)}{selected.decisionAt ? ` · ${formatDate(selected.decisionAt)}` : ""}{selected.decisionContact ? ` · ${selected.decisionContact}` : ""}</p>
                      <div>
                        <strong>Accepted scope:</strong>
                        {selected.acceptedScope?.length ? (
                          <ul className="mt-1 list-disc space-y-1 pl-5">
                            {selected.acceptedScope.map((line, index) => (
                              <li key={`${line.description}-${index}`}>{line.quantity} {line.unit ?? ""} {line.description} — {formatCurrency(line.amount)}</li>
                            ))}
                          </ul>
                        ) : <p className="mt-1 text-[#7b8790]">No frozen line items were recorded.</p>}
                      </div>
                      <p><strong>Deposit:</strong> {estimate?.depositPaidAt ? `Paid${estimate.depositPaidAmount != null ? ` · ${formatCurrency(Number(estimate.depositPaidAmount))}` : ""}` : "Not recorded as paid"}</p>
                      <p><strong>Terms / conditions:</strong> {selected.terms ?? "None recorded"}</p>
                    </div>
                  );
                })()}
                <label className="block text-[11px] font-semibold text-[#667680]">Authorization details<textarea value={note} onChange={event => setNote(event.target.value)} rows={3} maxLength={4000} placeholder="How was permission explicitly given?" className={fieldClass} /></label>
                <label className="flex items-start gap-2 rounded-lg border border-[#dce2e4] p-3 text-xs leading-relaxed text-[#425666]"><input type="checkbox" checked={authorizedConfirmed} onChange={event => setAuthorizedConfirmed(event.target.checked)} className="mt-0.5 accent-[#55745f]" /><span>I confirm the customer explicitly authorized work for this quote revision.</span></label>
              </>}
              {dialog === "schedule" && <>
                <p className="text-xs leading-relaxed text-[#6e7c85]">Create an internal reminder. This does not contact the customer.</p>
                <label className="block text-[11px] font-semibold text-[#667680]">Follow-up date and time<input type="datetime-local" value={followUpDate} onChange={event => setFollowUpDate(event.target.value)} className={fieldClass} /></label>
                <label className="block text-[11px] font-semibold text-[#667680]">Planned method<select value={method} onChange={event => setMethod(event.target.value)} className={fieldClass}><option value="phone">Phone</option><option value="text">Text</option><option value="email">Email</option><option value="in_person">In person</option><option value="other">Other</option></select></label>
                <label className="block text-[11px] font-semibold text-[#667680]">Note<textarea value={note} onChange={event => setNote(event.target.value)} rows={2} maxLength={4000} className={fieldClass} /></label>
              </>}
              {dialog === "complete" && <>
                <p className="text-xs leading-relaxed text-[#6e7c85]">Mark this internal reminder complete and record how it was handled. No email or text is sent.</p>
                <label className="block text-[11px] font-semibold text-[#667680]">Contact method<select value={method} onChange={event => setMethod(event.target.value)} className={fieldClass}><option value="phone">Phone</option><option value="text">Text</option><option value="email">Email</option><option value="in_person">In person</option><option value="other">Other</option></select></label>
                <label className="block text-[11px] font-semibold text-[#667680]">Completion note<textarea value={note} onChange={event => setNote(event.target.value)} rows={3} maxLength={4000} placeholder="Outcome or next step" className={fieldClass} /></label>
              </>}
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
            </div>
            <footer className="flex justify-end gap-2 border-t border-[#e5e9e7] px-5 py-3">
              <button onClick={() => setDialog(null)} className="rounded-md px-3 py-2 text-xs font-semibold text-[#667680] hover:bg-[#f2f3f1]">Cancel</button>
              <button onClick={() => void saveAction()} disabled={mutationsPending || (dialog === "authorize" && !authorizedConfirmed) || (dialog === "schedule" && !followUpDate)} className="rounded-md bg-[#223b52] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#304e68] disabled:cursor-not-allowed disabled:opacity-50">
                {mutationsPending ? "Saving…" : dialog === "response" ? "Save response" : dialog === "authorize" ? "Confirm authorization" : dialog === "schedule" ? "Schedule follow-up" : "Complete follow-up"}
              </button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}
