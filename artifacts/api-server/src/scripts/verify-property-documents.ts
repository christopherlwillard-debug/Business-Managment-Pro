import path from "node:path";
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  db,
  propertiesTable,
  propertyBusinessAccessTable,
} from "@workspace/db";
import {
  clientsTable,
  prospectEventsTable,
  prospectsTable,
} from "@workspace/db/schema";
import { ObjectStorageService } from "../lib/objectStorage.js";
import { createTestLoginProof, deleteSession, SESSION_COOKIE } from "../lib/auth.js";
import { launchBrowser } from "../lib/launchBrowser.js";

const previewUrl = process.env.AERIAL_QUOTE_PREVIEW_URL?.replace(/\/+$/, "");
if (!previewUrl || !/\.replit\.dev$/.test(new URL(previewUrl).hostname)) {
  throw new Error("A Development preview URL ending in .replit.dev is required.");
}

const outputDir = path.resolve(process.cwd(), "../../generated-artifacts");
await mkdir(outputDir, { recursive: true });

const storage = new ObjectStorageService();
const browser = await launchBrowser();
let sessionId: string | undefined;
let businessId: number | undefined;
let clientId: number | undefined;
let prospectId: number | undefined;
let convertedClientId: number | undefined;
const propertyFixtures: Array<{ id: number; label: string }> = [];
const objectPaths = new Set<string>();
const fixtureWrites: string[] = [];
const fixtureToken = randomUUID().slice(0, 8);
const clientFixtureName = `TEMP DOC QA CLIENT ${fixtureToken}`;
const prospectFixtureName = `TEMP DOC QA PROSPECT ${fixtureToken}`;
const clientPropertyLabel = `TEMP Client Property ${fixtureToken}`;
const prospectPropertyLabel = `TEMP Prospect Property ${fixtureToken}`;
const address = { street: "4710 Frederica St", city: "Owensboro", state: "KY", zip: "42301" };

