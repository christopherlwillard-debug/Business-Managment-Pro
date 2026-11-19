import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useLocation, useParams } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListAerialQuotePropertiesQueryKey,
  getListPropertyMeasurementRevisionsQueryKey,
  getListEstimatesQueryKey,
  getGetClientQueryKey,
  getGetEstimateQuoteCenterQueryKey,
  useCreatePropertyMeasurementRevision,
  useGetClient,
  useGetEstimateQuoteCenter,
  useListAerialQuoteProperties,
  useListEstimates,
  useListPropertyMeasurementRevisions,
  useUpdateAerialQuoteProperty,
  useGetProspect,
} from "@workspace/api-client-react";
import type { MeasurementEntry, Property } from "@workspace/api-client-react";
import { useBusiness } from "@/contexts/BusinessContext";
import { useUserPermissions } from "@/contexts/UserPermissions";
import { PropertyReferenceDocuments } from "@/components/PropertyReferenceDocuments";
import AerialQuoteMap from "./AerialQuoteMap";
import type { AerialMapResult, PropertyMeasurementEntry } from "./aerialQuoteMapUtils";
import { ArrowLeft, Building2, Clock3, FilePlus2, MapPin, Pencil, Ruler, Save, ScrollText, Trash2 } from "lucide-react";
import "./PropertyWorkspace.css";

