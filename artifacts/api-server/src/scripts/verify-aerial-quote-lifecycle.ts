import { mkdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  estimateQuoteEventsTable,
  estimatesTable,
  propertiesTable,
  propertyBusinessAccessTable,
  propertyMeasurementRevisionsTable,
  servicePricingProfileVersionsTable,
} from "@workspace/db";
import { createTestLoginProof, deleteSession, SESSION_COOKIE } from "../lib/auth.js";
import { launchBrowser } from "../lib/launchBrowser.js";

const previewUrl = process.env.AERIAL_QUOTE_PREVIEW_URL?.replace(/\/+$/, "");
if (!previewUrl || !/^https:\/\/[^/]+\.replit\.dev$/.test(previewUrl)) {
  throw new Error("A Development preview URL ending in .replit.dev is required.");
}

const outputDir = path.resolve(process.cwd(), "../../generated-artifacts");
await mkdir(outputDir, { recursive: true });

const browser = await launchBrowser();
let sessionId: string | undefined;
let businessId: number | undefined;
let fixtureLabel: string | undefined;
let propertyId: number | undefined;
let revisionId: number | undefined;
let estimateId: number | undefined;
const profileIds: number[] = [];
const fixtureWrites: string[] = [];

function allowedFixtureWrite(pathname: string) {
  return pathname === "/api/aerial-quote/properties"
    || pathname === "/api/aerial-quote/pricing-profiles"
    || pathname === "/api/aerial-quote/work-in-progress"
    || (propertyId != null
      && pathname === `/api/aerial-quote/properties/${propertyId}/measurement-revisions`);
}

