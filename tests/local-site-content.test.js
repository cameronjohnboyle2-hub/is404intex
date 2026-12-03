// API/database verification uses Node.js to check fixed-section editing, role checks and stale-revision rejection. Fixtures are test evidence, not proof of deployed services.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
require("dotenv").config({ quiet: true });
const { createPool } = require("../database/connection");
const { errorHandler } = require("../api-errors");

test(
  "Admin edits every fixed page section atomically without changing layout or allowing Editor writes",
  { timeout: 30000 },
  async () => {
    const pool = createPool({ target: "local", localOnly: true });
    const db = await pool.connect();
    let server;
    await db.query("BEGIN");
    const id = "site-copy-qa-" + randomUUID();
    await db.query(
      "INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_role,staff_access_active) VALUES ($1,'Fictional section QA','Admin',true)",
      [id],
    );
    let failWrite = false;
    const connection = {
      release() {},
      query(sql, args) {
        if (sql === "BEGIN") return db.query("SAVEPOINT section_request");
        if (sql === "COMMIT")
          return db.query("RELEASE SAVEPOINT section_request");
        if (sql === "ROLLBACK")
          return db.query("ROLLBACK TO SAVEPOINT section_request");
        if (failWrite && sql.includes("INSERT INTO srca_demo.content"))
          throw Object.assign(new Error("PRIVATE SQL FAILURE"), {
            code: "08006",
          });
        return db.query(sql, args);
      },
    };
    const shared = {
      query: db.query.bind(db),
      connect: async () => connection,
    };
    const auth = (req, res, next) => {
      if (!req.get("x-test-role")) return res.sendStatus(401);
      req.localStaff = { staff_id: id, staff_role: req.get("x-test-role") };
      next();
    };
    const app = express();
    app.use(
      "/api",
      require("../simple-site-content")(
        express,
        shared,
        auth,
        (req, origin) => origin === `http://${req.headers.host}`,
      ),
    );
    app.use(errorHandler);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    async function request(
      path,
      method = "GET",
      body,
      role = "Admin",
      foreign = false,
    ) {
      const response = await fetch(base + "/api" + path, {
        method,
        headers: {
          "x-test-role": role,
          Origin: foreign ? "http://foreign.invalid" : base,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, json: await response.json() };
    }
    try {
      const before = (
        await db.query("SELECT count(*)::int AS count FROM srca_demo.content")
      ).rows[0].count;
      const initial = await request("/staff/site-content");
      assert.equal(initial.status, 200);
      assert.equal(initial.json.pages.length, 10);
      assert.equal(
        (await db.query("SELECT count(*)::int AS count FROM srca_demo.content"))
          .rows[0].count,
        before,
        "GET must not seed or mutate rows",
      );
      for (const role of ["Editor", "Viewer"]) {
        assert.equal(
          (await request("/staff/site-content", "GET", undefined, role)).status,
          403,
        );
        assert.equal(
          (await request("/staff/site-content/home/hero", "PATCH", {}, role))
            .status,
          403,
        );
      }
      const change = {
        title: "Fictional heading",
        body: "Fictional visitor paragraph",
        expectedRevision: null,
      };
      assert.equal(
        (await request("/staff/site-content/home/missing", "PATCH", change))
          .status,
        404,
      );
      assert.equal(
        (
          await request("/staff/site-content/home/hero", "PATCH", {
            ...change,
            imageUrl: "https://external.invalid/a.png",
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await request(
            "/staff/site-content/home/hero",
            "PATCH",
            change,
            "Admin",
            true,
          )
        ).status,
        403,
      );
      let sections = 0;
      for (const page of initial.json.pages)
        for (const section of page.sections) {
          const body = {
            title: "Fictional " + page.key + " " + section.key,
            body: "Public copy " + page.key + " " + section.key,
            expectedRevision: section.revision,
          };
          const saved = await request(
            `/staff/site-content/${page.key}/${section.key}`,
            "PATCH",
            body,
          );
          assert.equal(saved.status, 200, JSON.stringify(saved.json));
          assert(saved.json.saved);
          assert(saved.json.revision);
          sections++;
        }
      assert(sections >= 40);
      const published = (await request("/public/site-content")).json;
      for (const page of published.pages)
        for (const section of page.sections) {
          assert.equal(
            section.title,
            "Fictional " + page.key + " " + section.key,
          );
          assert.equal(
            section.body,
            "Public copy " + page.key + " " + section.key,
          );
        }
      assert(!JSON.stringify(published).includes(id));
      assert(!JSON.stringify(published).includes("staff_email"));
      assert.equal(
        (await request("/staff/site-content/home/hero", "PATCH", change))
          .status,
        409,
        "stale write must not overwrite current copy",
      );
      const hero = published.pages
        .find((page) => page.key === "home")
        .sections.find((section) => section.key === "hero");
      failWrite = true;
      const failed = await request("/staff/site-content/home/hero", "PATCH", {
        ...change,
        expectedRevision: hero.revision,
      });
      assert.equal(failed.status, 503);
      assert(!JSON.stringify(failed.json).includes("PRIVATE SQL"));
      failWrite = false;
      const stillPublic = (await request("/public/site-content")).json.pages
        .find((page) => page.key === "home")
        .sections.find((section) => section.key === "hero");
      assert.equal(stillPublic.title, hero.title);
      assert.equal(stillPublic.body, hero.body);
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      await db.query("ROLLBACK");
      db.release();
      await pool.end();
    }
  },
);
