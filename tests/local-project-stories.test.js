// API/database verification uses Node.js to check story consent, review, linked field approval and public withdrawal with isolated fixtures. Fixtures are test evidence, not proof of deployed services.
// HTTP and PostgreSQL integration. Every fixture and write is rolled back after the test.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
require("dotenv").config({ quiet: true });
const { createPool } = require("../database/connection");
const { errorHandler } = require("../api-errors");

test(
  "project and field stories remain private until reviewed and never expose private notes or consent",
  { timeout: 30000 },
  async () => {
    const pool = createPool({ target: "local", localOnly: true });
    const db = await pool.connect();
    let server;
    await db.query("BEGIN");
    const token = randomUUID();
    const actors = {};
    for (const [key, role] of [
      ["admin", "Admin"],
      ["editor", "Editor"],
      ["other", "Editor"],
      ["viewer", "Viewer"],
    ]) {
      actors[key] = { staff_id: `story-qa-${token}-${key}`, staff_role: role };
      await db.query(
        "INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_role,staff_access_active) VALUES ($1,'Fictional story QA',$2,true)",
        [actors[key].staff_id, role],
      );
    }
    const projectId = "story-project-" + token;
    const pillar = (
      await db.query("SELECT pillar_code FROM srca_demo.pillar LIMIT 1")
    ).rows[0]?.pillar_code;
    await db.query(
      "INSERT INTO srca_demo.project(project_id,project_name,pillar_code,project_publication_status) VALUES ($1,'Fictional story project',$2,'published')",
      [projectId, pillar],
    );
    const transactionClient = {
      release() {},
      query(sql, args) {
        if (sql === "BEGIN") return db.query("SAVEPOINT story_request");
        if (sql === "COMMIT")
          return db.query("RELEASE SAVEPOINT story_request");
        if (sql === "ROLLBACK")
          return db.query("ROLLBACK TO SAVEPOINT story_request");
        return db.query(sql, args);
      },
    };
    const routerPool = {
      query: db.query.bind(db),
      connect: async () => transactionClient,
    };
    const auth = (req, res, next) => {
      req.localStaff = actors[req.get("x-role")];
      if (!req.localStaff) return res.sendStatus(401);
      next();
    };
    const admin = (req, res, next) =>
      auth(req, res, () =>
        req.localStaff.staff_role === "Admin" ? next() : res.sendStatus(403),
      );
    const writer = (req, res, next) =>
      auth(req, res, () =>
        ["Admin", "Editor"].includes(req.localStaff.staff_role)
          ? next()
          : res.sendStatus(403),
      );
    const app = express();
    const sameOrigin = (req, origin) => origin === `http://${req.headers.host}`;
    app.use(
      "/api",
      require("../project-stories")(express, routerPool, auth, sameOrigin),
    );
    app.use(
      "/api",
      require("../local-field")(express, routerPool, auth, sameOrigin, {
        read: auth,
        submit: writer,
        review: admin,
        results: auth,
      }),
    );
    app.use(errorHandler);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    async function call(path, method = "GET", body, actor = "editor") {
      const response = await fetch(base + "/api" + path, {
        method,
        headers: {
          Origin: base,
          "x-role": actor,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {}
      return { status: response.status, json, text };
    }
    const draft = () => ({
      requestId: randomUUID(),
      projectId,
      title: "Fictional reviewed story",
      body: "Public story wording without any private field details.",
      consent: {
        participant: true,
        publicShare: true,
        involvesChild: false,
        guardian: false,
        subjectRef: "PRIVATE-STORY-PERMISSION-REF",
        guardianRef: "",
      },
    });
    const library = async (actor = "admin") =>
      (await call("/staff/project-stories", "GET", undefined, actor)).json;
    const publicRows = async () => (await call("/public/stories")).json.items;
    const act = async (id, action, actor = "admin", fingerprint) =>
      await call(
        `/staff/project-stories/${id}/${action}`,
        "POST",
        {
          confirmed: true,
          fingerprint:
            fingerprint ||
            (await library()).items.find((item) => item.id === id).fingerprint,
        },
        actor,
      );
    try {
      assert.equal(
        (await call("/staff/project-stories", "POST", draft(), "viewer"))
          .status,
        403,
      );
      const invalid = draft();
      invalid.consent.publicShare = false;
      assert.equal(
        (await call("/staff/project-stories", "POST", invalid)).status,
        400,
      );
      assert.equal(
        (
          await db.query("SELECT 1 FROM srca_demo.story WHERE story_id=$1", [
            invalid.requestId,
          ])
        ).rowCount,
        0,
      );
      const body = draft();
      const created = await call("/staff/project-stories", "POST", body);
      assert.equal(created.status, 201, created.text);
      const id = created.json.id;
      assert.equal(
        (await call("/staff/project-stories", "POST", body)).status,
        200,
        "an uncertain response can be retried without duplicating a story",
      );
      assert.equal(
        (
          await call("/staff/project-stories", "POST", {
            ...body,
            title: "Different retry",
          })
        ).status,
        409,
      );
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM srca_demo.project_story_link WHERE story_id=$1",
            [id],
          )
        ).rows[0].n,
        1,
      );
      assert(!(await publicRows()).some((item) => item.id === id));
      assert(!(await library("other")).items.some((item) => item.id === id));
      assert.equal((await act(id, "publish", "editor")).status, 403);
      assert.equal((await act(id, "publish", "admin", "stale")).status, 409);
      assert.equal((await act(id, "publish")).status, 204);
      const published = (await publicRows()).find((item) => item.id === id);
      assert.equal(published.body, body.body);
      assert.equal(published.projectId, projectId);
      assert(!JSON.stringify(await publicRows()).includes("PRIVATE-STORY"));
      assert(
        !(await library("viewer")).items.some((item) =>
          Object.hasOwn(item, "permissions"),
        ),
      );
      await db.query(
        "UPDATE srca_demo.consent SET decision='denied',withdrawn_at=now() WHERE story_id=$1",
        [id],
      );
      assert(
        !(await publicRows()).some((item) => item.id === id),
        "revoked consent hides a published story immediately",
      );
      await db.query(
        "UPDATE srca_demo.consent SET decision='granted',withdrawn_at=NULL,recorded_at=clock_timestamp() WHERE story_id=$1",
        [id],
      );
      assert(
        !(await publicRows()).some((item) => item.id === id),
        "changed permission requires a fresh Admin review",
      );
      assert.equal((await act(id, "publish")).status, 204);
      assert.equal((await act(id, "withdraw")).status, 204);
      assert(!(await publicRows()).some((item) => item.id === id));

      const field = {
        clientId: "story-field-" + token,
        projectId,
        type: "school_fee",
        title: "Private visit",
        community: "Fictional place",
        site: "Fictional school",
        visitDate: "2026-12-02",
        participantReference: "PRIVATE-FIELD-PERSON",
        amount: null,
        notes: "PRIVATE-FIELD-NOTES-NEVER-PUBLIC",
        involvesChild: false,
        peopleInMedia: [],
        privateEvidence: [],
        consent: { participant: true, guardian: false, publicShare: true },
        story: {
          title: "Fictional field story",
          body: "Public field story only.",
          subjectRef: "PRIVATE-FIELD-STORY-PERMISSION",
          guardianRef: "",
        },
      };
      const fieldCreated = await call("/staff/field-entries", "POST", field);
      assert.equal(fieldCreated.status, 201, fieldCreated.text);
      const fieldId = fieldCreated.json.item.id;
      const fieldStoryId = fieldCreated.json.item.storyId;
      assert(fieldStoryId);
      const retriedField = await call("/staff/field-entries", "POST", field);
      assert.equal(retriedField.status, 200);
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM srca_demo.field_story_link WHERE field_entry_id=$1",
            [fieldId],
          )
        ).rows[0].n,
        1,
      );
      const blockedPublish = await act(fieldStoryId, "publish");
      assert.equal(blockedPublish.status, 409, "a story cannot bypass field review");
      // The error must name the exact field submission that is still unapproved.
      assert(blockedPublish.text.includes("Private visit"), blockedPublish.text);
      assert(blockedPublish.text.includes("#" + fieldId), blockedPublish.text);
      assert(blockedPublish.text.includes("has not been approved yet"), blockedPublish.text);
      assert(!blockedPublish.text.includes("PRIVATE-FIELD"), "no private notes in the error");
      const listed = (await call("/staff/project-stories", "GET", undefined, "admin")).json.items
        .find((item) => item.id === fieldStoryId);
      assert.equal(listed.fieldReports[0].id, fieldId);
      assert.equal(listed.fieldReports[0].reason, "pending");
      assert.equal(
        (
          await call(
            "/staff/field-entries/" + fieldId,
            "PATCH",
            { status: "approved" },
            "admin",
          )
        ).status,
        204,
      );
      assert.equal((await act(fieldStoryId, "publish")).status, 204);
      const publicField = (await publicRows()).find(
        (item) => item.id === fieldStoryId,
      );
      assert.equal(publicField.body, field.story.body);
      assert(!JSON.stringify(await publicRows()).includes("PRIVATE-FIELD"));
      assert(!JSON.stringify(await publicRows()).includes(field.notes));
      const badField = {
        ...field,
        clientId: "bad-story-" + token,
        story: { ...field.story, title: "" },
      };
      assert.equal(
        (await call("/staff/field-entries", "POST", badField)).status,
        400,
      );
      assert.equal(
        (
          await db.query(
            "SELECT 1 FROM srca_demo.local_field_test_detail WHERE client_id=$1",
            [badField.clientId],
          )
        ).rowCount,
        0,
        "field and story save atomically",
      );
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      await db.query("ROLLBACK");
      db.release();
      await pool.end();
    }
  },
);
