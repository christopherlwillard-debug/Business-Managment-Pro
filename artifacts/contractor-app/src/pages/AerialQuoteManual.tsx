import { useEffect, useMemo, useRef, useState } from "react";
import "./aerial-quote.css";
import { useListProspects, useCreateProspect } from "@workspace/api-client-react";
import { useBusiness } from "@/contexts/BusinessContext";
import { useToast } from "@/hooks/use-toast";
import AerialQuoteMap from "./AerialQuoteMap";
import {
  AerialQuoteMeasurementEditor,
  AerialQuoteServicesPanel,
  AerialQuoteSummary,
} from "./AerialQuotePanels";
import type { AerialMapResult, PropertyMeasurementEntry } from "./aerialQuoteMapUtils";
import {
  latestMeasurementRevision,
  parseAerialQuoteLaunch,
  shouldShowNewPropertyForm,
} from "./aerialQuoteLaunchUtils";
import {
  type AerialQuoteWorkInProgressInput,
  saveAerialQuoteWorkInProgress,
  listAerialQuoteWorkInProgress,
  getAerialQuoteWorkInProgress,
  completeAerialQuoteWorkInProgress,
  createAerialQuotePricingProfileVersion,
  createAerialQuoteProperty,
  createPropertyMeasurementRevision,
  listAerialQuotePricingProfiles,
  listAerialQuoteProperties,
  listEstimates,
  listClients,
  listPropertyBusinessAccess,
  grantPropertyBusinessAccess,
  revokePropertyBusinessAccess,
  listPropertyMeasurementRevisions,
  listPropertyReferenceDocuments,
  updateAerialQuoteProperty,
  getAerialQuoteEstimateForEdit,
  updateAerialQuoteEstimate,
} from "@workspace/api-client-react";

const services = [
  ["lawn_mowing", "Lawn Mowing"],
  ["landscaping", "Landscaping"],
  ["parking_lot_cleaning", "Parking Lot Cleaning"],
  ["snow_removal", "Snow Removal"],
  ["asphalt_sealing", "Asphalt Sealing"],
  ["property_maintenance", "Property Maintenance"],
] as const;
type ServiceKey = (typeof services)[number][0];

type Entry = PropertyMeasurementEntry;
type DraftComponent = {
  label: string;
  category: string;
  basis: "customer_rate" | "direct_cost";
  chargeType: "per_unit" | "fixed";
  amount: number;
  measurementCategory?: string;
  kind?: Entry["kind"];
  unit?: Entry["unit"];
};

const emptyEntry = (): Entry => ({
  id: globalThis.crypto.randomUUID(),
  label: "",
  category: "",
  kind: "area",
  quantity: 0,
  unit: "sq_ft",
  measurementMethod: "manual",
});

