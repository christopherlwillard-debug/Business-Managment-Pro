import fs from "node:fs/promises";
import path from "node:path";
import { launchBrowser } from "../src/lib/launchBrowser.js";
import { createTestLoginProof, deleteSession, SESSION_COOKIE } from "../src/lib/auth.js";

const previewUrl = process.env.PHASE3_PREVIEW_URL;
if (!previewUrl || process.env.NODE_ENV === "production" || process.env.REPLIT_DEPLOYMENT) {
  throw new Error("Run this verifier only against an explicit development preview URL.");
}
const origin = new URL(previewUrl).origin;
if (!/\.replit\.dev$/.test(new URL(origin).hostname) && !["localhost", "127.0.0.1"].includes(new URL(origin).hostname)) {
  throw new Error("The authenticated review target must be a development preview.");
}

const outputDir = path.resolve("../../generated-artifacts/phase3-review");
await fs.mkdir(outputDir, { recursive: true });
const quoteEstimate = {
  id: 991001,
  clientId: 991002,
  clientName: "Example Test Customer",
  title: "Phase 3 Review — Kitchen Update",
  status: "won",
  businessId: 1,
  businessLine: "general_contracting",
  jobType: "Kitchen update",
  workAddress: "100 Example Test Way",
  lineItems: [{ category: "Labor", description: "Install cabinets", quantity: 1, unit: "lot", unitCost: 1250.5 }],
  subtotal: 1200,
  total: 1250.5,
  createdAt: "2026-11-10T12:00:00.000Z",
  depositPaidAt: null,
  depositPaidAmount: null,
};
const quoteItem = {
  estimateId: quoteEstimate.id,
  businessId: 1,
  title: quoteEstimate.title,
  clientName: quoteEstimate.clientName,
  total: 1250.5,
  subtotal: 1200,
  adjustment: 0,
  tax: 50.5,
  jobId: null,
  revisionSnapshotId: 991003,
  revision: 1,
  documentStatus: "viewed",
  decision: "approved",
  decisionMethod: "online",
  decisionAt: "2026-11-11T12:00:00.000Z",
  decisionContact: "Example Test Customer",
  authorizationStatus: "not_authorized",
  workAddress: quoteEstimate.workAddress,
  terms: "Deposit due before work starts.",
  acceptedScope: [{ description: "Install cabinets", quantity: 1, unit: "lot", amount: 1250.5 }],
  nextFollowUpAt: null,
  nextFollowUpEventId: null,
  nextFollowUpSource: null,
  followUpDue: false,
};
const businessFixtures = [
  {
    id: 1, name: "General Contracting Test", slug: "general_contracting", type: "general_contracting",
    logoUrl: null, invoiceLogoLayout: null, address: null, city: null, state: null, zip: null,
    phone: null, email: null, website: null, defaultQuoteTerms: null, defaultQuoteValidityDays: 30,
    licenseNumber: null, taxId: null, sortOrder: 1, isActive: true, enabledFeatures: ["estimates"],
    parentBusinessId: null, legalBusinessId: null, createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: 2, name: "Asphalt Test Business", slug: "asphalt_sealing", type: "asphalt_sealing",
    logoUrl: null, invoiceLogoLayout: null, address: null, city: null, state: null, zip: null,
    phone: null, email: null, website: null, defaultQuoteTerms: null, defaultQuoteValidityDays: 30,
    licenseNumber: null, taxId: null, sortOrder: 2, isActive: true, enabledFeatures: ["estimates"],
    parentBusinessId: null, legalBusinessId: null, createdAt: "2026-01-01T00:00:00.000Z",
  },
];
const secondBusinessEstimates = [
  {
    ...quoteEstimate,
    id: 992001,
    clientId: 992002,
    clientName: "Second Business Customer",
    title: "Asphalt Test — Sealcoat",
    status: "won",
    businessId: 2,
    businessLine: "asphalt_sealing",
    jobType: "Asphalt Sealing",
    workAddress: "200 Synthetic Test Road",
    lineItems: [{ category: "Service", description: "Sealcoat", quantity: 1, unit: "lot", unitCost: 800 }],
    subtotal: 800,
    total: 848,
    createdAt: "2026-11-12T12:00:00.000Z",
  },
  {
    ...quoteEstimate,
    id: 992003,
    clientId: 992004,
    clientName: "Other Asphalt Customer",
    title: "Asphalt Test — Crack Repair",
    status: "won",
    businessId: 2,
    businessLine: "asphalt_sealing",
    jobType: "Asphalt Sealing",
    workAddress: "300 Synthetic Test Road",
    lineItems: [{ category: "Service", description: "Crack Repair", quantity: 1, unit: "lot", unitCost: 400 }],
    subtotal: 400,
    total: 424,
    createdAt: "2026-11-14T12:00:00.000Z",
  },
];
const secondBusinessQuoteItems = secondBusinessEstimates.map((estimate, index) => ({
  ...quoteItem,
  estimateId: estimate.id,
  businessId: 2,
  title: estimate.title,
  clientName: estimate.clientName,
  total: estimate.total,
  subtotal: estimate.subtotal,
  tax: estimate.total - estimate.subtotal,
  workAddress: estimate.workAddress,
  decisionContact: estimate.clientName,
  acceptedScope: estimate.lineItems.map(line => ({
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    amount: line.quantity * line.unitCost,
  })),
  decision: "approved",
  authorizationStatus: index === 0 ? "not_authorized" : "authorized",
}));

