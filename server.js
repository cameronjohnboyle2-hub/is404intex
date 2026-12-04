// Express entry point: wires provider sign-in, cookie sessions, guarded APIs and static React apps.
require("dotenv").config();

const http = require("node:http");
const https = require("node:https");
const { existsSync, mkdirSync, readFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const { createHash, createHmac, randomBytes } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const express = require("express");
const { OAuth2Client } = require("google-auth-library");

const loginPagePath = path.join(__dirname, "login.html");
const { normalizeRole, permissionsForRole } = require("./local-permissions");
const { permissionsWithCaptureForRole } = require('./local-permissions');
const { isCapturePagePath } = require('./capture-paths');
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
const duoRequired = process.env.DUO_REQUIRED !== 'false';
const duoClientId = process.env.DUO_CLIENT_ID || '';
const duoClientSecret = process.env.DUO_CLIENT_SECRET || '';
const duoApiHost = process.env.DUO_API_HOST || '';
const duoRedirectUri = process.env.DUO_REDIRECT_URI || '';
const duoConfigured = Boolean(duoClientId && duoClientSecret && duoApiHost && duoRedirectUri);
const duoPending = new Map();
const duoPendingCookieName = 'src_staff_duo_pending';
let duoClient;
function getDuoClient() {
  if (!duoConfigured) throw new Error('Duo sign-in is not configured on the server.');
  if (!duoClient) {
    const { Client } = require('@duosecurity/duo_universal');
    duoClient = new Client({ clientId: duoClientId, clientSecret: duoClientSecret, apiHost: duoApiHost, redirectUrl: duoRedirectUri });
  }
  return duoClient;
}
const localStaffAuth = process.env.ENABLE_LOCAL_STAFF_AUTH === 'true';
const localDatabaseTesting = localStaffAuth && process.env.NODE_ENV !== 'production';
// IS 403: Capture is available only inside the initialized, database-backed staff route mode.
const adaptiveCaptureEnabled = process.env.ENABLE_ADAPTIVE_CAPTURE === 'true' && localStaffAuth;
let localStaffPool;
if (localStaffAuth) {
  localStaffPool = require('./database/connection').createApplicationPool();
}
async function findLocalStaff(email) {
  // Local database sign-in succeeds only for one active staff account with this normalized email.
  const result = await localStaffPool.query(
    'SELECT staff_id, staff_first_name, staff_last_name, staff_email, staff_role FROM srca_demo.staff WHERE lower(trim(staff_email)) = $1 AND staff_access_active = true LIMIT 2',
    [email],
  );
  return result.rows.length === 1 ? result.rows[0] : null;
}
const sessionCookieName = localHttp ? "src_staff_local_http_session" : "src_staff_session";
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
  if (body?.error) body = { ...errorBody(status, body.error), ...body };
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
    // Behind the Beanstalk load balancer the app sees plain HTTP. request.protocol reads the
    // load balancer's X-Forwarded-Proto only when TRUST_PROXY_HOPS is set (see app.set below).
    const protocol = request.protocol || (request.socket.encrypted ? "https" : "http");
    return parsedOrigin.origin === `${protocol}://${request.headers.host}`;
  } catch {
    return false;
  }
}

// Sign-in/sign-out events. Policy: these are best-effort security events. If the log cannot be written the
// failure is reported on the server console only; it never blocks a sign-out (the session is revoked first),
// and no password, token or email address is stored. A failed sign-in has no verified employee, so its
// actor is empty and it is never attributed to anyone.
// Failed sign-ins are capped (30 per minute for the whole server) so a flood of bad attempts cannot fill the log.
let failedEventWindow = { start: 0, count: 0 };
async function recordSecurityEvent(action, actorId, correlation, details) {
  if (!localStaffPool) return;
  if (action === 'sign_in_failed') {
    if (Date.now() - failedEventWindow.start > 60_000) failedEventWindow = { start: Date.now(), count: 0 };
    if (++failedEventWindow.count > 30) return;
  }
  try {
    await require('./audit').writeAudit(localStaffPool, { actorId, action, entityType: 'session', entityId: correlation, details });
  } catch (error) {
    console.error('Security audit event not saved:', action, error.code || 'DATABASE_ERROR');
  }
}
// A short value that links events from one session without exposing the session cookie.
const sessionCorrelation = (sessionId) => createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 12);

