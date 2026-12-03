// Local HTTP integration checks for fixed-section editing, atomic saves, and Admin-only writes.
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
      // Simulate an existing named page owning the home URL, as on Supabase.
      // Everything here is isolated by the outer transaction and rolled back.
      await db.query("UPDATE srca_demo.page SET url_slug=$1 WHERE url_slug='/'", ["/section-qa-original-" + id]);
      const legacyPageId = "section-qa-legacy-" + id;
      const legacyPage = { page_id: legacyPageId, page_key: "section-qa-existing-" + id,
        page_name: "Fictional existing home", url_slug: "/" };
      await db.query("INSERT INTO srca_demo.page(page_id,page_key,page_name,url_slug) VALUES($1,$2,$3,$4)",
        Object.values(legacyPage));
      await db.query("DELETE FROM srca_demo.content WHERE content_id='simple-site-home-hero'");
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
      const publicBeforeDraft = (await request("/public/site-content")).json;
      const initialHero = initial.json.pages.find(page => page.key === "home").sections.find(section => section.key === "hero");
      const draft = { title: "PRIVATE DRAFT HEADING", body: "PRIVATE DRAFT PARAGRAPH",
        action: "save_draft", expectedRevision: initialHero.revision };
      const drafted = await request("/staff/site-content/home/hero", "PATCH", draft);
      assert.equal(drafted.status, 200, JSON.stringify(drafted.json));
      assert.equal(drafted.json.published, false);
      assert.deepEqual((await db.query("SELECT page_id,page_key,page_name,url_slug FROM srca_demo.page WHERE page_id=$1", [legacyPageId])).rows[0],
        legacyPage, "draft saving preserves the existing named page");
      assert.equal((await db.query("SELECT page_id FROM srca_demo.content WHERE content_id='simple-site-home-hero'")).rows[0].page_id,
        legacyPageId, "a new section reuses the existing URL owner");
      assert.equal((await db.query("SELECT count(*)::int AS count FROM srca_demo.page WHERE url_slug='/'")).rows[0].count, 1);
      assert.deepEqual((await request("/public/site-content")).json, publicBeforeDraft,
        "saving a draft must not change public text or metadata");
      const staffHero = (await request("/staff/site-content")).json.pages.find(page => page.key === "home").sections.find(section => section.key === "hero");
      assert.equal(staffHero.title, initialHero.title);
      assert.deepEqual(staffHero.draft, { title: draft.title, body: draft.body });
      assert.equal(staffHero.hasDraft, true);
      assert.equal(staffHero.revision, drafted.json.revision);
      assert.equal((await request("/staff/site-content/home/hero", "PATCH", draft)).status, 409);
      assert.equal((await request("/staff/site-content/home/hero", "PATCH", {
        ...draft, expectedRevision: drafted.json.revision, action: "unknown" })).status, 400);
      initialHero.revision = drafted.json.revision;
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
      assert.equal((await db.query("SELECT page_id FROM srca_demo.content WHERE content_id='simple-site-home-hero'")).rows[0].page_id,
        legacyPageId, "publishing keeps the reused page association");
      assert.deepEqual((await db.query("SELECT page_id,page_key,page_name,url_slug FROM srca_demo.page WHERE page_id=$1", [legacyPageId])).rows[0], legacyPage);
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
      const publishedStaff = (await request("/staff/site-content")).json.pages.find(page => page.key === "home").sections.find(section => section.key === "hero");
      const privateUpdate = await request("/staff/site-content/home/hero", "PATCH", {
        ...draft, expectedRevision: publishedStaff.revision });
      assert.equal(privateUpdate.status, 200);
      const afterDraft = (await request("/public/site-content")).json;
      assert.deepEqual(afterDraft, published, "a published heading and paragraph stay live after a draft save");
      // Old plain-text draft rows remain readable without exposing their body publicly.
      await db.query("UPDATE srca_demo.content SET content_draft_text=$1 WHERE content_id='simple-site-home-hero'", ["Legacy private draft"]);
      const legacyHero = (await request("/staff/site-content")).json.pages.find(page => page.key === "home").sections.find(section => section.key === "hero");
      assert.deepEqual(legacyHero.draft, { title: hero.title, body: "Legacy private draft" });
      assert(!JSON.stringify((await request("/public/site-content")).json).includes("Legacy private draft"));
      failWrite = true;
      const failed = await request("/staff/site-content/home/hero", "PATCH", {
        ...change,
        expectedRevision: (await request("/staff/site-content")).json.pages.find(page => page.key === "home").sections.find(section => section.key === "hero").revision,
      });
      assert.equal(failed.status, 503);
      assert(!JSON.stringify(failed.json).includes("PRIVATE SQL"));
      const rejectedDraft = await request("/staff/site-content/home/hero", "PATCH", {
        ...draft, expectedRevision: legacyHero.revision });
      assert.equal(rejectedDraft.status, 503);
      assert.equal((await db.query("SELECT content_draft_text FROM srca_demo.content WHERE content_id='simple-site-home-hero'")).rows[0].content_draft_text,
        "Legacy private draft", "failed draft writes retain the previously saved draft");
      failWrite = false;
      const stillPublic = (await request("/public/site-content")).json.pages
        .find((page) => page.key === "home")
        .sections.find((section) => section.key === "hero");
      assert.equal(stillPublic.title, hero.title);
      assert.equal(stillPublic.body, hero.body);
      const failedDraft = await request("/staff/site-content/home/hero", "PATCH", {
        ...draft, expectedRevision: legacyHero.revision });
      assert.equal(failedDraft.status, 200);
      const explicitPublish = await request("/staff/site-content/home/hero", "PATCH", {
        ...draft, action: "publish", expectedRevision: failedDraft.json.revision });
      assert.equal(explicitPublish.status, 200);
      assert.equal(explicitPublish.json.published, true);
      const finalHero = (await request("/public/site-content")).json.pages.find(page => page.key === "home").sections.find(section => section.key === "hero");
      assert.equal(finalHero.title, draft.title);
      assert.equal(finalHero.body, draft.body);
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      await db.query("ROLLBACK");
      db.release();
      await pool.end();
    }
  },
);
