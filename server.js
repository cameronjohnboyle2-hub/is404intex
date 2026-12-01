require("dotenv").config();

const http = require("node:http");
const https = require("node:https");
const { existsSync, mkdirSync, readFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const { createHmac, randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { OAuth2Client } = require("google-auth-library");

const pagePath = path.join(__dirname, "index.html");
const localHttps = process.env.NODE_ENV !== "production" || process.argv.includes("--https");
const port = Number.parseInt((localHttps ? process.env.HTTPS_PORT : process.env.PORT) || "3000", 10);
const localTlsDirectory = path.join(__dirname, ".localhost-tls");
const localTlsKey = path.join(localTlsDirectory, "key.pem");
const localTlsCertificate = path.join(localTlsDirectory, "cert.pem");
const facebookAppId = /^\d+$/.test(process.env.FACEBOOK_APP_ID || "") ? process.env.FACEBOOK_APP_ID : "";
const facebookAppSecret = process.env.FACEBOOK_APP_SECRET;
const googleClientId = process.env.GOOGLE_CLIENT_ID;
const scryptAsync = promisify(scrypt);
const staffEmails = new Set(
  (process.env.STAFF_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
);
let staffPasswordHashes = {};
try {
  const configuredHashes = JSON.parse(process.env.STAFF_PASSWORD_HASHES || "{}");
  if (configuredHashes && typeof configuredHashes === "object" && !Array.isArray(configuredHashes)) {
    staffPasswordHashes = configuredHashes;
  }
} catch {
  console.error("STAFF_PASSWORD_HASHES must be valid JSON.");
}
const googleClient = googleClientId ? new OAuth2Client(googleClientId) : null;
const sessions = new Map();
const passwordFailures = new Map();
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const passwordLockoutMs = 15 * 60 * 1000;
const secureCookie = localHttps || process.env.NODE_ENV === "production" ? "; Secure" : "";

function ensureLocalTlsCertificate() {
  if (existsSync(localTlsKey) && existsSync(localTlsCertificate)) return;

  mkdirSync(localTlsDirectory, { recursive: true, mode: 0o700 });
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "365",
    "-keyout", localTlsKey,
    "-out", localTlsCertificate,
    "-subj", "/CN=localhost",
    "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
  ], { stdio: "ignore" });
}

function sendJson(response, status, body, headers = {}) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(body));
}