async function startStaffSession(response, provider, email, name) {
  let staff = null;
  if (localStaffAuth) {
    staff = await findLocalStaff(email);
    if (staff && !normalizeRole(staff.staff_role)) staff = null;
  }
  let accessAllowed = staffEmails.has(email);
  if (localStaffAuth) accessAllowed = Boolean(staff);
  if (!accessAllowed) {
    sendJson(response, 403, { error: `This ${provider} account is not on the staff access list.` });
    return;
  }

  if (duoRequired) {
    try {
      const duo = getDuoClient();
      await duo.healthCheck();
      const state = duo.generateState();
      const pendingId = randomBytes(32).toString('base64url');
      const authUrl = await duo.createAuthUrl(email, state);
      for (const [pendingState, attempt] of duoPending) {
        if (attempt.expiresAt <= Date.now()) duoPending.delete(pendingState);
      }
      duoPending.set(state, { pendingId, email, name: staff ? [staff.staff_first_name, staff.staff_last_name].filter(Boolean).join(' ') : name, provider, staffId: staff?.staff_id, expiresAt: Date.now() + 5 * 60 * 1000 });
      sendJson(response, 200, { duoRequired: true, redirectUrl: authUrl }, {
        'set-cookie': `${duoPendingCookieName}=${pendingId}; HttpOnly; SameSite=Lax; Path=/auth/duo; Max-Age=300${secureCookie}`,
      });
    } catch (error) {
      console.error('Duo sign-in could not start.');
      sendJson(response, 503, { error: 'Duo verification is unavailable. Check the Duo server configuration and try again.' });
    }
    return;
  }

  await issueStaffSession(response, provider, email, name, staff);
}

async function issueStaffSession(response, provider, email, name, knownStaff = null, redirect = false) {
  let staff = knownStaff;
  if (!staff && localStaffAuth) {
    staff = await findLocalStaff(email);
    if (staff && !normalizeRole(staff.staff_role)) staff = null;
  }

  const sessionId = randomBytes(32).toString("base64url");
  sessions.set(sessionId, {
    email,
    name: staff ? [staff.staff_first_name, staff.staff_last_name].filter(Boolean).join(' ') : name,
    staffId: staff?.staff_id,
    expiresAt: Date.now() + sessionLifetimeMs,
  });
  if (staff?.staff_id) await recordSecurityEvent('sign_in', staff.staff_id, sessionCorrelation(sessionId), { method: provider });
  const sessionCookie = `${sessionCookieName}=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800${secureCookie}`;
  if (redirect) {
    response.writeHead(302, {
      location: '/staff/admin',
      'cache-control': 'no-store',
      'set-cookie': [sessionCookie, `${duoPendingCookieName}=; HttpOnly; SameSite=Lax; Path=/auth/duo; Max-Age=0${secureCookie}`],
    });
    response.end();
    return;
  }
  sendJson(response, 200, { email, name: staff ? [staff.staff_first_name, staff.staff_last_name].filter(Boolean).join(' ') : name }, { 'set-cookie': sessionCookie });
}

