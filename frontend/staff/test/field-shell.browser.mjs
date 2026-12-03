// Staff/field verification uses Node.js to check built field-shell caching, offline reload and route isolation in a local browser. Fixtures are test evidence, not proof of deployed services.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { chromium } from "playwright-core";

const staffRoot = process.cwd();
const productionRoot = resolve(staffRoot, "dist");
const demoRoot = resolve(staffRoot, "node_modules/.cache/staff-demo-dist");
const evidenceDir = resolve(staffRoot, "node_modules/.cache/staff-field-runtime");
for (const path of [productionRoot, demoRoot]) assert(existsSync(join(path, "index.html")), `Build output missing: ${path}`);
await mkdir(evidenceDir, { recursive: true });

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

async function makeServer(root, label) {
  const requests = [];
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url || "/", "http://127.0.0.1").pathname;
    const record = { method: request.method, path: pathname, status: 200, bytes: 0 };
    requests.push(record);
    const send = (status, body, contentType) => {
      const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
      record.status = status;
      record.bytes = bytes.length;
      response.writeHead(status, { "content-type": contentType, "content-length": bytes.length, "cache-control": "no-store" });
      response.end(bytes);
    };

    if (request.method !== "GET") return send(405, "method not allowed", "text/plain; charset=utf-8");
    if (pathname === "/") return send(200, `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main>Local public-root fixture · ${label}</main>`, "text/html; charset=utf-8");
    if (pathname === "/auth/me") return send(200, JSON.stringify({ user: { id: "fictional-shell-check", name: "Demo staff", email: "staff@example.invalid" }, capabilities: {} }), "application/json; charset=utf-8");
    if (pathname.startsWith("/auth/") || pathname.startsWith("/api/")) return send(200, JSON.stringify({ probe: "network-only fixture" }), "application/json; charset=utf-8");

    let file;
    if (pathname.startsWith("/staff/assets/")) file = join(root, "assets", pathname.slice("/staff/assets/".length));
    else if (pathname === "/staff/field/sw.js") file = join(root, "field", "sw.js");
    else if (pathname === "/staff/field/manifest.webmanifest") file = join(root, "field", "manifest.webmanifest");
    else if (pathname === "/staff/field/icon.svg") file = join(root, "field", "icon.svg");
    else if (pathname.startsWith("/staff/")) file = join(root, "index.html");
    else return send(404, "not found", "text/plain; charset=utf-8");

    const rootResolved = resolve(root);
    const fileResolved = resolve(file);
    if (!fileResolved.startsWith(rootResolved)) return send(404, "not found", "text/plain; charset=utf-8");
    try {
      const body = await readFile(fileResolved);
      send(200, body, mime[extname(fileResolved)] || "application/octet-stream");
    } catch {
      send(404, "not found", "text/plain; charset=utf-8");
    }
  });
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  return { server, url: `http://127.0.0.1:${address.port}`, requests, close: () => new Promise((done) => server.close(done)) };
}

async function sizeOfBuild(root) {
  const files = [join(root, "index.html"), ...["assets"].flatMap((folder) => [])];
  const assets = (await (await import("node:fs/promises")).readdir(join(root, "assets"))).map((name) => join(root, "assets", name));
  const report = [];
  for (const file of [...files, ...assets, join(root, "field", "sw.js"), join(root, "field", "manifest.webmanifest")]) {
    if (!existsSync(file)) continue;
    const info = await stat(file);
    report.push({ path: relative(root, file).replaceAll("\\", "/"), bytes: info.size });
  }
  return report;
}

