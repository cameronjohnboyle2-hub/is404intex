// Real local PostgreSQL plus HTTP/file handling; all rows roll back and exact test files are removed.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("sharp");
require("dotenv").config({ quiet: true });
const { createPool } = require("../database/connection");
const { errorHandler } = require("../api-errors");

test(
  "homepage photo replacement is Admin-only, consent-checked, private on disk and conflict-safe",
  { timeout: 30000 },
  async () => {
    const pool = createPool({ target: "local", localOnly: true });
    const db = await pool.connect();
    let server;
    const token = randomUUID();
    const createdIds = [];
    let failContentWrite = false;
    await db.query("BEGIN");
    const staff = {};
    for (const [name, role] of [
      ["admin", "Admin"],
      ["editor", "Editor"],
      ["viewer", "Viewer"],
    ]) {
      staff[name] = {
        staff_id: "homepage-qa-" + token + "-" + name,
        staff_role: role,
      };
      await db.query(
        "INSERT INTO srca_demo.staff(staff_id,staff_first_name,staff_role,staff_access_active) VALUES ($1,'Fictional photo QA',$2,true)",
        [staff[name].staff_id, role],
      );
    }
    // Isolate the homepage slot without changing any existing saved photo after rollback.
    await db.query(
      "DELETE FROM srca_demo.content WHERE content_id='simple-site-home-photo'",
    );
    const transactionClient = {
      release() {},
      async query(sql, values) {
        if (sql === "BEGIN") return db.query("SAVEPOINT homepage_request");
        if (sql === "COMMIT")
          return db.query("RELEASE SAVEPOINT homepage_request");
        if (sql === "ROLLBACK")
          return db.query("ROLLBACK TO SAVEPOINT homepage_request");
        if (sql.includes("INSERT INTO srca_demo.photo("))
          createdIds.push(values[0]);
        if (failContentWrite && sql.includes("INSERT INTO srca_demo.content("))
          throw Object.assign(new Error("Fictional write failure"), {
            code: "08006",
          });
        return db.query(sql, values);
      },
    };
    const routerPool = {
      query: db.query.bind(db),
      connect: async () => transactionClient,
    };
    const auth = (req, res, next) => {
      const actor = staff[req.get("x-qa-role")];
      if (!actor) return res.sendStatus(401);
      req.localStaff = actor;
      next();
    };
    const app = express();
    app.use(
      "/api",
      require("../homepage-photo")(
        express,
        routerPool,
        auth,
        (req, origin) => origin === `http://${req.headers.host}`,
      ),
    );
    app.use(errorHandler);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    function multipart(fields) {
      const form = new FormData();
      form.append("image", new Blob([fields.image], { type: "image/jpeg" }), "anything.jpg");
      form.append("alt", fields.alt);
      form.append("people", JSON.stringify(fields.people));
      form.append("permissionConfirmed", String(fields.permissionConfirmed));
      form.append("expectedPhotoId", fields.expectedPhotoId || "");
      return form;
    }
    async function request(
      route,
      method = "GET",
      body,
      role = "admin",
      foreign = false,
    ) {
      const response = await fetch(origin + "/api" + route, {
        method,
        headers: {
          Origin: foreign ? "http://other.invalid" : origin,
          "x-qa-role": role,
          ...(body === undefined || body.image ? {} : { "Content-Type": "application/json" }),
        },
        // Uploads are multipart (the browser sets the boundary); everything else is JSON.
        body: body === undefined ? undefined : body.image ? multipart(body) : JSON.stringify(body),
      });
      const bytes = Buffer.from(await response.arrayBuffer());
      let json;
      try {
        json = JSON.parse(bytes.toString());
      } catch {}
      return {
        status: response.status,
        json,
        bytes,
        headers: response.headers,
      };
    }
    const image = (
      await sharp({
        create: {
          width: 2200,
          height: 1400,
          channels: 3,
          background: "#397455",
        },
      })
        .withMetadata()
        .jpeg()
        .toBuffer()
    );
    const upload = {
      image,
      alt: "Fictional school garden illustration",
      people: [],
      permissionConfirmed: true,
      expectedPhotoId: null,
    };
    const uploadRoot = path.resolve(__dirname, "../.local-uploads/simple-site");
    try {
      assert.equal((await request("/public/site-photo")).status, 404);
      assert.equal((await request("/staff/homepage-photo")).json.photo, null);
      assert.equal(
        (await request("/staff/homepage-photo", "POST", upload, "editor"))
          .status,
        403,
      );
      assert.equal(
        (await request("/staff/homepage-photo", "GET", undefined, "viewer"))
          .status,
        403,
      );
      assert.equal(
        (await request("/staff/homepage-photo", "POST", upload, "admin", true))
          .status,
        403,
      );
      assert.equal(
        (
          await request("/staff/homepage-photo", "POST", {
            ...upload,
            image: Buffer.from("not an image"),
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await request("/staff/homepage-photo", "POST", {
            ...upload,
            permissionConfirmed: false,
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await request("/staff/homepage-photo", "POST", {
            ...upload,
            people: [
              {
                reference: "Fictional child",
                isChild: true,
                guardianReference: "",
              },
            ],
          })
        ).status,
        400,
      );
      const saved = await request("/staff/homepage-photo", "POST", upload);
      assert.equal(saved.status, 201, JSON.stringify(saved.json));
      const firstId = saved.json.photo.id;
      const publicImage = await request("/public/site-photo");
      assert.equal(publicImage.status, 200);
      assert.equal(publicImage.headers.get("content-type"), "image/webp");
      assert.equal(publicImage.headers.get("cache-control"), "private, no-store");
      const metadata = await sharp(publicImage.bytes).metadata();
      assert.equal(metadata.width, 1600);
      assert.equal(metadata.format, "webp");
      assert.equal(metadata.exif, undefined);
      // The bytes now live in PostgreSQL (not on disk) and match what visitors receive.
      const storedRow = (await db.query("SELECT image_bytes,sha256 FROM srca_demo.photo_image WHERE photo_id=$1", [firstId])).rows[0];
      assert.equal(Buffer.compare(storedRow.image_bytes, publicImage.bytes), 0);
      assert.equal(
        require("node:crypto").createHash("sha256").update(storedRow.image_bytes).digest("hex"),
        storedRow.sha256,
      );
      await assert.rejects(fs.access(path.join(uploadRoot, firstId + ".webp")), "no file is written to disk");
      // Admin may download it; Editors may not even preview it.
      const adminDownload = await request("/staff/homepage-photo/image?download=1");
      assert.equal(adminDownload.status, 200);
      assert.match(adminDownload.headers.get("content-disposition"), /attachment/);
      assert.equal((await request("/staff/homepage-photo/image", "GET", undefined, "editor")).status, 403);
      assert.equal(
        (await request("/staff/homepage-photo", "POST", upload)).status,
        409,
        "Stale replacement must not overwrite another photo",
      );
      assert.equal(
        (
          await request("/staff/homepage-photo", "DELETE", {
            confirm: true,
            expectedPhotoId: null,
          })
        ).status,
        409,
      );

      const replacement = {
        ...upload,
        expectedPhotoId: firstId,
        people: [
          {
            reference: "PRIVATE-FICTIONAL-PERSON",
            isChild: true,
            guardianReference: "PRIVATE-FICTIONAL-GUARDIAN",
          },
        ],
      };
      const changed = await request(
        "/staff/homepage-photo",
        "POST",
        replacement,
      );
      assert.equal(changed.status, 201);
      const secondId = changed.json.photo.id;
      const state = await request("/staff/homepage-photo");
      assert.equal(state.json.photo.id, secondId);
      assert(!JSON.stringify(state.json).includes("PRIVATE-FICTIONAL"));
      assert.equal((await request("/public/site-photo")).status, 200);
      await db.query(
        "UPDATE srca_demo.consent SET decision='denied',withdrawn_at=now() WHERE photo_id=$1",
        [secondId],
      );
      assert.equal(
        (await request("/public/site-photo")).status,
        404,
        "Consent withdrawal immediately stops file delivery",
      );
      const removed = await request("/staff/homepage-photo", "DELETE", {
        confirm: true,
        expectedPhotoId: secondId,
      });
      assert.equal(removed.status, 204);
      assert.equal((await request("/public/site-photo")).status, 404);
      assert.equal(
        (
          await db.query(
            "SELECT photo_id FROM srca_demo.photo WHERE photo_id=ANY($1::text[])",
            [[firstId, secondId]],
          )
        ).rowCount,
        2,
        "Removing a slot preserves stored records",
      );
      assert.equal(
        (
          await db.query(
            "SELECT consent_id FROM srca_demo.consent WHERE photo_id=$1",
            [secondId],
          )
        ).rowCount,
        1,
      );

      failContentWrite = true;
      const failed = await request("/staff/homepage-photo", "POST", upload);
      assert.equal(failed.status, 503);
      const failedId = createdIds[createdIds.length - 1];
      assert.equal(
        (
          await db.query(
            "SELECT photo_id FROM srca_demo.photo WHERE photo_id=$1",
            [failedId],
          )
        ).rowCount,
        0,
      );
      assert.equal(
        (await db.query("SELECT 1 FROM srca_demo.photo_image WHERE photo_id=$1", [failedId])).rowCount,
        0,
        "a failed save leaves no image bytes behind",
      );
      assert.equal((await request("/staff/homepage-photo")).json.photo, null);
    } finally {
      if (server) await new Promise((resolve) => server.close(resolve));
      await db.query("ROLLBACK");
      db.release();
      await pool.end();
      for (const id of createdIds)
        await fs.unlink(path.join(uploadRoot, id + ".webp")).catch(() => {});
    }
  },
);
