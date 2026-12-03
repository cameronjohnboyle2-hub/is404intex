// The Express/Node.js entry point serves both React applications and staff authentication from one origin so cookie sessions and API permissions share a boundary.
require("dotenv").config();

const http = require("node:http");
const https = require("node:https");
const { existsSync, mkdirSync, readFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const { createHmac, randomBytes } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const express = require("express");
const { OAuth2Client } = require("google-auth-library");

const loginPagePath = path.join(__dirname, "login.html");
const { normalizeRole, permissionsForRole } = require("./local-permissions");
const staffPasswords = require('./staff-passwords');
const { errorBody, sendError, errorHandler } = require('./api-errors');
const publicDistDir = path.join(__dirname, "frontend", "public-site", "dist");
const publicIndexPath = path.join(publicDistDir, "index.html");
const staffDistDir = path.join(__dirname, "frontend", "staff", "dist");
const staffIndexPath = path.join(staffDistDir, "index.html");
// Explicit loopback-only HTTP option for development browser testing. HTTPS remains the default.
const localHttp = process.argv.includes("--local-http");
if (localHttp && (process.env.NODE_ENV === 'production' || process.env.ENABLE_LOCAL_STAFF_AUTH !== 'true' ||
    (process.env.HOST && process.env.HOST !== '127.0.0.1'))) {
  throw new Error('--local-http requires local database authentication, non-production mode, and 127.0.0.1 binding.');
}
const localHttps = !localHttp && (process.env.NODE_ENV !== "production" || process.argv.includes("--https"));
const port = Number.parseInt((localHttps ? process.env.HTTPS_PORT : process.env.PORT) || "3000", 10);
const localTlsDirectory = path.join(__dirname, ".localhost-tls");
const localTlsKey = path.join(localTlsDirectory, "key.pem");
const localTlsCertificate = path.join(localTlsDirectory, "cert.pem");
const facebookAppId = /^\d+$/.test(process.env.FACEBOOK_APP_ID || "") ? process.env.FACEBOOK_APP_ID : "";
const facebookAppSecret = process.env.FACEBOOK_APP_SECRET;
const googleClientId = process.env.GOOGLE_CLIENT_ID;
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
const localStaffAuth = process.env.ENABLE_LOCAL_STAFF_AUTH === 'true';
let localStaffPool;
if (localStaffAuth) {
  localStaffPool = require('./database/connection').createApplicationPool();
}
// Look up one active staff record by normalized email; ambiguous matches do not authenticate.
async function findLocalStaff(email) {
  const result = await localStaffPool.query(
    'SELECT staff_id, staff_first_name, staff_last_name, staff_email, staff_role FROM srca_demo.staff WHERE lower(trim(staff_email)) = $1 AND staff_access_active = true LIMIT 2',
    [email],
  );
  return result.rows.length === 1 ? result.rows[0] : null;
}
// Sessions live only in this Node.js process; restart or another instance does not share this in-memory session map.
const sessionCookieName = localHttp ? "src_staff_local_http_session" : "src_staff_session";
const sessions = new Map();
const passwordFailures = new Map();
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const passwordLockoutMs = 15 * 60 * 1000;
// Mark cookies Secure for HTTPS/production; the isolated loopback HTTP mode uses a separate cookie name.
const secureCookie = localHttps || process.env.NODE_ENV === "production" ? "; Secure" : "";

// Reuse a local TLS key/certificate or create them with OpenSSL for development HTTPS.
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

// Serialize an HTTP JSON response with no-store and content-type protections.
function sendJson(response, status, body, headers = {}) {
  if (body?.error) body = { ...errorBody(status, body.error), ...body };
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(body));
}

// Read a bounded request body and reject oversized or malformed JSON before authentication uses it.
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