async function signInWithPassword(request, response) {
  if (!localStaffAuth && (!staffEmails.size || !Object.keys(staffPasswordHashes).length)) {
    sendJson(response, 503, { error: "Traditional sign-in is not configured on the server." });
    return;
  }

  try {
    const body = await readJson(request);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const attemptKey = `${request.ip || request.socket.remoteAddress || "unknown"}:${email}`;
    const priorFailures = passwordFailures.get(attemptKey);
    if (priorFailures?.lockedUntil > Date.now()) {
      await recordSecurityEvent('sign_in_failed', null, 'unknown', { reason: 'locked_out' });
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
      await recordSecurityEvent('sign_in_failed', null, 'unknown', { reason: 'unknown_account' });
      sendJson(response, 401, { error: "Email or password is incorrect." });
      return;
    }

    if (!await staffPasswords.verifyPassword(password, passwordRecord)) {
      const failureCount = (priorFailures?.count || 0) + 1;
      passwordFailures.set(attemptKey, {
        count: failureCount,
        lockedUntil: failureCount >= 5 ? Date.now() + passwordLockoutMs : 0,
      });
      await recordSecurityEvent('sign_in_failed', null, 'unknown', { reason: failureCount >= 5 ? 'locked_out' : 'wrong_password' });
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
    await startStaffSession(response, "Facebook", email, profile.name || email);
  } catch (error) {
    sendJson(response, error.statusCode || 502, {
      error: error.statusCode ? error.message : "Facebook sign-in is unavailable. Please try again.",
    });
  }
}

async function verifyFacebookIdentity(token) {
  if (!facebookAppId || !facebookAppSecret) {
    throw Object.assign(new Error('Facebook account requests are not configured.'), { statusCode: 503 });
  }
  const { data } = await facebookGraph('debug_token', { input_token: token }, `${facebookAppId}|${facebookAppSecret}`);
  if (data?.is_valid !== true || data.app_id !== facebookAppId || data.type !== 'USER' || !data.user_id) {
    throw Object.assign(new Error('Facebook could not verify this account.'), { statusCode: 401 });
  }
  const profile = await facebookGraph('me', { fields: 'id,name,email' }, token);
  if (profile.id !== data.user_id || !profile.email) {
    throw Object.assign(new Error('Facebook must provide an email address for this account.'), { statusCode: 401 });
  }
  return { email: profile.email.trim().toLowerCase(), name: profile.name || profile.email };
}

async function saveStaffAccessRequest({ firstName, lastName, email, provider, passwordRecord }) {
  if (!localStaffPool) throw Object.assign(new Error('Staff account requests are unavailable.'), { statusCode: 503 });
  await localStaffPool.query(`
    INSERT INTO srca_demo.staff_access_request
      (first_name, last_name, staff_email, auth_provider, password_salt, password_hash)
    SELECT $1,$2,$3,$4,$5,$6
    WHERE NOT EXISTS (SELECT 1 FROM srca_demo.staff WHERE lower(trim(staff_email))=$3)
    ON CONFLICT DO NOTHING
  `, [firstName, lastName, email, provider,
    passwordRecord?.salt || null, passwordRecord?.hash || null]);
}

async function requestStaffAccount(request, response, provider) {
  if (!localStaffPool) {
    sendJson(response, 503, { error: 'Staff account requests are not configured on this server.' });
    return;
  }
  try {
    const body = await readJson(request);
    let identity;
    let passwordRecord = null;
    if (provider === 'Password') {
      const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
      const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (!firstName || firstName.length > 100 || lastName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 12 || password.length > 128) {
        sendJson(response, 400, { error: 'Enter your name and a valid work email, and choose a password between 12 and 128 characters.' });
        return;
      }
      identity = { firstName, lastName, email };
      passwordRecord = await staffPasswords.hashPassword(password);
    } else if (provider === 'Google') {
      if (!googleClient || typeof body.credential !== 'string' || body.credential.length > 12_000) {
        sendJson(response, 503, { error: 'Google account requests are not configured.' });
        return;
      }
      const ticket = await googleClient.verifyIdToken({ idToken: body.credential, audience: googleClientId });
      const profile = ticket.getPayload();
      if (!profile?.email || profile.email_verified !== true) {
        sendJson(response, 401, { error: 'Use a Google account with a verified email address.' });
        return;
      }
      const nameParts = (profile.name || profile.email).trim().split(/\s+/);
      identity = { firstName: nameParts.shift().slice(0, 100), lastName: nameParts.join(' ').slice(0, 100), email: profile.email.trim().toLowerCase() };
    } else {
      const token = body.accessToken;
      if (typeof token !== 'string' || !token.trim() || token.length > 12_000) {
        sendJson(response, 400, { error: 'Facebook did not return a valid account credential.' });
        return;
      }
      const profile = await verifyFacebookIdentity(token);
      const nameParts = profile.name.trim().split(/\s+/);
      identity = { firstName: nameParts.shift().slice(0, 100), lastName: nameParts.join(' ').slice(0, 100), email: profile.email };
    }
    await saveStaffAccessRequest({ ...identity, provider, passwordRecord });
    sendJson(response, 202, { pendingApproval: true, message: 'Your account request was sent to an Admin for approval.' });
  } catch (error) {
    sendJson(response, error.statusCode || (error.code ? 503 : 401), {
      error: error.statusCode ? error.message : error.code ? 'Account requests are temporarily unavailable. Please try again.' : 'The account request could not be verified.',
    });
  }
}

async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  const pathname = url.pathname;

  if (request.method === 'GET' && pathname === '/auth/duo/callback') {
    const state = url.searchParams.get('state');
    const duoCode = url.searchParams.get('duo_code');
    const pendingId = cookieValue(request, duoPendingCookieName);
    const pending = state && duoPending.get(state);
    const failDuoCallback = () => {
      response.writeHead(302, {
        location: '/staff/sign-in?duo=failed',
        'cache-control': 'no-store',
        'set-cookie': `${duoPendingCookieName}=; HttpOnly; SameSite=Lax; Path=/auth/duo; Max-Age=0${secureCookie}`,
      });
      response.end();
    };
    if (!pending || pending.expiresAt <= Date.now() || !duoCode || pending.pendingId !== pendingId) {
      if (state) duoPending.delete(state);
      failDuoCallback();
      return;
    }
    duoPending.delete(state);
    try {
      const duo = getDuoClient();
      await duo.exchangeAuthorizationCodeFor2FAResult(duoCode, pending.email);
      let staff = null;
      if (localStaffAuth) {
        staff = await findLocalStaff(pending.email);
        if (!staff || staff.staff_id !== pending.staffId || !normalizeRole(staff.staff_role)) {
          failDuoCallback();
          return;
        }
      }
      await issueStaffSession(response, pending.provider, pending.email, pending.name, staff, true);
    } catch {
      console.error('Duo callback verification failed.');
      failDuoCallback();
    }
    return;
  }

  if (request.method === "POST" && pathname.startsWith('/auth/register/')) {
    if (!isSameOrigin(request, request.headers.origin)) {
      sendJson(response, 403, { error: "Account request origin could not be verified." });
      return;
    }
    const provider = { '/auth/register/password': 'Password', '/auth/register/google': 'Google', '/auth/register/facebook': 'Facebook' }[pathname];
    if (!provider) { sendJson(response, 404, { error: 'Account request route not found.' }); return; }
    if (localDatabaseTesting && provider !== 'Password') {
      sendJson(response, 503, { error: 'External account providers are disabled in local database testing.' });
      return;
    }
    await requestStaffAccount(request, response, provider);
    return;
  }

  if (request.method === "POST" && ["/auth/google", "/auth/facebook", "/auth/password"].includes(pathname)) {
    if (localDatabaseTesting && pathname !== "/auth/password") {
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
      ...(adaptiveCaptureEnabled ? {
        capabilities: permissionsWithCaptureForRole(localStaff?.staff_role, { adaptiveCapture: adaptiveCaptureEnabled }),
      } : {}),
    });
    return;
  }

  if (request.method === "POST" && pathname === "/auth/logout") {
    if (!isSameOrigin(request, request.headers.origin)) {
      sendJson(response, 403, { error: "Request origin could not be verified." });
      return;
    }
    const sessionId = cookieValue(request, sessionCookieName);
    const ending = sessionId && sessions.get(sessionId);
    if (sessionId) sessions.delete(sessionId); // revoke first: an audit failure must never keep a session alive
    sendJson(response, 200, { signedOut: true }, {
      "set-cookie": `${sessionCookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookie}`,
    });
    if (ending?.staffId) await recordSecurityEvent('sign_out', ending.staffId, sessionCorrelation(sessionId), null);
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
    renderedPage = renderedPage.replace("__GOOGLE_CLIENT_ID__", () => JSON.stringify(googleClientId || ""));
    renderedPage = renderedPage.replace("__LOCAL_STAFF_AUTH__", String(localDatabaseTesting));
    if (localDatabaseTesting) {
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
// Elastic Beanstalk puts one load balancer in front of the app. Set TRUST_PROXY_HOPS=1 there so
// request.protocol / request.ip come from the load balancer's headers. Leave it unset everywhere
// else: trusting forwarded headers from the open internet would let clients spoof them.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS || "0", 10);
if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) app.set("trust proxy", trustProxyHops);

// Health checks for the load balancer. /health never touches the database, so a database blip
// does not make Beanstalk replace healthy servers; /health/db reports database reachability.
app.get("/health", (_request, response) => {
  response.set("Cache-Control", "no-store").status(200).json({ status: "ok" });
});
app.get("/health/db", async (_request, response) => {
  response.set("Cache-Control", "no-store");
  if (!localStaffPool) return response.status(200).json({ database: "not configured" });
  try {
    await localStaffPool.query("SELECT 1");
    response.status(200).json({ database: "ok" });
  } catch {
    // Never echo driver errors: they can contain host names or connection details.
    response.status(503).json({ database: "unavailable" });
  }
});

// Optional second layer behind the load balancer's own HTTP->HTTPS redirect: send any request that
// arrived over plain HTTP to HTTPS. /health is exempt because load balancer probes are plain HTTP.
if (process.env.FORCE_HTTPS === "true") {
  app.use((request, response, next) => {
    if (request.protocol === "https" || request.path === "/health") return next();
    response.redirect(301, `https://${request.headers.host}${request.originalUrl}`);
  });
}
// Local database testing blocks remote resources; deployed provider sign-in must load its SDK.
if (localDatabaseTesting) app.use((_req, res, next) => {
  res.set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'");
  next();
});
// MCP is opt-in and read-only. Keep its router lazy so disabled deployments do no MCP work.
if (process.env.ENABLE_MCP_SERVER === 'true') {
  app.use('/mcp', require('./server/mcp').createMcpRouter(express, localStaffPool,
    process.env.MCP_API_KEYS, isSameOrigin, true));
} else {
  app.post(['/mcp', '/mcp/'], (_req, res) => res.set('Cache-Control', 'no-store').sendStatus(404));
}
// These routes are local-only and recheck the staff record for every request.
if (localStaffAuth) {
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
      // Hashed session ID: lets a deletion confirmation be tied to this sign-in without storing the cookie.
      req.sessionKey = createHash('sha256').update(String(sessionId)).digest('hex');
      next();
    } catch {
      sendError(res, 503, 'Staff verification is unavailable.');
    }
  }

  // Every protected operation checks its capability on the server, not just in React.
  function requirePermission(permission) {
    return function checkPermission(req, res, next) {
      requireLocalStaff(req, res, function staffVerified() {
        const capabilities = permissionsForRole(req.localStaff.staff_role);
        if (capabilities[permission] !== true) {
          return sendError(res, 403, 'Your role cannot perform this action.');
        }
        next();
      });
    };
  }

  function requireInquiryPermission(globalPermission, ownedPermission) {
    return function checkInquiryPermission(req, res, next) {
      requireLocalStaff(req, res, () => {
        const capabilities = permissionsForRole(req.localStaff.staff_role);
        if (capabilities[globalPermission] || capabilities[ownedPermission]) return next();
        sendError(res, 403, 'Your role cannot perform this action.');
      });
    };
  }

  // IS 403: Capture gets a separate gate so Website capability checks remain byte-for-byte unchanged.
  const requireCaptureReadiness = adaptiveCaptureEnabled
    ? require('./capture-readiness')(localStaffPool, adaptiveCaptureEnabled, {
      // Only the loopback development server may use its own schema-owner connection.
      allowDevelopmentOwner: process.env.NODE_ENV !== 'production'
        && (process.env.HOST || '127.0.0.1') === '127.0.0.1'
        && ['local', 'supabase'].includes(process.env.DATABASE_TARGET || 'local'),
    })
    : null;
  function requireCapturePermission(permission) {
    return function checkCapturePermission(req, res, next) {
      requireLocalStaff(req, res, async function staffVerified() {
        const capabilities = permissionsWithCaptureForRole(req.localStaff.staff_role, { adaptiveCapture: adaptiveCaptureEnabled });
        if (capabilities[permission] !== true) return sendError(res, 403, 'Your role cannot perform this action.');
        requireCaptureReadiness(req, res, next);
      });
    };
  }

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
  app.use('/api', contentRouter);
  app.use('/api', mediaRouter);
  app.use('/api', fieldRouter);
  app.use('/api', require('./local-activity')(express, localStaffPool, requireLocalStaff));
  app.use('/api', require('./local-deletion')(express, localStaffPool, requireLocalStaff, isSameOrigin));
  app.use('/api', require('./local-consent')(express, localStaffPool, requireLocalStaff, isSameOrigin, fieldAccess));
  app.use('/api', require('./local-map-admin')(express, localStaffPool, requireLocalStaff, isSameOrigin, contentAccess));
  app.use('/api', require('./local-photos')(express, localStaffPool, requireLocalStaff, isSameOrigin, contentAccess));
  app.use('/api', require('./local-evidence')(
    express, localStaffPool, requireLocalStaff, isSameOrigin, fieldAccess,
  ));
  app.use('/api', publicContentRouter);
  app.use('/api', require('./simple-site-content')(express, localStaffPool, requireLocalStaff, isSameOrigin));
  app.use('/api', require('./homepage-photo')(express, localStaffPool, requireLocalStaff, isSameOrigin));
  app.use('/api', require('./project-stories')(express, localStaffPool, requireLocalStaff, isSameOrigin));
  const inquiryAccess = {
    read: requirePermission('inquiry.read'),
    manage: requireInquiryPermission('inquiry.update', 'inquiry.owned.update'),
    export: requirePermission('inquiry.export'),
    assign: requirePermission('inquiry.assign'),
    requestRemoval: requirePermission('inquiry.removal.request'),
  };
  app.use('/api', require('./local-staff-inquiries')(
    express, localStaffPool, inquiryAccess, isSameOrigin,
  ));
  if (adaptiveCaptureEnabled) {
    app.use('/api/staff/capture', require('./capture-router')(express, localStaffPool, {
      use: requireCapturePermission('capture.use'),
      review: requireCapturePermission('capture.review'),
      report: requireCapturePermission('capture.report'),
      manage: requireCapturePermission('capture.manage'),
    }, isSameOrigin));
  }
}
if (process.env.ENABLE_LOCAL_INQUIRIES === 'true') {
  app.use('/api', require('./local-inquiries').localInquiryRouter(express, { pool: localStaffPool }));
}
app.disable("x-powered-by");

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