function dateLabel(value?: string | null) {
  if (!value) return "Not measured";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not measured" : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
function fullAddress(property: Property) {
  return [property.street, property.city, property.state, property.zip].filter(Boolean).join(", ");
}
function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default function PropertyWorkspace() {
  const params = useParams<{ propertyId: string }>();
  const propertyId = Number(params.propertyId);
  const { activeBusiness } = useBusiness();
  const { isOwner, canView } = useUserPermissions();
  const businessId = activeBusiness?.id ?? 0;
  const canViewQuotes = isOwner || canView("estimates");
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [selectedRevisionId, setSelectedRevisionId] = useState<number | null>(null);
  const [editingMeasurements, setEditingMeasurements] = useState(false);
  const [draftEntries, setDraftEntries] = useState<PropertyMeasurementEntry[]>([]);
  const [editProperty, setEditProperty] = useState(false);
  const [propertyDraft, setPropertyDraft] = useState({ label: "", propertyType: "", street: "", city: "", state: "", zip: "", notes: "" });
  const [actionError, setActionError] = useState("");

  const propertiesQuery = useListAerialQuoteProperties({ businessId }, { query: { enabled: businessId > 0, queryKey: getListAerialQuotePropertiesQueryKey({ businessId }) } });
  const property = (propertiesQuery.data ?? []).find(item => item.id === propertyId);
  const revisionsQuery = useListPropertyMeasurementRevisions(propertyId, { businessId }, {
    query: { enabled: businessId > 0 && propertyId > 0, queryKey: getListPropertyMeasurementRevisionsQueryKey(propertyId, { businessId }) },
  });
  const estimatesQuery = useListEstimates({ businessId }, {
    query: { enabled: businessId > 0 && canViewQuotes, queryKey: getListEstimatesQueryKey({ businessId }) },
  });
  const quoteCenterQuery = useGetEstimateQuoteCenter({ businessId }, {
    query: { enabled: businessId > 0 && canViewQuotes, queryKey: getGetEstimateQuoteCenterQueryKey({ businessId }) },
  });
  const clientQuery = useGetClient(property?.clientId ?? 0, {
    query: { enabled: Boolean(property?.clientId), queryKey: getGetClientQueryKey(property?.clientId ?? 0) },
  });
  const prospectQuery = useGetProspect(property?.prospectId ?? null);
  const saveRevision = useCreatePropertyMeasurementRevision();
  const updateProperty = useUpdateAerialQuoteProperty();
  const revisions = revisionsQuery.data ?? [];
  const selectedRevision = revisions.find(revision => revision.id === selectedRevisionId) ?? revisions[0];
  const latestRevision = revisions.reduce<(typeof revisions)[number] | undefined>(
    (latest, revision) => !latest || revision.revision > latest.revision ? revision : latest,
    undefined,
  );
  const entries = (editingMeasurements ? draftEntries : selectedRevision?.entries ?? []) as PropertyMeasurementEntry[];
  const canWriteProperty = isOwner;
  const propertyEstimates = canViewQuotes ? (estimatesQuery.data ?? []).filter(estimate =>
    estimate.propertyId === propertyId && estimate.template !== "Aerial Quote Work in Progress",
  ) : [];
  const quoteItemsById = new Map((quoteCenterQuery.data?.items ?? []).map(item => [item.estimateId, item]));
  const lastMeasured = latestRevision?.createdAt;
  const customerName = clientQuery.data?.name
    ?? prospectQuery.data?.contactName
    ?? prospectQuery.data?.companyName
    ?? (property?.clientId ? `Client #${property.clientId}` : property?.prospectId ? `Prospect #${property.prospectId}` : "Unlinked property");
  const associationType = property?.clientId ? "Client" : property?.prospectId ? "Prospect" : "Property record";
  const permission = property?.accessPermission ?? (isOwner ? "manage" : "view");
  const mayMeasure = canWriteProperty && (permission === "measure" || permission === "manage");
  const mayManage = canWriteProperty && permission === "manage";
  const mayEstimate = canViewQuotes && isOwner && (permission === "estimate" || permission === "manage");
  const totalMeasurements = (selectedRevision?.entries ?? []).filter(entry => entry.role !== "property_boundary").length;
  const address = property ? { street: property.street, city: property.city, state: property.state, zip: property.zip } : {};
  const hasMeasurementChanges = editingMeasurements
    && JSON.stringify(draftEntries) !== JSON.stringify(selectedRevision?.entries ?? []);
  const hasPropertyChanges = Boolean(property && editProperty && (
    propertyDraft.label !== property.label
    || propertyDraft.propertyType !== (property.propertyType ?? "")
    || propertyDraft.street !== (property.street ?? "")
    || propertyDraft.city !== (property.city ?? "")
    || propertyDraft.state !== (property.state ?? "")
    || propertyDraft.zip !== (property.zip ?? "")
    || propertyDraft.notes !== (property.notes ?? "")
  ));
  const hasUnsavedChanges = hasMeasurementChanges || hasPropertyChanges;
  const saveableEntries = useMemo(() => entries.filter(entry =>
    entry.label.trim() && entry.category.trim() && Number.isFinite(Number(entry.quantity)) && Number(entry.quantity) >= 0,
  ), [entries]);

  function confirmLeavingWithUnsavedChanges() {
    return !hasUnsavedChanges || window.confirm("You have unsaved changes to this property. Leave without saving them?");
  }
  function navigateSafely(path: string) {
    if (confirmLeavingWithUnsavedChanges()) setLocation(path);
  }
  function closePropertyEditor() {
    if (!hasPropertyChanges || window.confirm("Discard the unsaved property details?")) setEditProperty(false);
  }
  function cancelMeasurementEdits() {
    if (!hasMeasurementChanges || window.confirm("Discard these unsaved measurement changes?")) {
      setEditingMeasurements(false);
      setActionError("");
    }
  }
  function changeRevision(revisionId: number) {
    if (!confirmLeavingWithUnsavedChanges()) return;
    setSelectedRevisionId(revisionId);
    setEditingMeasurements(false);
    setEditProperty(false);
    setActionError("");
  }

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const warnOnUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const guardInternalLinks = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!target || target.getAttribute("target") === "_blank" || target.hasAttribute("download")) return;
      if (window.confirm("You have unsaved changes to this property. Leave without saving them?")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("beforeunload", warnOnUnload);
    document.addEventListener("click", guardInternalLinks, true);
    return () => {
      window.removeEventListener("beforeunload", warnOnUnload);
      document.removeEventListener("click", guardInternalLinks, true);
    };
  }, [hasUnsavedChanges]);

  function startMeasurements() {
    setDraftEntries((selectedRevision?.entries ?? []).map(entry => ({ ...entry })));
    setEditingMeasurements(true);
    setActionError("");
    document.getElementById("pw-measurements")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function setEntry(index: number, patch: Partial<PropertyMeasurementEntry>) {
    setDraftEntries(current => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, ...patch } : entry));
  }
  function addManualEntry() {
    setDraftEntries(current => [...current, {
      id: globalThis.crypto.randomUUID(), label: "", category: "custom", kind: "area", quantity: 0, unit: "sq_ft", measurementMethod: "manual", geometryMethod: "manual",
    }]);
  }
  function removeManualEntry(index: number) {
    setDraftEntries(current => current.filter((_, entryIndex) => entryIndex !== index));
  }
  function applyMap(result: AerialMapResult) {
    setDraftEntries(current => [
      ...current.filter(entry => !entry.geometry && !entry.notes?.startsWith("aerial-map-geometry:")),
      ...result,
    ]);
  }
  async function persistRevision() {
    if (!property || !mayMeasure || !saveableEntries.length || saveableEntries.length !== entries.length) {
      setActionError("Each measurement needs a name, category, and valid non-negative quantity.");
      return;
    }
    setActionError("");
    try {
      const saved = await saveRevision.mutateAsync({
        propertyId,
        data: { businessId, source: "manual", entries: entries as unknown as MeasurementEntry[] },
      });
      await queryClient.invalidateQueries({ queryKey: getListPropertyMeasurementRevisionsQueryKey(propertyId, { businessId }) });
      setSelectedRevisionId(saved.id);
      setDraftEntries(saved.entries as PropertyMeasurementEntry[]);
      setEditingMeasurements(false);
    } catch (error) {
      setActionError(errorMessage(error, "The new measurement revision could not be saved."));
    }
  }
  function openPropertyEditor() {
    if (!property) return;
    setPropertyDraft({ label: property.label, propertyType: property.propertyType ?? "", street: property.street ?? "", city: property.city ?? "", state: property.state ?? "", zip: property.zip ?? "", notes: property.notes ?? "" });
    setEditProperty(true);
  }
  async function savePropertyDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!property) return;
    try {
      const updated = await updateProperty.mutateAsync({
        propertyId,
        data: { ...propertyDraft, businessId, clientId: property.clientId ?? null, prospectId: property.prospectId ?? null, propertyType: propertyDraft.propertyType || null },
      });
      queryClient.setQueryData(propertiesQuery.queryKey, (old: Property[] | undefined) => old?.map(item => item.id === updated.id ? updated : item));
      setEditProperty(false);
    } catch (error) {
      setActionError(errorMessage(error, "Property details could not be saved."));
    }
  }
  function jumpToHistory() {
    document.getElementById("pw-quote-history")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (!Number.isSafeInteger(propertyId) || propertyId <= 0) return <div className="pw-shell"><div className="pw-error">This property address is not valid.</div></div>;
  if (propertiesQuery.isLoading) return <main className="property-workspace"><div className="pw-shell"><div className="pw-skeleton" aria-label="Loading property workspace" /></div></main>;
  if (propertiesQuery.isError) return <main className="property-workspace"><div className="pw-shell"><div role="alert" className="pw-error">{errorMessage(propertiesQuery.error, "Property records could not be loaded.")}<button className="pw-button" onClick={() => void propertiesQuery.refetch()}>Try again</button></div></div></main>;
  if (!property) return <main className="property-workspace"><div className="pw-shell"><div className="pw-error">This property is unavailable in the active business. Choose its owning business and try again.</div></div></main>;

  return (
    <main className="property-workspace">
      <div className="pw-shell">
        <div className="pw-topline">
          <button type="button" className="pw-crumb" data-testid="link-back-profile" onClick={() => navigateSafely(property.clientId ? `/people?tab=clients&clientId=${property.clientId}` : property.prospectId ? `/people?tab=prospects&openProspect=${property.prospectId}` : "/people?tab=prospects")}>
            <ArrowLeft size={13} /> Back to {associationType.toLowerCase()}
          </button>
          <div className="pw-brand"><span className="pw-brand-mark">B</span> BuildPro <span className="pw-muted">/ Property workspace</span></div>
        </div>
        <header className="pw-card pw-identity" data-testid="property-header">
          <div className="pw-record">
            <div className="pw-property-mark"><Building2 size={23} /></div>
            <div className="min-w-0">
              <p className="pw-eyebrow">Property record · {associationType}</p>
              <h1 className="pw-title" data-testid="property-name">{property.label}</h1>
              <p className="pw-address" data-testid="property-address">{fullAddress(property) || "No address saved"}</p>
            </div>
          </div>
          <div className="pw-identity-meta">
            <div className="pw-stat"><strong data-testid="measurement-count">{totalMeasurements}</strong><span>Saved measurements</span></div>
            <div className="pw-stat"><strong data-testid="quote-count">{propertyEstimates.length}</strong><span>Quotes</span></div>
            <div className="pw-stat"><strong data-testid="last-measured">{dateLabel(lastMeasured)}</strong><span>Last measured</span></div>
            {mayManage && <button className="pw-button" data-testid="button-edit-property" onClick={openPropertyEditor}><Pencil size={14} /> Edit property</button>}
          </div>
        </header>
        <nav className="pw-actions" aria-label="Property actions">
          <button className="pw-card pw-action" data-testid="button-measure-property" disabled={!mayMeasure} onClick={startMeasurements}>
            <span className="pw-action-icon"><MapPin size={16} /></span><span><strong>Measure property</strong><small>Update saved areas and dimensions</small></span>
          </button>
          <button className="pw-card pw-action" data-testid="button-build-quote" disabled={!mayEstimate} onClick={() => navigateSafely(`/aerial-quote?propertyId=${property.id}&start=quote`)}>
            <span className="pw-action-icon"><FilePlus2 size={16} /></span><span><strong>Build quote</strong><small>Start a quote from saved measurements</small></span>
          </button>
          <button className="pw-card pw-action" data-testid="button-quote-history" onClick={jumpToHistory}>
            <span className="pw-action-icon"><Clock3 size={16} /></span><span><strong>Quote history</strong><small>Review every outcome over time</small></span>
          </button>
        </nav>

        <div className="pw-layout">
          <div className="pw-main">
            <section className="pw-card" aria-label="Property map and measurements">
              <div className="pw-map-head">
                <div><p className="pw-eyebrow">Field record / revision {selectedRevision?.revision ?? "—"}</p><h2>Measure property</h2><p>Saved dimensions stay with this address. Quotes can reuse them whenever you return.</p></div>
                <label className="pw-revision-picker">Revision
                  <select data-testid="select-measurement-revision" value={selectedRevision?.id ?? ""} onChange={event => changeRevision(Number(event.target.value))}>
                    {!revisions.length && <option value="">No saved revisions</option>}
                    {revisions.map(revision => <option key={revision.id} value={revision.id}>v{revision.revision} · {dateLabel(revision.createdAt)}</option>)}
                  </select>
                </label>
              </div>
              <div className="pw-map-wrap">
                {revisionsQuery.isLoading ? <div className="pw-skeleton" aria-label="Loading measurement revisions" /> : revisionsQuery.isError ? (
                  <div role="alert" className="pw-error">{errorMessage(revisionsQuery.error, "Measurement revisions could not be loaded.")}<button className="pw-button" onClick={() => void revisionsQuery.refetch()}>Retry</button></div>
                ) : (
                  <AerialQuoteMap
                    address={address}
                    propertyLabel={property.label}
                    autoLocateKey={`property-workspace-${property.id}`}
                    propertyId={property.id}
                    businessId={businessId}
                    entries={entries}
                    readOnly={!editingMeasurements || !mayMeasure}
                    onApply={applyMap}
                    className="property-workspace-map"
                  />
                )}
              </div>
              <p className="pw-footnote">Map outlines are saved only after the exact eligible imagery layer and geometry are verified by the server. Manual measurements remain available on any property.</p>
            </section>

            <section className="pw-card pw-inventory" id="pw-measurements" aria-label="Saved measurement inventory">
              <div className="pw-section-head">
                <div><p className="pw-eyebrow">Saved measurements</p><h2>Areas on this property <span className="pw-muted">· {totalMeasurements}</span></h2></div>
                {editingMeasurements && mayMeasure && <button className="pw-button pw-button-quiet" data-testid="button-add-measurement" onClick={addManualEntry}><Ruler size={14} /> Add measurement</button>}
              </div>
              {entries.length ? <>
                <div className="pw-table-head"><span>Feature</span><span>Category</span><span>Quantity</span><span>Unit</span></div>
                {entries.map((entry, index) => (
                  <div className="pw-measure-row" key={entry.id ?? `${entry.label}-${index}`} data-testid={`measurement-row-${index}`}>
                    <strong><span className="pw-measure-color" style={{ background: entry.color ?? "#719774" }} />{editingMeasurements ? <input aria-label={`Measurement name ${index + 1}`} data-testid={`input-measurement-name-${index}`} value={entry.label} onChange={event => setEntry(index, { label: event.target.value })} /> : entry.label}</strong>
                    {editingMeasurements ? <input aria-label={`Measurement category ${index + 1}`} data-testid={`input-measurement-category-${index}`} value={entry.category} disabled={entry.role === "property_boundary"} onChange={event => setEntry(index, { category: event.target.value })} /> : <span className="pw-muted">{entry.category.replaceAll("_", " ")}</span>}
                    {editingMeasurements ? <input aria-label={`Measurement quantity ${index + 1}`} data-testid={`input-measurement-quantity-${index}`} type="number" min="0" step="any" value={entry.quantity} onChange={event => setEntry(index, { quantity: Number(event.target.value) })} /> : <strong>{Number(entry.quantity).toLocaleString()} {entry.unit.replaceAll("_", " ")}</strong>}
                    {editingMeasurements ? <select aria-label={`Measurement unit ${index + 1}`} value={entry.unit} onChange={event => setEntry(index, { unit: event.target.value as PropertyMeasurementEntry["unit"] })}><option value="sq_ft">sq ft</option><option value="acre">acre</option><option value="sq_yd">sq yd</option><option value="ft">ft</option><option value="yd">yd</option><option value="mile">mile</option><option value="item">item</option><option value="hour">hour</option></select> : <span className="pw-muted">{entry.role === "property_boundary" ? "Non-billable boundary" : entry.kind}</span>}
                    {editingMeasurements && entry.role !== "property_boundary" && <button type="button" className="pw-button pw-button-quiet pw-remove-measurement" data-testid={`button-remove-measurement-${index}`} aria-label={`Remove ${entry.label || `measurement ${index + 1}`}`} onClick={() => removeManualEntry(index)}><Trash2 size={14} /></button>}
                  </div>
                ))}
              </> : <div className="pw-empty"><Ruler size={18} style={{ margin: "0 auto 7px" }} />No saved measurements yet. Start a field record by measuring manually or using a verified imagery layer.</div>}
              <div className="pw-revision-footer">
                <span data-testid="revision-summary">{selectedRevision ? `All measurements saved in revision v${selectedRevision.revision} · ${dateLabel(selectedRevision.createdAt)}` : "No measurement revisions saved yet"}</span>
                {editingMeasurements ? <span className="flex gap-2"><button className="pw-button" data-testid="button-cancel-revision" onClick={cancelMeasurementEdits}>Cancel</button><button className="pw-button pw-button-primary" data-testid="button-save-revision" disabled={saveRevision.isPending} onClick={() => void persistRevision()}><Save size={14} />{saveRevision.isPending ? "Saving…" : "Save new revision"}</button></span> : <button className="pw-button pw-button-quiet" data-testid="button-new-revision" disabled={!mayMeasure} onClick={startMeasurements}>Save new revision <span aria-hidden="true">→</span></button>}
              </div>
              {actionError && <p role="alert" className="pw-error" style={{ marginTop: 10 }}>{actionError}</p>}
            </section>
            <PropertyReferenceDocuments propertyId={property.id} businessId={businessId} canManage={mayManage} />
          </div>

          <aside className="pw-aside">
            <section className="pw-card pw-side-card" aria-label="Property and customer details">
              <div className="pw-side-heading"><h3>Property / customer</h3>{mayManage && <button type="button" className="pw-button pw-button-quiet" aria-label="Edit property details" onClick={openPropertyEditor}><Pencil size={13} /></button>}</div>
              <div className="pw-customer-name"><span className="pw-initials">{customerName.split(/\s+/).map(part => part[0]).join("").slice(0,2).toUpperCase()}</span><span data-testid="customer-name">{customerName}</span></div>
              <div className="pw-detail-line"><MapPin size={13} style={{ display: "inline", marginRight: 5 }} />{fullAddress(property) || "Address not recorded"}</div>
              <div className="pw-detail-split"><span>Property type<br /><strong data-testid="property-type">{property.propertyType || "Not set"}</strong></span><span>Saved since<br /><strong>{dateLabel(property.createdAt)}</strong></span></div>
            </section>

            <section className="pw-card pw-side-card" id="pw-quote-history" aria-label="Property quote history">
              <div className="pw-side-heading"><div><p className="pw-eyebrow">Recent activity</p><h3>Quote history</h3></div><button className="pw-button pw-button-quiet" data-testid="link-all-quotes" onClick={() => navigateSafely("/estimates")}>Open Quote Center →</button></div>
              {!canViewQuotes ? <div className="pw-empty">Quote history is available to team members with Estimates access.</div> : estimatesQuery.isLoading || quoteCenterQuery.isLoading ? <div className="pw-skeleton" style={{ minHeight: 72 }} aria-label="Loading quote history" /> : estimatesQuery.isError || quoteCenterQuery.isError ? <div role="alert" className="pw-error">{errorMessage(estimatesQuery.error ?? quoteCenterQuery.error, "Quote history could not be loaded.")}<button className="pw-button" data-testid="button-retry-quotes" onClick={() => { void estimatesQuery.refetch(); void quoteCenterQuery.refetch(); }}>Retry</button></div> : propertyEstimates.length ? propertyEstimates.map(estimate => {
                const quoteState = quoteItemsById.get(estimate.id);
                const state = quoteState?.authorizationStatus === "authorized" ? "authorized"
                  : quoteState?.decision === "approved" ? "accepted"
                    : quoteState?.decision === "declined" ? "declined"
                      : quoteState?.decision === "changes_requested" ? "changes requested"
                        : quoteState?.documentStatus === "expired" ? "expired"
                          : quoteState?.documentStatus ?? (estimate.status === "won" ? "accepted" : estimate.status === "lost" ? "declined" : estimate.status);
                return (
                <div className="pw-quote" key={estimate.id} data-testid={`quote-row-${estimate.id}`}>
                  <div><div className="pw-quote-title">{estimate.title}</div><div className="pw-quote-meta">Q-{estimate.id} · {dateLabel(estimate.createdAt)}</div><span className={`pw-status ${state === "draft" ? "pw-status-draft" : ""}`} data-testid={`quote-status-${estimate.id}`}>{String(state).replaceAll("_", " ")}</span></div>
                  <div><div className="pw-quote-total">${Number(estimate.total).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div><button className="pw-button pw-button-quiet" data-testid={`button-open-quote-${estimate.id}`} onClick={() => navigateSafely(`/estimates?open=${estimate.id}`)}>Open in Quote Center</button></div>
                </div>
              );}) : <div className="pw-empty">No quotes are linked to this property yet. Build a quote from a saved measurement when you are ready.</div>}
              <button className="pw-button pw-button-quiet" data-testid="button-see-property-quotes" onClick={() => navigateSafely("/estimates")}>Open Quote Center <span aria-hidden="true">→</span></button>
            </section>

            <div className="pw-card pw-side-card" style={{ background: "#e8eee7" }}>
              <div className="pw-customer-name"><span className="pw-initials"><ScrollText size={14} /></span><span>One property. Every visit.</span></div>
              <p className="pw-detail-line">Measurements, reference documents and quote outcomes stay together in this record.</p>
            </div>
          </aside>
        </div>
      </div>

      {editProperty && mayManage && <div role="presentation" className="fixed inset-0 z-[2000] grid place-items-center bg-black/35 p-4" onMouseDown={event => { if (event.target === event.currentTarget) closePropertyEditor(); }}>
        <form className="w-full max-w-lg rounded-xl border bg-background p-5 shadow-xl" onSubmit={event => void savePropertyDetails(event)}>
          <div className="pw-side-heading"><h3>Edit property</h3><button type="button" className="pw-button" data-testid="button-close-property-editor" onClick={closePropertyEditor}>Close</button></div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["label","propertyType","street","city","state","zip"] as const).map(field => <label key={field} className="text-xs font-semibold capitalize">{field === "label" ? "Property name" : field === "propertyType" ? "Property type" : field}<input data-testid={`input-property-${field}`} required={field === "label"} value={propertyDraft[field]} onChange={event => setPropertyDraft(current => ({ ...current, [field]: event.target.value }))} className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm" /></label>)}
          </div>
          <label className="mt-3 block text-xs font-semibold">Notes<textarea data-testid="input-property-notes" value={propertyDraft.notes} onChange={event => setPropertyDraft(current => ({ ...current, notes: event.target.value }))} rows={3} className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm" /></label>
          {actionError && <p role="alert" className="pw-error mt-3">{actionError}</p>}
          <div className="mt-4 flex justify-end gap-2"><button type="button" className="pw-button" onClick={closePropertyEditor}>Cancel</button><button type="submit" className="pw-button pw-button-primary" data-testid="button-save-property" disabled={updateProperty.isPending}>{updateProperty.isPending ? "Saving…" : "Save changes"}</button></div>
        </form>
      </div>}
    </main>
  );
}
