// Local PostgreSQL integration checks for approved public-feed filtering and media sanitization.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const { Client } = require('pg');
require('dotenv').config({ quiet: true });

// A real local PostgreSQL connection, with every test write rolled back.
test('shared public feed filters local results and sanitizes reviewed media', async () => {
  const databaseUrl = new URL(process.env.LOCAL_DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(databaseUrl.hostname));
  const database = new Client({ connectionString: databaseUrl.toString() });
  await database.connect();
  await database.query('BEGIN');
  let server;

  try {
    const staff = await database.query(`
      SELECT staff_id FROM srca_demo.staff
      WHERE staff_access_active = true AND staff_id LIKE 'LOCAL-STAFF-%' -- seeded staff only; other tests create and delete short-lived staff
      ORDER BY staff_id LIMIT 1
    `);
    assert.equal(staff.rowCount, 1, 'An existing active fictional staff member is required');
    const pool = { query: database.query.bind(database) };
    const mediaRouter = require('../local-media')(express, pool, (_req, _res, next) => next(), () => true);
    assert.equal(typeof mediaRouter.readPublicItem, 'function');

    const app = express();
    app.use('/api', require('../local-public-content')(express, pool, mediaRouter.readPublicItem));
    server = await new Promise(resolve => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    const feedUrl = `http://127.0.0.1:${server.address().port}/api/public-content`;
    async function readFeed() {
      const response = await fetch(feedUrl);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return response.json();
    }

    const before = await readFeed();
    assert.deepEqual(Object.keys(before.pillars).sort(), ['basic-needs', 'education', 'livelihoods']);
    const originalFeeCount = Number(before.results.find(item => item.id === 'local-field-school_fee')?.value || 0);

    async function addEntry(status, share, child, guardian) {
      const record = await database.query(`
        INSERT INTO srca_demo.field_entry (
          offline_entry_uuid, project_id, entered_by_staff_id, entry_type,
          activity_on, captured_at, last_edited_at, server_version,
          field_received_at, field_review_status, field_reviewed_at, field_public_release_at
        ) VALUES (
          $1, 'LOCAL-MAP-DEMO-001', $2, 'school_fee', current_date,
          now(), now(), 1, now(), $3, now(), now()
        ) RETURNING field_entry_id
      `, [randomUUID(), staff.rows[0].staff_id, status]);

      await database.query(`
        INSERT INTO srca_demo.field_entry_detail (
          field_entry_id, client_id, request_hash, title, community, site,
          participant_reference, notes, amount, participant_consent,
          involves_child, guardian_consent, public_share, people_in_media
        ) VALUES ($1, $2, 'qa', 'Private title marker', 'Private community marker',
          'Private site marker', 'Private person marker', 'Private notes marker',
          500, true, $3, $4, $5, false)
      `, [record.rows[0].field_entry_id, randomUUID(), child, guardian, share]);
      // Recorded permissions (not old checkboxes): one to record, one to share anonymously.
      for (const [purpose, granted] of [['record_activity', true], ['share_anonymous_result', share]]) {
        await database.query(`
          INSERT INTO srca_demo.consent (consent_id, field_entry_id, purpose, origin, subject_ref, guardian_required,
            guardian_ref, recorded_by_staff_id, decision, recorded_at, method)
          VALUES ($1, $2, $3, 'recorded', 'QA-REF', $4, $5, $6, $7, now(), 'verbal')`,
          [randomUUID(), record.rows[0].field_entry_id, purpose, child, guardian ? 'QA-GUARDIAN' : null,
            staff.rows[0].staff_id, granted ? 'granted' : 'declined']);
      }
    }

    await addEntry('approved', true, false, false);
    await addEntry('pending', true, false, false);
    await addEntry('rejected', true, false, false);
    await addEntry('approved', false, false, false);
    await addEntry('approved', true, true, false);

    const after = await readFeed();
    const fees = after.results.find(item => item.id === 'local-field-school_fee');
    assert.equal(Number(fees.value), originalFeeCount + 1);
    assert.equal(fees.approved, true);
    assert.equal(fees.visibility, 'public');
    assert.match(fees.label, /Fictional/);
    assert.deepEqual(after.pillars.education.results.find(item => item.id === fees.id), fees);
    assert.ok(!JSON.stringify(after).includes('Private '));

    // Publish only existing fictional fixtures inside this rollback transaction.
    await database.query(`
      UPDATE srca_demo.content
      SET content_publication_state = 'published', content_withdrawn_at = NULL
      WHERE content_id = 'LOCAL-HOME-TEXT'
    `);
    for (const kind of ['story', 'photo']) {
      const id = kind === 'story' ? 'LOCAL-STORY-001' : 'LOCAL-PHOTO-001';
      await database.query(`
        UPDATE srca_demo.${kind}
        SET ${kind}_publication_status = 'published',
            ${kind}_published_at = now(), ${kind}_withdrawn_at = NULL
        WHERE ${kind}_id = $1
      `, [id]);
    }

    const media = await readFeed();
    assert.equal(media.homepage.stories.length, 1, 'Existing fictional consent review required');
    assert.equal(media.homepage.photos.length, 1, 'Existing fictional consent review required');
    const serialized = JSON.stringify(media.homepage);
    for (const privateField of ['fingerprint', 'consentCount', 'validConsent', 'reviewed_by_staff_id']) {
      assert.ok(!serialized.includes(privateField));
    }
    assert.equal(media.homepage.photos[0].url, '/api/public/local-photo');
    assert.ok(media.homepage.photos[0].alt);
    assert.equal(media.pillars.education.stories.length, 0, 'Do not invent a media/pillar relationship');

    await database.query(`
      UPDATE srca_demo.content SET content_publication_state = 'withdrawn', content_withdrawn_at = now()
      WHERE content_id = 'LOCAL-HOME-TEXT'
    `);
    const withdrawn = await readFeed();
    assert.deepEqual(withdrawn.homepage, { stories: [], photos: [] });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await database.query('ROLLBACK');
    await database.end();
  }
});

test('homepage media normalizer keeps public presentation fields only', async () => {
  const { normalizePublicContent } = await import('../frontend/public-site/src/content.js');
  const story = {
    id: 'story-safe', title: 'Fictional public story', summary: 'Reviewed public text.',
    approved: true, visibility: 'public', fingerprint: 'private-review-marker',
  };
  const photo = {
    id: 'photo-safe', title: 'Fictional illustration', url: '/api/public/local-photo',
    alt: 'A fictional local illustration', approved: true, visibility: 'public',
    participantReference: 'private-person-marker',
  };
  const normalized = normalizePublicContent({
    results: [],
    pillars: {},
    homepage: {
      stories: [story, { ...story, id: 'private-story', visibility: 'private' }],
      photos: [photo, { ...photo, id: 'unapproved-photo', approved: false }],
    },
  });
  assert.equal(normalized.homepage.stories.length, 1);
  assert.equal(normalized.homepage.photos.length, 1);
  assert.equal(normalized.homepage.stories[0].summary, story.summary);
  const serialized = JSON.stringify(normalized);
  assert.ok(!serialized.includes('private-review-marker'));
  assert.ok(!serialized.includes('private-person-marker'));
});