export default function AerialQuoteManual() {
  const [launchParams] = useState(() => parseAerialQuoteLaunch(window.location.search));
  const [startAtQuote] = useState(() => new URLSearchParams(window.location.search).get("start") === "quote");
  const [quoteEstimateId] = useState(() => {
    const id = Number(new URLSearchParams(window.location.search).get("quoteEstimateId"));
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  });
  const { activeBusiness, businesses } = useBusiness();
  const prospectsQuery = useListProspects();
  const createProspectMutation = useCreateProspect();
  const business = activeBusiness ?? businesses.find(item => item.slug === "general_contracting") ?? null;
  const businessId = business?.id;
  const { toast } = useToast();
  const [properties, setProperties] = useState<any[]>([]);
  const revisionsRequestId = useRef(0);
  const [estimates, setEstimates] = useState<any[]>([]);
  const [workInProgress, setWorkInProgress] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [revisions, setRevisions] = useState<any[]>([]);
  const [referenceDocuments, setReferenceDocuments] = useState<any[]>([]);
  const [referenceDocumentsError, setReferenceDocumentsError] = useState("");
  const [revisionsForPropertyId, setRevisionsForPropertyId] = useState<number | null>(null);
  const [revisionSelectionInitializedFor, setRevisionSelectionInitializedFor] = useState<number | null>(null);
  const [accessGrants, setAccessGrants] = useState<any[]>([]);
  const [baseLoading, setBaseLoading] = useState(true);
  const [shareBusinessId, setShareBusinessId] = useState("");
  const [sharePermission, setSharePermission] = useState<"view" | "measure" | "estimate" | "manage">("estimate");
  const propertySelectRef = useRef<HTMLSelectElement>(null);
  const [propertyId, setPropertyId] = useState<number | null>(launchParams.propertyId);
  const [prospectId, setProspectId] = useState<number | null>(launchParams.prospectId);
  const [newProspect, setNewProspect] = useState(false);
  const [prospectContact, setProspectContact] = useState(() => ({
    name: launchParams.name,
    phone: "",
    email: "",
  }));
  const [revisionId, setRevisionId] = useState<number | null>(null);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [profileComponents, setProfileComponents] = useState<DraftComponent[]>([]);
  const [calculation, setCalculation] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [propertyForm, setPropertyForm] = useState(() => {
    return {
      label: launchParams.address,
      street: launchParams.address,
      city: launchParams.city,
      state: launchParams.state,
      zip: launchParams.zip,
      clientId: "",
      notes: "",
    };
  });
  const [isEditingProperty, setIsEditingProperty] = useState(false);
  const [showPropertyForm, setShowPropertyForm] = useState(() => shouldShowNewPropertyForm(launchParams));
  const [propertyDetailsOpen, setPropertyDetailsOpen] = useState(false);
  const [propertyPickerOpen, setPropertyPickerOpen] = useState(false);
  const [measurementSource, setMeasurementSource] = useState<"manual" | "on_site">("manual");
  const [entries, setEntries] = useState<Entry[]>([emptyEntry()]);
  const [measurementNotes, setMeasurementNotes] = useState("");
  const [measurementDirty, setMeasurementDirty] = useState(true);

  const [serviceKey, setServiceKey] = useState<(typeof services)[number][0]>("lawn_mowing");
  const [profileName, setProfileName] = useState("Lawn Mowing");
  const [componentLabel, setComponentLabel] = useState("");
  const [componentCategory, setComponentCategory] = useState("");
  const [componentBasis, setComponentBasis] = useState<"customer_rate" | "direct_cost">("customer_rate");
  const [chargeType, setChargeType] = useState<"per_unit" | "fixed">("per_unit");
  const [measurementKind, setMeasurementKind] = useState<"area" | "length" | "count">("area");
  const [measurementCategory, setMeasurementCategory] = useState("");
  const [unit, setUnit] = useState<Entry["unit"]>("sq_ft");
  const [rate, setRate] = useState("");
  const [minimumCharge, setMinimumCharge] = useState("");
  const [marginMode, setMarginMode] = useState<"none" | "markup" | "target_margin">("none");
  const [marginPercent, setMarginPercent] = useState("");
  const [quantityRounding, setQuantityRounding] = useState<"none" | "up" | "nearest" | "down">("none");
  const [roundingIncrement, setRoundingIncrement] = useState("1");
  const [estimateTitle, setEstimateTitle] = useState("");
  const [serviceSelections, setServiceSelections] = useState<Array<{ serviceKey: ServiceKey; profileVersion: number }>>([]);
  const [workDraftId, setWorkDraftId] = useState<number | null>(() => {
    const id = Number(new URLSearchParams(window.location.search).get("estimateId"));
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  });
  const [draftHydrated, setDraftHydrated] = useState(() =>
    !Number(new URLSearchParams(window.location.search).get("estimateId")) && !quoteEstimateId,
  );
  const [editEstimateData, setEditEstimateData] = useState<any>(null);
  const hydratedEditEstimate = useRef<number | null>(null);
  const [propertySearch, setPropertySearch] = useState("");
  const [customerFilterId, setCustomerFilterId] = useState("");
  const [workSaveStatus, setWorkSaveStatus] = useState<"saved" | "saving" | "error">("saved");
  const [autosaveRetry, setAutosaveRetry] = useState(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const workDraftIdRef = useRef<number | null>(workDraftId);
  const latestDraftPayload = useRef<AerialQuoteWorkInProgressInput | null>(null);
  const savedEditFingerprint = useRef<string | null>(null);

  useEffect(() => {
    if (!startAtQuote) return;
    const timer = window.setTimeout(() => {
      document.getElementById("aq-step-measurements")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [startAtQuote, propertyId, draftHydrated]);

  const selectedProperty = properties.find(item => item.id === propertyId);
  useEffect(() => {
    let active = true;
    if (!propertyId || !businessId) {
      setReferenceDocuments([]);
      setReferenceDocumentsError("");
      return () => { active = false; };
    }
    listPropertyReferenceDocuments(propertyId, { businessId })
      .then(documents => {
        if (!active) return;
        setReferenceDocuments(documents);
        setReferenceDocumentsError("");
      })
      .catch(error => {
        if (!active) return;
        setReferenceDocuments([]);
        setReferenceDocumentsError(error instanceof Error ? error.message : "Could not load property reference documents.");
      });
    return () => { active = false; };
  }, [businessId, propertyId]);
  const existingEstimateFingerprint = JSON.stringify({
    title: estimateTitle,
    propertyId,
    prospectId,
    revisionId,
    measurementSource,
    entries,
    measurementNotes,
    services: serviceSelections,
  });
  const prospectRows = prospectsQuery.data ?? [];
  const propertyEstimates = estimates.filter(estimate =>
    (propertyId != null && estimate.propertyId === propertyId)
    || (prospectId != null && estimate.prospectId === prospectId),
  ).filter(estimate => estimate.template !== "Aerial Quote Work in Progress");
  const selectedProfile = profiles.find(item => item.id === profileId);
  const mapAddress = showPropertyForm ? propertyForm : selectedProperty ?? {};
  const mapPropertyLabel = showPropertyForm
    ? propertyForm.label.trim() || propertyForm.street.trim() || "New property"
    : selectedProperty?.label ?? selectedProperty?.street ?? "Select a property";
  const mapClientId = showPropertyForm && propertyForm.clientId
    ? Number(propertyForm.clientId)
    : selectedProperty?.clientId;
  const mapProspect = prospectRows.find(item => item.id === (selectedProperty?.prospectId ?? prospectId));
  const mapClient = clients.find(item => item.id === mapClientId);
  const mapAssociationLabel = newProspect
    ? `Prospect: ${prospectContact.name.trim() || "New prospect"}`
    : mapClient
      ? `Client: ${mapClient.name}`
      : mapProspect
        ? `Prospect: ${mapProspect.contactName || mapProspect.companyName || "Linked prospect"}`
        : undefined;
  const activeServiceProfiles = useMemo(
    () => profiles.filter(item => item.serviceKey === serviceKey),
    [profiles, serviceKey],
  );
  function updateEntry(index: number, patch: Partial<Entry>) {
    setEntries(current => current.map((row, i) => i === index ? {
      ...row,
      ...patch,
      id: row.id ?? globalThis.crypto.randomUUID(),
      measurementMethod: row.measurementMethod ?? measurementSource,
      measuredAt: row.measuredAt ?? new Date().toISOString(),
    } : row));
    setMeasurementDirty(true);
    setCalculation(null);
  }

  function applyMapMeasurements(result: AerialMapResult) {
    setEntries(current => [
      ...current.filter(entry => !entry.geometry && !entry.notes?.startsWith("aerial-map-geometry:")),
      ...result,
    ]);
    setMeasurementSource("manual");
    setMeasurementDirty(true);
    setCalculation(null);
  }

  async function refreshBase() {
    if (!businessId) return;
    const [propertyRows, profileRows, clientRows, estimateRows, draftRows] = await Promise.all([
      listAerialQuoteProperties({ businessId, ...(prospectId ? { prospectId } : {}) }),
      listAerialQuotePricingProfiles({ businessId }),
      listClients({ businessId }),
      listEstimates({ businessId }),
      listAerialQuoteWorkInProgress({ businessId }),
    ]);
    setProperties(propertyRows);
    setProfiles(profileRows);
    setClients(clientRows);
    setEstimates(estimateRows);
    setWorkInProgress(draftRows);
    if (!quoteEstimateId && !workDraftIdRef.current && propertyId != null) {
      const resumable = draftRows.find(item => item.propertyId === propertyId);
      if (resumable) {
        workDraftIdRef.current = resumable.id;
        setDraftHydrated(false);
        setWorkDraftId(resumable.id);
      }
    }
    if (propertyId != null) {
      const requestedProperty = propertyRows.find(item => item.id === propertyId);
      if (requestedProperty) {
        setShowPropertyForm(false);
        setPropertyDetailsOpen(true);
        if (requestedProperty.prospectId !== prospectId) {
          setProspectId(requestedProperty.prospectId ?? null);
        }
      } else {
        setPropertyId(null);
        setShowPropertyForm(true);
        setError("That saved property is unavailable in the selected business. Choose another property or add one.");
      }
    }
  }

  async function refreshRevisions(id: number) {
    const requestId = ++revisionsRequestId.current;
    const rows = await listPropertyMeasurementRevisions(id, { businessId: businessId! });
    if (requestId !== revisionsRequestId.current) return;
    setRevisions(rows);
    setRevisionsForPropertyId(id);
  }

  async function refreshAccess(id: number) {
    if (!businessId) return;
    setAccessGrants(await listPropertyBusinessAccess(id, { businessId }));
  }

  useEffect(() => {
    void refreshBase()
      .catch(err => setError(err instanceof Error ? err.message : "Could not load aerial quote data."))
      .finally(() => setBaseLoading(false));
  }, [businessId, prospectId, quoteEstimateId]);

  useEffect(() => {
    if (!propertyId) {
      revisionsRequestId.current += 1;
      setRevisions([]);
      setRevisionsForPropertyId(null);
      setRevisionSelectionInitializedFor(null);
      setAccessGrants([]);
      setRevisionId(null);
      return;
    }
    setRevisions([]);
    setRevisionsForPropertyId(null);
    setRevisionSelectionInitializedFor(null);
    setRevisionId(null);
    setEntries([emptyEntry()]);
    setMeasurementNotes("");
    setMeasurementDirty(true);
    setCalculation(null);
    void refreshRevisions(propertyId).catch(err => setError(err instanceof Error ? err.message : "Could not load measurements."));
    void refreshAccess(propertyId).catch(() => setAccessGrants([]));
  }, [propertyId]);

  useEffect(() => {
    if (!propertyId || revisionsForPropertyId !== propertyId || revisionSelectionInitializedFor === propertyId) return;
    const latest = latestMeasurementRevision(revisions);
    if (latest) {
      setRevisionId(latest.id);
      setEntries(latest.entries);
      setMeasurementSource(latest.source);
      setMeasurementNotes(latest.notes ?? "");
      setMeasurementDirty(false);
    }
    setRevisionSelectionInitializedFor(propertyId);
  }, [propertyId, revisions, revisionsForPropertyId, revisionSelectionInitializedFor]);
  useEffect(() => {
    setProfileId(null);
    setProfileComponents([]);
    setCalculation(null);
  }, [serviceKey]);

  useEffect(() => {
    if (!businessId || !workDraftId || quoteEstimateId) return;
    let cancelled = false;
    void getAerialQuoteWorkInProgress(workDraftId, { businessId }).then(saved => {
      if (cancelled) return;
      const draft = saved.draftState as any;
      workDraftIdRef.current = saved.id;
      setWorkDraftId(saved.id);
      setEstimateTitle(saved.title);
      setPropertyId(draft.propertyId ?? null);
      setProspectId(draft.prospectId ?? null);
      setRevisionId(draft.measurementRevisionId ?? null);
      setMeasurementSource(draft.measurementSource ?? "manual");
      setEntries(draft.measurementEntries?.length ? draft.measurementEntries : [emptyEntry()]);
      setMeasurementNotes(draft.measurementNotes ?? "");
      setMeasurementDirty(Boolean(draft.measurementDirty));
      setServiceSelections(draft.services ?? []);
      const state = draft.draftState ?? {};
      if (state.propertyForm) setPropertyForm(state.propertyForm);
       if (state.showPropertyForm != null) setShowPropertyForm(state.showPropertyForm);
       setPropertyDetailsOpen(false);
      if (state.isEditingProperty != null) setIsEditingProperty(state.isEditingProperty);
      if (state.prospectContact) setProspectContact(state.prospectContact);
      if (state.newProspect != null) setNewProspect(state.newProspect);
      if (state.profileComponents) setProfileComponents(state.profileComponents);
      if (state.pricingBuilder) {
        const builder = state.pricingBuilder;
        setServiceKey(builder.serviceKey ?? "lawn_mowing");
        setProfileId(builder.profileId ?? null);
        setProfileName(builder.profileName ?? "Lawn Mowing");
        setComponentLabel(builder.componentLabel ?? "");
        setComponentCategory(builder.componentCategory ?? "");
        setRate(builder.rate ?? "");
        setMinimumCharge(builder.minimumCharge ?? "");
        setMarginMode(builder.marginMode ?? "none");
        setMarginPercent(builder.marginPercent ?? "");
        setQuantityRounding(builder.quantityRounding ?? "none");
        setRoundingIncrement(builder.roundingIncrement ?? "1");
        setComponentBasis(builder.componentBasis ?? "customer_rate");
        setChargeType(builder.chargeType ?? "per_unit");
        setMeasurementKind(builder.measurementKind ?? "area");
        setMeasurementCategory(builder.measurementCategory ?? "");
        setUnit(builder.unit ?? "sq_ft");
      }
      setCalculation({ lineItems: saved.lineItems, subtotal: saved.subtotal, total: saved.total });
      setWorkSaveStatus("saved");
      setDraftHydrated(true);
    }).catch(err => {
      if (!cancelled) {
        notifyError(err);
        setDraftHydrated(true);
      }
    });
    return () => { cancelled = true; };
  }, [businessId, workDraftId, quoteEstimateId]);

  useEffect(() => {
    if (!businessId || !quoteEstimateId) return;
    let cancelled = false;
    setBaseLoading(true);
    getAerialQuoteEstimateForEdit(quoteEstimateId, { businessId }).then(estimate => {
      if (cancelled) return;
      setEditEstimateData(estimate);
      setEstimateTitle(estimate.title);
      setPropertyId(estimate.propertyId ?? null);
      setProspectId(estimate.prospectId ?? null);
      setRevisionId(estimate.measurementRevisionId ?? null);
      setServiceSelections(estimate.services ?? []);
      setWorkSaveStatus("saved");
      setDraftHydrated(true);
      setBaseLoading(false);
    }).catch(err => {
      if (!cancelled) {
        notifyError(err);
        setDraftHydrated(true);
        setBaseLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [businessId, quoteEstimateId]);

  useEffect(() => {
    if (!quoteEstimateId || !editEstimateData || !propertyId
      || editEstimateData.propertyId !== propertyId
      || revisionsForPropertyId !== propertyId
      || hydratedEditEstimate.current === quoteEstimateId) return;
    const revision = revisions.find(item => item.id === editEstimateData.measurementRevisionId);
    if (!revision) {
      setError("The measurement revision used by this draft is unavailable. Choose and save a new revision before updating.");
      hydratedEditEstimate.current = quoteEstimateId;
      return;
    }
    setRevisionId(revision.id);
    setEntries(revision.entries);
    setMeasurementSource(revision.source);
    setMeasurementNotes(revision.notes ?? "");
    setMeasurementDirty(false);
    setCalculation({
      lineItems: editEstimateData.lineItems ?? [],
      subtotal: Number(editEstimateData.subtotal ?? 0),
      total: Number(editEstimateData.total ?? 0),
    });
    hydratedEditEstimate.current = quoteEstimateId;
  }, [quoteEstimateId, editEstimateData, propertyId, revisionsForPropertyId, revisions]);

  useEffect(() => {
    if (quoteEstimateId && editEstimateData && !measurementDirty && revisionId
      && hydratedEditEstimate.current === quoteEstimateId
      && savedEditFingerprint.current === null) {
      savedEditFingerprint.current = existingEstimateFingerprint;
    }
  }, [quoteEstimateId, editEstimateData, measurementDirty, revisionId, existingEstimateFingerprint]);

  useEffect(() => {
    if (!businessId || !draftHydrated || quoteEstimateId) return;
    const started = propertyId != null || prospectId != null || newProspect
      || propertyForm.label.trim() !== "" || propertyForm.street.trim() !== ""
      || serviceSelections.length > 0 || componentLabel.trim() !== "" || componentCategory.trim() !== ""
      || rate !== "" || profileComponents.length > 0 || prospectContact.name.trim() !== ""
      || prospectContact.phone.trim() !== "" || prospectContact.email.trim() !== ""
      || marginMode !== "none" || marginPercent !== "" || minimumCharge !== "";
    if (!started) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setWorkSaveStatus("saving");
    const payload: AerialQuoteWorkInProgressInput = {
      businessId,
      estimateId: workDraftIdRef.current,
      propertyId,
      prospectId,
      clientId: selectedProperty?.clientId ?? null,
      title: estimateTitle.trim() || `${selectedProperty?.label ?? (propertyForm.label.trim() || "Aerial Quote")} — Work in Progress`,
      measurementRevisionId: revisionId,
      measurementSource,
      measurementEntries: entries,
      measurementNotes: measurementNotes || null,
      services: serviceSelections,
      draftState: {
        propertyForm,
        showPropertyForm,
        isEditingProperty,
        measurementDirty,
        prospectContact,
        newProspect,
        profileComponents,
        pricingBuilder: {
          serviceKey, profileId, profileName, componentLabel, componentCategory, rate,
          minimumCharge, marginMode, marginPercent, quantityRounding, roundingIncrement,
          componentBasis, chargeType, measurementKind, measurementCategory, unit,
        },
      },
    };
    latestDraftPayload.current = payload;
    saveTimer.current = setTimeout(() => {
      saveQueue.current = saveQueue.current.then(async () => {
        const response = await saveAerialQuoteWorkInProgress({
          ...payload,
          estimateId: workDraftIdRef.current,
        });
        workDraftIdRef.current = response.id;
        setWorkDraftId(response.id);
        setCalculation({ lineItems: response.lineItems, subtotal: response.subtotal, total: response.total });
        setWorkSaveStatus("saved");
        setWorkInProgress(current => [response, ...current.filter(item => item.id !== response.id)]);
      }).catch(err => {
        setWorkSaveStatus("error");
        setError(err instanceof Error ? err.message : "Autosave failed. Your changes are still on this page.");
      });
    }, 700);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [
    businessId, draftHydrated, quoteEstimateId, propertyId, prospectId, selectedProperty?.clientId, propertyForm, showPropertyForm, isEditingProperty,
    revisionId, measurementSource, entries, measurementNotes, measurementDirty, serviceSelections,
    estimateTitle, serviceKey, profileId, profileName, componentLabel, componentCategory, rate,
    minimumCharge, marginMode, marginPercent, quantityRounding, roundingIncrement, prospectContact,
    newProspect, profileComponents, componentBasis, chargeType, measurementKind, measurementCategory, unit, autosaveRetry,
  ]);

  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const payload = latestDraftPayload.current;
    if (!payload) return;
    void saveQueue.current.then(async () => {
      const response = await saveAerialQuoteWorkInProgress({
        ...payload,
        estimateId: workDraftIdRef.current,
      });
      workDraftIdRef.current = response.id;
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      const existingDraftHasUnsavedEdits = quoteEstimateId != null
        && savedEditFingerprint.current != null
        && savedEditFingerprint.current !== existingEstimateFingerprint;
      if (workSaveStatus === "saving" || workSaveStatus === "error" || existingDraftHasUnsavedEdits) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [workSaveStatus, quoteEstimateId, existingEstimateFingerprint]);

  function notifyError(err: unknown) {
    const message = err instanceof Error ? err.message : "Request failed.";
    setError(message);
    toast({ title: "Aerial Quote could not be saved", description: message, variant: "destructive" });
  }

  async function saveProperty() {
    if (!businessId || !propertyForm.label.trim()) return;
    if (newProspect && !prospectContact.name.trim() && !prospectContact.phone.trim() && !prospectContact.email.trim()) {
      setError("Add a prospect name, phone, or email before saving.");
      return;
    }
    setBusy(true); setError("");
    try {
      let linkedProspectId = prospectId;
      if (newProspect) {
        const createdProspect = await createProspectMutation.mutateAsync({
          address: [propertyForm.street, propertyForm.city, propertyForm.state, propertyForm.zip].filter(Boolean).join(", "),
          city: propertyForm.city || null,
          state: propertyForm.state || null,
          zip: propertyForm.zip || null,
          contactName: prospectContact.name.trim() || null,
          contactPhone: prospectContact.phone.trim() || null,
          contactEmail: prospectContact.email.trim() || null,
          status: "needs_measurements",
          businessLine: business?.slug ?? null,
        });
        linkedProspectId = createdProspect.id;
        setProspectId(createdProspect.id);
        setNewProspect(false);
      }
      const linkedProspect = prospectRows.find(item => item.id === linkedProspectId);
      const payload = {
        ...propertyForm,
        businessId,
        clientId: propertyForm.clientId ? Number(propertyForm.clientId) : linkedProspect?.clientId ?? null,
        prospectId: linkedProspectId,
      };
      if (isEditingProperty && propertyId) {
        await updateAerialQuoteProperty(propertyId, payload);
        await refreshBase();
        setIsEditingProperty(false);
        setShowPropertyForm(false);
        setPropertyDetailsOpen(false);
        setPropertyForm({ label: "", street: "", city: "", state: "", zip: "", clientId: "", notes: "" });
        toast({ title: "Property updated" });
      } else {
        const created = await createAerialQuoteProperty(payload);
        await refreshBase();
        setPropertyId(created.id);
        setShowPropertyForm(false);
        setPropertyDetailsOpen(false);
        setPropertyForm({ label: "", street: "", city: "", state: "", zip: "", clientId: "", notes: "" });
        toast({ title: "Property saved" });
      }
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  }

  function beginEditProperty() {
    if (!selectedProperty) return;
    setPropertyForm({
      label: selectedProperty.label ?? "",
      street: selectedProperty.street ?? "",
      city: selectedProperty.city ?? "",
      state: selectedProperty.state ?? "",
      zip: selectedProperty.zip ?? "",
      clientId: selectedProperty.clientId == null ? "" : String(selectedProperty.clientId),
      notes: selectedProperty.notes ?? "",
    });
    setIsEditingProperty(true);
    setShowPropertyForm(true);
    setPropertyDetailsOpen(true);
    setError("");
  }

  function cancelEditProperty() {
    setIsEditingProperty(false);
    setShowPropertyForm(false);
    setPropertyDetailsOpen(false);
    setPropertyForm({ label: "", street: "", city: "", state: "", zip: "", clientId: "", notes: "" });
  }

  async function saveMeasurements() {
    if (!propertyId || !entries.length) return;
    if (entries.some(entry => !entry.label.trim() || !entry.category.trim() || !Number.isFinite(entry.quantity) || entry.quantity < 0)) {
      setError("Give each measurement a name, category, and valid non-negative quantity.");
      return;
    }
    setBusy(true); setError("");
    try {
      const created = await createPropertyMeasurementRevision(propertyId, {
        businessId: businessId!,
        source: measurementSource,
        entries,
        notes: measurementNotes || null,
      });
      await refreshRevisions(propertyId);
      setEntries(created.entries);
      setRevisionId(created.id);
      setCalculation(null);
      setMeasurementDirty(false);
      toast({ title: `Measurement revision ${created.revision} saved` });
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  }

  async function shareProperty() {
    if (!propertyId || !businessId || !shareBusinessId) return;
    setBusy(true); setError("");
    try {
      await grantPropertyBusinessAccess(propertyId, {
        businessId,
        targetBusinessId: Number(shareBusinessId),
        permission: sharePermission,
      }, { businessId });
      await refreshAccess(propertyId);
      toast({ title: "Property access updated" });
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  }

  async function revokePropertyShare(targetBusinessId: number) {
    if (!propertyId || !businessId) return;
    setBusy(true); setError("");
    try {
      await revokePropertyBusinessAccess(propertyId, targetBusinessId, { businessId });
      await refreshAccess(propertyId);
      toast({ title: "Property access revoked" });
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  }

  async function saveProfile() {
    const hasCurrentComponent = Boolean(rate && componentLabel.trim() && componentCategory.trim());
    if (!businessId || (!hasCurrentComponent && profileComponents.length === 0)) {
      setError("Add at least one complete pricing component before saving the profile.");
      return;
    }
    const currentComponent: DraftComponent | null = hasCurrentComponent ? {
        label: componentLabel.trim(),
        category: componentCategory.trim(),
        basis: componentBasis,
        chargeType,
        amount: Number(rate),
        ...(chargeType === "per_unit" ? {
          measurementCategory: measurementCategory.trim(),
          kind: measurementKind,
          unit,
        } : {}),
      } : null;
    const components = [...profileComponents, ...(currentComponent ? [currentComponent] : [])];
    const rules = {
      components,
      marginMode,
      marginPercent: Number(marginPercent || 0),
      minimumCharge: Number(minimumCharge || 0),
      quantityRounding: { mode: quantityRounding, increment: Number(roundingIncrement || 1) },
    };
    setBusy(true); setError("");
    try {
      const created = await createAerialQuotePricingProfileVersion({
        businessId,
        serviceKey,
        displayName: profileName.trim(),
        rules,
      });
      await refreshBase();
      setProfileId(created.id);
      setRate("");
      setProfileComponents([]);
      setComponentLabel("");
      setComponentCategory("");
      setCalculation(null);
      toast({ title: `${created.displayName} profile v${created.version} saved` });
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  }

  async function calculate() {
    if (!businessId || !workDraftId) return;
    setBusy(true);
    try {
      await saveQueue.current;
      const result = await getAerialQuoteWorkInProgress(workDraftId, { businessId });
      setCalculation({ lineItems: result.lineItems, subtotal: result.subtotal, total: result.total });
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  }

  async function saveDraftNow() {
    if (quoteEstimateId) {
      await updateExistingEstimate();
      return;
    }
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const payload = latestDraftPayload.current;
    if (!payload && !workDraftIdRef.current) return;
    setBusy(true);
    setWorkSaveStatus("saving");
    const saveTask = saveQueue.current.then(async () => {
      if (!payload) return;
      const response = await saveAerialQuoteWorkInProgress({
        ...payload,
        estimateId: workDraftIdRef.current,
      });
      workDraftIdRef.current = response.id;
      setWorkDraftId(response.id);
      setCalculation({ lineItems: response.lineItems, subtotal: response.subtotal, total: response.total });
      setWorkSaveStatus("saved");
      setWorkInProgress(current => [response, ...current.filter(item => item.id !== response.id)]);
    });
    saveQueue.current = saveTask.then(() => undefined, () => undefined);
    try {
      await saveTask;
      setWorkSaveStatus("saved");
      toast({ title: "Work in Progress saved" });
    } catch (err) {
      setWorkSaveStatus("error");
      notifyError(err);
    } finally { setBusy(false); }
  }

  async function updateExistingEstimate() {
    if (!businessId || !quoteEstimateId || !propertyId || !revisionId || !serviceSelections.length
      || measurementDirty || isEditingProperty || !selectedProperty || busy) return;
    setBusy(true);
    setError("");
    try {
      const updated = await updateAerialQuoteEstimate(quoteEstimateId, {
        businessId,
        title: estimateTitle.trim() || "Aerial Quote",
        propertyId,
        prospectId,
        clientId: selectedProperty.clientId ?? null,
        measurementRevisionId: revisionId,
        measurementSource,
        measurementEntries: entries,
        measurementNotes: measurementNotes || null,
        services: serviceSelections,
        draftState: {},
      });
      const updatedCalculation = {
        lineItems: updated.lineItems ?? [],
        subtotal: Number(updated.subtotal ?? 0),
        total: Number(updated.total ?? 0),
      };
      setCalculation(updatedCalculation);
      setEditEstimateData((current: any) => ({ ...current, ...updated, measurementRevisionId: revisionId, services: serviceSelections }));
      savedEditFingerprint.current = existingEstimateFingerprint;
      await refreshBase();
      toast({ title: "Estimate draft updated", description: "The saved pricing profiles were recalculated on the server." });
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  }

  async function createEstimate() {
    if (!businessId || !workDraftId || !revisionId || !propertyId || !serviceSelections.length || measurementDirty || isEditingProperty || workSaveStatus !== "saved") return;
    setBusy(true); setError("");
    try {
      await saveQueue.current;
      if (workSaveStatus !== "saved") throw new Error("Wait for the latest changes to save before preparing the estimate.");
      const estimate = await completeAerialQuoteWorkInProgress(workDraftId, { businessId });
      toast({ title: "Estimate ready for review", description: `Estimate #${estimate.id} is now in Quote Center.` });
      setCalculation(null);
      setWorkDraftId(null);
      workDraftIdRef.current = null;
      latestDraftPayload.current = null;
      setPropertyId(null);
      setProspectId(null);
      setServiceSelections([]);
      setEntries([emptyEntry()]);
      setRevisionId(null);
      setEstimateTitle("");
      setShowPropertyForm(true);
      setPropertyForm({ label: "", street: "", city: "", state: "", zip: "", clientId: "", notes: "" });
      setPropertyDetailsOpen(false);
      setIsEditingProperty(false);
      setNewProspect(false);
      setProspectContact({ name: "", phone: "", email: "" });
      setProfileId(null);
      setProfileComponents([]);
      setComponentLabel("");
      setComponentCategory("");
      setRate("");
      setMinimumCharge("");
      setMarginMode("none");
      setMarginPercent("");
      window.history.replaceState({}, "", "/aerial-quote");
      await refreshBase();
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  }

  async function discardWorkInProgress(id: number) {
    if (!window.confirm("Discard this Work in Progress draft? This cannot be undone.")) return;
    try {
      const response = await fetch(`${import.meta.env.BASE_URL.replace(/\/$/, "")}/api/estimates/${id}?businessId=${businessId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error ?? "Could not discard this draft.");
      }
      if (id === workDraftIdRef.current) {
        workDraftIdRef.current = null;
        setWorkDraftId(null);
      }
      await refreshBase();
      toast({ title: "Work in Progress discarded" });
    } catch (err) { notifyError(err); }
  }

  function startSeparateWorkDraft() {
    if (workSaveStatus !== "saved") {
      setError("Wait for the current Work in Progress draft to finish saving before starting another quote.");
      return false;
    }
    if (!workDraftIdRef.current) return true;
    if (!window.confirm("Keep this Work in Progress draft and start a separate quote?")) return false;
    workDraftIdRef.current = null;
    setWorkDraftId(null);
    setEstimateTitle("");
    setServiceSelections([]);
    setCalculation(null);
    setRevisionId(null);
    setEntries([emptyEntry()]);
    setMeasurementNotes("");
    setMeasurementDirty(false);
    return true;
  }

  if (!businessId) return <div className="min-h-[100dvh] p-5 text-slate-100"><h1 className="text-2xl font-bold">Aerial Quote</h1><p>Choose a business to manage properties and service profiles.</p></div>;

  const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
  const customerName = selectedProperty?.clientId
    ? clients.find(client => client.id === selectedProperty.clientId)?.name
    : selectedProperty?.prospectId
      ? prospectRows.find(prospect => prospect.id === selectedProperty.prospectId)?.contactName
        || prospectRows.find(prospect => prospect.id === selectedProperty.prospectId)?.companyName
      : mapAssociationLabel?.replace(/^(Client|Prospect): /, "");
  const customerType = selectedProperty?.clientId || (showPropertyForm && propertyForm.clientId) ? "Client" : "Prospect";
  const groupedQuantities = entries.reduce<Record<string, number>>((totals, entry) => {
    totals[entry.unit] = (totals[entry.unit] ?? 0) + (Number.isFinite(entry.quantity) ? entry.quantity : 0);
    return totals;
  }, {});
  const selectedRevision = revisions.find(revision => revision.id === revisionId);
  const formattedAddress = selectedProperty
    ? [selectedProperty.street, selectedProperty.city, selectedProperty.state, selectedProperty.zip].filter(Boolean).join(", ")
    : [propertyForm.street, propertyForm.city, propertyForm.state, propertyForm.zip].filter(Boolean).join(", ");

  function selectMeasurementRevision(id: number | null) {
    setRevisionSelectionInitializedFor(propertyId);
    setRevisionId(id);
    const revision = revisions.find(item => item.id === id);
    if (revision) {
      setEntries(revision.entries);
      setMeasurementSource(revision.source);
      setMeasurementNotes(revision.notes ?? "");
      setMeasurementDirty(false);
    } else {
      setEntries([emptyEntry()]);
      setMeasurementNotes("");
      setMeasurementDirty(true);
    }
    setCalculation(null);
  }

  function changeMeasurementSource(source: "manual" | "on_site") {
    setMeasurementSource(source);
    setEntries(current => current.map(entry => entry.geometry || entry.measurementMethod === "map_trace"
      ? entry
      : { ...entry, measurementMethod: source, measuredAt: entry.measuredAt ?? new Date().toISOString() }));
    setMeasurementDirty(true);
    setCalculation(null);
  }

  function removeMeasurement(index: number) {
    setEntries(current => current.length > 1 ? current.filter((_, row) => row !== index) : [emptyEntry()]);
    setMeasurementDirty(true);
    setCalculation(null);
  }

  function addMeasurement() {
    setEntries(current => [...current, emptyEntry()]);
    setMeasurementDirty(true);
    setCalculation(null);
  }

  function changeMeasurementNotes(notes: string) {
    setMeasurementNotes(notes);
    setMeasurementDirty(true);
    setCalculation(null);
  }

  function changeBuilderField(field: string, value: string) {
    switch (field) {
      case "profileName": setProfileName(value); break;
      case "componentLabel": setComponentLabel(value); break;
      case "componentCategory": setComponentCategory(value); break;
      case "componentBasis": setComponentBasis(value as typeof componentBasis); break;
      case "chargeType": setChargeType(value as typeof chargeType); break;
      case "rate": setRate(value); break;
      case "measurementCategory": setMeasurementCategory(value); break;
      case "measurementKind": setMeasurementKind(value as typeof measurementKind); break;
      case "unit": setUnit(value as Entry["unit"]); break;
      case "marginMode": setMarginMode(value as typeof marginMode); break;
      case "marginPercent": setMarginPercent(value); break;
      case "minimumCharge": setMinimumCharge(value); break;
      case "quantityRounding": setQuantityRounding(value as typeof quantityRounding); break;
      case "roundingIncrement": setRoundingIncrement(value); break;
    }
  }

  function addPricingComponent() {
    setProfileComponents([...profileComponents, {
      label: componentLabel.trim(),
      category: componentCategory.trim(),
      basis: componentBasis,
      chargeType,
      amount: Number(rate),
      ...(chargeType === "per_unit" ? { measurementCategory: measurementCategory.trim(), kind: measurementKind, unit } : {}),
    }]);
    setComponentLabel("");
    setComponentCategory("");
    setRate("");
  }

  return (
    <main className="aq-workspace min-h-[100dvh] w-full flex-1 overflow-y-auto px-3 pb-28 pt-3 sm:px-5 sm:pt-5 lg:px-7">
      <div className="w-full space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#29495d] pb-3">
          <div className="flex min-w-0 items-center gap-3">
            <div aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-cyan-400/40 bg-cyan-400/10 text-lg font-black text-cyan-300">A</div>
            <div className="min-w-0">
              <p className="aq-kicker mb-1">Measure · price · quote</p>
              <h1 className="mb-0 truncate text-2xl font-bold sm:text-[1.75rem]">Aerial Quote</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden max-w-56 truncate rounded-md border border-[#29495d] bg-[#102536] px-3 py-2 text-xs text-slate-300 sm:inline-block">{business.name}</span>
            {workDraftId != null && <span role="status" className={`rounded-md px-2.5 py-2 text-xs font-semibold ${workSaveStatus === "error" ? "bg-rose-950 text-rose-200" : workSaveStatus === "saving" ? "bg-amber-950 text-amber-200" : "bg-emerald-950 text-emerald-200"}`}>
              {workSaveStatus === "saving" ? "Saving draft" : workSaveStatus === "error" ? "Autosave issue" : "Draft saved"}
            </span>}
            {workSaveStatus === "error" && <button type="button" aria-label="Retry saving draft" onClick={() => setAutosaveRetry(value => value + 1)}>Retry</button>}
          </div>
        </header>

        <nav className="aq-step-nav" aria-label="Aerial Quote steps">
          <a href="#aq-step-property"><span>1</span><strong>Property</strong></a>
          <a href="#aq-step-map"><span>2</span><strong>Map</strong></a>
          <a href="#aq-step-measurements"><span>3</span><strong>Measurements &amp; services</strong></a>
          <a href="#aq-step-review"><span>4</span><strong>Review &amp; save</strong></a>
        </nav>

        {baseLoading && <div aria-label="Loading quote workspace" className="aq-panel grid animate-pulse gap-3 p-4 sm:grid-cols-[1fr_auto]">
          <div><div className="mb-3 h-3 w-20 rounded bg-slate-700" /><div className="h-6 w-56 max-w-full rounded bg-slate-700" /><div className="mt-2 h-4 w-72 max-w-full rounded bg-slate-800" /></div>
          <div className="h-10 w-36 rounded bg-slate-700" />
        </div>}
        {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-400/40 bg-rose-950/60 p-3 text-sm text-rose-100"><span>{error}</span><button type="button" onClick={() => {
          setBaseLoading(true);
          void refreshBase().catch(err => setError(err instanceof Error ? err.message : "Could not load aerial quote data.")).finally(() => setBaseLoading(false));
        }}>Retry data load</button></div>}

        {workInProgress.length > 0 && <section className="aq-panel p-3 sm:p-4" aria-label="Work in Progress drafts">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className="aq-kicker mb-1">Saved work</p><h2 className="mb-0">Work in Progress</h2></div>
            <span className="text-xs text-slate-400">Private drafts save as you work.</span>
          </div>
          <div className="mt-3 grid gap-2 lg:grid-cols-2">
            {workInProgress.map(draft => <article key={draft.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#29495d] bg-[#0b1d2b] p-3">
              <div className="min-w-0"><p className="mb-1 truncate font-semibold text-slate-100">{draft.title}</p><p className="mb-0 text-xs">{draft.lineItems?.length ? `${draft.lineItems.length} line items · ${money(draft.total)}` : "Quote details saved"}</p></div>
              <div className="flex gap-2"><a className="inline-flex min-h-10 items-center rounded-md bg-cyan-800 px-3 text-sm font-semibold text-white hover:bg-cyan-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300" href={`/aerial-quote?estimateId=${draft.id}`}>Resume / rename</a><button type="button" className="aq-danger" onClick={() => void discardWorkInProgress(draft.id)}>Discard</button></div>
            </article>)}
          </div>
        </section>}

        {(workDraftId != null || quoteEstimateId != null) && <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(220px,.5fr)]">
          <p role="status" className="mb-0 self-center text-xs">{quoteEstimateId ? "Editing an existing unsent estimate. Changes stay here until you update the draft." : workSaveStatus === "saving" ? "Saving Work in Progress…" : workSaveStatus === "error" ? "Autosave failed. Keep this page open." : "Work in Progress · All changes saved"}</p>
          <label>{quoteEstimateId ? "Estimate draft name" : "Work in Progress name"}<input aria-label={quoteEstimateId ? "Estimate draft name" : "Work in Progress name"} value={estimateTitle} onChange={e => setEstimateTitle(e.target.value)} /></label>
        </div>}

        <section id="aq-step-property" className="aq-panel grid scroll-mt-4 gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-4" aria-label="Step 1: Customer and property">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="aq-kicker mb-0">Step 1 · Customer &amp; property</p>
              {customerName && <span className="rounded border border-cyan-400/30 bg-cyan-400/10 px-2 py-1 text-xs text-cyan-100">{customerType} · {customerName}</span>}
            </div>
            <h2 className="mb-1 mt-1 truncate text-xl">{mapPropertyLabel}</h2>
            <p className="mb-0 truncate text-sm">{formattedAddress || "Choose or add a property to begin."}</p>
            <p className="mb-0 mt-2 text-xs">Choose a saved property, or add one when needed. Work in Progress drafts stay private.</p>
            <div className="mt-3 flex gap-5">
              <div className="aq-stat"><strong>{revisionsForPropertyId === propertyId ? revisions.length : "—"}</strong><span>Revisions</span></div>
              <div className="aq-stat"><strong>{propertyEstimates.length}</strong><span>Quotes</span></div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 sm:justify-end">
            {selectedProperty ? <>
              {!quoteEstimateId && <button type="button" onClick={() => {
                setPropertyPickerOpen(current => !current);
                window.setTimeout(() => propertySelectRef.current?.focus(), 0);
              }}>{propertyPickerOpen ? "Close property chooser" : "Change property"}</button>}
              {!quoteEstimateId && <button type="button" onClick={beginEditProperty}>Edit property</button>}
            </> : <>
              <button type="button" onClick={() => {
                if (!startSeparateWorkDraft()) return;
                setNewProspect(true); setProspectId(null); setPropertyId(null); setRevisionId(null); setEntries([emptyEntry()]);
                setCustomerFilterId("");
                setMeasurementDirty(false); setCalculation(null); setShowPropertyForm(true); setPropertyDetailsOpen(true);
                setPropertyForm({ label: "", street: "", city: "", state: "", zip: "", clientId: "", notes: "" });
              }}>New prospect</button>
              <button type="button" className="aq-primary" onClick={() => {
                if (!startSeparateWorkDraft()) return;
                setNewProspect(false); setProspectId(null); setPropertyId(null); setRevisionId(null); setCalculation(null);
                setCustomerFilterId("");
                setShowPropertyForm(true); setIsEditingProperty(false); setPropertyDetailsOpen(true);
                setPropertyForm({ label: "", street: "", city: "", state: "", zip: "", clientId: "", notes: "" });
              }}>Add property</button>
            </>}
          </div>
          {(!selectedProperty || propertyPickerOpen) && <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2 xl:grid-cols-4">
            <label>Client<select aria-label="Filter properties by client" value={customerFilterId} onChange={e => setCustomerFilterId(e.target.value)}><option value="">All clients</option>{clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
            <label>Prospect<select aria-label="Prospect" disabled={quoteEstimateId != null} value={prospectId ?? ""} onChange={e => {
              const nextId = e.target.value ? Number(e.target.value) : null;
              if (nextId !== prospectId && !startSeparateWorkDraft()) return;
              setProspectId(nextId); setPropertyId(null); setRevisionId(null); setEntries([emptyEntry()]); setMeasurementDirty(false);
              setCustomerFilterId("");
              setCalculation(null); setNewProspect(false); setShowPropertyForm(false); setPropertyDetailsOpen(false);
            }}><option value="">No prospect selected</option>{prospectRows.map(prospect => <option key={prospect.id} value={prospect.id}>{prospect.contactName || prospect.companyName || prospect.address}</option>)}</select></label>
            <label>Search properties<input aria-label="Search saved properties" placeholder="Name, street, city, or ZIP" value={propertySearch} onChange={e => setPropertySearch(e.target.value)} /></label>
            <label>Saved property<select ref={propertySelectRef} aria-label="Saved property" disabled={quoteEstimateId != null} value={propertyId ?? ""} onChange={e => {
              const nextId = e.target.value ? Number(e.target.value) : null;
              if (nextId !== propertyId && !startSeparateWorkDraft()) return;
              const existingDraft = nextId == null ? null : workInProgress.find(item => item.propertyId === nextId);
              if (existingDraft && !workDraftIdRef.current) {
                workDraftIdRef.current = existingDraft.id; setDraftHydrated(false); setWorkDraftId(existingDraft.id);
              }
              const nextProperty = properties.find(item => item.id === nextId);
              setCustomerFilterId(String(nextProperty?.clientId ?? ""));
              setPropertyId(nextId); setProspectId(nextProperty?.prospectId ?? null); setRevisionId(null);
              setPropertyPickerOpen(false);
              setMeasurementDirty(true); setCalculation(null); setShowPropertyForm(false); setPropertyDetailsOpen(false);
              if (isEditingProperty) cancelEditProperty();
            }}><option value="">Choose a property</option>{properties.filter(property =>
              (!customerFilterId || String(property.clientId ?? "") === customerFilterId || property.id === propertyId)
              && `${property.label} ${property.street} ${property.city} ${property.zip} ${clients.find(client => client.id === property.clientId)?.name ?? ""}`.toLowerCase().includes(propertySearch.toLowerCase()),
            ).map(property => <option key={property.id} value={property.id}>{clients.find(client => client.id === property.clientId)?.name ? `${clients.find(client => client.id === property.clientId)?.name} · ` : ""}{property.label} — {[property.city, property.state].filter(Boolean).join(", ")}</option>)}</select></label>
          </div>
          }
          <details className="sm:col-span-2" open={propertyDetailsOpen} onToggle={event => setPropertyDetailsOpen(event.currentTarget.open)}>
            <summary className="rounded-md border border-[#29495d] px-3 py-2 text-sm font-semibold text-slate-200">Property details, customer link and sharing</summary>
            <div className="mt-3 grid gap-3 border-t border-[#29495d] pt-3">
              {newProspect && <div className="grid gap-3 rounded-lg border border-[#29495d] p-3 sm:grid-cols-3">
                <p className="aq-kicker mb-0 sm:col-span-3">Prospect contact</p>
                <label>Contact name<input value={prospectContact.name} onChange={e => setProspectContact({ ...prospectContact, name: e.target.value })} /></label>
                <label>Phone<input type="tel" value={prospectContact.phone} onChange={e => setProspectContact({ ...prospectContact, phone: e.target.value })} /></label>
                <label>Email<input type="email" value={prospectContact.email} onChange={e => setProspectContact({ ...prospectContact, email: e.target.value })} /></label>
              </div>}
              {selectedProperty && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#0b1d2b] p-3">
                <div><p className="mb-1 font-semibold text-slate-100">{selectedProperty.label}</p><p className="mb-0 text-xs">{selectedProperty.notes || "Property record and customer association"}</p></div>
                {!quoteEstimateId && <button type="button" onClick={beginEditProperty}>Edit selected property</button>}
              </div>}
              {selectedProperty?.businessId === businessId && <div className="rounded-lg border border-[#29495d] p-3">
                <h3>Property access and sharing</h3>
                <div className="grid gap-2 sm:grid-cols-[minmax(150px,1fr)_minmax(140px,.7fr)_auto]">
                  <label>Division to share with<select aria-label="Division to share with" value={shareBusinessId} onChange={e => setShareBusinessId(e.target.value)}><option value="">Choose division</option>{businesses.filter(item => item.isActive && item.id !== businessId).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                  <label>Access permission<select aria-label="Access permission" value={sharePermission} onChange={e => setSharePermission(e.target.value as typeof sharePermission)}><option value="view">View</option><option value="measure">Measure</option><option value="estimate">Estimate</option><option value="manage">Manage</option></select></label>
                  <button type="button" disabled={busy || !shareBusinessId} onClick={() => void shareProperty()}>Share property</button>
                </div>
                {accessGrants.filter(grant => grant.businessId !== businessId).map(grant => <div key={grant.id} className="mt-2 flex items-center justify-between gap-2 border-t border-[#29495d] pt-2 text-sm"><span>{grant.businessSlug} · {grant.permission}</span><button type="button" className="aq-danger" onClick={() => void revokePropertyShare(grant.businessId)}>Revoke access</button></div>)}
                <p className="mb-0 mt-2 text-xs">Sharing is limited to divisions under the same legal business.</p>
              </div>}
              {showPropertyForm && <div className="grid gap-3 rounded-lg border border-[#29495d] p-3 sm:grid-cols-2">
                <p className="aq-kicker mb-0 sm:col-span-2">{isEditingProperty ? "Edit property" : "Property details"}</p>
                <label>Property name<input value={propertyForm.label} onChange={e => setPropertyForm({ ...propertyForm, label: e.target.value })} /></label>
                <label>Street address<input value={propertyForm.street} onChange={e => setPropertyForm({ ...propertyForm, street: e.target.value })} /></label>
                <label>City<input value={propertyForm.city} onChange={e => setPropertyForm({ ...propertyForm, city: e.target.value })} /></label>
                <label>State<input value={propertyForm.state} onChange={e => setPropertyForm({ ...propertyForm, state: e.target.value })} /></label>
                <label>ZIP<input value={propertyForm.zip} onChange={e => setPropertyForm({ ...propertyForm, zip: e.target.value })} /></label>
                <label>Customer<select value={propertyForm.clientId} onChange={e => setPropertyForm({ ...propertyForm, clientId: e.target.value })}><option value="">No customer linked</option>{clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
                <label className="sm:col-span-2">Property notes<textarea value={propertyForm.notes} onChange={e => setPropertyForm({ ...propertyForm, notes: e.target.value })} /></label>
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <button type="button" className="aq-primary" disabled={busy || !propertyForm.label.trim() || (newProspect && !prospectContact.name.trim() && !prospectContact.phone.trim() && !prospectContact.email.trim())} onClick={() => void saveProperty()}>{busy ? "Saving…" : isEditingProperty ? "Save property changes" : "Save property"}</button>
                  {isEditingProperty && <button type="button" disabled={busy} onClick={cancelEditProperty}>Cancel edit</button>}
                </div>
              </div>}
            </div>
          </details>
        </section>

        <section id="aq-step-map" className="aq-map-wrap scroll-mt-4" aria-label="Step 2: Find and measure on the map">
          <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="aq-kicker mb-1">Step 2 · Map</p>
              <h2 className="mb-1">Find the property and measure the work area</h2>
              <p className="mb-0 text-sm">Draw around an area or measure a length. Add each result to the measurement list below.</p>
            </div>
          </div>
          <AerialQuoteMap
            className="w-full"
            address={mapAddress}
            propertyLabel={mapPropertyLabel}
            associationLabel={mapAssociationLabel}
            propertyId={propertyId}
            businessId={businessId ?? null}
            autoLocateKey={propertyId ? String(propertyId) : prospectId ? `prospect-${prospectId}` : ""}
            entries={entries}
            measurementCategories={[...new Set(profiles.flatMap(profile =>
              ((profile.rules as { components?: DraftComponent[] })?.components ?? [])
                .map(component => component.measurementCategory)
                .filter((category): category is string => Boolean(category)),
            ))]}
            onApply={applyMapMeasurements}
          />
        </section>

        <section id="aq-step-measurements" className="scroll-mt-4" aria-label="Step 3: Measurements and services">
          <div className="mb-3">
            <p className="aq-kicker mb-1">Step 3 · Measurements &amp; services</p>
            <h2 className="mb-1">Confirm quantities, then choose services</h2>
            <p className="mb-0 text-sm">Save changed measurements as a new revision before pricing. Service amounts use the saved profile versions shown below.</p>
          </div>
        <div className="grid items-start gap-4 xl:grid-cols-2">
          <AerialQuoteMeasurementEditor
            entries={entries}
            measurementDirty={measurementDirty}
            measurementSource={measurementSource}
            revisionId={revisionId}
            revisions={revisions}
            selectedRevision={selectedRevision}
            revisionsForPropertyId={revisionsForPropertyId}
            propertyId={propertyId}
            referenceDocuments={referenceDocuments}
            referenceDocumentsError={referenceDocumentsError}
            groupedQuantities={groupedQuantities}
            measurementNotes={measurementNotes}
            busy={busy}
            onSourceChange={changeMeasurementSource}
            onRevisionChange={selectMeasurementRevision}
            onEntryChange={updateEntry}
            onRemoveEntry={removeMeasurement}
            onAddEntry={addMeasurement}
            onNotesChange={changeMeasurementNotes}
            onSaveRevision={() => void saveMeasurements()}
          />

          <AerialQuoteServicesPanel
            services={services}
            serviceKey={serviceKey}
            profileId={profileId}
            serviceSelections={serviceSelections}
            profiles={profiles}
            activeServiceProfiles={activeServiceProfiles}
            selectedProfile={selectedProfile}
            profileName={profileName}
            componentLabel={componentLabel}
            componentCategory={componentCategory}
            componentBasis={componentBasis}
            chargeType={chargeType}
            measurementKind={measurementKind}
            measurementCategory={measurementCategory}
            unit={unit}
            rate={rate}
            minimumCharge={minimumCharge}
            marginMode={marginMode}
            marginPercent={marginPercent}
            quantityRounding={quantityRounding}
            roundingIncrement={roundingIncrement}
            profileComponents={profileComponents}
            calculation={calculation}
            measurementDirty={measurementDirty}
            busy={busy}
            businessId={businessId}
            money={money}
            onServiceChange={key => {
              setServiceKey(key);
              setProfileName(services.find(service => service[0] === key)?.[1] ?? "Service");
            }}
            onProfileChange={id => { setProfileId(id); setCalculation(null); }}
            onAddService={() => {
              if (selectedProfile) {
                setServiceSelections(current => [...current, { serviceKey: selectedProfile.serviceKey, profileVersion: selectedProfile.version }]);
                setCalculation(null);
              }
            }}
            onRemoveService={key => {
              setServiceSelections(current => current.filter(item => item.serviceKey !== key));
              setCalculation(null);
            }}
            onVersionChange={(key, profileVersion) => {
              setServiceSelections(current => current.map(item => item.serviceKey === key ? { ...item, profileVersion } : item));
              setCalculation(null);
            }}
            onBuilderChange={changeBuilderField}
            onRemoveComponent={index => setProfileComponents(profileComponents.filter((_, row) => row !== index))}
            onAddComponent={addPricingComponent}
            onSaveProfile={() => void saveProfile()}
          />
        </div>
        </section>

        <section id="aq-step-review" className="scroll-mt-4" aria-label="Step 4: Review and save quote">
          <div className="mb-3">
            <p className="aq-kicker mb-1">Step 4 · Review &amp; save</p>
            <h2 className="mb-1">Review the estimate before creating it</h2>
            <p className="mb-0 text-sm">Check the property, measurement revision, services, and server-calculated amounts. Creating an estimate does not send it to the customer.</p>
          </div>
          <AerialQuoteSummary
            mapPropertyLabel={mapPropertyLabel}
            customerName={customerName}
            serviceCount={serviceSelections.length}
            selectedRevision={selectedRevision}
            measurementDirty={measurementDirty}
            calculation={calculation}
            workDraftId={workDraftId}
            quoteEstimateId={quoteEstimateId}
            busy={busy}
            workSaveStatus={workSaveStatus}
            selectedProperty={selectedProperty}
            revisionId={revisionId}
            hasServices={serviceSelections.length > 0}
            isEditingProperty={isEditingProperty}
            propertyEstimates={propertyEstimates}
            money={money}
            onSaveDraft={() => void saveDraftNow()}
            onRefreshCalculation={() => void calculate()}
            onCreateEstimate={() => void createEstimate()}
            onUpdateDraft={() => void updateExistingEstimate()}
          />
        </section>
      </div>
    </main>
  );
}
