import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  completePropertyReferenceDocumentUpload,
  getListPropertyReferenceDocumentsQueryKey,
  listPropertyReferenceDocuments,
  requestPropertyReferenceDocumentUpload,
  updatePropertyReferenceDocument,
  type PropertyReferenceDocument,
  type PropertyReferenceDocumentUploadInput,
} from "@workspace/api-client-react";
import { Archive, FileText, Image, LoaderCircle, Pencil, Upload, X } from "lucide-react";

const DOCUMENT_CATEGORIES = [
  ["site_plan", "Site plan"],
  ["landscape_drawing", "Landscaping drawing"],
  ["engineering_plan", "Engineering plan"],
  ["property_sketch", "Property sketch"],
  ["existing_takeoff", "Existing takeoff"],
  ["photograph", "Photograph"],
  ["other", "Other"],
] as const;

function formatFileSize(size: number) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function getErrorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return fallback;
}

export function PropertyReferenceDocuments({
  propertyId,
  businessId,
  canManage = false,
}: {
  propertyId: number;
  businessId: number | null;
  canManage?: boolean;
}) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState<(typeof DOCUMENT_CATEGORIES)[number][0]>("site_plan");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [error, setError] = useState("");
  const queryKey = getListPropertyReferenceDocumentsQueryKey(propertyId, { businessId: businessId ?? 0 });
  const documentsQuery = useQuery({
    queryKey,
    queryFn: () => listPropertyReferenceDocuments(propertyId, { businessId: businessId! }),
    enabled: businessId != null && businessId > 0 && propertyId > 0,
    staleTime: 30_000,
  });

  const refreshDocuments = () => queryClient.invalidateQueries({ queryKey });
  const uploadMutation = useMutation({
    mutationFn: async (selection: { file: File; category: (typeof DOCUMENT_CATEGORIES)[number][0] }) => {
      if (!businessId) throw new Error("Choose a business before uploading property documents.");
      const payload: PropertyReferenceDocumentUploadInput = {
        businessId,
        displayName: selection.file.name,
        fileName: selection.file.name,
        size: selection.file.size,
        contentType: selection.file.type || "application/octet-stream",
        category: selection.category,
      };
      const reserved = await requestPropertyReferenceDocumentUpload(propertyId, payload);
      const uploadResponse = await fetch(reserved.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": payload.contentType },
        body: selection.file,
      });
      if (!uploadResponse.ok) {
        throw new Error("The file transfer did not finish. Its pending record is saved; try uploading the file again.");
      }
      await completePropertyReferenceDocumentUpload(propertyId, reserved.document.id, { businessId });
    },
    onSuccess: async () => {
      setFile(null);
      setError("");
      await refreshDocuments();
    },
    onError: error => {
      setError(getErrorMessage(error, "The document could not be uploaded."));
      void refreshDocuments();
    },
  });

  const updateMutation = useMutation({
    mutationFn: (change: { document: PropertyReferenceDocument; displayName?: string; archive?: boolean }) => {
      if (!businessId) throw new Error("Choose a business before updating property documents.");
      return updatePropertyReferenceDocument(propertyId, change.document.id, {
        businessId,
        ...(change.displayName ? { displayName: change.displayName } : {}),
        ...(change.archive ? { archive: true } : {}),
      });
    },
    onSuccess: async () => {
      setEditingId(null);
      setEditingName("");
      setError("");
      await refreshDocuments();
    },
    onError: error => setError(getErrorMessage(error, "The document could not be updated.")),
  });

  function uploadSelectedFile() {
    if (!file || uploadMutation.isPending) return;
    setError("");
    uploadMutation.mutate({ file, category });
  }

  function archiveDocument(document: PropertyReferenceDocument) {
    if (!window.confirm(`Archive “${document.displayName}”? It will remain saved in this property's history.`)) return;
    updateMutation.mutate({ document, archive: true });
  }

  const documents = documentsQuery.data ?? [];

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4" aria-labelledby={`property-documents-${propertyId}`}>
      <div className="flex items-start gap-2">
        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <h4 id={`property-documents-${propertyId}`} className="text-sm font-semibold">Property reference documents</h4>
          <p className="mt-1 text-xs text-muted-foreground">Plans and photos stay with this property. Drawings are references, not verified map measurements.</p>
        </div>
      </div>

      {documentsQuery.isLoading && <p className="text-sm text-muted-foreground">Loading property documents…</p>}
      {documentsQuery.isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 p-3 text-sm text-destructive">
          <span>{getErrorMessage(documentsQuery.error, "Property documents could not be loaded.")}</span>
          <button type="button" className="underline" onClick={() => void documentsQuery.refetch()}>Retry</button>
        </div>
      )}

      {!documentsQuery.isLoading && !documentsQuery.isError && documents.length === 0 && (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">No reference documents saved for this property.</p>
      )}

      {documents.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {documents.map(document => (
            <li key={document.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="flex min-w-0 items-start gap-2">
                {document.contentType.startsWith("image/")
                  ? <Image className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  : <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                <div className="min-w-0">
                  {editingId === document.id ? (
                    <form
                      className="flex flex-wrap items-center gap-2"
                      onSubmit={event => {
                        event.preventDefault();
                        if (editingName.trim()) updateMutation.mutate({ document, displayName: editingName.trim() });
                      }}
                    >
                      <input
                        autoFocus
                        aria-label="Document name"
                        maxLength={180}
                        value={editingName}
                        onChange={event => setEditingName(event.target.value)}
                        className="h-9 min-w-40 rounded-md border bg-background px-2 text-sm"
                      />
                      <button type="submit" disabled={!editingName.trim() || updateMutation.isPending} className="min-h-9 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">
                        Save name
                      </button>
                      <button type="button" aria-label="Cancel rename" onClick={() => setEditingId(null)} className="min-h-9 rounded-md border px-2">
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </form>
                  ) : (
                    <p className="break-words text-sm font-medium">{document.displayName}</p>
                  )}
                  <p className="mt-1 text-xs capitalize text-muted-foreground">
                    {DOCUMENT_CATEGORIES.find(([value]) => value === document.category)?.[1] ?? "Reference"} · {formatFileSize(document.size)}
                    {document.status === "uploading" ? " · Upload incomplete" : document.status === "archived" ? " · Archived" : ""}
                  </p>
                  {document.status === "uploading" && (
                    <p className="mt-1 text-xs text-amber-700">The saved record is retained. Upload the file again if the transfer was interrupted.</p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {document.contentUrl && (
                  <a href={document.contentUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center rounded-md border px-3 text-xs font-semibold hover:bg-muted">
                    Open
                  </a>
                )}
                {canManage && document.status !== "archived" && (
                  <>
                    {editingId !== document.id && (
                      <button
                        type="button"
                        aria-label={`Rename ${document.displayName}`}
                        onClick={() => { setEditingId(document.id); setEditingName(document.displayName); }}
                        className="inline-flex min-h-9 items-center gap-1 rounded-md border px-3 text-xs font-semibold hover:bg-muted"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Rename
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={updateMutation.isPending}
                      aria-label={`Archive ${document.displayName}`}
                      onClick={() => archiveDocument(document)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border px-3 text-xs font-semibold text-muted-foreground hover:bg-muted disabled:opacity-50"
                    >
                      <Archive className="h-3.5 w-3.5" aria-hidden="true" /> Archive
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canManage && businessId != null && (
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
            <Upload className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{file?.name ?? "Choose a plan or photo"}</span>
            <input
              type="file"
              className="sr-only"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,image/*"
              disabled={uploadMutation.isPending}
              onChange={event => {
                setFile(event.target.files?.[0] ?? null);
                setError("");
              }}
            />
          </label>
          <label className="sr-only" htmlFor={`property-document-category-${propertyId}`}>Document type</label>
          <select
            id={`property-document-category-${propertyId}`}
            value={category}
            disabled={uploadMutation.isPending}
            onChange={event => setCategory(event.target.value as typeof category)}
            className="min-h-10 rounded-md border bg-background px-3 text-sm"
          >
            {DOCUMENT_CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button
            type="button"
            disabled={!file || uploadMutation.isPending}
            onClick={uploadSelectedFile}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {uploadMutation.isPending ? <><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Uploading…</> : "Upload"}
          </button>
        </div>
      )}
      {canManage && businessId == null && <p className="text-xs text-muted-foreground">Choose one business division to upload or manage property documents.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