async function fixtureApi(path: string, method = "GET", body?: unknown) {
  if (!sessionId) throw new Error("Development test session is not available.");
  const target = new URL(path, previewUrl);
  if (target.origin !== previewUrl || !target.pathname.startsWith("/api/")) {
    throw new Error("Refusing a request outside the Development preview API.");
  }
  if (!["GET", "HEAD"].includes(method) && !(method === "POST" && allowedFixtureWrite(target.pathname))) {
    throw new Error(`Refusing an unapproved Development fixture write to ${target.pathname}.`);
  }
  const response = await fetch(target, {
    method,
    headers: {
      cookie: `${SESSION_COOKIE}=${sessionId}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => null) as any;
  if (method === "POST") fixtureWrites.push(`${response.status} ${target.pathname}`);
  if (!response.ok) {
    throw new Error(`Development fixture request failed (${response.status}): ${payload?.error ?? target.pathname}`);
  }
  return payload;
}

async function removeDevelopmentFixture() {
  if (estimateId || revisionId || propertyId || profileIds.length) {
    await db.transaction(async tx => {
      if (estimateId) {
        await tx.delete(estimateQuoteEventsTable)
          .where(eq(estimateQuoteEventsTable.estimateId, estimateId!));
        await tx.delete(estimatesTable).where(eq(estimatesTable.id, estimateId!));
      }
      if (profileIds.length) {
        await tx.delete(servicePricingProfileVersionsTable)
          .where(inArray(servicePricingProfileVersionsTable.id, profileIds));
      }
      if (revisionId) {
        await tx.delete(propertyMeasurementRevisionsTable)
          .where(eq(propertyMeasurementRevisionsTable.id, revisionId!));
      }
      if (propertyId) {
        await tx.delete(propertyBusinessAccessTable)
          .where(eq(propertyBusinessAccessTable.propertyId, propertyId!));
        await tx.delete(propertiesTable).where(eq(propertiesTable.id, propertyId!));
      }
    });
  }
  if (businessId && fixtureLabel) {
    const remaining = await db.select({ id: propertiesTable.id })
      .from(propertiesTable)
      .where(and(
        eq(propertiesTable.businessId, businessId),
        eq(propertiesTable.label, fixtureLabel),
      ))
      .limit(1);
    if (remaining.length) throw new Error("Temporary Development property cleanup could not be verified.");
  }
  console.log(JSON.stringify({
    developmentFixture: "removed",
    writes: fixtureWrites.length,
    quoteEventsCreated: 0,
  }));
}

async function addControlledWriteInterception(page: Awaited<ReturnType<typeof browser.newPage>>) {
  const blockedWrites: string[] = [];
  const allowedDraftSaves: Array<{ estimateId?: number; title?: string }> = [];
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error instanceof Error ? error.message : String(error)));
  await page.setRequestInterception(true);
  page.on("request", request => {
    const method = request.method().toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) {
      void request.continue();
      return;
    }
    const pathname = new URL(request.url()).pathname;
    const body = (() => {
      try { return JSON.parse(request.postData() ?? "{}"); } catch { return {}; }
    })();
    const isUpdateOfFixture = method === "POST"
      && pathname === "/api/aerial-quote/work-in-progress"
      && Number(body.estimateId) === estimateId;
    const isCompletionOfFixture = method === "POST"
      && estimateId != null
      && pathname === `/api/aerial-quote/work-in-progress/${estimateId}/complete`;
    if (isUpdateOfFixture) {
      allowedDraftSaves.push({ estimateId: Number(body.estimateId), title: body.title });
      void request.continue();
    } else if (isCompletionOfFixture) {
      void request.continue();
    } else {
      blockedWrites.push(`${method} ${pathname}`);
      void request.abort("blockedbyclient");
    }
  });
  return { blockedWrites, allowedDraftSaves, pageErrors };
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function openReadOnlyQuoteCenter(viewport: { width: number; height: number; mobile?: boolean }) {
  const page = await browser.newPage();
  await page.setViewport({
    width: viewport.width,
    height: viewport.height,
    ...(viewport.mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}),
  });
  await page.setCookie({ name: SESSION_COOKIE, value: sessionId!, url: previewUrl!, httpOnly: true, sameSite: "Lax" });
  await page.evaluateOnNewDocument(id => localStorage.setItem("buildpro_selection_mode", String(id)), businessId);
  const blockedWrites: string[] = [];
  await page.setRequestInterception(true);
  page.on("request", request => {
    if (["GET", "HEAD", "OPTIONS"].includes(request.method().toUpperCase())) {
      void request.continue();
    } else {
      blockedWrites.push(`${request.method()} ${new URL(request.url()).pathname}`);
      void request.abort("blockedbyclient");
    }
  });
  await page.goto(`${previewUrl}/estimates`, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForFunction(() => document.querySelector("h1")?.textContent?.trim() === "Quotes", { timeout: 30000 });
  return { page, blockedWrites };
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
  sessionId = (await loginPage.cookies(previewUrl))
    .find(cookie => cookie.name === SESSION_COOKIE)?.value;
  if (!sessionId) throw new Error("Development test session cookie was not issued.");
  await loginPage.close();

  const businesses = await fixtureApi("/api/businesses") as Array<{
    id: number;
    slug?: string;
    isActive?: boolean;
  }>;
  const business = businesses.find(item => item.slug === "general_contracting")
    ?? businesses.find(item => item.isActive)
    ?? businesses[0];
  if (!business?.id) throw new Error("No Development business was available for the approved temporary fixture.");
  businessId = business.id;
  fixtureLabel = `TEMP QUOTE QA ${randomUUID()}`;

  const property = await fixtureApi(`/api/aerial-quote/properties?businessId=${businessId}`, "POST", {
    businessId,
    label: fixtureLabel,
    propertyType: "Residential",
    street: "100 Temporary QA Lane",
    city: "Owensboro",
    state: "KY",
    zip: "42301",
    notes: "Temporary Development quote verification fixture; removed after test.",
  });
  propertyId = Number(property.id);
  assert(Number.isSafeInteger(propertyId) && propertyId > 0, "Development property fixture was not created.");

  const revision = await fixtureApi(
    `/api/aerial-quote/properties/${propertyId}/measurement-revisions?businessId=${businessId}`,
    "POST",
    {
      businessId,
      source: "manual",
      notes: "Temporary Development quote verification measurement.",
      entries: [{
        label: "Front lawn",
        category: "Lawn",
        kind: "area",
        quantity: 4200,
        unit: "sq_ft",
        color: "#71af54",
        measurementMethod: "manual",
        geometryMethod: "manual",
      }],
    },
  );
  revisionId = Number(revision.id);
  assert(Number.isSafeInteger(revisionId) && revisionId > 0, "Development measurement revision was not created.");

  const rules = (label: string, amount: number, category: string) => ({
    components: [{
      label,
      category,
      basis: "customer_rate",
      chargeType: "per_unit",
      amount,
      measurementCategory: "Lawn",
      kind: "area",
      unit: "sq_ft",
    }],
    marginMode: "none",
    marginPercent: 0,
    minimumCharge: 0,
    quantityRounding: { mode: "none", increment: 1 },
  });
  const createProfile = async (serviceKey: string, displayName: string, pricingRules: unknown) => {
    const profile = await fixtureApi(`/api/aerial-quote/pricing-profiles?businessId=${businessId}`, "POST", {
      businessId,
      serviceKey,
      displayName,
      rules: pricingRules,
    });
    profileIds.push(Number(profile.id));
    return profile as { id: number; version: number };
  };
  await createProfile("lawn_mowing", "Temporary lawn rate v1", rules("Older lawn rate", 0.01, "lawn_mowing"));
  const lawnV2 = await createProfile("lawn_mowing", "Temporary lawn rate v2", rules("Weekly mowing", 0.05, "lawn_mowing"));
  const landscapeV1 = await createProfile("landscaping", "Temporary landscaping rate v1", rules("Landscape care", 0.03, "landscaping"));
  assert(lawnV2.version === 2 && landscapeV1.version === 1, "The test profiles did not produce distinct service versions.");

  const title = `TEMP Multi-service quote ${randomUUID().slice(0, 8)}`;
  const workInProgress = await fixtureApi(
    `/api/aerial-quote/work-in-progress?businessId=${businessId}`,
    "POST",
    {
      businessId,
      propertyId,
      clientId: null,
      prospectId: null,
      title,
      measurementRevisionId: revisionId,
      measurementSource: "manual",
      measurementEntries: revision.entries,
      measurementNotes: null,
      services: [
        { serviceKey: "lawn_mowing", profileVersion: lawnV2.version },
        { serviceKey: "landscaping", profileVersion: landscapeV1.version },
      ],
      draftState: {
        measurementDirty: false,
        showPropertyForm: false,
        isEditingProperty: false,
        propertyForm: {
          label: fixtureLabel,
          street: "100 Temporary QA Lane",
          city: "Owensboro",
          state: "KY",
          zip: "42301",
          clientId: "",
          notes: "",
        },
      },
    },
  );
  estimateId = Number(workInProgress.id);
  assert(Number.isSafeInteger(estimateId) && estimateId > 0, "Aerial Quote WIP fixture was not created.");
  assert(workInProgress.template === "Aerial Quote Work in Progress", "The saved estimate was not marked as Work in Progress.");
  assert(workInProgress.total === 336, `Expected server-calculated total 336, received ${workInProgress.total}.`);
  assert(workInProgress.lineItems?.length === 2, "The combined WIP quote does not contain two service line items.");
  const serverResume = await fixtureApi(`/api/aerial-quote/work-in-progress/${estimateId}?businessId=${businessId}`);
  assert(
    serverResume.draftState?.propertyId === propertyId
      && serverResume.draftState?.measurementRevisionId === revisionId
      && serverResume.draftState?.services?.length === 2,
    "Server resume did not restore the property, measurement revision, and service selections.",
  );

  const ownerCookie = `${SESSION_COOKIE}=${sessionId}`;
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 980 });
  await page.setCookie({ name: SESSION_COOKIE, value: sessionId, url: previewUrl, httpOnly: true, sameSite: "Lax" });
  await page.evaluateOnNewDocument(id => localStorage.setItem("buildpro_selection_mode", String(id)), businessId);
  const desktopGuard = await addControlledWriteInterception(page);
  await page.goto(`${previewUrl}/aerial-quote?estimateId=${estimateId}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[aria-label="Work in Progress name"]', { timeout: 30000 });
  await page.waitForFunction(
    () => document.body.innerText.includes("Work in Progress · All changes saved"),
    { timeout: 30000 },
  );
  const desktopResume = await page.evaluate(() => {
    const summary = document.querySelector<HTMLElement>('[aria-label="Quote summary"]');
    const titleInput = document.querySelector<HTMLInputElement>('input[aria-label="Work in Progress name"]');
    return {
      title: titleInput?.value ?? "",
      summary: summary?.innerText ?? "",
      body: document.body.innerText,
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
  assert(desktopResume.title === title, "Desktop did not restore the Work in Progress title.");
  assert(desktopResume.body.includes(fixtureLabel) && desktopResume.body.includes("100 Temporary QA Lane"), "Desktop did not restore the saved property selection.");
  assert(desktopResume.body.includes("Lawn Mowing") && desktopResume.body.includes("Landscaping"), "Desktop did not restore both service selections.");
  assert(desktopResume.summary.includes("$336.00"), "Desktop did not display the saved combined server total.");
  assert(desktopResume.scrollWidth <= desktopResume.width + 1, "Desktop quote layout has horizontal overflow.");
  await page.screenshot({
    path: path.join(outputDir, "aerial-quote-lifecycle-desktop-resume.jpg"),
    type: "jpeg",
    quality: 82,
    fullPage: true,
  });

  const cookieHeader = { cookie: ownerCookie };
  const pdfGuard = await fetch(
    new URL(`/api/estimates/${estimateId}/pdf?businessId=${businessId}`, previewUrl),
    { headers: cookieHeader },
  );
  assert(pdfGuard.status === 409, `Unfinished quote PDF guard returned ${pdfGuard.status}, expected 409.`);
  const authorizationGuard = await fetch(
    new URL(`/api/estimates/${estimateId}/quote-events/work-authorization?businessId=${businessId}`, previewUrl),
    {
      method: "POST",
      headers: { ...cookieHeader, "content-type": "application/json" },
      body: JSON.stringify({ businessId }),
    },
  );
  assert(authorizationGuard.status === 409, `Work authorization guard returned ${authorizationGuard.status}, expected 409.`);

  const mobilePage = await browser.newPage();
  await mobilePage.setViewport({ width: 402, height: 874, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await mobilePage.setCookie({ name: SESSION_COOKIE, value: sessionId, url: previewUrl, httpOnly: true, sameSite: "Lax" });
  await mobilePage.evaluateOnNewDocument(id => localStorage.setItem("buildpro_selection_mode", String(id)), businessId);
  const mobileGuard = await addControlledWriteInterception(mobilePage);
  await mobilePage.goto(`${previewUrl}/aerial-quote?estimateId=${estimateId}`, { waitUntil: "domcontentloaded" });
  await mobilePage.waitForSelector('input[aria-label="Work in Progress name"]', { timeout: 30000 });
  await mobilePage.waitForFunction(
    () => document.body.innerText.includes("Work in Progress · All changes saved"),
    { timeout: 30000 },
  );
  const mobileResume = await mobilePage.evaluate(() => ({
    body: document.body.innerText,
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    summaryWidth: document.querySelector<HTMLElement>('[aria-label="Quote summary"]')?.getBoundingClientRect().width ?? 0,
  }));
  assert(mobileResume.body.includes("Lawn Mowing") && mobileResume.body.includes("Landscaping"), "Mobile did not restore both service selections.");
  assert(mobileResume.body.includes(fixtureLabel) && mobileResume.body.includes("100 Temporary QA Lane"), "Mobile did not restore the saved property selection.");
  assert(mobileResume.body.includes("$336.00"), "Mobile did not display the saved combined total.");
  assert(mobileResume.scrollWidth <= mobileResume.width + 1, "Mobile quote layout has horizontal overflow.");
  await mobilePage.screenshot({
    path: path.join(outputDir, "aerial-quote-lifecycle-mobile-resume.jpg"),
    type: "jpeg",
    quality: 82,
    fullPage: true,
  });
  assert(mobileGuard.blockedWrites.length === 0, `Mobile triggered an unapproved write: ${mobileGuard.blockedWrites.join(", ")}`);
  assert(mobileGuard.pageErrors.length === 0, `Mobile browser errors: ${mobileGuard.pageErrors.join(" | ")}`);

  const renamedTitle = `${title} renamed`;
  await page.$eval(
    'input[aria-label="Work in Progress name"]',
    (input, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    },
    renamedTitle,
  );
  await page.waitForFunction(
    expectedTitle => (document.querySelector<HTMLInputElement>('input[aria-label="Work in Progress name"]')?.value ?? "") === expectedTitle,
    { timeout: 5000 },
    renamedTitle,
  );
  let savedDraft: any = null;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    savedDraft = await fixtureApi(`/api/aerial-quote/work-in-progress/${estimateId}?businessId=${businessId}`);
    if (savedDraft.title === renamedTitle) break;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  assert(
    savedDraft?.id === estimateId && savedDraft.title === renamedTitle,
    `Rename did not autosave to the original draft. Blocked writes: ${desktopGuard.blockedWrites.join(", ") || "none"}`,
  );
  const currentDrafts = await fixtureApi(`/api/aerial-quote/work-in-progress?businessId=${businessId}`);
  const matchingDrafts = currentDrafts.filter((item: { id: number }) => item.id === estimateId);
  assert(matchingDrafts.length === 1, `Expected one resumable draft, found ${matchingDrafts.length}.`);
  assert(matchingDrafts[0].title === renamedTitle, "The renamed draft was not retained in the WIP list.");

  const completionResponsePromise = page.waitForResponse(response =>
    response.request().method() === "POST"
      && new URL(response.url()).pathname === `/api/aerial-quote/work-in-progress/${estimateId}/complete`,
  { timeout: 20000 });
  await page.evaluate(() => {
    const button = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
      .find(candidate => candidate.textContent?.trim() === "Create Estimate");
    if (!button || button.disabled) throw new Error("Create Estimate is unavailable after the draft was saved.");
    button.click();
  });
  const completionResponse = await completionResponsePromise;
  assert(completionResponse.ok(), `Creating the estimate returned ${completionResponse.status()}.`);
  await page.waitForFunction(() => document.body.innerText.includes("Estimate ready for review"), { timeout: 20000 });

  const standardDraft = await fixtureApi(`/api/aerial-quote/estimates/${estimateId}?businessId=${businessId}`);
  assert(standardDraft.template === "Aerial Quote" && standardDraft.status === "draft", "The prepared quote did not become a normal Quote Center draft.");
  assert(
    standardDraft.propertyId === propertyId && standardDraft.measurementRevisionId === revisionId,
    "The Quote Center estimate did not retain its property and immutable measurement revision.",
  );
  assert(standardDraft.total === 336 && standardDraft.lineItems?.length === 2, "The completed estimate lost its combined total or service lines.");
  assert(
    standardDraft.services?.some((service: any) => service.serviceKey === "lawn_mowing" && service.profileVersion === 2)
      && standardDraft.services?.some((service: any) => service.serviceKey === "landscaping" && service.profileVersion === 1),
    "The Quote Center draft did not retain both exact pricing profile versions.",
  );
  const remainingWip = await fixtureApi(`/api/aerial-quote/work-in-progress?businessId=${businessId}`);
  assert(!remainingWip.some((item: { id: number }) => item.id === estimateId), "The completed quote is still listed as Work in Progress.");
  const fixtureWip = remainingWip.filter((item: any) =>
    item.draftState?.propertyForm?.label === fixtureLabel
    || item.draftState?.propertyForm?.street === "100 Temporary QA Lane",
  );
  assert(fixtureWip.length === 0, `Completing the quote created an unexpected replacement draft (${fixtureWip.length}).`);

  const quoteList = await fixtureApi(`/api/estimates?businessId=${businessId}`) as Array<any>;
  const quoteCenterRows = quoteList.filter(item => item.id === estimateId);
  assert(quoteCenterRows.length === 1, "Quote Center did not contain exactly one prepared estimate.");
  assert(
    quoteCenterRows[0].template === "Aerial Quote"
      && quoteCenterRows[0].status === "draft"
      && Number(quoteCenterRows[0].total) === 336
      && quoteCenterRows[0].lineItems?.length === 2,
    "Quote Center did not receive the combined customer-ready draft.",
  );
  assert(
    new Set(quoteCenterRows[0].lineItems.map((line: any) => line.category)).size === 2,
    "Quote Center API did not retain both service categories on the line items.",
  );
  const quoteEvents = await db.select({ id: estimateQuoteEventsTable.id })
    .from(estimateQuoteEventsTable)
    .where(eq(estimateQuoteEventsTable.estimateId, estimateId));
  assert(quoteEvents.length === 0, "Preparing the quote created a customer decision or work authorization event.");

  const quoteCenterDesktopSession = await openReadOnlyQuoteCenter({ width: 1440, height: 980 });
  const quoteCenterDesktopPage = quoteCenterDesktopSession.page;
  try {
    await quoteCenterDesktopPage.waitForFunction(expectedTitle => document.body.innerText.includes(expectedTitle), { timeout: 20000 }, renamedTitle);
  } catch {
    const state = await quoteCenterDesktopPage.evaluate(() => ({
      path: location.pathname,
      heading: document.querySelector("h1")?.textContent?.trim() ?? "",
      body: document.body.innerText.slice(0, 1800),
    }));
    console.log(JSON.stringify({ quoteCenterDesktopDebug: state }));
    throw new Error("Prepared quote did not appear in the desktop Quotes page.");
  }
  await quoteCenterDesktopPage.click(`[data-testid="row-quote-${estimateId}"]`);
  const quoteCenterDesktop = await quoteCenterDesktopPage.evaluate(expectedTitle => {
    const title = Array.from(document.querySelectorAll<HTMLElement>("h3"))
      .find(candidate => candidate.innerText.includes(expectedTitle));
    const card = title?.closest<HTMLElement>(".bg-card");
    return {
      body: document.body.innerText,
      row: card?.innerText ?? "",
      serviceCount: document.querySelector('[data-testid="selected-quote-service-count"]')?.textContent?.trim() ?? "",
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  }, renamedTitle);
  assert(quoteCenterDesktop.body.includes("Quotes"), "The existing Quotes / Quote Center page did not load.");
  assert(/\bdraft\b/i.test(quoteCenterDesktop.row), "The prepared estimate is not shown as a draft in Quote Center.");
  assert(!quoteCenterDesktop.row.includes("Work in Progress"), "The prepared estimate is still labeled as Work in Progress in Quote Center.");
  assert(quoteCenterDesktop.serviceCount === "2", `Quote Center showed ${quoteCenterDesktop.serviceCount || "no"} services instead of two.`);
  assert(quoteCenterDesktop.scrollWidth <= quoteCenterDesktop.width + 1, "Desktop Quote Center has horizontal overflow.");
  assert(quoteCenterDesktopSession.blockedWrites.length === 0, `Desktop Quote Center triggered writes: ${quoteCenterDesktopSession.blockedWrites.join(", ")}`);
  await quoteCenterDesktopPage.screenshot({
    path: path.join(outputDir, "aerial-quote-lifecycle-desktop-quote-center.jpg"),
    type: "jpeg",
    quality: 82,
    fullPage: true,
  });

  const quoteCenterMobileSession = await openReadOnlyQuoteCenter({ width: 402, height: 874, mobile: true });
  const quoteCenterMobilePage = quoteCenterMobileSession.page;
  await quoteCenterMobilePage.waitForFunction(expectedTitle => document.body.innerText.includes(expectedTitle), { timeout: 30000 }, renamedTitle);
  await quoteCenterMobilePage.click(`[data-testid="row-quote-${estimateId}"]`);
  const quoteCenterMobile = await quoteCenterMobilePage.evaluate(() => ({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    quoteVisible: document.body.innerText.includes("Quotes"),
    serviceCount: document.querySelector('[data-testid="selected-quote-service-count"]')?.textContent?.trim() ?? "",
  }));
  assert(quoteCenterMobile.quoteVisible, "Mobile Quote Center did not load.");
  assert(quoteCenterMobile.serviceCount === "2", `Mobile Quote Center showed ${quoteCenterMobile.serviceCount || "no"} services instead of two.`);
  assert(quoteCenterMobile.scrollWidth <= quoteCenterMobile.width + 1, "Mobile Quote Center has horizontal overflow.");
  assert(quoteCenterMobileSession.blockedWrites.length === 0, `Mobile Quote Center triggered writes: ${quoteCenterMobileSession.blockedWrites.join(", ")}`);
  await quoteCenterMobilePage.screenshot({
    path: path.join(outputDir, "aerial-quote-lifecycle-mobile-quote-center.jpg"),
    type: "jpeg",
    quality: 82,
    fullPage: true,
  });

  assert(desktopGuard.blockedWrites.length === 0, `Desktop triggered an unapproved write: ${desktopGuard.blockedWrites.join(", ")}`);
  assert(desktopGuard.allowedDraftSaves.every(save => save.estimateId === estimateId), "Aerial Quote created a duplicate draft during autosave.");
  assert(desktopGuard.allowedDraftSaves.length > 0, "The renamed draft did not autosave through the existing estimate.");
  assert(desktopGuard.pageErrors.length === 0, `Desktop browser errors: ${desktopGuard.pageErrors.join(" | ")}`);
  console.log(JSON.stringify({
    developmentOnly: true,
    resumedDraftId: estimateId,
    serviceProfileVersions: [
      { service: "lawn_mowing", version: lawnV2.version },
      { service: "landscaping", version: landscapeV1.version },
    ],
    serverTotal: 336,
    wipPdfBlocked: pdfGuard.status === 409,
    workAuthorizationBlocked: authorizationGuard.status === 409,
    quoteCenterDraft: true,
    customerEventsCreated: quoteEvents.length,
    desktop: { width: desktopResume.width, horizontalOverflow: false, pageErrors: desktopGuard.pageErrors.length },
    mobile: { width: mobileResume.width, horizontalOverflow: false, pageErrors: mobileGuard.pageErrors.length },
    screenshots: [
      "generated-artifacts/aerial-quote-lifecycle-desktop-resume.jpg",
      "generated-artifacts/aerial-quote-lifecycle-mobile-resume.jpg",
      "generated-artifacts/aerial-quote-lifecycle-desktop-quote-center.jpg",
      "generated-artifacts/aerial-quote-lifecycle-mobile-quote-center.jpg",
    ],
  }));

  await page.close();
  await mobilePage.close();
} finally {
  try {
    await removeDevelopmentFixture();
  } catch (error) {
    console.error("Development quote fixture cleanup failed:", error instanceof Error ? error.message : String(error));
    throw error;
  }
  await browser.close().catch(() => undefined);
  if (sessionId) await deleteSession(sessionId).catch(() => undefined);
}
