// API/database verification uses Node.js to check anonymous route checks and report/CLI evidence boundaries. Fixtures are test evidence, not proof of deployed services.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assessResponse, buildReport, redactOrigin } from "../scripts/demo-readiness.mjs";

const cliPath = fileURLToPath(new URL("../scripts/demo-readiness.mjs", import.meta.url));
const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], { cwd: repoRoot, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, stdout, stderr }));
  });
}

test("classifies SPA HTML fallback and enforces the expected route content", () => {
  const html = assessResponse({ name: "API error", path: "/api/nope", status: 404, contentType: "not-html" }, { status: 200, headers: new Headers() }, "text/html; charset=utf-8");
  assert.equal(html.status, "FAIL");
  const apiError = assessResponse({ name: "API error", path: "/api/nope", status: 404, contentType: "not-html" }, { status: 404, headers: new Headers() }, "text/plain; charset=utf-8");
  assert.equal(apiError.status, "PASS");
});

test("recognizes manifest and JavaScript content types and redirect location", () => {
  assert.equal(assessResponse({ name: "manifest", path: "/manifest.webmanifest", status: 200, contentType: "manifest" }, { status: 200, headers: new Headers() }, "application/manifest+json").status, "PASS");
  assert.equal(assessResponse({ name: "worker", path: "/sw.js", status: 200, contentType: "javascript" }, { status: 200, headers: new Headers() }, "text/javascript").status, "PASS");
  assert.equal(assessResponse({ name: "redirect", path: "/staff", status: 302, location: "/staff/sign-in" }, { status: 302, headers: new Headers({ location: "/staff/sign-in" }) }, "text/plain").status, "PASS");
});

test("checks service-worker maximum scope against its script directory", () => {
  const check = { name: "worker scope", path: "/staff/field/sw.js", status: 200, contentType: "javascript", scope: "/staff/field/" };
  const response = { status: 200, url: "http://local.test/staff/field/sw.js", headers: new Headers() };
  assert.equal(assessResponse(check, response, "application/javascript").status, "PASS");
  response.headers = new Headers({ "service-worker-allowed": "/" });
  assert.equal(assessResponse(check, response, "application/javascript").status, "FAIL");
});

test("read-only report handles an unreachable origin without exposing response data", async () => {
  const report = await buildReport({
    baseUrl: "https://unavailable.invalid/private-path?secret=never-report",
    runnerCommit: "local-runner-sha",
    now: new Date("2026-12-01T12:00:00.000Z"),
    fetchImpl: async (_base, check) => ({ name: check.name, path: check.path, status: "UNVERIFIED", actualStatus: null, actualContentType: "(unavailable)", expected: "200", note: "Origin could not be reached; response details were omitted." }),
  });
  const serialized = JSON.stringify(report);
  assert.equal(report.testedOrigin, "https://unavailable.invalid");
  assert.equal(report.runnerCommit, "local-runner-sha");
  assert.equal(report.testedTargetCommit, null);
  assert.match(report.targetCommitEvidence, /never inferred from the runner checkout/);
  assert.ok(report.checks.every((check) => check.status === "UNVERIFIED"));
  assert.doesNotMatch(serialized, /never-report|private-path|secret/i);
  assert.equal(redactOrigin("https://user:password@example.org/path?q=secret"), "https://example.org");
});

test("a remote report never attributes runner HEAD to target code", async () => {
  const report = await buildReport({
    baseUrl: "https://deployed.example",
    runnerCommit: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    fetchImpl: async (_base, check) => ({ name: check.name, path: check.path, status: "UNVERIFIED", actualStatus: null, actualContentType: "(unavailable)", expected: "unknown", note: "fixture" }),
  });
  assert.equal(report.runnerCommit, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  assert.equal(report.testedTargetCommit, null);
  assert.match(report.targetCommitEvidence, /unknown\/unverified/i);
});

test("HTTP fixture proves GET-only behavior and sanitized status reporting", async (t) => {
  const methods = [];
  const server = createServer((request, response) => {
    methods.push(request.method);
    if (request.url === "/staff") { response.writeHead(302, { location: "/staff/sign-in" }); response.end(); return; }
    if (request.url === "/auth/me") { response.writeHead(401, { "content-type": "application/json" }); response.end("{}"); return; }
    if (request.url.startsWith("/api/") || request.url.startsWith("/auth/")) { response.writeHead(404, { "content-type": "text/plain" }); response.end("private fixture response must not be captured"); return; }
    if (request.url.endsWith("manifest.webmanifest")) { response.writeHead(200, { "content-type": "application/manifest+json" }); response.end("{}"); return; }
    if (request.url.endsWith("sw.js")) { response.writeHead(200, { "content-type": "text/javascript" }); response.end("self; fixture"); return; }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<html><body>fixture only</body></html>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const report = await buildReport({ baseUrl: `http://127.0.0.1:${port}`, runnerCommit: null });
  assert.deepEqual(new Set(methods), new Set(["GET"]));
  const publicRoot = report.checks.find((item) => item.path === "/");
  assert.equal(publicRoot.status, "PASS");
  const api = report.checks.find((item) => item.path === "/api/demo-readiness-nonexistent");
  assert.equal(api.status, "PASS");
  assert.doesNotMatch(JSON.stringify(report), /private fixture response|fixture only/);
});

test("CLI exits nonzero for bad arguments, unreachable origins, and failed checks", async (t) => {
  const invalid = await runCli(["--not-a-real-option"]);
  assert.equal(invalid.code, 2);
  assert.match(invalid.stderr, /Unknown option/);
  const invalidTarget = await runCli(["--base-url", "https://example.test", "--target-commit", "runner-is-not-a-sha"]);
  assert.equal(invalidTarget.code, 2);
  assert.match(invalidTarget.stderr, /hexadecimal Git SHA/);

  const unreachable = await runCli(["--base-url", "http://127.0.0.1:1", "--timeout-ms", "100"]);
  assert.equal(unreachable.code, 1);
  assert.match(unreachable.stdout, /UNVERIFIED/);

  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("fixture HTML response");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const failedCheck = await runCli(["--base-url", `http://127.0.0.1:${port}`, "--timeout-ms", "100"]);
  assert.equal(failedCheck.code, 1);
  assert.match(failedCheck.stdout, /FAIL/);
});