const browser = await launchBrowser();
let sid: string | undefined;
try {
  const proof = createTestLoginProof("/estimates");
  const loginUrl = new URL("/api/dev-test-login", origin);
  loginUrl.search = new URLSearchParams({ ...proof, returnTo: "/estimates" }).toString();
  const loginPage = await browser.newPage();
  const loginResponse = await loginPage.goto(loginUrl.toString(), { waitUntil: "networkidle2" });
  if (!loginResponse?.ok()) throw new Error(`Development test login returned ${loginResponse?.status() ?? "no response"}.`);
  const sessionCookie = (await loginPage.cookies(origin)).find(cookie => cookie.name === SESSION_COOKIE);
  if (!sessionCookie?.value) throw new Error("The development test session cookie was not issued.");
  sid = sessionCookie.value;

  async function capture(viewport: { width: number; height: number }, fileName: string, includeModal = false) {
    const page = await browser.newPage({ viewport });
    const unexpectedWrites: string[] = [];
    const pageErrors: string[] = [];
    const quoteCenterRequests: string[] = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    page.on("response", response => {
      if (response.status() >= 400) pageErrors.push(`HTTP ${response.status()} ${response.url()}`);
    });
    page.on("console", message => {
      if (message.type() === "error") pageErrors.push(message.text());
    });
    await page.setRequestInterception(true);
    page.on("request", request => {
      const url = new URL(request.url());
      const method = request.method().toUpperCase();
      if (url.pathname === "/api/estimates/quote-center") {
        quoteCenterRequests.push(url.search);
        const secondBusiness = url.searchParams.get("businessLine") === "asphalt_sealing";
        const items = secondBusiness ? secondBusinessQuoteItems : [quoteItem];
        void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({
          items,
          summary: {
            totalQuotes: items.length, draftCount: 0, awaitingCount: 0, viewedCount: 0,
            acceptedCount: items.length, authorizedCount: secondBusiness ? 1 : 0, declinedCount: 0, expiredCount: 0,
            followUpsDueCount: 0, archivedCount: 0,
            potentialValue: 0,
            acceptedValue: items.reduce((sum, item) => sum + item.total, 0),
            authorizedValue: secondBusiness ? secondBusinessQuoteItems[1].total : 0,
            convertedValue: 0,
          },
        }) });
        return;
      }
      if (url.pathname === "/api/estimates") {
        const secondBusiness = url.searchParams.get("businessLine") === "asphalt_sealing";
        void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify(secondBusiness ? secondBusinessEstimates : [quoteEstimate]) });
        return;
      }
      if (url.pathname === "/api/businesses") {
        void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify(businessFixtures) });
        return;
      }
      if (url.pathname === "/api/clients") {
        void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
        return;
      }
      if (url.pathname === "/api/bids") {
        void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
        return;
      }
      if (method === "GET" || method === "HEAD") {
        void request.continue();
        return;
      }
      unexpectedWrites.push(`${method} ${url.pathname}`);
      void request.abort("blockedbyclient");
    });
    async function selectBusiness(id: number) {
      const selector = `[data-testid="business-select-${id}"]`;
      await page.waitForSelector(selector, { timeout: 30000 });
      await page.$eval(selector, button => (button as HTMLButtonElement).click());
      await page.waitForFunction(expectedId => localStorage.getItem("buildpro_selection_mode") === String(expectedId), { timeout: 10000 }, id);
    }
    await page.evaluateOnNewDocument(() => localStorage.removeItem("buildpro_selection_mode"));
    await page.goto(new URL("/", origin).toString(), { waitUntil: "networkidle2" });
    await selectBusiness(1);
    async function openQuotes() {
      if (viewport.width < 640) await page.click('[aria-label="Open menu"]');
      await page.waitForFunction(() => [...document.querySelectorAll('a[href="/estimates"]')].some(link => link.getClientRects().length > 0), { timeout: 30000 });
      await page.evaluate(() => {
        const link = [...document.querySelectorAll('a[href="/estimates"]')].find(item => item.getClientRects().length > 0);
        if (!link) throw new Error("The Quotes navigation link is not visible.");
        link.click();
      });
      await page.waitForFunction(() => document.body.innerText.includes("Quote Center"), { timeout: 30000 });
    }
    await openQuotes();
    await page.waitForFunction(() => document.body.innerText.includes("Quote Center"), { timeout: 30000 });
    const selectedDetails = await page.$eval('[aria-label="Selected quote details"]', panel => panel.innerText);
    if (!selectedDetails.includes("Subtotal") || !selectedDetails.includes("1,200.00")
      || !selectedDetails.includes("Tax") || !selectedDetails.includes("50.50")
      || !selectedDetails.includes("1,250.50")) {
      throw new Error(`Selected quote is missing frozen server totals: ${selectedDetails}`);
    }
    const rowSelector = `[data-testid="row-quote-${quoteEstimate.id}"]`;
    async function assertQuoteRow(expected: boolean, label: string) {
      const found = await page.$(rowSelector) !== null;
      if (found !== expected) throw new Error(`${label} filter expected quote row ${expected ? "to remain" : "to be hidden"}.`);
    }
    async function clickQuoteTab(tab: string) {
      const selector = `[data-testid="tab-quotes-${tab}"]`;
      await page.$eval(selector, element => {
        element.scrollIntoView({ block: "nearest", inline: "center" });
        (element as HTMLButtonElement).click();
      });
    }
    await page.select('[data-testid="select-quotes-customer"]', String(quoteEstimate.clientId));
    await assertQuoteRow(true, "Customer");
    await page.select('[data-testid="select-quotes-service"]', "Install cabinets");
    await assertQuoteRow(true, "Service");
    await page.select('[data-testid="select-quotes-business"]', "general_contracting");
    await assertQuoteRow(true, "Business");
    await page.$eval('[data-testid="input-quotes-date-from"]', input => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "2026-11-11");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await assertQuoteRow(false, "Date");
    await page.$eval('[data-testid="input-quotes-date-from"]', input => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.$eval('[data-testid="input-quotes-search"]', input => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "not-a-customer");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await assertQuoteRow(false, "Search");
    await page.$eval('[data-testid="input-quotes-search"]', input => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clickQuoteTab("accepted");
    await assertQuoteRow(true, "Accepted");
    await clickQuoteTab("authorized");
    await assertQuoteRow(false, "Authorized");
    await clickQuoteTab("all");
    await assertQuoteRow(true, "All quotes");
    await page.select('[data-testid="select-quotes-customer"]', "all");
    await page.select('[data-testid="select-quotes-service"]', "all");
    await page.select('[data-testid="select-quotes-business"]', "all");
    const previousTimeOrigin = await page.evaluate(() => performance.timeOrigin);
    const switcherSelector = viewport.width < 640 ? '[data-testid="business-context-mobile"]' : '[data-testid="business-context-desktop"]';
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.$eval(switcherSelector, button => (button as HTMLButtonElement).click());
    await selectBusiness(2);
    await openQuotes();
    const nextTimeOrigin = await page.evaluate(() => performance.timeOrigin);
    if (previousTimeOrigin !== nextTimeOrigin) throw new Error("Switching businesses reloaded the document instead of exercising the live app context.");
    const secondQuoteRow = `[data-testid="row-quote-${secondBusinessEstimates[0].id}"]`;
    const otherSecondQuoteRow = `[data-testid="row-quote-${secondBusinessEstimates[1].id}"]`;
    const secondBusinessText = await page.$eval("body", body => body.innerText);
    if (!secondBusinessText.includes(secondBusinessEstimates[0].title)) {
      throw new Error(`Second-business quotes did not load. Requests: ${quoteCenterRequests.join(" | ")}. Page: ${secondBusinessText.slice(0, 1600)}`);
    }
    await page.waitForSelector(secondQuoteRow, { timeout: 30000 });
    if (await page.$(rowSelector)) throw new Error("The prior business quote row remained visible after switching businesses.");
    const secondDetails = await page.$eval('[aria-label="Selected quote details"]', panel => panel.innerText);
    if (!secondDetails.includes(secondBusinessEstimates[0].title)
      || !secondDetails.includes(secondBusinessEstimates[0].workAddress)
      || secondDetails.includes(quoteEstimate.title)
      || secondDetails.includes(quoteEstimate.workAddress)) {
      throw new Error(`Selected quote details were stale or cross-business after switching: ${secondDetails}`);
    }
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === "Authorize");
      if (!button) throw new Error("The active business quote did not expose its expected authorization review action.");
      button.click();
    });
    await page.waitForFunction(() => document.body.innerText.includes("Confirm work authorization"));
    const authorizationReview = await page.$eval('[role="dialog"]', dialog => dialog.innerText);
    if (!authorizationReview.includes(secondBusinessEstimates[0].clientName)
      || !authorizationReview.includes(secondBusinessEstimates[0].workAddress)
      || authorizationReview.includes(quoteEstimate.clientName)
      || authorizationReview.includes(quoteEstimate.workAddress)) {
      throw new Error(`Quote authorization action opened stale or cross-business details: ${authorizationReview}`);
    }
    await page.$eval('[role="dialog"]', dialog => {
      const cancel = [...dialog.querySelectorAll("button")].find(button => button.textContent?.trim() === "Cancel");
      cancel?.click();
    });
    await page.waitForFunction(() => !document.body.innerText.includes("Confirm work authorization"));
    const acceptedTabText = await page.$eval('[data-testid="tab-quotes-accepted"]', button => button.textContent ?? "");
    const authorizedTabText = await page.$eval('[data-testid="tab-quotes-authorized"]', button => button.textContent ?? "");
    if (!acceptedTabText.includes("2") || !authorizedTabText.includes("1")) {
      throw new Error(`Accepted and authorized counts were not independent after switching: ${acceptedTabText} / ${authorizedTabText}`);
    }
    const customerOptions = await page.$$eval('[data-testid="select-quotes-customer"] option', options => options.map(option => ({ value: (option as HTMLOptionElement).value, text: option.textContent ?? "" })));
    if (!customerOptions.some(option => option.value === "992002" && option.text.includes("Second Business"))
      || customerOptions.some(option => option.value === String(quoteEstimate.clientId))) {
      throw new Error(`Customer filter options were not scoped to the active business: ${JSON.stringify(customerOptions)}`);
    }
    const businessOptions = await page.$$eval('[data-testid="select-quotes-business"] option', options => options.map(option => (option as HTMLOptionElement).value));
    if (!businessOptions.includes("asphalt_sealing") || businessOptions.includes("general_contracting")) {
      throw new Error(`Business-line filter options crossed business scope: ${businessOptions.join(", ")}`);
    }
    async function setInput(selector: string, value: string) {
      await page.$eval(selector, (input, nextValue) => {
        const element = input as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(element, nextValue);
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }, value);
    }
    await setInput('[data-testid="input-quotes-search"]', "Second Business Customer");
    if (await page.$(otherSecondQuoteRow) || !(await page.$(secondQuoteRow))) {
      throw new Error("Search returned a nonmatching quote or missed the matching quote in the active business.");
    }
    await setInput('[data-testid="input-quotes-search"]', "");
    await page.select('[data-testid="select-quotes-customer"]', "992002");
    if (!(await page.$(secondQuoteRow)) || await page.$(otherSecondQuoteRow)) throw new Error("Customer filter returned quotes outside the selected customer.");
    await page.select('[data-testid="select-quotes-customer"]', "all");
    await page.select('[data-testid="select-quotes-service"]', "Sealcoat");
    if (!(await page.$(secondQuoteRow)) || await page.$(otherSecondQuoteRow)) throw new Error("Service filter returned quotes outside the selected service.");
    await page.select('[data-testid="select-quotes-service"]', "all");
    await page.select('[data-testid="select-quotes-business"]', "asphalt_sealing");
    if (!(await page.$(secondQuoteRow)) || !(await page.$(otherSecondQuoteRow)) || await page.$(rowSelector)) {
      throw new Error("Business-line filter failed to keep visible quotes in the selected business scope.");
    }
    await setInput('[data-testid="input-quotes-date-from"]', "2026-11-13");
    if (await page.$(secondQuoteRow) || !(await page.$(otherSecondQuoteRow))) throw new Error("Date filter did not restrict rows to the matching date range.");
    await setInput('[data-testid="input-quotes-date-from"]', "");
    await page.select('[data-testid="select-quotes-business"]', "all");
    await page.$eval(switcherSelector, button => (button as HTMLButtonElement).click());
    await selectBusiness(1);
    await openQuotes();
    if (await page.$(secondQuoteRow) || !(await page.$(rowSelector))) throw new Error("The second business quote leaked after switching back.");
    const firstBusinessDetails = await page.$eval('[aria-label="Selected quote details"]', panel => panel.innerText);
    if (!firstBusinessDetails.includes(quoteEstimate.title) || firstBusinessDetails.includes(secondBusinessEstimates[0].title)) {
      throw new Error(`Quote details did not return to the selected business: ${firstBusinessDetails}`);
    }
    const firstAccepted = await page.$eval('[data-testid="tab-quotes-accepted"]', button => button.textContent ?? "");
    const firstAuthorized = await page.$eval('[data-testid="tab-quotes-authorized"]', button => button.textContent ?? "");
    if (!firstAccepted.includes("1") || !firstAuthorized.includes("0")) {
      throw new Error(`Accepted and authorized counts were not scoped after switching back: ${firstAccepted} / ${firstAuthorized}`);
    }
    if (includeModal) {
      await page.waitForSelector("button", { timeout: 30000 });
      await page.evaluate(() => {
        const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === "Authorize");
        button?.click();
      });
      await page.waitForFunction(() => document.body.innerText.includes("Review the accepted revision before authorizing work."));
      await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"]');
        if (!dialog || !dialog.textContent?.includes("Example Test Customer")
          || !dialog.textContent.includes("100 Example Test Way")
          || !dialog.textContent.includes("Install cabinets")
          || !dialog.textContent.includes("1,250.50")) {
          throw new Error("Authorization review is missing accepted quote details.");
        }
      });
    }
    await page.screenshot({ path: path.join(outputDir, fileName), fullPage: true });
    const title = await page.title();
    const visible = await page.evaluate(() => document.body.innerText.slice(0, 3000));
    if (unexpectedWrites.length) throw new Error(`Unexpected browser writes: ${unexpectedWrites.join(", ")}`);
    if (pageErrors.length) throw new Error(`Browser errors: ${pageErrors.join("; ")}`);
    await page.close();
    return { title, visibleText: visible, unexpectedWrites, pageErrors };
  }

  async function capturePublicApproval() {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
    const unexpectedWrites: string[] = [];
    const pageErrors: string[] = [];
    const token = "z".repeat(43);
    const publicQuote = {
      quoteNumber: "991001",
      revision: 1,
      title: "Phase 3 Review — Kitchen Update",
      issuedAt: "2026-11-10T12:00:00.000Z",
      expiresAt: null,
      customerName: "Example Test Customer",
      workAddress: "100 Example Test Way",
      jobType: "Kitchen update",
      terms: "Deposit due before work starts.",
      items: [{ description: "Install cabinets", quantity: 1, unit: "lot", amount: 1250.5 }],
      subtotal: 1250.5,
      adjustment: 0,
      tax: 0,
      total: 1250.5,
      brand: {
        name: "Example Test Business",
        address: "1 Test Street",
        city: "Test City",
        state: "KY",
        zip: "40000",
        phone: null,
        email: null,
        website: null,
      },
      logoUrl: null,
      response: null,
    };
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.setRequestInterception(true);
    page.on("request", request => {
      const url = new URL(request.url());
      const method = request.method().toUpperCase();
      if (url.pathname === `/api/public/quotes/${token}` && method === "GET") {
        void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify(publicQuote) });
        return;
      }
      if (method === "GET" || method === "HEAD") {
        void request.continue();
        return;
      }
      unexpectedWrites.push(`${method} ${url.pathname}`);
      void request.abort("blockedbyclient");
    });
    await page.goto(new URL(`/quote/${token}`, origin).toString(), { waitUntil: "networkidle2" });
    await page.waitForFunction(() => document.body.innerText.includes("What would you like to do?"));
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === "Approve quote");
      button?.click();
    });
    await page.waitForFunction(() => document.body.innerText.includes("Approve this quote?")
      && document.body.innerText.includes("Confirm response")
      && document.body.innerText.includes("It does not authorize work."));
    await page.screenshot({ path: path.join(outputDir, "public-quote-approval.png"), fullPage: true });
    if (unexpectedWrites.length) throw new Error(`Unexpected public quote writes: ${unexpectedWrites.join(", ")}`);
    if (pageErrors.length) throw new Error(`Public quote browser errors: ${pageErrors.join("; ")}`);
    const visible = await page.evaluate(() => document.body.innerText.slice(0, 2000));
    await page.close();
    return { visibleText: visible, unexpectedWrites, pageErrors };
  }

  const desktop = await capture({ width: 1440, height: 1000 }, "quote-center-desktop.png", true);
  const mobile = await capture({ width: 402, height: 874 }, "quote-center-mobile.png");
  const publicApproval = await capturePublicApproval();
  console.log(JSON.stringify({ authenticated: true, fixtureData: "synthetic only", desktop, mobile, publicApproval, screenshots: [
    "generated-artifacts/phase3-review/quote-center-desktop.png",
    "generated-artifacts/phase3-review/quote-center-mobile.png",
    "generated-artifacts/phase3-review/public-quote-approval.png",
  ] }));
} finally {
  if (sid) await deleteSession(sid);
  await browser.close();
}
