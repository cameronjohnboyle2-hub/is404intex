const { existsSync } = require("node:fs");
const path = require("node:path");
const express = require("express");

const app = express();
const port = Number.parseInt(process.env.PORT || "3000", 10);

const staffSignInPath = path.join(__dirname, "index.html");
const publicDistDir = path.join(__dirname, "frontend", "public-site", "dist");
const publicIndexPath = path.join(publicDistDir, "index.html");
const staffDistDir = path.join(__dirname, "frontend", "staff", "dist");
const staffIndexPath = path.join(staffDistDir, "index.html");

app.disable("x-powered-by");

function sendHtmlFile(res, filePath, missingMessage, cacheControl = "no-cache") {
  if (!existsSync(filePath)) {
    res.status(503).type("text/plain; charset=utf-8").send(missingMessage);
    return;
  }
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(filePath);
}

// Lex and Nolan: mount /auth/* (e.g. POST /auth/google) and /api/* routers here,
// before static asset hosting and SPA fallbacks.

// Lex's staff sign-in page (preserved from commit cafbb36 at root index.html, moved off /).
app.get(["/staff", "/staff/"], (_req, res) => {
  res.redirect(302, "/staff/sign-in");
});

app.get(["/staff/sign-in", "/staff/sign-in/"], (_req, res) => {
  sendHtmlFile(res, staffSignInPath, "Could not load the staff sign-in page.", "no-store");
});

// Unified staff bundle static assets (/staff/assets/*, /staff/field/sw.js, manifest, icon).
app.use(
  "/staff",
  express.static(staffDistDir, {
    index: false,
    setHeaders: (res, filePath) => {
      if (path.basename(filePath) === "sw.js") {
        // Keep the field service worker fresh while scoping it strictly to /staff/field/.
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  })
);

// Do not fall back to HTML for missing staff assets or service worker files.
app.use("/staff/assets", (_req, res) => {
  res.status(404).type("text/plain; charset=utf-8").send("Not found");
});

// Staff desktop admin SPA fallback (/staff/admin and /staff/admin/*).
app.use("/staff/admin", (req, res, next) => {
  if (req.method !== "GET") return next();
  sendHtmlFile(
    res,
    staffIndexPath,
    "Staff admin build not found. Run `npm --prefix frontend/staff run build`."
  );
});

// Staff mobile field SPA fallback (/staff/field and /staff/field/*).
app.use("/staff/field", (req, res, next) => {
  if (req.method !== "GET") return next();
  sendHtmlFile(
    res,
    staffIndexPath,
    "Staff field build not found. Run `npm --prefix frontend/staff run build`."
  );
});

// Reserve /api/*, /auth/*, and any other /staff/* paths so they never fall back to the public site.
app.use(["/api", "/auth", "/staff"], (_req, res) => {
  res.status(404).type("text/plain; charset=utf-8").send("Not found");
});

// Public homepage static assets and SPA fallback (/).
app.use("/", express.static(publicDistDir, { index: false }));
app.use("/assets", (_req, res) => {
  res.status(404).type("text/plain; charset=utf-8").send("Not found");
});

app.use((req, res, next) => {
  if (req.method !== "GET") return next();
  sendHtmlFile(
    res,
    publicIndexPath,
    "Public homepage build not found. Run `npm --prefix frontend/public-site run build`."
  );
});

app.use((_req, res) => {
  res.status(404).type("text/plain; charset=utf-8").send("Not found");
});

const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
app.listen(port, host, () => {
  console.log(`SR&C server listening at http://${host}:${port}`);
  console.log("Routes: / (public), /staff/sign-in, /staff/admin, /staff/field/");
});
