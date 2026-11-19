// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reactTestGlobal = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
reactTestGlobal.IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  location: vi.fn(),
  property: {
    id: 41,
    businessId: 7,
    clientId: 19,
    prospectId: null,
    propertyType: "Single family",
    label: "Cheetah Clean",
    street: "4710 Frederick St",
    city: "Owensboro",
    state: "KY",
    zip: "42301",
    notes: null,
    createdAt: "2026-09-12T10:00:00.000Z",
    accessPermission: "manage",
  },
}));

vi.mock("wouter", () => ({
  useParams: () => ({ propertyId: "41" }),
  useLocation: () => ["/properties/41", mocks.location],
}));
vi.mock("@/contexts/BusinessContext", () => ({ useBusiness: () => ({ activeBusiness: { id: 7 } }) }));
vi.mock("@/contexts/UserPermissions", () => ({ useUserPermissions: () => ({ isOwner: true, canView: () => true }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn(), setQueryData: vi.fn() }) }));
vi.mock("@workspace/api-client-react", () => ({
  getListAerialQuotePropertiesQueryKey: () => ["props"],
  getListPropertyMeasurementRevisionsQueryKey: () => ["revisions"],
  getListEstimatesQueryKey: () => ["estimates"],
  getGetEstimateQuoteCenterQueryKey: () => ["quote-center"],
  getGetClientQueryKey: (id: number) => ["/api/clients", id],
  useListAerialQuoteProperties: () => ({ data: [mocks.property], isLoading: false, isError: false, queryKey: ["props"], refetch: vi.fn() }),
  useListPropertyMeasurementRevisions: () => ({
    data: [{ id: 86, propertyId: 41, revision: 3, source: "manual", createdAt: "2026-11-18T10:00:00.000Z", entries: [{ id: "f1", label: "Front lawn", category: "lawn", kind: "area", quantity: 4200, unit: "sq_ft" }] }],
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
  useListEstimates: () => ({ data: [{ id: 1024, title: "Lawn maintenance", status: "won", total: 571.87, propertyId: 41, createdAt: "2026-11-18T10:00:00.000Z" }], isLoading: false, isError: false, refetch: vi.fn() }),
  useGetEstimateQuoteCenter: () => ({ data: { items: [], summary: {} }, isLoading: false, isError: false, refetch: vi.fn() }),
  useGetClient: () => ({ data: { id: 19, name: "Cheetah Clean" } }),
  useGetProspect: () => ({ data: null }),
  useCreatePropertyMeasurementRevision: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAerialQuoteProperty: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/components/PropertyReferenceDocuments", () => ({ PropertyReferenceDocuments: () => <section data-testid="property-documents">Property reference documents</section> }));
vi.mock("./AerialQuoteMap", () => ({ default: () => <div data-testid="aerial-map">Aerial map</div> }));

import PropertyWorkspace from "./PropertyWorkspace";

describe("PropertyWorkspace", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mocks.location.mockClear();
    Object.defineProperty(window, "confirm", { configurable: true, value: vi.fn(() => false) });
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => (root as Root | undefined)?.unmount());
    container?.remove();
    delete (window as unknown as { confirm?: () => boolean }).confirm;
    vi.restoreAllMocks();
  });

  it("keeps the property identity, saved measurement revision and quote history together", async () => {
    await act(async () => root.render(<PropertyWorkspace />));
    expect(container.querySelector('[data-testid="property-name"]')?.textContent).toBe("Cheetah Clean");
    expect(container.querySelector('[data-testid="measurement-count"]')?.textContent).toBe("1");
    expect(container.querySelector('[data-testid="revision-summary"]')?.textContent).toContain("revision v3");
    expect(container.querySelector('[data-testid="quote-row-1024"]')?.textContent).toContain("Lawn maintenance");
    expect(container.querySelector('[data-testid="property-documents"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="aerial-map"]')).not.toBeNull();
  });

  it("opens the existing Aerial Quote flow from the property action", async () => {
    await act(async () => root.render(<PropertyWorkspace />));
    await act(async () => container.querySelector('[data-testid="button-build-quote"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(mocks.location).toHaveBeenCalledWith("/aerial-quote?propertyId=41&start=quote");
  });

  it("asks before leaving when a measurement edit is still unsaved", async () => {
    await act(async () => root.render(<PropertyWorkspace />));
    await act(async () => container.querySelector('[data-testid="button-measure-property"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => container.querySelector('[data-testid="button-add-measurement"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => container.querySelector('[data-testid="button-build-quote"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(window.confirm).toHaveBeenCalledWith("You have unsaved changes to this property. Leave without saving them?");
    expect(mocks.location).not.toHaveBeenCalled();
  });
});
