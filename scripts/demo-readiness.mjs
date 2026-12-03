#!/usr/bin/env node
// The deployment diagnostic uses Node.js HTTP checks to report anonymous route delivery; passing checks do not prove authenticated workflows or AWS configuration.
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const PUBLIC_ROUTES = ["/", "/about", "/work/education", "/contact", "/privacy", "/impact", "/inquire"];

// Identify an HTML content type so a single-page fallback cannot masquerade as an API response.
export function isHtml(contentType = "") {
  return /^text\/html(?:\s*;|$)/i.test(contentType);
}

// Compare observed status, type and redirect location with the route check's expectations.
export function assessResponse(check, response, contentType) {
  const html = isHtml(contentType);
  let pass = response.status === check.status;
  if (check.contentType === "html") pass &&= html;
  if (check.contentType === "json") pass &&= /^application\/json(?:\s*;|$)/i.test(contentType);
  if (check.contentType === "manifest") pass &&= /^application\/(?:manifest\+json|json)(?:\s*;|$)/i.test(contentType);
  if (check.contentType === "javascript") pass &&= /^(?:application|text)\/(?:javascript|ecmascript)(?:\s*;|$)/i.test(contentType);
  if (check.contentType === "not-html") pass &&= !html;
  if (check.location) pass &&= response.headers.get("location") === check.location;
  let scope = null;
  if (check.scope) {
    const scriptDirectory = check.path.slice(0, check.path.lastIndexOf("/") + 1);
    const allowedHeader = response.headers.get("service-worker-allowed");
    const responseUrl = response.url || "http://demo.invalid/";
    const parsedScope = allowedHeader ? new URL(allowedHeader, responseUrl) : new URL(scriptDirectory, responseUrl);
    scope = parsedScope.origin === new URL(responseUrl).origin ? parsedScope.pathname : "(cross-origin)";
    pass &&= scope === check.scope;
  }
  return {
    name: check.name,
    path: check.path,
    status: pass ? "PASS" : "FAIL",
    actualStatus: response.status,
    actualContentType: contentType || "(missing)",
    ...(check.scope ? { effectiveMaximumWorkerScope: scope } : {}),
    expected: `${check.status}${check.contentType ? ` ${check.contentType}` : ""}${check.location ? ` Location: ${check.location}` : ""}`,
    note: check.note || "",
  };
}

// Return only protocol and host so report URLs do not retain credentials, paths or query data.
export function redactOrigin(input) {
  const url = new URL(input);
  return `${url.protocol}//${url.host}`;
}

// Build anonymous public, staff-redirect and reserved-API route checks for the selected origin.
function checksForOrigin() {
  const routes = PUBLIC_ROUTES.map((path) => ({ name: `Public route ${path}`, path, status: 200, contentType: "html" }));
  return [
    ...routes,
    { name: "Staff root redirects to sign-in", path: "/staff", status: 302, location: "/staff/sign-in", note: "Redirect contract only; no sign-in was attempted." },
    { name: "Staff sign-in page", path: "/staff/sign-in", status: 200, contentType: "html" },
    { name: "Staff admin nested refresh shell", path: "/staff/admin/demo-readiness-refresh", status: 200, contentType: "html", note: "HTML shell proves route delivery only, not identity, capabilities, authorization, or data access." },
    { name: "Staff field nested refresh shell", path: "/staff/field/demo-readiness-refresh", status: 200, contentType: "html", note: "HTML shell proves route delivery only, not identity, capabilities, authorization, or sync." },
    { name: "Field worker URL and effective maximum scope", path: "/staff/field/sw.js", status: 200, contentType: "javascript", scope: "/staff/field/", note: "Browser default maximum scope is the script directory unless Service-Worker-Allowed overrides it; the client registration source separately sets scope to /staff/field/." },
    { name: "Field service worker manifest", path: "/staff/field/manifest.webmanifest", status: 200, contentType: "manifest" },
    { name: "Anonymous identity endpoint", path: "/auth/me", status: 401, contentType: "json", note: "Anonymous check only; no credential or cookie is sent." },
    { name: "Unknown API path is not SPA HTML", path: "/api/demo-readiness-nonexistent", status: 404, contentType: "not-html" },
    { name: "Unknown auth path is not SPA HTML", path: "/auth/demo-readiness-nonexistent", status: 404, contentType: "not-html" },
  ];
}

