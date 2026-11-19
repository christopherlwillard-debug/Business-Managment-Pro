type MeasurementEntry = {
  id?: string;
  label: string;
  category: string;
  kind: "area" | "length" | "count";
  quantity: number;
  unit: "sq_ft" | "acre" | "sq_yd" | "ft" | "yd" | "mile" | "item" | "hour";
  notes?: string | null;
  geometry?: unknown;
  role?: "property_boundary" | "service_region";
  measurementMethod?: "manual" | "on_site" | "map_trace";
  geometryMethod?: "map_drawn" | "manual" | "uploaded_reference";
  referenceDocumentId?: string;
  sourceEligibility?: "verified_for_geometry" | "reference_only";
  sourceResolution?: string;
  imageryCaptureDates?: string[];
  imageryCaptureDateStatus?: "known" | "unknown";
  measuredAt?: string;
};
type MeasurementReferenceDocument = { id: string; displayName: string; status: string };

type PricingComponent = {
  label: string;
  category: string;
  basis: "customer_rate" | "direct_cost";
  chargeType: "per_unit" | "fixed";
  amount: number;
  measurementCategory?: string;
  kind?: MeasurementEntry["kind"];
  unit?: MeasurementEntry["unit"];
};

type PricingProfile = {
  id: number;
  serviceKey: string;
  version: number;
  displayName: string;
  rules?: { components?: PricingComponent[] } | null;
};

type ServiceSelection = { serviceKey: ServiceKey; profileVersion: number };
type CalculationLine = {
  category?: string;
  description: string;
  quantity: number;
  unit: string;
  unitCost: number;
  total: number;
};
type Calculation = { lineItems: CalculationLine[]; subtotal: number; total: number } | null;
type ServiceKey = "lawn_mowing" | "landscaping" | "parking_lot_cleaning" | "snow_removal" | "asphalt_sealing" | "property_maintenance";
type Unit = MeasurementEntry["unit"];
type ServiceName = readonly [ServiceKey, string];

const units: readonly Unit[] = ["sq_ft", "acre", "sq_yd", "ft", "yd", "mile", "item", "hour"];

