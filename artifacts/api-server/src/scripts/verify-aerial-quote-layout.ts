import { createTestLoginProof, deleteSession, SESSION_COOKIE } from "../lib/auth.js";
import { launchBrowser } from "../lib/launchBrowser.js";

const previewUrl = process.env.AERIAL_QUOTE_PREVIEW_URL;
if (!previewUrl || !/\.replit\.dev$/.test(new URL(previewUrl).hostname)) {
  throw new Error("A development preview base URL is required.");
}

const browser = await launchBrowser();
let sessionId: string | undefined;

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

  for (const viewport of [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "mobile", width: 402, height: 874 },
  ]) {
    const page = await browser.newPage();
    await page.setViewport({ width: viewport.width, height: viewport.height });
    await page.setCookie({ name: SESSION_COOKIE, value: sessionId, url: previewUrl, httpOnly: true, sameSite: "Lax" });
    const blockedWrites: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", error => pageErrors.push(error instanceof Error ? error.message : String(error)));
    await page.setRequestInterception(true);
    page.on("request", request => {
      if (["GET", "HEAD", "OPTIONS"].includes(request.method().toUpperCase())) {
        void request.continue();
      } else {
        blockedWrites.push(`${request.method()} ${new URL(request.url()).pathname}`);
        void request.abort("blockedbyclient");
      }
    });
    await page.goto(`${previewUrl}/aerial-quote`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".leaflet-container", { timeout: 30000 });
    await new Promise(resolve => setTimeout(resolve, 900));
    const layout = await page.evaluate(() => {
      const property = document.querySelector<HTMLElement>('[aria-label="Property workspace"]');
      const mapSection = document.querySelector<HTMLElement>('[aria-label="Aerial property map"]');
      const map = document.querySelector<HTMLElement>(".leaflet-container");
      const measurements = document.querySelector<HTMLElement>("#aq-measurements-heading")?.closest("section");
      const services = document.querySelector<HTMLElement>("#aq-services-heading")?.closest("section");
      const summary = document.querySelector<HTMLElement>('aside[aria-label="Quote summary"]');
      const bottomGrid = measurements?.parentElement;
      const gridColumns = bottomGrid ? getComputedStyle(bottomGrid).gridTemplateColumns.split(" ").length : 0;
      const profileManagement = Array.from(document.querySelectorAll("summary"))
        .find(item => item.textContent?.includes("Manage pricing profiles"));
      return {
        authenticated: document.querySelector("h1")?.textContent?.trim() === "Aerial Quote",
        viewportWidth: innerWidth,
        workspaceWidth: document.querySelector<HTMLElement>(".aq-workspace")?.getBoundingClientRect().width ?? 0,
        propertyWidth: property?.getBoundingClientRect().width ?? 0,
        mapWidth: map?.getBoundingClientRect().width ?? 0,
        mapHeight: map?.getBoundingClientRect().height ?? 0,
        propertyBeforeMap: Boolean(property && mapSection && property.getBoundingClientRect().bottom <= mapSection.getBoundingClientRect().top),
        measurementsAfterMap: Boolean(measurements && mapSection && measurements.getBoundingClientRect().top >= mapSection.getBoundingClientRect().bottom),
        servicesPresent: Boolean(services),
        summaryPresent: Boolean(summary),
        threePanelDesktop: innerWidth >= 1280 ? gridColumns === 3 : true,
        measurementTablePresent: Boolean(document.querySelector(".aq-table-head")),
        profileManagementAvailable: Boolean(profileManagement),
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    await page.screenshot({ path: `/tmp/aerial-quote-${viewport.name}.jpg`, type: "jpeg", quality: 82 });
    const passed = layout.authenticated
      && layout.propertyBeforeMap
      && layout.measurementsAfterMap
      && layout.servicesPresent
      && layout.summaryPresent
      && layout.threePanelDesktop
      && layout.measurementTablePresent
      && layout.profileManagementAvailable
      && !layout.horizontalOverflow
      && layout.mapHeight >= 430
      && layout.mapWidth >= layout.propertyWidth * 0.95
      && blockedWrites.length === 0
      && pageErrors.length === 0;
    if (!passed) throw new Error(`${viewport.name} layout check failed: ${JSON.stringify({ layout, blockedWrites, pageErrors })}`);
    console.log(JSON.stringify({ viewport: viewport.name, ...layout, writesBlocked: blockedWrites.length, pageErrors: pageErrors.length }));
    await page.evaluate(() => {
      const workspace = document.querySelector<HTMLElement>(".aq-workspace");
      const measurements = document.querySelector<HTMLElement>("#aq-measurements-heading");
      if (!workspace || !measurements) return;
      workspace.scrollTop += measurements.getBoundingClientRect().top - 72;
    });
    await new Promise(resolve => setTimeout(resolve, 180));
    await page.screenshot({ path: `/tmp/aerial-quote-${viewport.name}-panels.jpg`, type: "jpeg", quality: 82 });
    if (viewport.name === "mobile") {
      await page.evaluate(() => {
        const workspace = document.querySelector<HTMLElement>(".aq-workspace");
        const services = document.querySelector<HTMLElement>("#aq-services-heading");
        if (!workspace || !services) return;
        workspace.scrollTop += services.getBoundingClientRect().top - 72;
      });
      await new Promise(resolve => setTimeout(resolve, 120));
      await page.screenshot({ path: "/tmp/aerial-quote-mobile-services-summary.jpg", type: "jpeg", quality: 82 });
    }
    if (viewport.name === "desktop") {
      const savedPropertyId = await page.$eval('select[aria-label="Saved property"]', select => {
        const option = Array.from(select.options).find(item => item.value);
        return option?.value ?? "";
      });
      if (savedPropertyId) {
        await page.$eval('select[aria-label="Saved property"]', (select, value) => {
          (select as HTMLSelectElement).value = String(value);
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }, savedPropertyId);
        await new Promise(resolve => setTimeout(resolve, 220));
        const selectedPropertyLayout = await page.evaluate(() => {
          const header = document.querySelector<HTMLElement>('[aria-label="Property workspace"]');
          const text = header?.innerText ?? "";
          return {
            selected: !text.includes("New property"),
            changePropertyAvailable: Array.from(header?.querySelectorAll("button") ?? []).some(button => button.innerText.includes("Change property")),
            addPropertyHidden: !Array.from(header?.querySelectorAll("button") ?? []).some(button => button.innerText.includes("Add property") || button.innerText.includes("New prospect")),
            chooserCollapsed: !header?.querySelector('select[aria-label="Saved property"]'),
            countsVisible: Boolean(header?.querySelector(".aq-stat")),
          };
        });
        const compactHeaderPassed = selectedPropertyLayout.selected && selectedPropertyLayout.changePropertyAvailable
          && selectedPropertyLayout.addPropertyHidden && selectedPropertyLayout.chooserCollapsed && selectedPropertyLayout.countsVisible;
        console.log(JSON.stringify({ viewport: "desktop-selected-property", ...selectedPropertyLayout }));
        if (!compactHeaderPassed) throw new Error(`Selected property header check failed: ${JSON.stringify(selectedPropertyLayout)}`);
      } else {
        console.log(JSON.stringify({ viewport: "desktop-selected-property", verified: false, reason: "no saved properties in authenticated test account" }));
      }
    }
    await page.close();
  }
} finally {
  if (sessionId) await deleteSession(sessionId);
  await browser.close();
}