// Run an anonymous GET with a timeout and manual redirects and return structured route evidence.
async function requestCheck(baseUrl, check, timeoutMs) {
  const url = new URL(check.path, baseUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      credentials: "omit",
      headers: { accept: "text/html,application/json,application/javascript,*/*;q=0.5" },
      signal: controller.signal,
    });
    const result = assessResponse(check, response, response.headers.get("content-type") || "");
    return result;
  } catch (error) {
    return {
      name: check.name,
      path: check.path,
      status: "UNVERIFIED",
      actualStatus: null,
      actualContentType: "(unavailable)",
      expected: `${check.status}${check.contentType ? ` ${check.contentType}` : ""}`,
      note: error?.name === "AbortError" ? `Request timed out after ${timeoutMs} ms.` : "Origin could not be reached; response details were omitted.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

// Read the runner's Git commit or return null when Git metadata is unavailable.
function getCommit() {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return null; }
}

// Execute the route checks and attach commit/time evidence without claiming authenticated workflow coverage.
export async function buildReport({ baseUrl, timeoutMs = 5000, fetchImpl = requestCheck, runnerCommit = getCommit(), testedTargetCommit = null, now = new Date() }) {
  const results = [];
  for (const check of checksForOrigin()) results.push(await fetchImpl(baseUrl, check, timeoutMs));
  return {
    reportVersion: 1,
    generatedAt: now.toISOString(),
    testedOrigin: redactOrigin(baseUrl),
    runnerCommit,
    testedTargetCommit,
    targetCommitEvidence: testedTargetCommit
      ? "Explicitly supplied by the operator; this CLI does not independently validate target-code provenance."
      : "Unknown/unverified; target code is never inferred from the runner checkout.",
    mode: "read-only; anonymous GET requests only; no cookies, credentials, form submissions, or writes",
    checks: results,
    limits: [
      "A 200 HTML app shell proves delivery only. It does not prove sign-in, authorization, capabilities, meaningful staff metrics, database integration, or field sync.",
      "This probe does not inspect or retain response bodies, cookies, query values, names, contact details, beneficiary information, or private media.",
      "A passing route check is not a production readiness certification. Run owner acceptance and infrastructure evidence checks separately.",
    ],
  };
}

// Render the structured readiness report as a reviewable Markdown document.
function markdown(report) {
  const lines = [
    "# Demo readiness evidence", "",
    `- Generated: ${report.generatedAt}`,
    `- Tested origin: ${report.testedOrigin}`,
    `- Runner commit: ${report.runnerCommit || "unavailable"}`,
    `- Tested target commit: ${report.testedTargetCommit || "unknown / unverified"}`,
    `- Target commit evidence: ${report.targetCommitEvidence}`,
    `- Mode: ${report.mode}`, "",
    "| Check | Result | HTTP | Content type | Expected | Note |", "|---|---|---:|---|---|---|",
  ];
  for (const check of report.checks) lines.push(`| ${check.name} | ${check.status} | ${check.actualStatus ?? "—"} | ${check.actualContentType} | ${check.expected} | ${check.note.replaceAll("|", "\\|")} |`);
  lines.push("", "## Limits", "", ...report.limits.map((limit) => `- ${limit}`), "");
  return lines.join("\n");
}

// Parse supported CLI options and reject invalid input before checks run.
function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (["--base-url", "--timeout-ms", "--out", "--format", "--target-commit"].includes(arg)) options[arg.slice(2)] = argv[++i];
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!options.help && !options["base-url"]) throw new Error("--base-url is required; no origin is assumed.");
  if (options["base-url"]) {
    const url = new URL(options["base-url"]);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error("--base-url must be an http(s) origin or path without credentials, query, or fragment.");
    options.baseUrl = url.origin;
  }
  options.timeoutMs = Number(options["timeout-ms"] || 5000);
  if (!Number.isInteger(options.timeoutMs) || options.timeoutMs < 100 || options.timeoutMs > 60000) throw new Error("--timeout-ms must be an integer from 100 to 60000.");
  options.format = options.format || "markdown";
  if (!["markdown", "json"].includes(options.format)) throw new Error("--format must be markdown or json.");
  if (options["target-commit"] && !/^[0-9a-f]{7,40}$/i.test(options["target-commit"])) throw new Error("--target-commit must be a 7–40 character hexadecimal Git SHA.");
  options.testedTargetCommit = options["target-commit"] || null;
  return options;
}

// Parse CLI options, run anonymous route checks and write the selected report format with a meaningful exit code.
async function main() {
  let options;
  try { options = parseArgs(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 2; return; }
  if (options.help) {
    console.log("Usage: node scripts/demo-readiness.mjs --base-url http://127.0.0.1:3086 [--target-commit <verified-sha>] [--timeout-ms 5000] [--format markdown|json] [--out report.md]");
    return;
  }
  const report = await buildReport({ baseUrl: options.baseUrl, timeoutMs: options.timeoutMs, testedTargetCommit: options.testedTargetCommit });
  const output = options.format === "json" ? `${JSON.stringify(report, null, 2)}\n` : markdown(report);
  if (options.out) await writeFile(options.out, output, "utf8");
  else process.stdout.write(output);
  if (report.checks.some((item) => item.status !== "PASS")) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
