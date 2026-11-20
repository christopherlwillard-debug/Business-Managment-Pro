import { mkdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  db,
  propertiesTable,
  propertyBusinessAccessTable,
  propertyMeasurementRevisionsTable,
} from "@workspace/db";
import { clientsTable, prospectsTable } from "@workspace/db/schema";
import { createTestLoginProof, deleteSession, SESSION_COOKIE } from "../lib/auth.js";
import { launchBrowser } from "../lib/launchBrowser.js";

const previewUrl = process.env.AERIAL_QUOTE_PREVIEW_URL?.replace(/\/+$/, "");
if (!previewUrl || !/\.replit\.dev$/.test(new URL(previewUrl).hostname)) {
  throw new Error("A Development preview URL ending in .replit.dev is required.");
}

const outputDir = path.resolve(process.cwd(), "../../generated-artifacts");
await mkdir(outputDir, { recursive: true });

const browser = await launchBrowser();
let sessionId: string | undefined;
let businessId: number | undefined;
let businessSlug: string | undefined;
let clientId: number | undefined;
let prospectId: number | undefined;
const propertyFixtures: Array<{ id: number; label: string }> = [];
const fixtureWrites: string[] = [];
let geometryCenter = { lat: 37.7719, lng: -87.1111 };

async function fixtureApi(url: string, method = "GET", body?: unknown) {
  if (!sessionId) throw new Error("Development test session is not available.");
  const target = new URL(url, previewUrl);
  const allowed = method === "POST" && (
    target.pathname === "/api/clients"
    || target.pathname === "/api/prospects"
    || target.pathname === "/api/aerial-quote/properties"
    || /^\/api\/aerial-quote\/properties\/\d+\/measurement-revisions$/.test(target.pathname)
  );
  if (target.origin !== previewUrl || (method !== "GET" && !allowed)) {
    throw new Error(`Refusing an unapproved Development fixture request: ${method} ${target.pathname}`);
  }
  const response = await fetch(target, {
    method,
    headers: {
      cookie: `${SESSION_COOKIE}=${sessionId}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  fixtureWrites.push(`${method} ${response.status} ${target.pathname}`);
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`Development fixture request failed (${response.status}) at ${target.pathname}: ${(payload as { error?: string } | null)?.error ?? "unknown error"}`);
  }
  return payload;
}

async function removeDevelopmentFixtures() {
  const cleanupErrors: string[] = [];
  for (const property of propertyFixtures) {
    try {
      await db.transaction(async tx => {
        await tx.delete(propertyMeasurementRevisionsTable)
          .where(eq(propertyMeasurementRevisionsTable.propertyId, property.id));
        await tx.delete(propertyBusinessAccessTable)
          .where(eq(propertyBusinessAccessTable.propertyId, property.id));
        await tx.delete(propertiesTable).where(and(
          eq(propertiesTable.id, property.id),
          eq(propertiesTable.businessId, businessId!),
          eq(propertiesTable.label, property.label),
        ));
      });
      const [remaining] = await db.select({ id: propertiesTable.id })
        .from(propertiesTable).where(and(
          eq(propertiesTable.id, property.id),
          eq(propertiesTable.businessId, businessId!),
        )).limit(1);
      if (remaining) cleanupErrors.push(`property ${property.id} remains`);
    } catch (error) {
      cleanupErrors.push(`property ${property.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (clientId != null && businessId != null) {
    try {
      await db.delete(clientsTable).where(and(
        eq(clientsTable.id, clientId),
        eq(clientsTable.businessId, businessId),
        eq(clientsTable.name, clientFixtureName),
      ));
      const [remaining] = await db.select({ id: clientsTable.id })
        .from(clientsTable).where(and(
          eq(clientsTable.id, clientId),
          eq(clientsTable.businessId, businessId),
          eq(clientsTable.name, clientFixtureName),
        )).limit(1);
      if (remaining) cleanupErrors.push(`client ${clientId} remains`);
    } catch (error) {
      cleanupErrors.push(`client ${clientId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (prospectId != null && businessSlug != null) {
    try {
      await db.delete(prospectsTable).where(and(
        eq(prospectsTable.id, prospectId),
        eq(prospectsTable.businessLine, businessSlug),
        eq(prospectsTable.contactName, prospectFixtureName),
      ));
      const [remaining] = await db.select({ id: prospectsTable.id })
        .from(prospectsTable).where(and(
          eq(prospectsTable.id, prospectId),
          eq(prospectsTable.businessLine, businessSlug),
          eq(prospectsTable.contactName, prospectFixtureName),
        )).limit(1);
      if (remaining) cleanupErrors.push(`prospect ${prospectId} remains`);
    } catch (error) {
      cleanupErrors.push(`prospect ${prospectId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (cleanupErrors.length) throw new Error(`Development fixture cleanup failed: ${cleanupErrors.join("; ")}`);
  console.log(JSON.stringify({
    developmentFixtures: "removed",
    propertiesRemoved: propertyFixtures.length,
    clientRemoved: clientId != null,
    prospectRemoved: prospectId != null,
    fixtureWrites,
  }));
}

function blockWrites(page: Awaited<ReturnType<typeof browser.newPage>>) {
  const blockedWrites: string[] = [];
  const pageErrors: string[] = [];
  void page.setRequestInterception(true);
  page.on("request", request => {
    if (["GET", "HEAD", "OPTIONS"].includes(request.method().toUpperCase())) {
      void request.continue();
    } else {
      blockedWrites.push(`${request.method()} ${new URL(request.url()).pathname}`);
      void request.abort("blockedbyclient");
    }
  });
  page.on("pageerror", error => pageErrors.push(error instanceof Error ? error.message : String(error)));
  return { blockedWrites, pageErrors };
}

function polygon(west: number, south: number, east: number, north: number) {
  return {
    type: "Polygon",
    coordinates: [[
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ]],
  };
}

const fixtureId = randomUUID().slice(0, 8);
const clientFixtureName = `TEMP PROPERTY QA CLIENT ${fixtureId}`;
const prospectFixtureName = `TEMP PROPERTY QA PROSPECT ${fixtureId}`;
const clientPropertyLabel = `TEMP Client Property ${fixtureId}`;
const prospectPropertyLabel = `TEMP Prospect Property ${fixtureId}`;
const prospectFixtureEmail = `property-qa-${fixtureId}@example.invalid`;
const address = { street: "4710 Frederica St", city: "Owensboro", state: "KY", zip: "42301" };

function measurementEntries() {
  const { lat, lng } = geometryCenter;
  return [
    {
      label: "Whole property test boundary",
      category: "property_boundary",
      kind: "area",
      quantity: 1,
      unit: "sq_ft",
      role: "property_boundary",
      color: "#facc15",
      measurementMethod: "manual",
      geometryMethod: "manual",
      notes: "Temporary synthetic manual geometry for Development verification only.",
      geometry: polygon(lng - 0.00055, lat - 0.00055, lng + 0.00055, lat + 0.00055),
    },
    {
      label: "Front lawn test area",
      category: "lawn",
      kind: "area",
      quantity: 1,
      unit: "sq_ft",
      role: "service_region",
      color: "#65a30d",
      measurementMethod: "manual",
      geometryMethod: "manual",
      notes: "Temporary synthetic manual geometry for Development verification only.",
      geometry: polygon(lng - 0.00046, lat - 0.0004, lng - 0.0001, lat - 0.0001),
    },
    {
      label: "Back lawn test area",
      category: "lawn",
      kind: "area",
      quantity: 1,
      unit: "sq_ft",
      role: "service_region",
      color: "#65a30d",
      measurementMethod: "manual",
      geometryMethod: "manual",
      notes: "Temporary synthetic manual geometry for Development verification only.",
      geometry: polygon(lng + 0.0001, lat + 0.0001, lng + 0.00046, lat + 0.0004),
    },
    {
      label: "Fence test line",
      category: "fencing",
      kind: "length",
      quantity: 1,
      unit: "ft",
      role: "service_region",
      color: "#0ea5e9",
      measurementMethod: "manual",
      geometryMethod: "manual",
      notes: "Temporary synthetic manual geometry for Development verification only.",
      geometry: {
        type: "LineString",
        coordinates: [[lng - 0.0001, lat], [lng + 0.0001, lat]],
      },
    },
  ];
}

async function openSignedInPage(viewport: { name: string; width: number; height: number }, business: number) {
  const page = await browser.newPage();
  await page.setViewport({
    width: viewport.width,
    height: viewport.height,
    ...(viewport.name === "mobile" ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}),
  });
  if (!sessionId) throw new Error("Development test session is not available.");
  await page.setCookie({ name: SESSION_COOKIE, value: sessionId, url: previewUrl!, httpOnly: true, sameSite: "Lax" });
  await page.evaluateOnNewDocument(id => localStorage.setItem("buildpro_selection_mode", String(id)), business);
  return { page, ...blockWrites(page) };
}

async function clickExactButton(page: Awaited<ReturnType<typeof browser.newPage>>, label: string) {
  const clicked = await page.evaluate(text => {
    const button = Array.from(document.querySelectorAll("button"))
      .find(candidate => candidate.textContent?.trim() === text);
    if (!button) return false;
    button.click();
    return true;
  }, label);
  if (!clicked) throw new Error(`Could not find the ${label} button.`);
}

async function verifyProfileViewport(
  viewport: { name: string; width: number; height: number },
  profile: "client" | "prospect",
) {
  if (businessId == null || clientId == null || prospectId == null || !sessionId) {
    throw new Error("Temporary profile fixtures are incomplete.");
  }
  const isClient = profile === "client";
  const currentProperty = propertyFixtures.find(item => item.label === (isClient ? clientPropertyLabel : prospectPropertyLabel));
  if (!currentProperty) throw new Error(`Missing temporary ${profile} property.`);
  const { page, blockedWrites, pageErrors } = await openSignedInPage(viewport, businessId);
  const query = isClient
    ? `/people?tab=clients&clientId=${clientId}`
    : `/people?tab=prospects&openProspect=${prospectId}`;
  await page.goto(`${previewUrl}${query}`, { waitUntil: "domcontentloaded", timeout: 45000 });

  if (isClient) {
    await page.waitForFunction(name => document.body.innerText.includes(name), { timeout: 30000 }, clientFixtureName);
    await clickExactButton(page, "Properties");
    await page.waitForSelector(`[data-testid="button-open-property-workspace-${currentProperty.id}"]`, { timeout: 30000 });
    const propertyCardClicked = await page.evaluate(({ label, street }) => {
      const cardButton = Array.from(document.querySelectorAll<HTMLButtonElement>("button[aria-expanded]"))
        .find(button => button.textContent?.includes(label) && button.textContent.includes(street));
      if (!cardButton) return false;
      cardButton.click();
      return true;
    }, { label: clientPropertyLabel, street: address.street });
    if (!propertyCardClicked) throw new Error("Client property card could not be opened.");
  } else {
    await page.waitForFunction(name => document.body.innerText.includes(name), { timeout: 30000 }, prospectFixtureName);
    await page.waitForFunction(label => document.body.innerText.includes(label), { timeout: 30000 }, prospectPropertyLabel);
    await clickExactButton(page, "Measurements");
  }

  await page.waitForSelector('[aria-label="Property measurement inventory"]', { timeout: 30000 });
  await page.waitForSelector('input[aria-label="Show lawn layer"]', { timeout: 30000 });
  await page.waitForFunction(() => !document.body.innerText.includes("Finding property…"), { timeout: 30000 });
  const profileState = await page.evaluate(({ label, boundary }) => {
    const inventory = document.querySelector<HTMLElement>('[aria-label="Property measurement inventory"]');
    const map = document.querySelector<HTMLElement>(".leaflet-container");
    const boundaryLayer = document.querySelector<HTMLInputElement>('input[aria-label="Show property_boundary layer"]');
    const lawnLayer = document.querySelector<HTMLInputElement>('input[aria-label="Show lawn layer"]');
    const workspaceButton = Array.from(document.querySelectorAll("button"))
      .some(button => button.textContent?.includes("Open property workspace"));
    return {
      hasProperty: document.body.innerText.includes(label),
      hasWholePropertySummary: inventory?.innerText.includes("Whole property") ?? false,
      hasServiceCount: inventory?.innerText.includes("3 saved measurements") ?? false,
      boundaryIsSeparate: document.body.innerText.includes("Non-billable boundary") && Boolean(boundaryLayer),
      boundaryLayerChecked: boundaryLayer?.checked ?? false,
      lawnLayerChecked: lawnLayer?.checked ?? false,
      mapWidth: Math.round(map?.getBoundingClientRect().width ?? 0),
      mapHeight: Math.round(map?.getBoundingClientRect().height ?? 0),
      interactivePaths: document.querySelectorAll(".leaflet-overlay-pane path.leaflet-interactive").length,
      workspaceButton,
      boundary,
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  }, { label: currentProperty.label, boundary: "property_boundary" });
  if (!profileState.hasProperty || !profileState.hasWholePropertySummary || !profileState.hasServiceCount) {
    throw new Error(`${viewport.name} ${profile} property inventory is incomplete: ${JSON.stringify(profileState)}`);
  }
  if (!profileState.boundaryIsSeparate || !profileState.boundaryLayerChecked || !profileState.lawnLayerChecked) {
    throw new Error(`${viewport.name} ${profile} boundary or feature layers are not represented separately: ${JSON.stringify(profileState)}`);
  }
  if (profileState.interactivePaths < 4) {
    throw new Error(`${viewport.name} ${profile} saved map features were not drawn: ${JSON.stringify(profileState)}`);
  }
  if (profileState.mapWidth < (viewport.name === "mobile" ? 320 : 400)
    || profileState.mapHeight < (viewport.name === "mobile" ? 220 : 250)) {
    throw new Error(`${viewport.name} ${profile} map is too small: ${JSON.stringify(profileState)}`);
  }
  if (profileState.scrollWidth > profileState.width + 1) {
    throw new Error(`${viewport.name} ${profile} profile has horizontal overflow.`);
  }

  const revisionBefore = await fixtureApi(
    `/api/aerial-quote/properties/${currentProperty.id}/measurement-revisions?businessId=${businessId}`,
  );
  const beforeSnapshot = JSON.stringify(revisionBefore);
  await page.$eval('input[aria-label="Show lawn layer"]', checkbox => (checkbox as HTMLInputElement).click());
  await page.waitForFunction(() => document.querySelector<HTMLInputElement>('input[aria-label="Show lawn layer"]')?.checked === false);
  const hiddenPaths = await page.$$eval(".leaflet-overlay-pane path.leaflet-interactive", elements => elements.length);
  if (hiddenPaths >= profileState.interactivePaths) {
    throw new Error(`${viewport.name} ${profile} layer toggle did not hide service geometry.`);
  }
  await page.$eval('input[aria-label="Show lawn layer"]', checkbox => (checkbox as HTMLInputElement).click());
  await page.waitForFunction(() => document.querySelector<HTMLInputElement>('input[aria-label="Show lawn layer"]')?.checked === true);
  const restoredPaths = await page.$$eval(".leaflet-overlay-pane path.leaflet-interactive", elements => elements.length);
  if (restoredPaths !== profileState.interactivePaths) {
    throw new Error(`${viewport.name} ${profile} layer did not restore all saved geometry.`);
  }
  const revisionAfter = await fixtureApi(
    `/api/aerial-quote/properties/${currentProperty.id}/measurement-revisions?businessId=${businessId}`,
  );
  if (JSON.stringify(revisionAfter) !== beforeSnapshot) {
    throw new Error(`${viewport.name} ${profile} layer visibility changed saved measurement data.`);
  }
  const screenshotPath = path.join(outputDir, `property-profile-${profile}-${viewport.name}.jpg`);
  await page.screenshot({ path: screenshotPath, type: "jpeg", quality: 82, fullPage: true });
  const profileMap = await page.$(".leaflet-container");
  if (!profileMap) throw new Error(`${viewport.name} ${profile} profile map was not rendered.`);
  const profileMapScreenshotPath = path.join(outputDir, `property-profile-${profile}-${viewport.name}-map.jpg`);
  await profileMap.screenshot({ path: profileMapScreenshotPath, type: "jpeg", quality: 86 });

  await page.click(`[data-testid="button-open-property-workspace-${currentProperty.id}"]`);
  await page.waitForSelector('[data-testid="property-header"]', { timeout: 30000 });
  const workspace = await page.evaluate(() => ({
    name: document.querySelector('[data-testid="property-name"]')?.textContent?.trim() ?? "",
    identity: document.querySelector<HTMLElement>('[data-testid="property-header"]')?.innerText ?? "",
    measurementCount: document.querySelector('[data-testid="measurement-count"]')?.textContent?.trim() ?? "",
    hasRevision: /revision 1/i.test(document.body.innerText),
    hasBoundaryLabel: document.body.innerText.includes("Non-billable boundary"),
    hasQuoteAction: Boolean(document.querySelector('[data-testid="button-build-quote"]')),
    mapWidth: Math.round(document.querySelector<HTMLElement>(".leaflet-container")?.getBoundingClientRect().width ?? 0),
    mapHeight: Math.round(document.querySelector<HTMLElement>(".leaflet-container")?.getBoundingClientRect().height ?? 0),
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  if (workspace.name !== currentProperty.label || !workspace.identity.includes(isClient ? "Client" : "Prospect")) {
    throw new Error(`${viewport.name} ${profile} property workspace identity is incorrect: ${JSON.stringify(workspace)}`);
  }
  if (workspace.measurementCount !== "3" || !workspace.hasRevision || !workspace.hasBoundaryLabel || !workspace.hasQuoteAction) {
    throw new Error(`${viewport.name} ${profile} property workspace lost measurements or boundary separation: ${JSON.stringify(workspace)}`);
  }
  if (workspace.scrollWidth > workspace.width + 1) {
    throw new Error(`${viewport.name} ${profile} property workspace has horizontal overflow.`);
  }
  const workspaceScreenshotPath = path.join(outputDir, `property-workspace-${profile}-${viewport.name}.jpg`);
  await page.screenshot({ path: workspaceScreenshotPath, type: "jpeg", quality: 82, fullPage: true });
  const workspaceMap = await page.$(".leaflet-container");
  if (!workspaceMap) throw new Error(`${viewport.name} ${profile} property workspace map was not rendered.`);
  const workspaceMapScreenshotPath = path.join(outputDir, `property-workspace-${profile}-${viewport.name}-map.jpg`);
  await workspaceMap.screenshot({ path: workspaceMapScreenshotPath, type: "jpeg", quality: 86 });
  if (blockedWrites.length || pageErrors.length) {
    throw new Error(`${viewport.name} ${profile} browser had unexpected writes or errors: ${JSON.stringify({ blockedWrites, pageErrors })}`);
  }
  console.log(JSON.stringify({
    viewport: viewport.name,
    profile,
    propertyId: currentProperty.id,
    manualGeometryEntries: 4,
    boundarySeparateFromServices: true,
    layerHideRestorePreservedRevision: true,
    profileMapWidth: profileState.mapWidth,
    profileMapHeight: profileState.mapHeight,
    workspaceMeasurementCount: workspace.measurementCount,
    horizontalOverflow: false,
    pageErrors: 0,
    blockedWrites: 0,
    screenshots: [screenshotPath, profileMapScreenshotPath, workspaceScreenshotPath, workspaceMapScreenshotPath],
  }));
  await page.close();
}

try {
  const loginPage = await browser.newPage();
  const proof = createTestLoginProof("/people");
  const loginUrl = new URL("/api/dev-test-login", previewUrl);
  loginUrl.search = new URLSearchParams({ ...proof, returnTo: "/people" }).toString();
  const loginResponse = await loginPage.goto(loginUrl.toString(), { waitUntil: "domcontentloaded" });
  if (!loginResponse?.ok()) throw new Error(`Development test login returned ${loginResponse?.status() ?? "no response"}.`);
  sessionId = (await loginPage.cookies(previewUrl))
    .find(cookie => cookie.name === SESSION_COOKIE)?.value;
  if (!sessionId) throw new Error("Development test session cookie was not issued.");
  await loginPage.close();

  const businesses = await fixtureApi("/api/businesses") as Array<{ id: number; slug?: string; isActive?: boolean }>;
  const business = businesses.find(item => item.slug === "general_contracting")
    ?? businesses.find(item => item.isActive)
    ?? businesses[0];
  if (!business?.id || !business.slug) throw new Error("No Development business was available for the approved temporary fixtures.");
  businessId = business.id;
  businessSlug = business.slug;
  const geocodedFixtureAddress = await fixtureApi(
    "/api/geocode?street=4710+Frederica+St&city=Owensboro&state=KY&postalcode=42301",
  ) as Array<{ lat?: string; lon?: string }>;
  const geocodedCenter = geocodedFixtureAddress[0];
  if (geocodedCenter && Number.isFinite(Number(geocodedCenter.lat)) && Number.isFinite(Number(geocodedCenter.lon))) {
    geometryCenter = { lat: Number(geocodedCenter.lat), lng: Number(geocodedCenter.lon) };
  }

  const client = await fixtureApi(`/api/clients?businessId=${business.id}`, "POST", {
    businessId: business.id,
    name: clientFixtureName,
    email: `client-${fixtureId}@example.invalid`,
    address: address.street,
    city: address.city,
    state: address.state,
    zip: address.zip,
    notes: "Temporary Development property-profile verification fixture.",
  }) as { id?: number };
  if (!client.id) throw new Error("Temporary Development client was not created.");
  clientId = client.id;

  const prospect = await fixtureApi(`/api/prospects?businessId=${business.id}`, "POST", {
    businessLine: business.slug,
    contactName: prospectFixtureName,
    contactEmail: prospectFixtureEmail,
    address: address.street,
    city: address.city,
    state: address.state,
    zip: address.zip,
    propertyType: "Residential",
    status: "new",
    notes: "Temporary Development property-profile verification fixture.",
  }) as { id?: number };
  if (!prospect.id) throw new Error("Temporary Development prospect was not created.");
  prospectId = prospect.id;

  const createProperty = async (label: string, ownership: { clientId?: number; prospectId?: number }) => {
    const property = await fixtureApi(`/api/aerial-quote/properties?businessId=${business.id}`, "POST", {
      businessId: business.id,
      ...ownership,
      label,
      propertyType: "Residential",
      ...address,
      notes: "Temporary Development UI verification fixture; manual synthetic geometry, not an imagery takeoff.",
    }) as { id?: number };
    if (!property.id) throw new Error(`Temporary Development property ${label} was not created.`);
    propertyFixtures.push({ id: property.id, label });
    const revision = await fixtureApi(
      `/api/aerial-quote/properties/${property.id}/measurement-revisions?businessId=${business.id}`,
      "POST",
      {
        businessId: business.id,
        source: "manual",
        notes: "Temporary synthetic manual geometry for Development verification only.",
        entries: measurementEntries(),
      },
    ) as { id?: number; entries?: Array<{ role?: string; sourceEligibility?: string; geometryMethod?: string; measurementMethod?: string }> };
    if (!revision.id || revision.entries?.length !== 4) throw new Error(`Temporary property ${label} did not retain all four measurement features.`);
    if (revision.entries.some(entry => entry.measurementMethod !== "manual" || entry.sourceEligibility === "verified_for_geometry")) {
      throw new Error(`Temporary property ${label} unexpectedly claimed imagery-derived geometry.`);
    }
    return property.id;
  };
  await createProperty(clientPropertyLabel, { clientId });
  await createProperty(prospectPropertyLabel, { prospectId });

  const viewports = [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "mobile", width: 402, height: 874 },
  ];
  for (const viewport of viewports) {
    await verifyProfileViewport(viewport, "client");
    await verifyProfileViewport(viewport, "prospect");
  }
} finally {
  let cleanupError: unknown;
  try {
    await removeDevelopmentFixtures();
  } catch (error) {
    cleanupError = error;
  }
  try {
    if (sessionId) await deleteSession(sessionId);
  } finally {
    await browser.close();
  }
  if (cleanupError) throw cleanupError;
}