async function fixtureApi(url: string, method = "GET", body?: unknown) {
  if (!sessionId) throw new Error("Development test session is not available.");
  const target = new URL(url, previewUrl);
  const pathWithoutApi = target.pathname.replace(/^\/api/, "");
  const allowed = method === "POST" && (
    pathWithoutApi === "/clients"
    || pathWithoutApi === "/prospects"
    || pathWithoutApi === "/aerial-quote/properties"
    || /^\/aerial-quote\/properties\/\d+\/reference-documents$/.test(pathWithoutApi)
    || /^\/aerial-quote\/properties\/\d+\/reference-documents\/[a-f0-9-]+\/complete$/.test(pathWithoutApi)
    || /^\/prospects\/\d+\/convert-to-client$/.test(pathWithoutApi)
  ) || method === "PATCH" && /^\/aerial-quote\/properties\/\d+\/reference-documents\/[a-f0-9-]+$/.test(pathWithoutApi);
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

async function removeDevelopmentFixtures() {
  const cleanupErrors: string[] = [];
  for (const objectPath of objectPaths) {
    try {
      if (!objectPath.startsWith("/objects/property-reference-documents/")) {
        cleanupErrors.push("refused to delete an object outside the temporary property-document folder");
        continue;
      }
      await storage.deleteObject(objectPath);
    } catch (error) {
      cleanupErrors.push(`private test file: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const property of propertyFixtures) {
    try {
      await db.transaction(async tx => {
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
  if (prospectId != null) {
    try {
      await db.delete(prospectEventsTable).where(eq(prospectEventsTable.prospectId, prospectId));
      await db.delete(prospectsTable).where(and(
        eq(prospectsTable.id, prospectId),
        eq(prospectsTable.contactName, prospectFixtureName),
      ));
      const [remaining] = await db.select({ id: prospectsTable.id })
        .from(prospectsTable).where(and(
          eq(prospectsTable.id, prospectId),
          eq(prospectsTable.contactName, prospectFixtureName),
        )).limit(1);
      if (remaining) cleanupErrors.push(`prospect ${prospectId} remains`);
    } catch (error) {
      cleanupErrors.push(`prospect ${prospectId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const [id, name] of [
    [clientId, clientFixtureName],
    [convertedClientId, prospectFixtureName],
  ] as Array<[number | undefined, string]>) {
    if (id == null) continue;
    try {
      await db.delete(clientsTable).where(and(
        eq(clientsTable.id, id),
        eq(clientsTable.name, name),
      ));
      const [remaining] = await db.select({ id: clientsTable.id })
        .from(clientsTable).where(and(
          eq(clientsTable.id, id),
          eq(clientsTable.name, name),
        )).limit(1);
      if (remaining) cleanupErrors.push(`client ${id} remains`);
    } catch (error) {
      cleanupErrors.push(`client ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (cleanupErrors.length) throw new Error(`Development fixture cleanup failed: ${cleanupErrors.join("; ")}`);
  console.log(JSON.stringify({
    developmentFixtures: "removed",
    propertiesRemoved: propertyFixtures.length,
    privateObjectsRemoved: objectPaths.size,
    prospectRemoved: prospectId != null,
    clientsRemoved: [clientId, convertedClientId].filter(value => value != null).length,
    fixtureWrites,
  }));
}

async function uploadDocument(
  propertyId: number,
  displayName: string,
  fileName: string,
  contentType: string,
  category: string,
  bytes: Buffer,
) {
  if (!businessId) throw new Error("Business fixture is missing.");
  const reserved = await fixtureApi(
    `/api/aerial-quote/properties/${propertyId}/reference-documents`,
    "POST",
    { businessId, displayName, fileName, size: bytes.length, contentType, category },
  ) as { document?: { id?: string }; uploadUrl?: string };
  const documentId = reserved.document?.id;
  if (!documentId || !reserved.uploadUrl) throw new Error("The document upload reservation was incomplete.");
  const uploaded = await fetch(reserved.uploadUrl, {
    method: "PUT",
    headers: { "content-type": contentType },
    body: Uint8Array.from(bytes),
  });
  if (!uploaded.ok) throw new Error(`Temporary private document upload failed (${uploaded.status}).`);
  const [property] = await db.select({ referenceDocuments: propertiesTable.referenceDocuments })
    .from(propertiesTable).where(eq(propertiesTable.id, propertyId)).limit(1);
  const record = property?.referenceDocuments.find(item => item.id === documentId);
  if (!record?.objectPath) throw new Error("The private document object path was not stored.");
  if (!record.objectPath.startsWith("/objects/property-reference-documents/")) {
    throw new Error("The app returned an object outside the private property-document folder.");
  }
  objectPaths.add(record.objectPath);
  await fixtureApi(
    `/api/aerial-quote/properties/${propertyId}/reference-documents/${documentId}/complete`,
    "POST",
    { businessId },
  );
  return { id: documentId, bytes, contentType, objectPath: record.objectPath, displayName };
}

async function readDocuments(propertyId: number, business: number) {
  return await fixtureApi(
    `/api/aerial-quote/properties/${propertyId}/reference-documents?businessId=${business}`,
  ) as Array<{
    id: string;
    displayName: string;
    status: string;
    contentType: string;
    contentUrl: string | null;
    archivedAt: string | null;
  }>;
}

async function signedInPage(viewport: { name: string; width: number; height: number }, selectedBusinessId: number) {
  if (!sessionId) throw new Error("Development test session is not available.");
  const page = await browser.newPage();
  await page.setViewport({
    width: viewport.width,
    height: viewport.height,
    ...(viewport.name === "mobile" ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}),
  });
  await page.setCookie({ name: SESSION_COOKIE, value: sessionId, url: previewUrl!, httpOnly: true, sameSite: "Lax" });
  await page.evaluateOnNewDocument(id => localStorage.setItem("buildpro_selection_mode", String(id)), selectedBusinessId);
  return { page, ...blockWrites(page) };
}

async function clickExactButton(page: Awaited<ReturnType<typeof browser.newPage>>, label: string) {
  const found = await page.evaluate(text => {
    const button = Array.from(document.querySelectorAll("button"))
      .find(candidate => candidate.textContent?.trim() === text);
    if (!button) return false;
    button.click();
    return true;
  }, label);
  if (!found) throw new Error(`Could not find the ${label} button.`);
}

async function screenshotProfile(
  viewport: { name: string; width: number; height: number },
  kind: "client" | "prospect",
  personId: number,
  property: { id: number; label: string },
  expectedNames: string[],
  postConversion = false,
) {
  if (!businessId) throw new Error("Business fixture is missing.");
  const { page, blockedWrites, pageErrors } = await signedInPage(viewport, businessId);
  const pathQuery = kind === "client"
    ? `/people?tab=clients&clientId=${personId}`
    : `/people?tab=prospects&openProspect=${personId}`;
  await page.goto(`${previewUrl}${pathQuery}`, { waitUntil: "domcontentloaded", timeout: 45000 });

  if (kind === "client") {
    const expectedPersonName = postConversion ? prospectFixtureName : clientFixtureName;
    await page.waitForFunction(name => document.body.innerText.includes(name), { timeout: 30000 }, expectedPersonName);
    await clickExactButton(page, "Properties");
    await page.waitForSelector(`[data-testid="button-open-property-workspace-${property.id}"]`, { timeout: 30000 });
    const opened = await page.evaluate(({ label, street }) => {
      const card = Array.from(document.querySelectorAll<HTMLButtonElement>("button[aria-expanded]"))
        .find(button => button.textContent?.includes(label) && button.textContent.includes(street));
      if (!card) return false;
      if (card.getAttribute("aria-expanded") !== "true") card.click();
      return true;
    }, { label: property.label, street: address.street });
    if (!opened) throw new Error(`${viewport.name} client property card could not be opened.`);
  } else {
    await page.waitForFunction(name => document.body.innerText.includes(name), { timeout: 30000 }, prospectFixtureName);
    await page.waitForFunction(label => document.body.innerText.includes(label), { timeout: 30000 }, property.label);
    await clickExactButton(page, "Property files");
  }

  for (const name of expectedNames) {
    await page.waitForFunction(fileName => document.body.innerText.includes(fileName), { timeout: 30000 }, name);
  }
  const docsPanel = await page.evaluate(names => {
    const rows = Array.from(document.querySelectorAll("li"))
      .filter(item => names.some(name => item.innerText.includes(name)));
    const archivedRows = rows.filter(row => row.innerText.includes("Archived"));
    return {
      foundNames: names.filter(name => document.body.innerText.includes(name)),
      archivedRows: archivedRows.length,
      hasOpenForAvailable: rows.some(row => row.querySelector("a")?.textContent?.trim() === "Open"),
      hasRestore: rows.some(row => Array.from(row.querySelectorAll("button")).some(button => /restore/i.test(button.textContent ?? ""))),
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  }, expectedNames);
  if (docsPanel.foundNames.length !== expectedNames.length) throw new Error(`${viewport.name} ${kind} profile is missing document rows.`);
  if (docsPanel.scrollWidth > docsPanel.width + 1) throw new Error(`${viewport.name} ${kind} profile has horizontal overflow.`);
  const profilePath = path.resolve(outputDir, `property-docs-${kind}${postConversion ? "-converted" : ""}-profile-${viewport.name}.jpg`);
  await page.screenshot({ path: profilePath, type: "jpeg", quality: 82, fullPage: true });

  if (kind === "client" || !postConversion) {
    await page.click(`[data-testid="button-open-property-workspace-${property.id}"]`);
    await page.waitForSelector('[data-testid="property-header"]', { timeout: 30000 });
    await page.waitForFunction(names => names.some(name => document.body.innerText.includes(name)), { timeout: 30000 }, expectedNames);
    const workspaceIdentity = await page.evaluate(() => ({
      header: document.querySelector<HTMLElement>('[data-testid="property-header"]')?.innerText ?? "",
      hasDocPanel: Boolean(document.querySelector('section[aria-labelledby^="property-documents-"]')),
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    if (!workspaceIdentity.header.includes(property.label) || !workspaceIdentity.hasDocPanel) {
      throw new Error(`${viewport.name} ${kind} property workspace lost its property or documents panel.`);
    }
    if (workspaceIdentity.scrollWidth > workspaceIdentity.width + 1) throw new Error(`${viewport.name} ${kind} property workspace has horizontal overflow.`);
    const workspacePath = path.resolve(outputDir, `property-docs-${kind}${postConversion ? "-converted" : ""}-workspace-${viewport.name}.jpg`);
    await page.screenshot({ path: workspacePath, type: "jpeg", quality: 82, fullPage: true });
    console.log(JSON.stringify({
      viewport: viewport.name,
      profile: kind,
      afterConversion: postConversion,
      propertyId: property.id,
      documentCount: expectedNames.length,
      archivedRows: docsPanel.archivedRows,
      restoreControlAvailable: docsPanel.hasRestore,
      horizontalOverflow: false,
      pageErrors: pageErrors.length,
      blockedWrites: blockedWrites.length,
      screenshots: [profilePath, workspacePath],
    }));
  } else {
    console.log(JSON.stringify({
      viewport: viewport.name,
      profile: kind,
      afterConversion: postConversion,
      propertyId: property.id,
      documentCount: expectedNames.length,
      archivedRows: docsPanel.archivedRows,
      restoreControlAvailable: docsPanel.hasRestore,
      horizontalOverflow: false,
      pageErrors: pageErrors.length,
      blockedWrites: blockedWrites.length,
      screenshots: [profilePath],
    }));
  }
  if (blockedWrites.length || pageErrors.length) {
    throw new Error(`${viewport.name} ${kind} profile had unexpected writes or browser errors: ${JSON.stringify({ blockedWrites, pageErrors })}`);
  }
  await page.close();
}

try {
  const loginPage = await browser.newPage();
  const proof = createTestLoginProof("/people");
  const loginUrl = new URL("/api/dev-test-login", previewUrl);
  loginUrl.search = new URLSearchParams({ ...proof, returnTo: "/people" }).toString();
  const loginResponse = await loginPage.goto(loginUrl.toString(), { waitUntil: "domcontentloaded" });
  if (!loginResponse?.ok()) throw new Error(`Development test login returned ${loginResponse?.status() ?? "no response"}.`);
  sessionId = (await loginPage.cookies(previewUrl)).find(cookie => cookie.name === SESSION_COOKIE)?.value;
  if (!sessionId) throw new Error("Development test session cookie was not issued.");
  await loginPage.close();

  const businesses = await fixtureApi("/api/businesses") as Array<{ id: number; slug?: string; isActive?: boolean }>;
  const business = businesses.find(item => item.slug === "general_contracting");
  const otherBusiness = businesses.find(item => item.id !== business?.id);
  if (!business?.id || !business.slug) throw new Error("General Contracting Development business was not available.");
  if (!otherBusiness?.id) throw new Error("A second Development business is required for the cross-business access check.");
  businessId = business.id;

  const client = await fixtureApi(`/api/clients?businessId=${business.id}`, "POST", {
    businessId: business.id,
    name: clientFixtureName,
    email: `doc-client-${fixtureToken}@example.invalid`,
    address: address.street,
    city: address.city,
    state: address.state,
    zip: address.zip,
    notes: "Temporary Development property-document verification fixture.",
  }) as { id?: number };
  if (!client.id) throw new Error("Temporary Development client was not created.");
  clientId = client.id;

  const prospect = await fixtureApi(`/api/prospects?businessId=${business.id}`, "POST", {
    businessLine: business.slug,
    contactName: prospectFixtureName,
    contactEmail: `doc-prospect-${fixtureToken}@example.invalid`,
    address: address.street,
    city: address.city,
    state: address.state,
    zip: address.zip,
    propertyType: "Other",
    status: "won",
    notes: "Temporary Development property-document verification fixture.",
  }) as { id?: number };
  if (!prospect.id) throw new Error("Temporary Development prospect was not created.");
  prospectId = prospect.id;

  const createProperty = async (label: string, owner: { clientId?: number; prospectId?: number }) => {
    const property = await fixtureApi(`/api/aerial-quote/properties?businessId=${business.id}`, "POST", {
      businessId: business.id,
      ...owner,
      label,
      propertyType: "Residential",
      ...address,
      notes: "Temporary Development UI verification fixture only.",
    }) as { id?: number };
    if (!property.id) throw new Error(`Temporary Development property ${label} was not created.`);
    propertyFixtures.push({ id: property.id, label });
    return property.id;
  };
  const clientPropertyId = await createProperty(clientPropertyLabel, { clientId });
  const prospectPropertyId = await createProperty(prospectPropertyLabel, { prospectId });

  const pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n", "utf8");
  const pngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/DgAAAABJRU5ErkJggg==",
    "base64",
  );
  const clientPlan = await uploadDocument(clientPropertyId, "Temporary site plan", "temporary-site-plan.pdf", "application/pdf", "site_plan", pdfBytes);
  const clientPhoto = await uploadDocument(clientPropertyId, "Temporary property photo", "temporary-photo.png", "image/png", "photograph", pngBytes);
  const prospectPlan = await uploadDocument(prospectPropertyId, "Temporary landscape plan", "temporary-landscape-plan.pdf", "application/pdf", "landscape_drawing", pdfBytes);

  const clientDocuments = await readDocuments(clientPropertyId, business.id);
  const prospectDocuments = await readDocuments(prospectPropertyId, business.id);
  if (clientDocuments.length !== 2 || prospectDocuments.length !== 1) {
    throw new Error("Multiple property documents did not coexist under their own property records.");
  }
  if ([...clientDocuments, ...prospectDocuments].some(document => document.status !== "available" || !document.contentUrl)) {
    throw new Error("An uploaded property document did not become available.");
  }

  const propertyList = await fixtureApi(`/api/aerial-quote/properties?businessId=${business.id}`) as Array<Record<string, unknown> & { id: number }>;
  const clientSafeRecord = propertyList.find(property => property.id === clientPropertyId);
  if (!clientSafeRecord || JSON.stringify(clientSafeRecord).includes(clientPlan.displayName) || JSON.stringify(clientSafeRecord).includes("objectPath")) {
    throw new Error("Ordinary property responses exposed private document metadata.");
  }
  const prospectDetail = await fixtureApi(`/api/prospects/${prospectId}`) as { properties?: Array<Record<string, unknown> & { id: number }> };
  const prospectSafeProperty = prospectDetail.properties?.find(property => property.id === prospectPropertyId);
  if (!prospectSafeProperty || JSON.stringify(prospectSafeProperty).includes(prospectPlan.displayName) || JSON.stringify(prospectSafeProperty).includes("objectPath")) {
    throw new Error("Prospect profile data exposed private document metadata.");
  }

  const authorizedDocument = await fetch(new URL(clientDocuments[0].contentUrl!, previewUrl), {
    headers: { cookie: `${SESSION_COOKIE}=${sessionId}` },
  });
  const authorizedBytes = Buffer.from(await authorizedDocument.arrayBuffer());
  if (!authorizedDocument.ok || !authorizedBytes.equals(pdfBytes)
    || authorizedDocument.headers.get("cache-control") !== "private, no-store"
    || authorizedDocument.headers.get("x-content-type-options") !== "nosniff") {
    throw new Error("The signed-in owner could not open the private property document safely.");
  }
  const unauthenticatedDocument = await fetch(new URL(clientDocuments[0].contentUrl!, previewUrl));
  if (unauthenticatedDocument.ok) throw new Error("An unauthenticated request opened a private property document.");
  const otherBusinessDocuments = await fetch(
    new URL(`/api/aerial-quote/properties/${clientPropertyId}/reference-documents?businessId=${otherBusiness.id}`, previewUrl),
    { headers: { cookie: `${SESSION_COOKIE}=${sessionId}` } },
  );
  if (otherBusinessDocuments.ok) throw new Error("A second business opened another business's property documents.");
  const otherBusinessProperties = await fixtureApi(`/api/aerial-quote/properties?businessId=${otherBusiness.id}`) as Array<{ id: number }>;
  if (otherBusinessProperties.some(property => property.id === clientPropertyId || property.id === prospectPropertyId)) {
    throw new Error("A second business listed a property it does not own.");
  }

  const archived = await fixtureApi(
    `/api/aerial-quote/properties/${clientPropertyId}/reference-documents/${clientPhoto.id}`,
    "PATCH",
    { businessId: business.id, archive: true },
  ) as { status?: string; archivedAt?: string | null; contentUrl?: string | null };
  const afterArchive = await readDocuments(clientPropertyId, business.id);
  const archivedRow = afterArchive.find(document => document.id === clientPhoto.id);
  if (archived.status !== "archived" || !archived.archivedAt || archived.contentUrl !== null
    || archivedRow?.status !== "archived" || archivedRow.contentUrl !== null) {
    throw new Error("Archiving did not retain the document record while removing its open link.");
  }
  const storedObject = await storage.getObjectEntityFile(clientPhoto.objectPath);
  const [storedMetadata] = await storedObject.getMetadata();
  if (Number(storedMetadata.size) !== pngBytes.length) {
    throw new Error("The archived private document bytes were not retained in storage.");
  }
  const archivedContent = await fetch(
    new URL(`/api/aerial-quote/properties/${clientPropertyId}/reference-documents/${clientPhoto.id}/content?businessId=${business.id}`, previewUrl),
    { headers: { cookie: `${SESSION_COOKIE}=${sessionId}` } },
  );
  if (archivedContent.status !== 404) throw new Error("An archived document remained directly openable.");

  const viewports = [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "mobile", width: 402, height: 874 },
  ];
  for (const viewport of viewports) {
    await screenshotProfile(viewport, "client", clientId, { id: clientPropertyId, label: clientPropertyLabel }, [
      clientPlan.displayName,
      clientPhoto.displayName,
    ]);
    await screenshotProfile(viewport, "prospect", prospectId, { id: prospectPropertyId, label: prospectPropertyLabel }, [
      prospectPlan.displayName,
    ]);
  }

  const convertedClient = await fixtureApi(`/api/prospects/${prospectId}/convert-to-client?businessId=${business.id}`, "POST", {}) as { id?: number; name?: string };
  if (!convertedClient.id) throw new Error("The temporary won prospect did not convert to a client.");
  convertedClientId = convertedClient.id;
  const propertiesAfterConversion = await fixtureApi(
    `/api/aerial-quote/properties?businessId=${business.id}&clientId=${convertedClientId}`,
  ) as Array<{ id: number; clientId?: number | null; prospectId?: number | null }>;
  const convertedProperty = propertiesAfterConversion.find(property => property.id === prospectPropertyId);
  if (!convertedProperty || convertedProperty.clientId !== convertedClientId || convertedProperty.prospectId !== prospectId) {
    throw new Error("Prospect conversion duplicated or detached the existing property.");
  }
  const prospectAfterConversion = await fixtureApi(`/api/prospects/${prospectId}`) as { clientId?: number | null; properties?: Array<{ id: number }> };
  if (prospectAfterConversion.clientId !== convertedClientId
    || !prospectAfterConversion.properties?.some(property => property.id === prospectPropertyId)) {
    throw new Error("Prospect conversion lost the original property association.");
  }
  const convertedDocuments = await readDocuments(prospectPropertyId, business.id);
  if (convertedDocuments.length !== 1 || convertedDocuments[0].id !== prospectPlan.id
    || convertedDocuments[0].contentUrl == null) {
    throw new Error("Prospect conversion lost the original private document link.");
  }

  for (const viewport of viewports) {
    await screenshotProfile(viewport, "client", convertedClientId, { id: prospectPropertyId, label: prospectPropertyLabel }, [
      prospectPlan.displayName,
    ], true);
  }

  console.log(JSON.stringify({
    authorizedDocumentOpen: true,
    unauthenticatedAccessDenied: !unauthenticatedDocument.ok,
    otherBusinessAccessDenied: !otherBusinessDocuments.ok && !otherBusinessProperties.some(property => property.id === clientPropertyId),
    multipleDocumentsPerProperty: true,
    archivedRecordAndPrivateBytesRetained: true,
    archivedDocumentDirectAccessDenied: archivedContent.status === 404,
    userFacingRestoreActionAvailable: false,
    prospectConversionPreservedPropertyId: prospectPropertyId,
    prospectConversionPreservedDocumentId: prospectPlan.id,
    productionAccessed: false,
  }));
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