export function AerialQuoteMeasurementEditor(props: {
  entries: MeasurementEntry[];
  measurementDirty: boolean;
  measurementSource: "manual" | "on_site";
  revisionId: number | null;
  revisions: any[];
  selectedRevision: any;
  revisionsForPropertyId: number | null;
  propertyId: number | null;
  referenceDocuments: MeasurementReferenceDocument[];
  referenceDocumentsError: string;
  groupedQuantities: Record<string, number>;
  measurementNotes: string;
  busy: boolean;
  onSourceChange: (source: "manual" | "on_site") => void;
  onRevisionChange: (id: number | null) => void;
  onEntryChange: (index: number, patch: Partial<MeasurementEntry>) => void;
  onRemoveEntry: (index: number) => void;
  onAddEntry: () => void;
  onNotesChange: (notes: string) => void;
  onSaveRevision: () => void;
}) {
  const { entries, measurementDirty, measurementSource, revisionId, revisions, selectedRevision, revisionsForPropertyId, propertyId, referenceDocuments, referenceDocumentsError, groupedQuantities, measurementNotes, busy } = props;
  const hasMissingReference = entries.some(entry => entry.geometryMethod === "uploaded_reference"
    && !referenceDocuments.some(document => document.id === entry.referenceDocumentId && document.status === "available"));
  return (
    <section className="aq-panel min-w-0 p-3 sm:p-4" aria-labelledby="aq-measurements-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="aq-kicker mb-1">Field record</p><h2 id="aq-measurements-heading" className="mb-1">Measurements</h2><p className="mb-0 text-xs">Edits require a new immutable revision before estimate preparation.</p></div>
        <span className={`rounded-md px-2.5 py-1.5 text-xs font-bold ${measurementDirty ? "bg-amber-950 text-amber-200" : "bg-emerald-950 text-emerald-200"}`}>{measurementDirty ? "Unsaved changes" : selectedRevision ? `Saved · v${selectedRevision.revision}` : "Not saved"}</span>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(150px,.7fr)_minmax(180px,1fr)]">
        <label>Measurement source<select value={measurementSource} onChange={e => props.onSourceChange(e.target.value as typeof measurementSource)}><option value="manual">Manual entry</option><option value="on_site">On site</option></select></label>
        <label>Saved revision<select value={revisionId ?? ""} onChange={e => props.onRevisionChange(e.target.value ? Number(e.target.value) : null)}><option value="">Choose a revision</option>{revisions.map(revision => <option key={revision.id} value={revision.id}>Revision {revision.revision} · {revision.source} · {new Date(revision.createdAt).toLocaleDateString()}</option>)}</select></label>
      </div>
      <div className="mt-4 aq-scroll-table">
        <div className="aq-table-head"><span>Name</span><span>Category</span><span>Quantity</span><span>Type</span><span>Action</span></div>
        <div className="space-y-2">
          {entries.map((entry, index) => <div className="aq-measure-row" key={`${index}-${entry.label}`}>
            <div className="aq-row">
              <label>Measurement name<input aria-label={`Measurement ${index + 1} name`} value={entry.label} onChange={e => props.onEntryChange(index, { label: e.target.value })} placeholder="Name" /></label>
              <label>Category<input aria-label={`Measurement ${index + 1} category`} value={entry.category} onChange={e => props.onEntryChange(index, { category: e.target.value })} placeholder="Category" /></label>
              <label>
                Quantity
                <input
                  aria-label={`Measurement ${index + 1} quantity`}
                  type="number"
                  min="0"
                  step="any"
                  value={entry.quantity}
                  disabled={Boolean(entry.geometry)}
                  onChange={e => props.onEntryChange(index, { quantity: Number(e.target.value) })}
                />
                {entry.geometry
                  ? <span className="mt-1 block text-[11px] text-cyan-200">
                    {entry.geometryMethod === "map_drawn" || entry.measurementMethod === "map_trace" ? "Map-drawn" : "Manual geometry"}
                    {entry.sourceResolution ? ` · ${entry.sourceResolution}` : ""}
                    {entry.imageryCaptureDateStatus === "unknown" ? " · imagery date unknown" : ""}
                    {entry.measuredAt ? ` · measured ${new Date(entry.measuredAt).toLocaleDateString()}` : ""}
                    {" · server recalculates when saved"}
                  </span>
                  : null}
                {!entry.geometry && <div className="mt-2 grid gap-2">
                  <label>Measurement method
                    <select
                      aria-label={`Measurement ${index + 1} method`}
                      value={entry.geometryMethod === "uploaded_reference" ? "uploaded_reference" : "manual"}
                      onChange={event => {
                        const geometryMethod = event.target.value as "manual" | "uploaded_reference";
                        props.onEntryChange(index, {
                          geometryMethod,
                          measurementMethod: "manual",
                          referenceDocumentId: geometryMethod === "uploaded_reference" ? entry.referenceDocumentId : undefined,
                          sourceEligibility: geometryMethod === "uploaded_reference" ? "reference_only" : undefined,
                        });
                      }}
                    >
                      <option value="manual">Manual / on-site</option>
                      <option value="uploaded_reference">From uploaded reference</option>
                    </select>
                  </label>
                  {entry.geometryMethod === "uploaded_reference" && <label>Reference document
                    <select
                      aria-label={`Measurement ${index + 1} reference document`}
                      value={entry.referenceDocumentId ?? ""}
                      onChange={event => props.onEntryChange(index, { referenceDocumentId: event.target.value || undefined })}
                    >
                      <option value="">Choose an available property document</option>
                      {referenceDocuments.map(document => <option key={document.id} value={document.id} disabled={document.status !== "available"}>{document.displayName}{document.status !== "available" ? ` · ${document.status}` : ""}</option>)}
                    </select>
                    {referenceDocumentsError
                      ? <span role="status" className="mt-1 block text-[11px] text-amber-200">{referenceDocumentsError}</span>
                      : referenceDocuments.length === 0 && <span className="mt-1 block text-[11px] text-amber-200">Upload a property reference document before using this method.</span>}
                    <span className="mt-1 block text-[11px] text-amber-200">Quantities stay user-entered and require review; the document is not converted into map geometry.</span>
                  </label>}
                </div>}
                {entry.role === "property_boundary" && <span className="mt-1 block text-[11px] text-amber-200">Whole-property boundary · not billable</span>}
                {entry.sourceEligibility === "reference_only" && <span className="mt-1 block text-[11px] text-amber-200">Reference only · not treated as verified geographic geometry</span>}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label>Type<select aria-label={`Measurement ${index + 1} type`} value={entry.kind} disabled={Boolean(entry.geometry)} onChange={e => props.onEntryChange(index, { kind: e.target.value as MeasurementEntry["kind"], unit: e.target.value === "area" ? "sq_ft" : e.target.value === "length" ? "ft" : "item" })}><option value="area">Area</option><option value="length">Length</option><option value="count">Count / time</option></select></label>
                <label>Unit<select aria-label={`Measurement ${index + 1} unit`} value={entry.unit} onChange={e => props.onEntryChange(index, { unit: e.target.value as Unit })}>{units.map(value => <option key={value}>{value}</option>)}</select></label>
              </div>
              <button type="button" className="aq-danger" aria-label={`Remove ${entry.label || `measurement ${index + 1}`}`} onClick={() => props.onRemoveEntry(index)}>Remove</button>
            </div>
          </div>)}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={props.onAddEntry}>Add measurement</button>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">{Object.entries(groupedQuantities).map(([unitName, quantity]) => <span key={unitName}><span className="text-slate-400">Total {unitName.replaceAll("_", " ")}:</span> <strong className="text-cyan-200">{quantity.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></span>)}</div>
      </div>
      <label className="mt-3">Measurement notes<textarea value={measurementNotes} onChange={e => props.onNotesChange(e.target.value)} /></label>
      {measurementDirty && <p role="status" className="mb-0 mt-3 rounded-md border border-amber-500/30 bg-amber-950/45 px-3 py-2 text-xs text-amber-100">Save a new revision to use these edits in a calculation. Previous revisions remain unchanged.</p>}
      {hasMissingReference && <p role="status" className="mb-0 mt-3 text-xs text-amber-200">Choose an available property document for each uploaded-reference measurement before saving.</p>}
      <button type="button" className="aq-primary mt-3 w-full sm:w-auto" disabled={busy || !propertyId || revisionsForPropertyId !== propertyId || !measurementDirty || hasMissingReference} onClick={props.onSaveRevision}>Save new measurement revision</button>
    </section>
  );
}