const production = await makeServer(productionRoot, "production build fixture");
const demo = await makeServer(demoRoot, "fictional demo build");
let browser;
const checks = [];
try {
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const externalRequests = [];
  const productionContext = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" });
  productionContext.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== production.url) externalRequests.push({ url: request.url(), resourceType: request.resourceType() });
  });
  const page = await productionContext.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(production.url + "/", { waitUntil: "load" });
  await page.evaluate(async () => {
    const old = await caches.open("srnc-field-shell-v1");
    await old.put(new URL("/staff/field/", location.origin).href, new Response("OLD-FIELD-SHELL"));
  });

  const firstVisitRequestStart = production.requests.length;
  const firstResponse = await page.goto(production.url + "/staff/field/", { waitUntil: "load" });
  assert(firstResponse?.ok(), "Fresh production field route should load from the local preview fixture.");
  await page.getByRole("heading", { name: "Good morning, Demo staff" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.deepEqual(externalRequests, [], "Fresh field route attempted an off-origin request.");
  const firstLoad = await page.evaluate(() => {
    const navigation = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource").filter((entry) => new URL(entry.name).origin === location.origin);
    const rows = resources.map((entry) => ({ path: new URL(entry.name).pathname, transferSize: entry.transferSize, encodedBodySize: entry.encodedBodySize, decodedBodySize: entry.decodedBodySize }));
    return {
      viewport: { width: innerWidth, height: innerHeight },
      scrollWidth: document.documentElement.scrollWidth,
      navigation: navigation && { transferSize: navigation.transferSize, encodedBodySize: navigation.encodedBodySize, decodedBodySize: navigation.decodedBodySize },
      resources: rows,
      sameOriginDecodedBodyBytes: (navigation?.decodedBodySize || 0) + rows.reduce((sum, item) => sum + item.decodedBodySize, 0),
      sameOriginTransferBytes: (navigation?.transferSize || 0) + rows.reduce((sum, item) => sum + item.transferSize, 0),
    };
  });
  assert.equal(firstLoad.viewport.width, 390);
  assert(firstLoad.scrollWidth <= firstLoad.viewport.width, "Production field shell overflows at 390px.");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.waitForFunction(async () => {
    for (const name of await caches.keys()) {
      const urls = (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname);
      if (urls.some((path) => path.startsWith("/staff/assets/"))) return true;
    }
    return false;
  });

  const initialVisitServerRequests = production.requests.slice(firstVisitRequestStart).map(({ method, path, status, bytes }) => ({ method, path, status, decodedBodyBytes: bytes }));
  const initialVisitDecodedBodyBytes = initialVisitServerRequests.reduce((sum, request) => sum + request.decodedBodyBytes, 0);
  const manifestInfo = await page.evaluate(async () => {
    const href = document.querySelector('link[rel="manifest"]')?.href;
    if (!href) return { missing: true };
    const response = await fetch(href);
    return { href: new URL(href).pathname, status: response.status, manifest: await response.json() };
  });
  assert.equal(manifestInfo.status, 200);
  assert.equal(manifestInfo.manifest.start_url, "/staff/field/");
  assert.equal(manifestInfo.manifest.scope, "/staff/field/");
  assert.equal(manifestInfo.manifest.display, "standalone");
  assert(existsSync(join(productionRoot, "field", "icon.svg")), "Install icon file is missing from the production build.");
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  const workerOnline = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration("/staff/field/");
    const cacheNames = await caches.keys();
    const cachedUrls = [];
    for (const name of cacheNames) {
      for (const request of await (await caches.open(name)).keys()) cachedUrls.push(new URL(request.url).pathname);
    }
    return { scope: registration?.scope, state: registration?.active?.state, controller: navigator.serviceWorker.controller?.scriptURL, cacheNames, cachedUrls };
  });
  assert.equal(new URL(workerOnline.scope).pathname, "/staff/field/");
  assert(workerOnline.cacheNames.includes("srnc-field-shell-v2"));
  assert(!workerOnline.cacheNames.includes("srnc-field-shell-v1"), "Old field shell cache survived worker activation.");
  assert(workerOnline.cachedUrls.some((path) => path.startsWith("/staff/assets/")), "Field app assets were not cached.");
  assert(workerOnline.cachedUrls.every((path) => !path.startsWith("/auth/") && !path.startsWith("/api/")), "Private API paths were cached.");
  const authProbeResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/auth/probe");
  const apiProbeResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/probe");
  await page.evaluate(async () => Promise.all([fetch("/auth/probe"), fetch("/api/probe")]));
  const [authResponse, apiResponse] = await Promise.all([authProbeResponse, apiProbeResponse]);
  assert.equal(authResponse.status(), 200);
  assert.equal(apiResponse.status(), 200);
  assert.equal(await authResponse.fromServiceWorker(), false);
  assert.equal(await apiResponse.fromServiceWorker(), false);

  await page.goto(production.url + "/", { waitUntil: "load" });
  assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), false, "Field worker controlled public root fixture.");
  await page.goto(production.url + "/staff/admin/", { waitUntil: "load" });
  assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), false, "Field worker controlled staff admin route.");
  await page.goto(production.url + "/staff/field/", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  await productionContext.setOffline(true);
  const offlineNavigation = await page.goto(production.url + "/staff/field/", { waitUntil: "load" });
  assert(offlineNavigation?.ok(), "Cached field shell did not load navigation while offline.");
  const offlineNavigationFromWorker = await offlineNavigation.fromServiceWorker();
  assert.equal(offlineNavigationFromWorker, true, "Offline navigation was not served by the field worker cache.");
  assert(await page.getByRole("heading", { name: "Staff services aren’t connected yet." }).isVisible(), "Offline app did not show the honest unavailable-session state.");
  const offlineProbe = await page.evaluate(async () => {
    const results = {};
    for (const path of ["/auth/probe", "/api/probe"]) {
      try { const response = await fetch(path); results[path] = { status: response.status }; }
      catch (error) { results[path] = { rejected: true, name: error.name }; }
    }
    const cacheNames = await caches.keys();
    const cachedUrls = [];
    for (const name of cacheNames) for (const request of await (await caches.open(name)).keys()) cachedUrls.push(new URL(request.url).pathname);
    return { online: navigator.onLine, results, cachedUrls };
  });
  assert.equal(offlineProbe.online, false);
  assert(offlineProbe.results["/auth/probe"].rejected && offlineProbe.results["/api/probe"].rejected, "Offline API requests were unexpectedly supplied from the worker cache.");
  assert(offlineProbe.cachedUrls.every((path) => !path.startsWith("/auth/") && !path.startsWith("/api/")));
  await page.screenshot({ path: join(evidenceDir, "field-offline-shell-390x844.png") });
  await productionContext.close();
  checks.push({ name: "production field shell, scope, cache isolation, and offline navigation", status: "passed", workerOnline, offlineNavigationFromWorker, offlineProbe });

  const demoContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "allow" });
  demoContext.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== demo.url) externalRequests.push({ url: request.url(), resourceType: request.resourceType() });
  });
  const demoPage = await demoContext.newPage();
  demoPage.setDefaultTimeout(15000);
  await demoPage.goto(demo.url + "/staff/admin/", { waitUntil: "load" });
  await demoPage.getByRole("heading", { name: "Daily overview" }).waitFor();
  await demoPage.evaluate(() => document.fonts.ready);
  const desktopMetrics = await demoPage.evaluate(() => ({ width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth }));
  assert.deepEqual(desktopMetrics, { width: 1440, height: 900, scrollWidth: 1440 });
  await demoPage.screenshot({ path: join(evidenceDir, "admin-demo-1440x900.png") });

  await demoPage.getByRole("link", { name: "Website content" }).first().click();
  await demoPage.getByRole("link", { name: /A community garden skills day/ }).click();
  const preview = demoPage.getByText("PRIVATE PREVIEW · FICTIONAL DEMO");
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await demoPage.setViewportSize(viewport);
    await demoPage.getByRole("button", { name: "Preview draft" }).click();
    await preview.waitFor();
    assert.equal(await demoPage.getByRole("button", { name: "Publish", exact: true }).isDisabled(), true);
    await demoPage.getByRole("button", { name: "Close preview" }).click();
    await preview.waitFor({ state: "hidden" });
  }
  checks.push({ name: "fictional draft preview opens, closes, and reopens; missing guardian consent blocks Publish", status: "passed" });

  await demoPage.setViewportSize({ width: 390, height: 844 });
  await demoPage.goto(demo.url + "/staff/field/", { waitUntil: "load" });
  await demoPage.getByRole("heading", { name: "Good morning, Mele" }).waitFor();
  await demoPage.evaluate(() => document.fonts.ready);
  const field390 = await demoPage.evaluate(() => ({ width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth }));
  assert.deepEqual(field390, { width: 390, height: 844, scrollWidth: 390 });
  await demoPage.screenshot({ path: join(evidenceDir, "field-demo-390x844.png") });

  await demoPage.setViewportSize({ width: 360, height: 780 });
  await demoPage.evaluate(() => document.fonts.ready);
  const field360 = await demoPage.evaluate(() => ({ width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth }));
  assert.deepEqual(field360, { width: 360, height: 780, scrollWidth: 360 });
  await demoPage.screenshot({ path: join(evidenceDir, "field-demo-360x780.png") });
  await demoContext.close();
  checks.push({ name: "fictional demo admin and field viewport review", status: "passed", desktopMetrics, field390, field360 });

  const productionFiles = await sizeOfBuild(productionRoot);
  const demoFiles = await sizeOfBuild(demoRoot);
  assert.deepEqual(externalRequests, [], "Staff screens attempted off-origin requests.");
  const evidence = {
    date: new Date().toISOString(),
    browser: { version: browser.version(), engine: "Installed Chrome via Playwright Core", context: "new isolated headless context; no user profile or credentials" },
    servers: { production: production.url, demo: demo.url, bind: "127.0.0.1 ephemeral ports", fixtures: "fictional local HTTP only" },
    externalRequests: { attempted: externalRequests, total: externalRequests.length },
    firstLoad,
    firstLoadMeasurement: "Fresh browser context on the production-default build. Browser Resource Timing reports page-visible transferSize (headers plus encoded body when available) and decodedBodySize. The separate loopback request log counts the first navigation, manifest, service-worker install, and worker cache-warming body bytes, including duplicate uncached assets. The fixture sends uncompressed files. No route interception is used; off-origin request events are recorded and asserted absent. These are local browser and fixture measurements; they do not estimate real mobile wire overhead or transport compression.",
    firstVisitNetwork: { requests: initialVisitServerRequests, decodedBodyBytes: initialVisitDecodedBodyBytes, headersExcluded: true },
    installManifest: { ...manifestInfo, iconFilePresent: true },
    productionBuildFiles: productionFiles,
    demoBuildFiles: demoFiles,
    productionServerRequests: production.requests,
    demoServerRequests: demo.requests,
    checks,
  };
  await writeFile(join(evidenceDir, "runtime-evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
  process.stdout.write(JSON.stringify({ firstLoad, checks, productionBuildFiles: productionFiles, demoBuildFiles: demoFiles, evidence: join(evidenceDir, "runtime-evidence.json") }, null, 2) + "\n");
} finally {
  if (browser) await browser.close();
  await production.close();
  await demo.close();
}