// Extract the named cookie value from a request without accepting a partial cookie-name match.
function cookieValue(request, name) {
  const prefix = `${name}=`;
  return (request.headers.cookie || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

// Compare the browser origin to the actual request scheme/host and reject invalid or missing origins.
function isSameOrigin(request, origin) {
  if (!origin || !request.headers.host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.origin === `${request.socket.encrypted ? "https" : "http"}://${request.headers.host}`;
  } catch {
    return false;
  }
}

// Verify staff access, create an expiring in-memory session and set its browser cookie after sign-in.
async function startStaffSession(response, provider, email, name) {
  let staff = null;
  if (localStaffAuth && provider === 'Email and password') {
    staff = await findLocalStaff(email);
    if (staff && !normalizeRole(staff.staff_role)) staff = null;
  }
  let accessAllowed = staffEmails.has(email);
  if (localStaffAuth && provider === 'Email and password') accessAllowed = Boolean(staff);
  if (!accessAllowed) {
    sendJson(response, 403, { error: `This ${provider} account is not on the staff access list.` });
    return;
  }

  const sessionId = randomBytes(32).toString("base64url");
  sessions.set(sessionId, {
    email,
    name: staff ? [staff.staff_first_name, staff.staff_last_name].filter(Boolean).join(' ') : name,
    staffId: staff?.staff_id,
    expiresAt: Date.now() + sessionLifetimeMs,
  });
  sendJson(response, 200, { email, name: staff ? [staff.staff_first_name, staff.staff_last_name].filter(Boolean).join(' ') : name }, {
    "set-cookie": `${sessionCookieName}=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800${secureCookie}`,
  });
}

// Validate submitted credentials and throttle failures before establishing an authorized staff session.
async function signInWithPassword(request, response) {
  if (!localStaffAuth && (!staffEmails.size || !Object.keys(staffPasswordHashes).length)) {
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
    let passwordRecord = staffPasswordHashes[email];
    if (localStaffAuth && email && email.length <= 254) {
      // Database credentials override legacy .env hashes after an Admin resets a password.
      const storedPassword = await staffPasswords.findPassword(localStaffPool, email);
      if (storedPassword) passwordRecord = storedPassword;
    }
    if (!email || password.length === 0 || password.length > 1024 || !passwordRecord || (!localStaffAuth && !staffEmails.has(email))) {
      sendJson(response, 401, { error: "Email or password is incorrect." });
      return;
    }

    if (!await staffPasswords.verifyPassword(password, passwordRecord)) {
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
    await startStaffSession(response, "Email and password", email, email);
  } catch (error) {
    sendJson(response, error.statusCode || (error.code ? 503 : 400), { error: error.statusCode ? error.message : error.code ? "Sign-in is temporarily unavailable. Please try again." : "Sign-in could not be completed." });
  }
}

// Call the Facebook Graph API with an HMAC proof so the server authenticates its token use.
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

// Verify Facebook identity and staff eligibility before creating a cookie session.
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
    await startStaffSession(response, "Facebook", email, profile.name || email);
  } catch (error) {
    sendJson(response, error.statusCode || 502, {
      error: error.statusCode ? error.message : "Facebook sign-in is unavailable. Please try again.",
    });
  }
}

// Dispatch authentication/session requests before Express serves application APIs and static pages.
async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  const pathname = url.pathname;

  // Reject cross-origin sign-in before reading credentials to prevent browser requests from creating an unintended session.
  if (request.method === "POST" && ["/auth/google", "/auth/facebook", "/auth/password"].includes(pathname)) {
    if (localStaffAuth && pathname !== "/auth/password") {
      sendJson(response, 503, { error: "Use local email and password sign-in for local database testing." });
      return;
    }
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
      await startStaffSession(response, "Google", email, payload.name || email);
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
    const sessionId = cookieValue(request, sessionCookieName);
    const session = sessionId && sessions.get(sessionId);
    if (!session || session.expiresAt <= Date.now()) {
      if (sessionId) sessions.delete(sessionId);
      sendJson(response, 401, { error: "Not signed in." });
      return;
    }
    let localStaff;
    if (session.staffId) {
      try {
        const staff = await findLocalStaff(session.email);
        if (!staff || staff.staff_id !== session.staffId) {
          sessions.delete(sessionId);
          sendJson(response, 401, { error: 'Staff access is no longer active.' });
          return;
        }
        localStaff = staff;
      } catch {
        sendJson(response, 503, { error: 'Staff verification is unavailable.' });
        return;
      }
    }
    const role = normalizeRole(localStaff?.staff_role);
    sendJson(response, 200, {
      email: session.email,
      name: session.name,
      staffId: localStaff?.staff_id,
      role: role || 'Unrecognized',
      capabilities: permissionsForRole(localStaff?.staff_role),
    });
    return;
  }

  if (request.method === "POST" && pathname === "/auth/logout") {
    if (!isSameOrigin(request, request.headers.origin)) {
      sendJson(response, 403, { error: "Request origin could not be verified." });
      return;
    }
    const sessionId = cookieValue(request, sessionCookieName);
    if (sessionId) sessions.delete(sessionId);
    sendJson(response, 200, { signedOut: true }, {
      "set-cookie": `${sessionCookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookie}`,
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
    const page = await readFile(loginPagePath, "utf8");
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    let prefill = null;
    try { prefill = await require('./local-test-login')(request, localStaffPool); }
    catch { /* An unavailable prefill must never prevent normal sign-in. */ }
    const safePrefill = JSON.stringify(prefill).replace(/</g, "\\u003c");
    let renderedPage = page.replace("__LOCAL_TEST_LOGIN_PREFILL__", () => safePrefill);
    renderedPage = renderedPage.replace("__FACEBOOK_APP_ID__", facebookAppId);
    renderedPage = renderedPage.replace("__LOCAL_STAFF_AUTH__", String(localStaffAuth));
    if (localStaffAuth) {
      renderedPage = renderedPage.replace('<script src="https://accounts.google.com/gsi/client" async defer></script>', '');
    }
    response.end(renderedPage);
  } catch (error) {
    console.error("Could not read login.html:", error);
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end("Could not load the staff sign-in page.");
  }
}

const app = express();
// Local database mode must not contact identity providers, remote fonts, or other services.
if (localStaffAuth) app.use((_req, res, next) => {
  res.set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'");
  next();
});
// These routes are local-only and recheck the staff record for every request.
if (localStaffAuth) {
  // Recheck the cookie session and active database account before attaching the staff identity to the request.
  async function requireLocalStaff(req, res, next) {
    const sessionId = cookieValue(req, sessionCookieName);
    const session = sessionId && sessions.get(sessionId);
    if (!session?.staffId || session.expiresAt <= Date.now()) {
      return sendError(res, 401, 'Sign in required.');
    }

    try {
      const staff = await findLocalStaff(session.email);
      if (!staff || staff.staff_id !== session.staffId) {
        return sendError(res, 401, 'Staff access is no longer active.');
      }
      if (!normalizeRole(staff.staff_role)) {
        return sendError(res, 403, 'Staff access required.');
      }
      req.localStaff = staff;
      next();
    } catch {
      sendError(res, 503, 'Staff verification is unavailable.');
    }
  }

  // Every protected operation checks its capability on the server, not just in React.
  // Return middleware that authenticates staff and checks a named server-side capability.
  function requirePermission(permission) {
    return /* Authenticate the current database-backed staff identity and deny missing capabilities before continuing. */ function checkPermission(req, res, next) {
      requireLocalStaff(req, res, /* Check the required capability after staff authentication has successfully refreshed the identity. */ function staffVerified() {
        const capabilities = permissionsForRole(req.localStaff.staff_role);
        if (capabilities[permission] !== true) {
          return sendError(res, 403, 'Your role cannot perform this action.');
        }
        next();
      });
    };
  }

  // Return middleware allowing global inquiry access or a capability whose record ownership is checked by the route.
  function requireInquiryPermission(globalPermission, ownedPermission) {
    return /* Authenticate staff and require either global inquiry rights or the owned-record capability. */ function checkInquiryPermission(req, res, next) {
      requireLocalStaff(req, res, () => {
        const capabilities = permissionsForRole(req.localStaff.staff_role);
        if (capabilities[globalPermission] || capabilities[ownedPermission]) return next();
        sendError(res, 403, 'Your role cannot perform this action.');
      });
    };
  }

  // Mount Admin account management with a callback that invalidates sessions after access changes.
  app.use('/api', require('./staff-management')(
    express, localStaffPool, requirePermission('staff.manage'), isSameOrigin,
    staffId => {
      for (const [id, session] of sessions) if (session.staffId === staffId) sessions.delete(id);
    },
  ));

  const contentAccess = {
    read: requirePermission('content.read'),
    edit: requirePermission('content.edit'),
    publish: requirePermission('content.publish'),
    review: requirePermission('media.review'),
  };
  const fieldAccess = {
    read: requirePermission('field.read'),
    submit: requirePermission('field.submit'),
    review: requirePermission('field.review'),
    results: requirePermission('results.read'),
  };

  const contentRouter = require('./local-content')(
    express, localStaffPool, requireLocalStaff, isSameOrigin, contentAccess,
  );
  const mediaRouter = require('./local-media')(
    express, localStaffPool, requireLocalStaff, isSameOrigin, contentAccess,
  );
  const fieldRouter = require('./local-field')(
    express, localStaffPool, requireLocalStaff, isSameOrigin, fieldAccess,
  );
  const publicContentRouter = require('./local-public-content')(
    express, localStaffPool, mediaRouter.readPublicItem,
  );
  // Mount the guarded draft/live text workflow under the shared API prefix.
  app.use('/api', contentRouter);
  // Mount local fictional media review without implying connected upload storage.
  app.use('/api', mediaRouter);
  // Mount the guarded field submission and Admin review API.
  app.use('/api', fieldRouter);
  // Mount the approved/consented public-content response assembled from local workflows.
  app.use('/api', publicContentRouter);
  // Mount the fixed-section website text editor and public copy feed.
  app.use('/api', require('./simple-site-content')(express, localStaffPool, requireLocalStaff, isSameOrigin));
  // Mount the local homepage-photo editor and consent-gated image delivery.
  app.use('/api', require('./homepage-photo')(express, localStaffPool, requireLocalStaff, isSameOrigin));
  // Mount project-story creation, review and approved public delivery.
  app.use('/api', require('./project-stories')(express, localStaffPool, requireLocalStaff, isSameOrigin));
  const inquiryAccess = {
    read: requirePermission('inquiry.read'),
    manage: requireInquiryPermission('inquiry.update', 'inquiry.owned.update'),
    export: requirePermission('inquiry.export'),
    assign: requirePermission('inquiry.assign'),
    requestRemoval: requirePermission('inquiry.removal.request'),
  };
  // Mount inquiry follow-up with separate read, owner-update, export and assignment capabilities.
  app.use('/api', require('./local-staff-inquiries')(
    express, localStaffPool, inquiryAccess, isSameOrigin,
  ));
}
if (process.env.ENABLE_LOCAL_INQUIRIES === 'true') {
  // Mount public inquiry submission only when its explicit development feature flag is enabled.
  app.use('/api', require('./local-inquiries').localInquiryRouter(express, { pool: localStaffPool }));
}
app.disable("x-powered-by");

// Serve an existing application HTML file with explicit cache headers or report that the build is missing.
function sendHtmlFile(response, filePath, missingMessage, cacheControl = "no-cache") {
  if (!existsSync(filePath)) {
    response.status(503).type("text/plain; charset=utf-8").send(missingMessage);
    return;
  }
  response.setHeader("Cache-Control", cacheControl);
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.sendFile(filePath);
}

// Keep the existing authentication handler on raw request streams so its body-size
// limits, origin checks, session cookies, and provider verification stay intact.
app.use((request, response, next) => {
  const pathname = new URL(request.url, `http://${request.headers.host || "localhost"}`).pathname;
  if (pathname === "/auth" || pathname.startsWith("/auth/") || pathname === "/staff/sign-in") {
    handleRequest(request, response).catch((error) => {
      console.error("Sign-in request failed:", error);
      if (!response.headersSent) sendJson(response, 500, { error: "Sign-in could not be completed." });
      else response.destroy(error);
    });
    return;
  }
  next();
});

// Redirect the staff root to sign-in so deep links enter the same authentication flow.
app.get(["/staff", "/staff/"], (_request, response) => {
  response.redirect(302, "/staff/sign-in");
});

// Unified staff bundle static assets (/staff/assets/*, /staff/field/sw.js, manifest, icon).
// Serve the shared staff assets, manifest and worker without using static index fallback for protected routes.
app.use(
  "/staff",
  express.static(staffDistDir, {
    index: false,
    setHeaders: /* Force service-worker revalidation so a stale shell can be replaced after deployment. */ (response, filePath) => {
      if (path.basename(filePath) === "sw.js") response.setHeader("Cache-Control", "no-cache");
    },
  })
);

// Keep missing staff assets as 404 responses instead of returning application HTML as JavaScript or CSS.
app.use("/staff/assets", (_request, response) => {
  response.status(404).type("text/plain; charset=utf-8").send("Not found");
});

// Serve the desktop React shell for GET routes; authenticated APIs still enforce every protected data operation.
app.use("/staff/admin", (request, response, next) => {
  if (request.method !== "GET") return next();
  sendHtmlFile(response, staffIndexPath, "Staff admin build not found. Run `npm --prefix frontend/staff run build`.");
});

// Serve the mobile React shell for nested field GET routes and leave other methods to later handlers.
app.use("/staff/field", (request, response, next) => {
  if (request.method !== "GET") return next();
  sendHtmlFile(response, staffIndexPath, "Staff field build not found. Run `npm --prefix frontend/staff run build`.");
});

// Reserve unknown API/auth/staff paths as JSON 404s before public single-page routing can claim them.
app.use(["/api", "/auth", "/staff"], (_request, response) => {
  sendError(response, 404, 'The requested staff service or page was not found.');
});

// Serve public build assets before falling back to the React public-page shell.
app.use("/", express.static(publicDistDir, { index: false }));
// Return 404 for a missing public asset so the public SPA fallback cannot hide a broken bundle URL.
app.use("/assets", (_request, response) => {
  response.status(404).type("text/plain; charset=utf-8").send("Not found");
});

// Return the public React shell for remaining GET page routes so direct navigation and reloads work.
app.use((request, response, next) => {
  if (request.method !== "GET") return next();
  sendHtmlFile(response, publicIndexPath, "Public homepage build not found. Run `npm --prefix frontend/public-site run build`.");
});

// Return a plain 404 for requests that matched neither an API nor an application page.
app.use((_request, response) => {
  response.status(404).type("text/plain; charset=utf-8").send("Not found");
});

// Handle malformed/oversized JSON without Express exposing request bodies or stack traces.
app.use(errorHandler);

if (localHttps) ensureLocalTlsCertificate();

const server = localHttps
  ? https.createServer({
      key: readFileSync(localTlsKey),
      cert: readFileSync(localTlsCertificate),
    }, app)
  : http.createServer(app);

const host = localHttp ? "127.0.0.1" : process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
server.listen(port, host, () => {
  console.log(`SR&C server listening at ${localHttps ? "https" : "http"}://${host}:${port}`);
  console.log("Routes: / (public), /staff/sign-in, /staff/admin, /staff/field/");
});