export function AerialQuoteServicesPanel(props: {
  services: readonly ServiceName[];
  serviceKey: ServiceKey;
  profileId: number | null;
  serviceSelections: ServiceSelection[];
  profiles: PricingProfile[];
  activeServiceProfiles: PricingProfile[];
  selectedProfile: PricingProfile | undefined;
  profileName: string;
  componentLabel: string;
  componentCategory: string;
  componentBasis: "customer_rate" | "direct_cost";
  chargeType: "per_unit" | "fixed";
  measurementKind: MeasurementEntry["kind"];
  measurementCategory: string;
  unit: Unit;
  rate: string;
  minimumCharge: string;
  marginMode: "none" | "markup" | "target_margin";
  marginPercent: string;
  quantityRounding: "none" | "up" | "nearest" | "down";
  roundingIncrement: string;
  profileComponents: PricingComponent[];
  calculation: Calculation;
  measurementDirty: boolean;
  busy: boolean;
  businessId?: number;
  money: (value: number) => string;
  onServiceChange: (key: ServiceKey) => void;
  onProfileChange: (id: number | null) => void;
  onAddService: () => void;
  onRemoveService: (key: ServiceKey) => void;
  onVersionChange: (key: string, version: number) => void;
  onBuilderChange: (field: string, value: string) => void;
  onRemoveComponent: (index: number) => void;
  onAddComponent: () => void;
  onSaveProfile: () => void;
}) {
  const { services, serviceKey, profileId, serviceSelections, profiles, activeServiceProfiles, selectedProfile, profileName, componentLabel, componentCategory, componentBasis, chargeType, measurementKind, measurementCategory, unit, rate, minimumCharge, marginMode, marginPercent, quantityRounding, roundingIncrement, profileComponents, calculation, measurementDirty, busy, businessId, money } = props;
  return (
    <section className="aq-panel min-w-0 p-3 sm:p-4" aria-labelledby="aq-services-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="aq-kicker mb-1">Rate book</p><h2 id="aq-services-heading" className="mb-1">Services &amp; pricing</h2><p className="mb-0 text-xs">Profile versions are saved to each selected service.</p></div>
        <span className="aq-service-chip px-2 py-1 text-xs">{serviceSelections.length} selected</span>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label>Service<select value={serviceKey} onChange={e => props.onServiceChange(e.target.value as ServiceKey)}>{services.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        <label>Saved pricing profile<select value={profileId ?? ""} onChange={e => props.onProfileChange(e.target.value ? Number(e.target.value) : null)}><option value="">Choose profile version</option>{activeServiceProfiles.map(profile => <option key={profile.id} value={profile.id}>{profile.displayName} · v{profile.version}</option>)}</select></label>
      </div>
      {!selectedProfile && <p role="status" className="mb-0 mt-3 rounded-md border border-cyan-400/25 bg-cyan-400/5 p-3 text-xs text-cyan-50">
        {activeServiceProfiles.length > 0
          ? "Choose a saved pricing profile version for this service to add it to the quote."
          : "No saved profile version is available for this service. Open Manage pricing profiles and save a version first."}
      </p>}
      <button type="button" className="aq-primary mt-3" disabled={!selectedProfile || serviceSelections.some(item => item.serviceKey === selectedProfile?.serviceKey)} onClick={props.onAddService}>Add service to quote</button>
      <div className="mt-3 space-y-2" aria-label="Selected services">
        {serviceSelections.length === 0 && <p className="rounded-md border border-dashed border-[#36576b] p-3 text-sm">Choose a saved profile version, then add the service to this quote.</p>}
        {serviceSelections.map(selection => {
          const profile = profiles.find(item => item.serviceKey === selection.serviceKey && item.version === selection.profileVersion);
          const savedComponents = profile?.rules?.components ?? [];
          return <div key={selection.serviceKey} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#29495d] bg-[#0b1d2b] p-3 text-sm">
            <div className="min-w-0 flex-1"><strong className="text-slate-100">{profile?.displayName ?? selection.serviceKey.replaceAll("_", " ")}</strong><p className="mb-0 mt-1 text-xs">Profile v{selection.profileVersion} · {profile?.serviceKey?.replaceAll("_", " ") ?? selection.serviceKey}</p>
              <label className="mt-2">Pricing profile version<select aria-label={`${profile?.displayName ?? selection.serviceKey} pricing profile version`} value={selection.profileVersion} onChange={e => props.onVersionChange(selection.serviceKey, Number(e.target.value))}>{profiles.filter(item => item.serviceKey === selection.serviceKey).map(item => <option key={item.id} value={item.version}>{item.displayName} · v{item.version}</option>)}</select></label>
              {savedComponents.map((component, index) => <p key={`${component.label}-${index}`} className="mb-0 mt-1 text-xs text-slate-300">{component.label} · {component.chargeType === "fixed" ? "Fixed" : `${money(component.amount)} / ${component.unit ?? "unit"}`} · {component.basis.replaceAll("_", " ")}</p>)}
              {!measurementDirty && calculation?.lineItems?.filter(line => line.category === selection.serviceKey).map((line, index) => <div key={`${selection.serviceKey}-${line.description}-${index}`} className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2 border-t border-[#29495d] pt-2 text-xs"><span className="min-w-0 truncate">{line.description} · {line.quantity} {line.unit}</span><span>{money(line.unitCost)} / unit</span><strong>{money(line.total)}</strong></div>)}
            </div>
            <button type="button" className="aq-danger" onClick={() => props.onRemoveService(selection.serviceKey)}>Remove</button>
          </div>;
        })}
      </div>
      <details className="mt-4 border-t border-[#29495d] pt-3">
        <summary className="rounded-md py-2 text-sm font-semibold text-cyan-200">Manage pricing profiles and versions</summary>
        <div className="mt-3">
          <p className="aq-kicker mb-1">Profile version builder</p><p className="mb-3 text-xs">Set approved rates and save as a new version. Existing versions stay available.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label>Profile name<input value={profileName} onChange={e => props.onBuilderChange("profileName", e.target.value)} /></label>
            <label>Component name<input value={componentLabel} onChange={e => props.onBuilderChange("componentLabel", e.target.value)} /></label>
            <label>Component category<input value={componentCategory} onChange={e => props.onBuilderChange("componentCategory", e.target.value)} /></label>
            <label>Rate basis<select value={componentBasis} onChange={e => props.onBuilderChange("componentBasis", e.target.value)}><option value="customer_rate">Customer rate</option><option value="direct_cost">Direct cost</option></select></label>
            <label>Charge type<select value={chargeType} onChange={e => props.onBuilderChange("chargeType", e.target.value)}><option value="per_unit">Per unit</option><option value="fixed">Fixed</option></select></label>
            <label>Rate<input type="number" min="0" step="0.01" value={rate} onChange={e => props.onBuilderChange("rate", e.target.value)} /></label>
            {chargeType === "per_unit" && <>
              <label>Measurement category<input value={measurementCategory} onChange={e => props.onBuilderChange("measurementCategory", e.target.value)} /></label>
              <label>Measurement type<select value={measurementKind} onChange={e => props.onBuilderChange("measurementKind", e.target.value)}><option value="area">Area</option><option value="length">Length</option><option value="count">Count / time</option></select></label>
              <label>Unit<select value={unit} onChange={e => props.onBuilderChange("unit", e.target.value)}>{units.map(value => <option key={value}>{value}</option>)}</select></label>
            </>}
            <label>Profit mode<select value={marginMode} onChange={e => props.onBuilderChange("marginMode", e.target.value)}><option value="none">None</option><option value="markup">Markup</option><option value="target_margin">Target margin</option></select></label>
            <label>Profit rate (%)<input type="number" min="0" max="99.99" step="0.01" value={marginPercent} onChange={e => props.onBuilderChange("marginPercent", e.target.value)} /></label>
            <label>Minimum service charge<input type="number" min="0" step="0.01" value={minimumCharge} onChange={e => props.onBuilderChange("minimumCharge", e.target.value)} /></label>
            <label>Quantity rounding<select value={quantityRounding} onChange={e => props.onBuilderChange("quantityRounding", e.target.value)}><option value="none">None</option><option value="up">Up</option><option value="nearest">Nearest</option><option value="down">Down</option></select></label>
            <label>Rounding increment<input type="number" min="0.000001" step="any" value={roundingIncrement} onChange={e => props.onBuilderChange("roundingIncrement", e.target.value)} /></label>
          </div>
          {profileComponents.length > 0 && <ul className="mt-3 space-y-2 rounded-lg border border-[#29495d] p-3 text-sm">{profileComponents.map((component, index) => <li key={`${component.label}-${index}`} className="flex flex-wrap items-center justify-between gap-2"><span>{component.label} · {component.basis} · {component.chargeType}</span><span>{component.amount} {component.unit ?? "fixed"} <button type="button" className="aq-danger ml-2" onClick={() => props.onRemoveComponent(index)}>Remove</button></span></li>)}</ul>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={!componentLabel.trim() || !componentCategory.trim() || !rate} onClick={props.onAddComponent}>Add component</button>
            <button type="button" className="aq-gold" disabled={busy || !businessId || (!profileComponents.length && (!componentLabel.trim() || !componentCategory.trim() || !rate))} onClick={props.onSaveProfile}>Save new profile version</button>
          </div>
        </div>
      </details>
    </section>
  );
}

export function AerialQuoteSummary(props: {
  mapPropertyLabel: string;
  customerName: string | undefined;
  serviceCount: number;
  selectedRevision: any;
  measurementDirty: boolean;
  calculation: Calculation;
  workDraftId: number | null;
  quoteEstimateId: number | null;
  busy: boolean;
  workSaveStatus: "saved" | "saving" | "error";
  selectedProperty: any;
  revisionId: number | null;
  hasServices: boolean;
  isEditingProperty: boolean;
  propertyEstimates: any[];
  money: (value: number) => string;
  onSaveDraft: () => void;
  onRefreshCalculation: () => void;
  onCreateEstimate: () => void;
  onUpdateDraft: () => void;
}) {
  const { mapPropertyLabel, customerName, serviceCount, selectedRevision, measurementDirty, calculation, workDraftId, quoteEstimateId, busy, workSaveStatus, selectedProperty, revisionId, hasServices, isEditingProperty, propertyEstimates, money } = props;
  const readinessIssues = [
    !selectedProperty && "Choose or add a property.",
    selectedProperty && !revisionId && "Save or select a measurement revision.",
    !hasServices && "Add at least one service with a saved pricing version.",
    measurementDirty && "Save the changed measurements as a new revision.",
    (workDraftId != null && workSaveStatus !== "saved") && "Wait for Work in Progress to finish saving.",
    isEditingProperty && "Save or cancel the property edit.",
  ].filter((issue): issue is string => Boolean(issue));
  return (
    <aside className="aq-summary-sticky aq-panel p-3 sm:p-4" aria-label="Quote summary">
      <p className="aq-kicker mb-1">Estimate desk</p><h2 className="mb-3">Quote summary</h2>
      <dl className="space-y-3 text-sm">
        <div className="border-b border-[#29495d] pb-2"><dt className="text-xs text-slate-400">Property</dt><dd className="mb-0 mt-1 font-semibold">{mapPropertyLabel}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-slate-400">Customer</dt><dd className="mb-0 text-right">{customerName || "Not linked"}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-slate-400">Services</dt><dd className="mb-0 font-semibold">{serviceCount}</dd></div>
        <div className="flex justify-between gap-2"><dt className="text-slate-400">Measurement revision</dt><dd className="mb-0 text-right">{selectedRevision ? `v${selectedRevision.revision}` : "Not saved"}</dd></div>
      </dl>
      <div className="my-4 border-t border-[#29495d] pt-3">
        <div className="mb-2 flex items-center justify-between gap-2 text-sm"><span className="text-slate-400">Server-calculated subtotal</span><strong>{!measurementDirty && calculation?.subtotal != null ? money(calculation.subtotal) : "—"}</strong></div>
        <p className="mb-1 text-xs uppercase tracking-[.12em] text-slate-400">Estimated total</p>
        <p className={`aq-summary-total mb-0 text-3xl ${measurementDirty || !calculation ? "text-slate-500" : ""}`}>{!measurementDirty && calculation?.total != null ? money(calculation.total) : "—"}</p>
        {(measurementDirty || !calculation) && <p className="mb-0 mt-1 text-xs">Save measurements and refresh the server calculation to show current pricing.</p>}
      </div>
      {readinessIssues.length > 0 && <div role="status" className="mb-3 rounded-md border border-amber-400/25 bg-amber-950/25 p-3 text-xs text-amber-100">
        <strong className="mb-1 block">Before you create the estimate</strong>
        <ul className="mb-0 list-disc space-y-1 pl-4">{readinessIssues.map(issue => <li key={issue}>{issue}</li>)}</ul>
      </div>}
      {workDraftId != null && <>
        <button type="button" className="w-full" disabled={busy || workSaveStatus !== "saved"} onClick={props.onSaveDraft}>Save Draft</button>
        <button type="button" className="mt-2 w-full" disabled={busy || workSaveStatus !== "saved" || !workDraftId} onClick={props.onRefreshCalculation}>Refresh server calculation</button>
        <button type="button" className="aq-gold mt-2 w-full" disabled={busy || workSaveStatus !== "saved" || !workDraftId || !selectedProperty || !revisionId || !hasServices || measurementDirty || isEditingProperty} onClick={props.onCreateEstimate}>{busy ? "Working…" : "Create Estimate"}</button>
      </>}
      {quoteEstimateId != null && <button type="button" className="aq-gold w-full" disabled={busy || !selectedProperty || !revisionId || !hasServices || measurementDirty || isEditingProperty} onClick={props.onUpdateDraft}>{busy ? "Updating…" : "Update Draft"}</button>}
      <p className="mb-0 mt-2 text-center text-[11px]">Amounts reflect the latest saved server response only.</p>
      {calculation && !measurementDirty && <div className="mt-4 border-t border-[#29495d] pt-3">
        <h3 className="mb-2">Calculated line items</h3>
        <div className="space-y-2">{calculation.lineItems.map((line, index) => <div key={`${line.description}-${index}`} className="flex justify-between gap-3 text-xs"><span className="min-w-0">{line.description}<span className="block text-slate-400">{line.quantity} {line.unit}</span></span><strong className="shrink-0">{money(line.total)}</strong></div>)}</div>
      </div>}
      {propertyEstimates.length > 0 && <div className="mt-4 border-t border-[#29495d] pt-3">
        <h3 className="mb-2">Quote history <span className="font-normal text-slate-400">({propertyEstimates.length})</span></h3>
        <div className="max-h-56 space-y-2">{propertyEstimates.map(estimate => <article key={estimate.id} className="rounded-md border border-[#29495d] bg-[#0b1d2b] p-2 text-xs">
          <p className="mb-1 truncate font-semibold text-slate-100">{estimate.title}</p>
          <div className="flex items-center justify-between gap-2"><span>{estimate.status} · {money(estimate.total)}</span>{estimate.template === "Aerial Quote" && estimate.status === "draft" ? <a className="text-cyan-200 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300" href={`/aerial-quote?quoteEstimateId=${estimate.id}`}>Edit draft</a> : <a className="text-cyan-200 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300" href={`/estimates?open=${estimate.id}`}>Open</a>}</div>
        </article>)}</div>
      </div>}
    </aside>
  );
}
