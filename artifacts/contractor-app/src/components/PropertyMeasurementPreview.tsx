import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  listPropertyMeasurementRevisions,
  type Property,
  type PropertyMeasurementRevision,
} from "@workspace/api-client-react";
import AerialQuoteMap from "@/pages/AerialQuoteMap";
import type { PropertyMeasurementEntry } from "@/pages/aerialQuoteMapUtils";

export function PropertyMeasurementPreview({
  property,
  businessId,
  revisions: providedRevisions,
  selectedRevisionId,
  onRevisionChange,
  showRevisionSelector = true,
}: {
  property: Property;
  businessId: number;
  revisions?: PropertyMeasurementRevision[];
  selectedRevisionId?: number | null;
  onRevisionChange?: (revisionId: number) => void;
  showRevisionSelector?: boolean;
}) {
  const [localRevisionId, setLocalRevisionId] = useState<number | null>(null);
  const revisionsQuery = useQuery({
    queryKey: ["property-measurement-revisions", businessId, property.id],
    queryFn: () => listPropertyMeasurementRevisions(property.id, { businessId }),
    enabled: providedRevisions === undefined && businessId > 0 && property.id > 0,
    staleTime: 30_000,
  });
  const revisions = providedRevisions ?? revisionsQuery.data ?? [];
  const activeRevisionId = selectedRevisionId === undefined ? localRevisionId : selectedRevisionId;
  const selectedRevision = revisions.find(revision => revision.id === activeRevisionId) ?? revisions[0];

  useEffect(() => {
    if (revisions.length && selectedRevisionId === undefined
      && !revisions.some(revision => revision.id === localRevisionId)) {
      setLocalRevisionId(revisions[0].id);
    }
  }, [localRevisionId, revisions, selectedRevisionId]);

  if (providedRevisions === undefined && revisionsQuery.isLoading) {
    return <div className="space-y-3" aria-label="Loading property measurements">
      <div className="h-10 animate-pulse rounded-lg bg-muted" />
      <div className="h-48 animate-pulse rounded-lg bg-muted" />
    </div>;
  }
  if (providedRevisions === undefined && revisionsQuery.isError) {
    return <div className="space-y-2">
      <p role="alert" className="text-sm text-destructive">
        {revisionsQuery.error instanceof Error ? revisionsQuery.error.message : "Property measurements could not be loaded."}
      </p>
      <button type="button" className="min-h-9 rounded-md border px-3 text-xs" onClick={() => void revisionsQuery.refetch()}>
        Retry
      </button>
    </div>;
  }

  if (!selectedRevision) {
    return (
      <div className="rounded-lg border border-dashed p-4">
        <h4 className="text-sm font-semibold">Property measurements</h4>
        <p className="mb-0 mt-1 text-xs text-muted-foreground">No saved measurement revisions yet.</p>
      </div>
    );
  }

  const entries = selectedRevision.entries as PropertyMeasurementEntry[];
  const boundary = entries.find(entry => entry.role === "property_boundary" && entry.kind === "area");
  const boundaryQuantity = boundary ? Number(boundary.quantity) : 0;
  const boundarySquareFeet = boundary
    ? boundary.unit === "acre"
      ? boundaryQuantity * 43_560
      : boundary.unit === "sq_yd"
        ? boundaryQuantity * 9
        : boundary.unit === "sq_ft"
          ? boundaryQuantity
          : null
    : null;
  const featureGroups = new Map<string, PropertyMeasurementEntry[]>();
  for (const entry of entries.filter(item => item.role !== "property_boundary")) {
    featureGroups.set(entry.category, [...(featureGroups.get(entry.category) ?? []), entry]);
  }
  const address = {
    street: property.street,
    city: property.city,
    state: property.state,
    zip: property.zip,
  };

  return (
    <section className="space-y-3" aria-label="Property measurement inventory">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold">Property measurement inventory</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            Last measured {new Date(selectedRevision.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
          </p>
        </div>
        {showRevisionSelector && (
          <label className="text-xs font-medium">
            Saved revision
            <select
              aria-label={`Saved measurement revision for ${property.label}`}
              value={selectedRevision.id}
              onChange={event => {
                const revisionId = Number(event.target.value);
                if (selectedRevisionId === undefined) setLocalRevisionId(revisionId);
                onRevisionChange?.(revisionId);
              }}
              className="mt-1 min-h-10 rounded-md border bg-background px-3 text-sm"
            >
              {revisions.map(revision => (
                <option key={revision.id} value={revision.id}>
                  v{revision.revision} · {new Date(revision.createdAt).toLocaleDateString()}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg border p-3">
          <span className="text-xs text-muted-foreground">Whole property</span>
          <p className="mb-0 mt-1 text-sm font-semibold">
            {boundarySquareFeet != null
              ? `${(boundarySquareFeet / 43_560).toFixed(2)} acres`
              : boundary
                ? `${boundaryQuantity.toLocaleString()} ${boundary.unit.replaceAll("_", " ")}`
                : "No boundary saved"}
          </p>
          {boundarySquareFeet != null && <p className="mb-0 mt-1 text-xs text-muted-foreground">{Math.round(boundarySquareFeet).toLocaleString()} sq ft</p>}
          {boundary?.perimeterQuantity != null && (
            <p className="mb-0 mt-1 text-xs text-muted-foreground">{Number(boundary.perimeterQuantity).toLocaleString()} ft perimeter</p>
          )}
        </div>
        <div className="rounded-lg border p-3">
          <span className="text-xs text-muted-foreground">Service features</span>
          <p className="mb-0 mt-1 text-sm font-semibold">{entries.filter(entry => entry.role !== "property_boundary").length} saved measurements</p>
        </div>
        <div className="rounded-lg border p-3">
          <span className="text-xs text-muted-foreground">Revision history</span>
          <p className="mb-0 mt-1 text-sm font-semibold">{revisions.length} immutable revisions</p>
        </div>
      </div>

      {featureGroups.size > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {[...featureGroups.entries()].map(([category, categoryEntries]) => (
            <div key={category} className="rounded-lg border p-3">
              <p className="mb-1 text-xs font-semibold capitalize">{category.replaceAll("_", " ")}</p>
              <ul className="mb-0 space-y-1 pl-4 text-xs text-muted-foreground">
                {categoryEntries.map((entry, index) => (
                  <li key={entry.id ?? `${category}-${index}`}>
                    {entry.label} — {Number(entry.quantity).toLocaleString()} {entry.unit.replaceAll("_", " ")}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <AerialQuoteMap
        address={address}
        propertyLabel={property.label}
        autoLocateKey={`property-profile-${property.id}`}
        entries={entries}
        readOnly
        onApply={() => undefined}
      />
    </section>
  );
}