app.get(["/staff", "/staff/"], (_request, response) => {
  response.redirect(302, "/staff/sign-in");
});

// IS 403: Reserve capture page URLs before broad Website staff asset and SPA mounts.
app.use((request, response, next) => {
  const pathname = new URL(request.url, `http://${request.headers.host || "localhost"}`).pathname;
  if (!isCapturePagePath(pathname)) return next();
  if (adaptiveCaptureEnabled) return next();
  sendError(response, 404, 'The requested staff service or page was not found.');
});

// Unified staff bundle static assets (/staff/assets/*, /staff/field/sw.js, manifest, icon).
app.use(
  "/staff",
  express.static(staffDistDir, {
    index: false,
    setHeaders: (response, filePath) => {
      if (path.basename(filePath) === "sw.js") response.setHeader("Cache-Control", "no-cache");
    },
  })
);

app.use("/staff/assets", (_request, response) => {
  response.status(404).type("text/plain; charset=utf-8").send("Not found");
});

app.use("/staff/admin", (request, response, next) => {
  if (request.method !== "GET") return next();
  sendHtmlFile(response, staffIndexPath, "Staff admin build not found. Run `npm --prefix frontend/staff run build`.");
});

// Field App preview (phone-shaped demo page inside the staff bundle).
app.use("/staff/field-app", (request, response, next) => {
  if (request.method !== "GET") return next();
  sendHtmlFile(response, staffIndexPath, "Staff field build not found. Run `npm --prefix frontend/staff run build`.");
});

app.use("/staff/field", (request, response, next) => {
  if (request.method !== "GET") return next();
  sendHtmlFile(response, staffIndexPath, "Staff field build not found. Run `npm --prefix frontend/staff run build`.");
});

app.use(["/api", "/auth", "/staff"], (_request, response) => {
  sendError(response, 404, 'The requested staff service or page was not found.');
});

app.use("/", express.static(publicDistDir, { index: false }));
app.use("/assets", (_request, response) => {
  response.status(404).type("text/plain; charset=utf-8").send("Not found");
});

app.use((request, response, next) => {
  if (request.method !== "GET") return next();
  if (localStaffAuth) {
    // A public entry page can navigate to Impact without loading a new HTML document.
    const mapTiles = ['a', 'b', 'c'].map((host) => `https://${host}.tile.openstreetmap.org`).join(' ');
    const policy = response.get('Content-Security-Policy');
    response.set('Content-Security-Policy', policy.replace("img-src 'self' data: blob:;", `img-src 'self' data: blob: ${mapTiles};`));
  }
  sendHtmlFile(response, publicIndexPath, "Public homepage build not found. Run `npm --prefix frontend/public-site run build`.");
});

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
