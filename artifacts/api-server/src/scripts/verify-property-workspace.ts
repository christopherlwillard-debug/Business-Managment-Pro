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
let propertyId: number | undefined;
let businessId: number | undefined;
let fixtureLabel: string | undefined;
let selectedCounts = { revisions: 0, measurements: 0, documents: 0, quotes: 0 };
const fixtureWrites: string[] = [];

async function postDevelopmentFixture(url: string, body: unknown) {
  if (!sessionId) throw new Error("Development test session is not available.");
  const target = new URL(url, previewUrl);
  const allowedPath = target.pathname === "/api/aerial-quote/properties"
    || /^\/api\/aerial-quote\/properties\/\d+\/measurement-revisions$/.test(target.pathname);
  if (target.origin !== previewUrl || target.searchParams.get("businessId") == null || !allowedPath) {
    throw new Error("Refusing an unapproved Development fixture write.");
  }
  const response = await fetch(target, {
    method: "POST",
    headers: {
      cookie: `${SESSION_COOKIE}=${sessionId}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  fixtureWrites.push(`${response.status} ${target.pathname}`);
  const payload = await response.json().catch(() => null) as { id?: number; error?: string } | null;
  if (!response.ok) {
    throw new Error(`Development fixture request failed (${response.status}): ${payload?.error ?? "unknown error"}`);
  }
  return payload;
}

async function removeDevelopmentFixture() {
  if (!fixtureLabel || businessId == null) return;
  const [fixture] = await db.select({ id: propertiesTable.id })
    .from(propertiesTable)
    .where(and(
      eq(propertiesTable.businessId, businessId),
      eq(propertiesTable.label, fixtureLabel),
    ))
    .limit(1);
  if (!fixture) return;
  await db.transaction(async tx => {
    await tx.delete(propertyMeasurementRevisionsTable)
      .where(eq(propertyMeasurementRevisionsTable.propertyId, fixture.id));
    await tx.delete(propertyBusinessAccessTable)
      .where(eq(propertyBusinessAccessTable.propertyId, fixture.id));
    await tx.delete(propertiesTable).where(and(
      eq(propertiesTable.id, fixture.id),
      eq(propertiesTable.businessId, businessId!),
      eq(propertiesTable.label, fixtureLabel!),
    ));
  });
  const [remaining] = await db.select({ id: propertiesTable.id })
    .from(propertiesTable)
    .where(and(
      eq(propertiesTable.businessId, businessId),
      eq(propertiesTable.label, fixtureLabel),
    ))
    .limit(1);
  if (remaining) throw new Error("Temporary Development fixture cleanup could not be verified.");
  console.log(JSON.stringify({ developmentFixture: "removed", fixtureWrites }));
}

function blockWrites(page: Awaited<ReturnType<typeof browser.newPage>>) {
  const blockedWrites: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error instanceof Error ? error.message : String(error)));
  void page.setRequestInterception(true);
  page.on("request", request => {
    if (["GET", "HEAD", "OPTIONS"].includes(request.method().toUpperCase())) {
      void request.continue();
    } else {
      blockedWrites.push(`${request.method()} ${new URL(request.url()).pathname}`);
      void request.abort("blockedbyclient");
    }
  });
  return { blockedWrites, pageErrors };
}

try {
  const loginPage = await browser.newPage();
  const proof = createTestLoginProof("/aerial-quote");
  const loginUrl = new URL("/api/dev-test-login", previewUrl);
  loginUrl.search = new URLSearchParams({ ...proof, returnTo: "/aerial-quote" }).toString();
  const loginResponse = await loginPage.goto(loginUrl.toString(), { waitUntil: "domcontentloaded" });
  if (!loginResponse?.ok()) {
    throw new Error(`Development test login returned ${loginResponse?.status() ?? "no response"}.`);
  }
  sessionId = (await loginPage.cookies(previewUrl)).find(cookie => cookie.name === SESSION_COOKIE)?.value;
  if (!sessionId) throw new Error("Development test session cookie was not issued.");
  await loginPage.close();

  const probePage = await browser.newPage();
  await probePage.setCookie({ name: SESSION_COOKIE, value: sessionId, url: previewUrl, httpOnly: true, sameSite: "Lax" });
  const probeRequests = blockWrites(probePage);
  let propertiesUrl: string | undefined;
  probePage.on("request", request => {
    if (request.method().toUpperCase() !== "GET") return;
    if (new URL(request.url()).pathname === "/api/aerial-quote/properties") propertiesUrl = request.url();
  });
  await probePage.goto(`${previewUrl}/aerial-quote`, { waitUntil: "domcontentloaded" });
  await probePage.waitForSelector("h1", { timeout: 30000 });
  for (let attempt = 0; attempt < 40 && !propertiesUrl; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!propertiesUrl) throw new Error("The signed-in preview did not request the Development property list.");

  const propertiesResult = await probePage.evaluate(async url => {
    const response = await fetch(url, { credentials: "include" });
    return { status: response.status, records: response.ok ? await response.json() : [] };
  }, propertiesUrl);
  let propertyRecords = propertiesResult.status === 200 && Array.isArray(propertiesResult.records)
    ? propertiesResult.records as Array<{ id: number; businessId: number; accessPermission?: string; [key: string]: unknown }>
    : [];
  if (propertyRecords.length === 0) {
    const businessesResult = await probePage.evaluate(async () => {
      const response = await fetch("/api/businesses", { credentials: "include" });
      return { status: response.status, records: response.ok ? await response.json() : [] };
    });
    const businesses = businessesResult.status === 200 && Array.isArray(businessesResult.records)
      ? businessesResult.records as Array<{ id: number; slug?: string; isActive?: boolean }>
      : [];
    const business = businesses.find(candidate => candidate.slug === "general_contracting")
      ?? businesses.find(candidate => candidate.isActive)
      ?? businesses[0];
    if (!business) throw new Error("No Development business was available for the approved temporary fixture.");
    businessId = business.id;
    fixtureLabel = `TEMP QA PROPERTY ${randomUUID()}`;
    const property = await postDevelopmentFixture(
      `/api/aerial-quote/properties?businessId=${business.id}`,
      {
        businessId: business.id,
        label: fixtureLabel,
        propertyType: "Commercial",
        street: "4710 Frederica St",
        city: "Owensboro",
        state: "KY",
        zip: "42301",
        notes: "Temporary Development visual QA fixture; automatically removed after screenshots.",
      },
    );
    if (!property?.id) throw new Error("Development property fixture was not created.");
    propertyId = property.id;
    const revision = await postDevelopmentFixture(
      `/api/aerial-quote/properties/${property.id}/measurement-revisions?businessId=${business.id}`,
      {
        businessId: business.id,
        source: "manual",
        notes: "Temporary visual QA measurement; automatically removed after screenshots.",
        entries: [{
          label: "Front lawn",
          category: "Lawn / Grass",
          kind: "area",
          quantity: 4200,
          unit: "sq_ft",
          color: "#71af54",
          measurementMethod: "manual",
          geometryMethod: "manual",
          notes: "Temporary visual QA measurement.",
        }],
      },
    );
    if (!revision?.id) throw new Error("Development measurement fixture was not created.");
    propertyRecords = [{
      ...property,
      id: property.id,
      businessId: business.id,
      accessPermission: "manage",
    }];
  }
  if (propertyRecords.length === 0) {
    throw new Error(`No accessible Development property records were returned (initial HTTP ${propertiesResult.status}).`);
  }

  const candidates = propertyRecords.slice(0, 40);
  const estimateQuery = new URL(propertiesUrl);
  estimateQuery.pathname = "/api/estimates";
  const estimateUrl = new URLSearchParams({ businessId: String(candidates[0]?.businessId ?? "") });
  estimateQuery.search = estimateUrl.toString();
  const estimatesResult = await probePage.evaluate(async url => {
    const response = await fetch(url, { credentials: "include" });
    return { status: response.status, records: response.ok ? await response.json() : [] };
  }, estimateQuery.toString());
  const estimates = estimatesResult.status === 200 && Array.isArray(estimatesResult.records) ? estimatesResult.records : [];

  let best: { propertyId: number; businessId: number; score: number; counts: typeof selectedCounts } | undefined;
  for (const property of candidates) {
    const revisionUrl = new URL(`/api/aerial-quote/properties/${property.id}/measurement-revisions`, previewUrl);
    revisionUrl.searchParams.set("businessId", String(property.businessId));
    const documentsUrl = new URL(`/api/aerial-quote/properties/${property.id}/reference-documents`, previewUrl);
    documentsUrl.searchParams.set("businessId", String(property.businessId));
    const result = await probePage.evaluate(async urls => {
      const [revisionsResponse, documentsResponse] = await Promise.all([
        fetch(urls.revisions, { credentials: "include" }),
        fetch(urls.documents, { credentials: "include" }),
      ]);
      return {
        revisions: revisionsResponse.ok ? await revisionsResponse.json() : [],
        documents: documentsResponse.ok ? await documentsResponse.json() : [],
      };
    }, { revisions: revisionUrl.toString(), documents: documentsUrl.toString() });
    const revisions = Array.isArray(result.revisions) ? result.revisions : [];
    const measurements = revisions.reduce((total: number, revision: { entries?: unknown[] }) => total + (revision.entries?.length ?? 0), 0);
    const documents = Array.isArray(result.documents)
      ? result.documents.filter((document: { status?: string }) => document.status === "available").length
      : 0;
    const quotes = estimates.filter((estimate: { propertyId?: number; template?: string }) =>
      estimate.propertyId === property.id && estimate.template !== "Aerial Quote Work in Progress",
    ).length;
    const counts = { revisions: revisions.length, measurements, documents, quotes };
    const score = (property.accessPermission === "manage" ? 1000 : 0)
      + revisions.length * 100
      + Math.min(measurements, 20) * 5
      + Math.min(documents, 5) * 3
      + Math.min(quotes, 5) * 2;
    if (!best || score > best.score) best = { propertyId: property.id, businessId: property.businessId, score, counts };
  }
  await probePage.close();
  if (!best) throw new Error("No Development property could be selected.");
  propertyId = best.propertyId;
  businessId = best.businessId;
  selectedCounts = best.counts;

  for (const viewport of [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "mobile", width: 402, height: 874 },
  ]) {
    const page = await browser.newPage();
    await page.setViewport({
      width: viewport.width,
      height: viewport.height,
      ...(viewport.name === "mobile" ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}),
    });
    await page.evaluateOnNewDocument(id => localStorage.setItem("buildpro_selection_mode", String(id)), businessId);
    await page.setCookie({ name: SESSION_COOKIE, value: sessionId, url: previewUrl, httpOnly: true, sameSite: "Lax" });
    const { blockedWrites, pageErrors } = blockWrites(page);
    await page.goto(`${previewUrl}/properties/${propertyId}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="property-header"]', { timeout: 30000 });
    await page.waitForSelector(".leaflet-container", { timeout: 30000 });
    await new Promise(resolve => setTimeout(resolve, 1000));
    const layout = await page.evaluate(() => {
      const map = document.querySelector<HTMLElement>(".leaflet-container");
      const main = document.querySelector<HTMLElement>(".property-workspace");
      const content = document.querySelector<HTMLElement>(".pw-layout");
      const inventory = document.querySelector<HTMLElement>('[aria-label="Saved measurement inventory"]');
      return {
        authenticated: Boolean(document.querySelector('[data-testid="property-name"]')),
        viewportWidth: innerWidth,
        mapWidth: Math.round(map?.getBoundingClientRect().width ?? 0),
        mapHeight: Math.round(map?.getBoundingClientRect().height ?? 0),
        inventoryVisible: Boolean(inventory),
        columns: content ? getComputedStyle(content).gridTemplateColumns.split(" ").length : 0,
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1
          || (main?.scrollWidth ?? 0) > (main?.clientWidth ?? 0) + 1,
      };
    });
    const screenshotPath = path.join(outputDir, `property-workspace-${viewport.name}.jpg`);
    await page.screenshot({ path: screenshotPath, type: "jpeg", quality: 82, fullPage: true });
    let editingBehavior = {
      openedMeasurementEditor: false,
      addedManualRow: false,
      touchTargetsAtLeast44px: false,
      confirmedUnsavedGuard: false,
    };
    if (viewport.name === "mobile") {
      await page.click('[data-testid="button-measure-property"]');
      await page.waitForSelector('[data-testid="button-add-measurement"]', { timeout: 5000 });
      editingBehavior.openedMeasurementEditor = true;
      const beforeRows = await page.$$eval('[data-testid^="measurement-row-"]', rows => rows.length);
      await page.$eval('[data-testid="button-add-measurement"]', element => element.scrollIntoView({ block: "center" }));
      const addButtonPoint = await page.$eval('[data-testid="button-add-measurement"]', element => {
        const bounds = element.getBoundingClientRect();
        return { x: Math.round(bounds.left + bounds.width / 2), y: Math.round(bounds.top + bounds.height / 2) };
      });
      await page.touchscreen.tap(addButtonPoint.x, addButtonPoint.y);
      await page.waitForSelector(`[data-testid="input-measurement-name-${beforeRows}"]`, { timeout: 5000 });
      const afterRows = await page.$$eval('[data-testid^="measurement-row-"]', rows => rows.length);
      editingBehavior.addedManualRow = afterRows === beforeRows + 1;
      const touchTargetHeights = await page.evaluate(() =>
        ["button-measure-property", "button-add-measurement", "button-cancel-revision", "button-save-revision"]
          .map(testId => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.getBoundingClientRect().height ?? 0),
      );
      editingBehavior.touchTargetsAtLeast44px = touchTargetHeights.every(height => height >= 44);
      let promptDismissed = false;
      page.once("dialog", async dialog => {
        if (dialog.type() === "confirm") {
          promptDismissed = true;
          await dialog.dismiss();
        }
      });
      await page.click('[data-testid="button-cancel-revision"]');
      await new Promise(resolve => setTimeout(resolve, 150));
      editingBehavior.confirmedUnsavedGuard = promptDismissed;
    }
    const passed = layout.authenticated
      && layout.inventoryVisible
      && layout.mapWidth >= (viewport.name === "mobile" ? 320 : 500)
      && layout.mapHeight >= (viewport.name === "mobile" ? 260 : 320)
      && !layout.horizontalOverflow
      && blockedWrites.length === 0
      && pageErrors.length === 0
      && (viewport.name !== "mobile" || Object.values(editingBehavior).every(Boolean));
    if (!passed) throw new Error(`${viewport.name} workspace verification failed: ${JSON.stringify({ layout, editingBehavior, blockedWrites, pageErrors })}`);
    console.log(JSON.stringify({
      viewport: viewport.name,
      ...layout,
      developmentData: selectedCounts,
      writesBlocked: blockedWrites.length,
      pageErrors: pageErrors.length,
      ...(viewport.name === "mobile" ? editingBehavior : {}),
      screenshotPath,
    }));
    await page.close();
  }
} finally {
  let cleanupError: unknown;
  try {
    await removeDevelopmentFixture();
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
