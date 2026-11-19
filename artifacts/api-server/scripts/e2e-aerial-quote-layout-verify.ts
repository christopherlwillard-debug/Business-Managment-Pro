import { deleteSession, createTestLoginProof, SESSION_COOKIE } from "../src/lib/auth.js";
import { launchBrowser } from "../src/lib/launchBrowser.js";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const previewUrl = process.env.AERIAL_QUOTE_PREVIEW_URL;
if (!previewUrl || process.env.NODE_ENV === "production" || process.env.REPLIT_DEPLOYMENT) {
  throw new Error("Run this verifier only against an explicit development preview URL.");
}
const parsedUrl = new URL(previewUrl);
if (!/\.replit\.dev$/.test(parsedUrl.hostname) && !["localhost", "127.0.0.1"].includes(parsedUrl.hostname)) {
  throw new Error("The Aerial Quote verifier requires a development preview.");
}

const browser = await launchBrowser();
let sessionId: string | undefined;

try {
  const loginPage = await browser.newPage();
  const proof = createTestLoginProof("/aerial-quote");
  const loginUrl = new URL("/api/dev-test-login", previewUrl);
  loginUrl.search = new URLSearchParams({ ...proof, returnTo: "/aerial-quote" }).toString();
  const loginResponse = await loginPage.goto(loginUrl.toString(), { waitUntil: "networkidle2" });
  if (!loginResponse?.ok()) {
    throw new Error(`Development test login returned ${loginResponse?.status() ?? "no response"}.`);
  }
  sessionId = (await loginPage.cookies(previewUrl)).find(cookie => cookie.name === SESSION_COOKIE)?.value;
  if (!sessionId) throw new Error("Development test session cookie was not issued.");

  const businessId = await loginPage.evaluate(async () => {
    const businesses = await fetch("/api/businesses").then(response => response.json());
    const business = businesses.find((item: { slug: string }) => item.slug === "general_contracting")
      ?? businesses[0];
    if (!business?.id) throw new Error("No active business is available for Aerial Quote verification.");
    return business.id as number;
  });

  const scenarios = [
    { label: "client property", propertyId: 77, clientId: 88, prospectId: null, hasRevision: true },
    { label: "prospect property", propertyId: 77, clientId: null, prospectId: 99, hasRevision: true },
    { label: "property without saved measurements", propertyId: 78, clientId: 88, prospectId: null, hasRevision: false },
  ];

  const results: Array<Record<string, unknown>> = [];
  const screenshotDir = resolve(process.cwd(), "../../generated-artifacts");
  await mkdir(screenshotDir, { recursive: true });
  for (const scenario of scenarios) {
    for (const viewport of [
      { name: "desktop", width: 1440, height: 900 },
      { name: "mobile", width: 402, height: 874 },
    ]) {
      const page = await browser.newPage();
      await page.setViewport({ width: viewport.width, height: viewport.height });
      const blockedWrites: string[] = [];
      const writeBodies: Array<{ path: string; body: Record<string, unknown> }> = [];
      const pageErrors: string[] = [];
      let savedWorkDraftBody: Record<string, unknown> = {};
      page.on("pageerror", error => pageErrors.push(error.message));
      await page.setRequestInterception(true);
      page.on("request", request => {
        const method = request.method().toUpperCase();
        const url = new URL(request.url());
        const respond = (data: unknown) => void request.respond({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(data),
        });
        if (method === "POST" && url.pathname.endsWith("/measurement-revisions")) {
          const body = JSON.parse(request.postData() ?? "{}");
          writeBodies.push({ path: url.pathname, body });
          respond({
            id: 334,
            propertyId: scenario.propertyId,
            revision: scenario.hasRevision ? 2 : 1,
            source: body.source,
            entries: body.entries,
            notes: body.notes,
            createdAt: "2026-01-02T00:00:00.000Z",
          });
          return;
        }
        if (method === "POST" && url.pathname === "/api/aerial-quote/work-in-progress") {
          const body = JSON.parse(request.postData() ?? "{}");
          savedWorkDraftBody = body;
          writeBodies.push({ path: url.pathname, body });
          respond({
            id: 900,
            businessId,
            propertyId: body.propertyId ?? null,
            clientId: body.clientId ?? null,
            prospectId: body.prospectId ?? null,
            title: body.title ?? "Aerial Quote — Work in Progress",
            template: "Aerial Quote Work in Progress",
            status: "draft",
            lineItems: [],
            subtotal: 0,
            total: 0,
            draftState: body,
          });
          return;
        }
        if (method === "GET" && url.pathname === "/api/aerial-quote/work-in-progress") {
          respond([]);
          return;
        }
        if (method === "GET" && /^\/api\/aerial-quote\/work-in-progress\/\d+$/.test(url.pathname)) {
          respond({
            id: 900,
            businessId,
            propertyId: savedWorkDraftBody.propertyId ?? null,
            clientId: savedWorkDraftBody.clientId ?? null,
            prospectId: savedWorkDraftBody.prospectId ?? null,
            title: savedWorkDraftBody.title ?? "Aerial Quote — Work in Progress",
            template: "Aerial Quote Work in Progress",
            status: "draft",
            lineItems: [],
            subtotal: 0,
            total: 0,
            draftState: savedWorkDraftBody,
          });
          return;
        }
        if (method === "POST" && url.pathname === "/api/aerial-quote/calculate") {
          const body = JSON.parse(request.postData() ?? "{}");
          writeBodies.push({ path: url.pathname, body });
          respond({
            serviceKey: body.serviceKey,
            profileVersion: body.profileVersion,
            lineItems: [{ category: "Service", description: "Mowing", quantity: 1000, unit: "sq_ft", unitCost: 0.1, total: 100 }],
            subtotal: 100,
            calculationSnapshot: { test: true },
          });
          return;
        }
        if (method === "POST" && url.pathname === "/api/aerial-quote/estimates") {
          const body = JSON.parse(request.postData() ?? "{}");
          writeBodies.push({ path: url.pathname, body });
          respond({ id: 900, title: body.title, businessId, propertyId: body.propertyId, total: 100 });
          return;
        }
        if (method === "GET" && url.pathname === "/api/aerial-quote/properties") {
          respond([{
            id: scenario.propertyId,
            businessId,
            clientId: scenario.clientId,
            prospectId: scenario.prospectId,
            label: scenario.label,
            street: "100 Verification Way",
            city: "Test City",
            state: "KY",
            zip: "40000",
            createdAt: "2026-01-01T00:00:00.000Z",
          }]);
          return;
        }
        if (method === "GET" && url.pathname.endsWith("/measurement-revisions")) {
          respond(scenario.hasRevision ? [{
            id: 333,
            propertyId: scenario.propertyId,
            revision: 1,
            source: "manual",
            entries: [{ label: "Front lawn", category: "Lawn", kind: "area", quantity: 1000, unit: "sq_ft" }],
            notes: "Test fixture",
            createdAt: "2026-01-01T00:00:00.000Z",
          }] : []);
          return;
        }
        if (method === "GET" && url.pathname.endsWith("/access")) {
          respond([]);
          return;
        }
        if (method === "GET" && url.pathname === "/api/aerial-quote/pricing-profiles") {
          respond([{
            id: 55,
            businessId,
            serviceKey: "lawn_mowing",
            version: 1,
            displayName: "Test mowing profile",
            rules: { components: [{ label: "Mowing", category: "Service", kind: "area", unit: "sq_ft" }] },
            createdAt: "2026-01-01T00:00:00.000Z",
          }]);
          return;
        }
        if (method === "GET" && url.pathname === "/api/clients") {
          respond([{ id: 88, name: "Test Client" }]);
          return;
        }
        if (method === "GET" && url.pathname === "/api/estimates") {
          respond([]);
          return;
        }
        if (method === "GET" && url.pathname === "/api/prospects") {
          respond([{ id: 99, contactName: "Test Prospect", status: "needs_measurements" }]);
          return;
        }
        if (method === "GET" || method === "HEAD") {
          void request.continue();
          return;
        }
        blockedWrites.push(`${method} ${new URL(request.url()).pathname}`);
        void request.abort("blockedbyclient");
      });

      const params = new URLSearchParams({ propertyId: String(scenario.propertyId) });
      if (scenario.prospectId) params.set("prospectId", String(scenario.prospectId));
      await page.goto(`${previewUrl}/aerial-quote?${params.toString()}`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => [...document.querySelectorAll("h1")].some(item => item.textContent?.trim() === "Aerial Quote"), { timeout: 30000 });
      await page.waitForSelector(".leaflet-container", { timeout: 30000 });
      await page.waitForFunction(hasRevision => hasRevision
        ? [...document.querySelectorAll("input[aria-label^='Measurement'][aria-label$='name']")]
          .some(input => (input as HTMLInputElement).value === "Front lawn")
        : [...document.querySelectorAll("button")].some(button =>
          button.textContent?.trim() === "Save new measurement revision" && !button.disabled),
      { timeout: 30000 }, scenario.hasRevision);
      await page.waitForFunction(() => [...document.querySelectorAll("button")].some(button =>
        button.textContent?.trim() === "Find property" && !button.disabled), { timeout: 30000 });
      await new Promise(resolve => setTimeout(resolve, 1000));

      const layout = await page.evaluate(() => {
        const mapSection = document.querySelector("#aq-step-map");
        const propertySection = document.querySelector("#aq-step-property");
        const measurementSection = document.querySelector("#aq-step-measurements");
        const reviewSection = document.querySelector("#aq-step-review");
        const mapRect = mapSection?.getBoundingClientRect();
        const propertyRect = propertySection?.getBoundingClientRect();
        const measurementRect = measurementSection?.getBoundingClientRect();
        const reviewRect = reviewSection?.getBoundingClientRect();
        const mapRectBox = document.querySelector(".leaflet-container")?.getBoundingClientRect();
        const propertyFormVisible = [...document.querySelectorAll("label")].some(label =>
          label.textContent?.includes("Property name") && label.getBoundingClientRect().height > 0);
        const profileManagement = [...document.querySelectorAll("details")].find(detail =>
          detail.querySelector("summary")?.textContent?.includes("Manage pricing profiles"));
        return {
          mapFollowsProperty: Boolean(mapRect && propertyRect && mapRect.top > propertyRect.bottom),
          measurementsFollowMap: Boolean(mapRect && measurementRect && measurementRect.top > mapRect.bottom),
          reviewFollowsServices: Boolean(measurementRect && reviewRect && reviewRect.top > measurementRect.bottom),
          viewportWidth: innerWidth,
          mapX: mapRect?.left ?? null,
          mapY: mapRect?.top ?? null,
          propertyX: propertyRect?.left ?? null,
          propertyY: propertyRect?.top ?? null,
          mapHeight: mapRectBox?.height ?? 0,
          fourStepsVisible: document.querySelectorAll(".aq-step-nav a").length === 4,
          propertyFormHiddenUntilRequested: !propertyFormVisible,
          pricingAdministrationCollapsed: Boolean(profileManagement && !profileManagement.open),
          drawArea: [...document.querySelectorAll("button")].some(button => button.textContent?.trim() === "Draw area"),
          measureLength: [...document.querySelectorAll("button")].some(button => button.textContent?.trim() === "Measure length"),
          horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
        };
      });

      if (!layout.mapFollowsProperty || !layout.measurementsFollowMap || !layout.reviewFollowsServices
        || !layout.fourStepsVisible || !layout.propertyFormHiddenUntilRequested || !layout.pricingAdministrationCollapsed
        || layout.mapHeight < 400 || !layout.drawArea || !layout.measureLength || layout.horizontalOverflow) {
        throw new Error(`${scenario.label} ${viewport.name} layout check failed: ${JSON.stringify(layout)}`);
      }
      if (scenario.label === "client property") {
        await page.waitForFunction(() => document.querySelector("header [role='status']")?.textContent?.trim() === "Draft saved", { timeout: 10000 });
        await new Promise(resolve => setTimeout(resolve, 900));
        await page.waitForFunction(() => document.querySelector("header [role='status']")?.textContent?.trim() === "Draft saved", { timeout: 10000 });
        await page.screenshot({ path: resolve(screenshotDir, `aerial-quote-${viewport.name}.png`), fullPage: true });
      }

      await page.evaluate(() => {
        const drawButton = [...document.querySelectorAll("button")].find(button => button.textContent?.trim() === "Draw area");
        drawButton?.click();
      });
      await page.waitForFunction(() => document.body.innerText.includes("0 points · need 3"), { timeout: 5000 });
      await page.evaluate(() => {
        const cancelButton = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === "Cancel");
        cancelButton?.click();
      });
      await page.waitForFunction(() => document.body.innerText.includes("Drawing cancelled."), { timeout: 5000 });
      const drawingControls = await page.evaluate(() => ({
        name: (document.querySelector("input[aria-label^='Measurement'][aria-label$='name']") as HTMLInputElement | null)?.value ?? "",
      }));
      if (scenario.hasRevision && drawingControls.name !== "Front lawn") {
        throw new Error(`Saved measurement was not loaded for ${scenario.label}: ${drawingControls.name}`);
      }

      await page.evaluate(() => {
        const changeProperty = [...document.querySelectorAll("button")].find(button => button.textContent?.trim() === "Change property");
        changeProperty?.click();
      });
      const propertyPicker = await page.evaluate(() => {
        const clientSelect = document.querySelector("select[aria-label='Filter properties by client']") as HTMLSelectElement | null;
        const propertySelect = document.querySelector("select[aria-label='Saved property']") as HTMLSelectElement | null;
        return {
          clientFilterVisible: Boolean(clientSelect),
          selectedPropertyPreserved: propertySelect?.value === String(Number(new URLSearchParams(location.search).get("propertyId"))),
          clientOptionVisible: [...(clientSelect?.options ?? [])].some(option => option.textContent === "Test Client"),
        };
      });
      if (!propertyPicker.clientFilterVisible || !propertyPicker.selectedPropertyPreserved
        || (scenario.clientId != null && !propertyPicker.clientOptionVisible)) {
        throw new Error(`${scenario.label} ${viewport.name} property selection check failed: ${JSON.stringify(propertyPicker)}`);
      }
      await page.evaluate(() => {
        const edit = [...document.querySelectorAll("button")].find(button => button.textContent?.trim() === "Edit property");
        edit?.click();
      });
      const editFormOpened = await page.evaluate(() => [...document.querySelectorAll("label")].some(label =>
        label.textContent?.includes("Property name") && label.getBoundingClientRect().height > 0));
      if (!editFormOpened) throw new Error(`${scenario.label} ${viewport.name} could not open the property edit form.`);
      await page.evaluate(() => {
        const cancel = [...document.querySelectorAll("button")].find(button => button.textContent?.trim() === "Cancel edit");
        cancel?.click();
      });
      const editFormClosed = await page.evaluate(() => ![...document.querySelectorAll("label")].some(label =>
        label.textContent?.includes("Property name") && label.getBoundingClientRect().height > 0));
      if (!editFormClosed) throw new Error(`${scenario.label} ${viewport.name} property edit form did not close.`);

      if (blockedWrites.length || pageErrors.length) {
        throw new Error(`${scenario.label} ${viewport.name} had writes or browser errors: ${JSON.stringify({ blockedWrites, pageErrors })}`);
      }
      const workDraftRequests = writeBodies.filter(item => item.path === "/api/aerial-quote/work-in-progress");
      if (workDraftRequests.length > 1 && workDraftRequests.slice(1).some(item => item.body.estimateId !== 900)) {
        throw new Error(`${scenario.label} ${viewport.name} autosave created a new draft instead of updating its existing draft.`);
      }
      results.push({ scenario: scenario.label, viewport: viewport.name, ...layout, drawingModeAndCancel: true, savedMeasurementLoaded: scenario.hasRevision, propertyClientFiltering: propertyPicker.clientFilterVisible, editFormToggle: true, autosaveRequests: workDraftRequests.length, draftReused: workDraftRequests.length <= 1 || workDraftRequests.slice(1).every(item => item.body.estimateId === 900), blockedWrites: 0, pageErrors: 0 });
      await page.close();
    }
  }

  console.log(JSON.stringify({ authenticated: true, businessDataMutated: false, results }, null, 2));
} finally {
  if (sessionId) await deleteSession(sessionId);
  await browser.close();
}