function readJson(request, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > maxBytes) {
        reject(Object.assign(new Error("Request is too large."), { statusCode: 413 }));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(Object.assign(new Error("Request body must be valid JSON."), { statusCode: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function cookieValue(request, name) {
  const prefix = `${name}=`;
  return (request.headers.cookie || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

function isSameOrigin(request, origin) {
  if (!origin || !request.headers.host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === request.headers.host &&
      (parsedOrigin.protocol === "http:" || parsedOrigin.protocol === "https:");
  } catch {
    return false;
  }
}

function startStaffSession(response, provider, email, name) {
  if (!staffEmails.has(email)) {
    sendJson(response, 403, { error: `This ${provider} account is not on the staff access list.` });
    return;
  }

  const sessionId = randomBytes(32).toString("base64url");
  sessions.set(sessionId, {
    email,
    name,
    expiresAt: Date.now() + sessionLifetimeMs,
  });
  sendJson(response, 200, { email, name }, {
    "set-cookie": `src_staff_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800${secureCookie}`,
  });
}

async function signInWithPassword(request, response) {
  if (!staffEmails.size || !Object.keys(staffPasswordHashes).length) {
    sendJson(response, 503, { error: "Traditional sign-in is not configured on the server." });
    return;
  }

  try {
    const body = await readJson(request);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const attemptKey = `${request.socket.remoteAddress || "unknown"}:${email}`;
    const priorFailures = passwordFailures.get(attemptKey);
    if (priorFailures?.lockedUntil > Date.now()) {
      sendJson(response, 429, { error: "Too many sign-in attempts. Try again in 15 minutes." });
      return;
    }
    const passwordRecord = staffPasswordHashes[email];
    if (!email || password.length === 0 || password.length > 1024 || !passwordRecord || !staffEmails.has(email)) {
      sendJson(response, 401, { error: "Email or password is incorrect." });
      return;
    }

    const salt = Buffer.from(passwordRecord.salt || "", "hex");
    const expectedHash = Buffer.from(passwordRecord.hash || "", "hex");
    if (salt.length !== 16 || expectedHash.length !== 64) {
      sendJson(response, 503, { error: "Traditional sign-in credentials are not configured correctly." });
      return;
    }

    const actualHash = await scryptAsync(password, salt, expectedHash.length);
    if (!timingSafeEqual(Buffer.from(actualHash), expectedHash)) {
      const failureCount = (priorFailures?.count || 0) + 1;
      passwordFailures.set(attemptKey, {
        count: failureCount,
        lockedUntil: failureCount >= 5 ? Date.now() + passwordLockoutMs : 0,
      });
      sendJson(response, failureCount >= 5 ? 429 : 401, {
        error: failureCount >= 5
          ? "Too many sign-in attempts. Try again in 15 minutes."
          : "Email or password is incorrect.",
      });
      return;
    }
    passwordFailures.delete(attemptKey);
    startStaffSession(response, "Email and password", email, email);
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.statusCode ? error.message : "Sign-in could not be completed." });
  }
}

async function facebookGraph(pathname, params, bearer) {
  const url = new URL(pathname, "https://graph.facebook.com/v25.0/");
  url.search = new URLSearchParams(params);
  url.searchParams.set("appsecret_proof", createHmac("sha256", facebookAppSecret).update(bearer).digest("hex"));
  const result = await fetch(url, {
    headers: { Authorization: `Bearer ${bearer}` },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!result.ok) {
    if ([400, 401, 403].includes(result.status)) {
      throw Object.assign(new Error("Facebook could not verify the sign-in credentials."), { statusCode: 401 });
    }
    throw new Error("Facebook request failed.");
  }
  return result.json();
}

async function signInWithFacebook(request, response) {
  if (!facebookAppId || !facebookAppSecret || !staffEmails.size) {
    sendJson(response, 503, { error: "Facebook sign-in needs FACEBOOK_APP_ID, FACEBOOK_APP_SECRET, and STAFF_EMAILS on the server." });
    return;
  }

  try {
    const body = await readJson(request);
    const token = body?.accessToken;
    if (typeof token !== "string" || !token.trim() || token.length > 12_000) {
      sendJson(response, 400, { error: "Facebook did not return a valid access token." });
      return;
    }

    const { data } = await facebookGraph("debug_token", { input_token: token }, `${facebookAppId}|${facebookAppSecret}`);
    if (data?.is_valid !== true || data.app_id !== facebookAppId || data.type !== "USER" || !data.user_id) {
      sendJson(response, 401, { error: "Facebook could not verify this account for the staff portal." });
      return;
    }

    const profile = await facebookGraph("me", { fields: "id,name,email" }, token);
    if (profile.id !== data.user_id) {
      sendJson(response, 401, { error: "Facebook could not verify this account for the staff portal." });
      return;
    }

    const email = profile.email?.trim().toLowerCase();
    if (!email) {
      sendJson(response, 403, { error: "Facebook must share your staff email address to sign in." });
      return;
    }
    startStaffSession(response, "Facebook", email, profile.name || email);
  } catch (error) {
    sendJson(response, error.statusCode || 502, {
      error: error.statusCode ? error.message : "Facebook sign-in is unavailable. Please try again.",
    });
  }
}

async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  const pathname = url.pathname;

  if (request.method === "POST" && ["/auth/google", "/auth/facebook", "/auth/password"].includes(pathname)) {
    if (!isSameOrigin(request, request.headers.origin)) {
      sendJson(response, 403, { error: "Sign-in request origin could not be verified." });
      return;
    }
    if (pathname === "/auth/facebook") {
      await signInWithFacebook(request, response);
      return;
    }
    if (pathname === "/auth/password") {
      await signInWithPassword(request, response);
      return;
    }
    if (!googleClient || staffEmails.size === 0) {
      sendJson(response, 503, {
        error: "Set GOOGLE_CLIENT_ID and STAFF_EMAILS in your local .env file before signing in.",
      });
      return;
    }

    try {
      const body = await readJson(request);
      if (typeof body.credential !== "string" || body.credential.length > 12_000) {
        sendJson(response, 400, { error: "Google did not return a valid sign-in credential." });
        return;
      }

      const ticket = await googleClient.verifyIdToken({
        idToken: body.credential,
        audience: googleClientId,
      });
      const payload = ticket.getPayload();
      const email = payload?.email?.toLowerCase();
      if (!email || payload.email_verified !== true) {
        sendJson(response, 401, { error: "Use a Google account with a verified email address." });
        return;
      }
      startStaffSession(response, "Google", email, payload.name || email);
    } catch (error) {
      if (error.statusCode) {
        sendJson(response, error.statusCode, { error: error.message });
      } else {
        console.error("Google sign-in verification failed:", error.message);
        sendJson(response, 401, { error: "Google sign-in could not be verified. Please try again." });
      }
    }
    return;
  }

  if (request.method === "GET" && pathname === "/auth/me") {
    const sessionId = cookieValue(request, "src_staff_session");
    const session = sessionId && sessions.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) {
      if (sessionId) sessions.delete(sessionId);
      sendJson(response, 401, { error: "Not signed in." });
      return;
    }
    sendJson(response, 200, { email: session.email, name: session.name });
    return;
  }

  if (request.method === "POST" && pathname === "/auth/logout") {
    const sessionId = cookieValue(request, "src_staff_session");
    if (sessionId) sessions.delete(sessionId);
    sendJson(response, 200, { signedOut: true }, {
      "set-cookie": `src_staff_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookie}`,
    });
    return;
  }

  if (request.method !== "GET" ||
      (pathname !== "/" && pathname !== "/index.html" && pathname !== "/staff/sign-in")) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  try {
    const page = await readFile(pagePath, "utf8");
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(page.replace("__FACEBOOK_APP_ID__", facebookAppId));
  } catch (error) {
    console.error("Could not read index.html:", error);
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end("Could not load the staff sign-in page.");
  }
}

if (localHttps) ensureLocalTlsCertificate();

const server = localHttps
  ? https.createServer({
      key: readFileSync(localTlsKey),
      cert: readFileSync(localTlsCertificate),
    }, handleRequest)
  : http.createServer(handleRequest);

server.listen(port, "127.0.0.1", () => {
  console.log(`Staff sign-in page running at ${localHttps ? "https" : "http"}://localhost:${port}`);
  console.log("Press Ctrl+C to stop the server.");
});
