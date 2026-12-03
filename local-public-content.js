// The guarded public feed uses Express and PostgreSQL to expose approved, consented summaries while retaining private field details in staff workflows.
// Local PostgreSQL implementation of the shared public-content response contract.
// This router is mounted only by the existing guarded local database mode.
const pillarSlugs = ['education', 'basic-needs', 'livelihoods'];

// Create empty public collections for each supported pillar so missing data stays explicitly empty.
function emptyPillars() {
  const pillars = {};
  for (const slug of pillarSlugs) {
    pillars[slug] = { projects: [], stories: [], photos: [], results: [] };
  }
  return pillars;
}

// Map known pillar codes/names to public slugs; return null instead of inventing a category.
function projectPillar(row) {
  const code = (row.pillar_code || '').toLowerCase();
  const name = (row.pillar_name || '').toLowerCase();

  if (code === 'education' || name === 'education') return 'education';
  if (code === 'basic-needs' || name === 'basic needs') return 'basic-needs';
  if (code === 'jobs' || name === 'job creation' || name === 'livelihoods') {
    return 'livelihoods';
  }
  // An unmapped project must not be assigned to an invented program area.
  return null;
}

// Convert an approved activity aggregate into a labeled fictional public result for its supported pillar.
function resultForRow(row) {
  let pillar;
  let title;
  let label;

  if (row.entry_type === 'school_fee') {
    pillar = 'education';
    title = 'Fictional local education activity';
    label = 'Fictional school-fee support records';
  } else if (row.entry_type === 'wash_station') {
    pillar = 'basic-needs';
    title = 'Fictional local water activity';
    label = 'Fictional water and wash visits';
  } else {
    return null;
  }

  return {
    pillar,
    item: {
      id: `local-field-${row.entry_type}`,
      title,
      label,
      value: String(row.count),
      summary: 'Local fictional records approved for sharing. These are not verified beneficiary counts.',
      period: `Reviewed through ${new Date(row.reviewed_at).toISOString().slice(0, 10)}`,
      approved: true,
      visibility: 'public',
    },
  };
}

// Return whether media has publication, review and valid unwithdrawn consent.
function isPublishableMedia(item) {
  return item && item.status === 'published' && item.publishedAt && !item.withdrawn &&
    item.validConsent === true && item.reviewed === true;
}

// Build and return an Express router using the injected database/access helpers for this local public content workflow.
module.exports = function localPublicContentRouter(express, pool, readPublicMedia) {
  const router = express.Router();

  // Combine consent-gated field aggregates, published projects and eligible local media into the public response shape.
  router.get('/public-content', async (_request, response) => {
    try {
      const pillars = emptyPillars();
      const results = [];
      const homepage = { stories: [], photos: [] };

      // Reuse the exact local review/consent gates used by the staff/public counts.
      // No participant reference, note, site, amount, or evidence leaves this query.
      const activity = await pool.query(`
        SELECT e.entry_type, count(*)::int AS count,
               max(e.field_reviewed_at) AS reviewed_at
        FROM srca_demo.field_entry e
        JOIN srca_demo.local_field_test_detail d USING (field_entry_id)
        WHERE e.field_review_status = 'approved'
          AND e.field_public_release_at IS NOT NULL
          AND e.field_reviewed_at IS NOT NULL
          AND d.participant_consent = true
          AND d.public_share = true
          AND (d.involves_child = false OR d.guardian_consent = true)
        GROUP BY e.entry_type
        ORDER BY e.entry_type
      `);

      for (const row of activity.rows) {
        const result = resultForRow(row);
        if (!result) continue;
        results.push(result.item);
        pillars[result.pillar].results.push(result.item);
      }

      // Use only already-published project summaries with explicit public map approval.
      const projects = await pool.query(`
        SELECT p.project_id, p.project_name, p.project_summary,
               p.pillar_code, pillar.pillar_name
        FROM srca_demo.project p
        LEFT JOIN srca_demo.pillar pillar ON pillar.pillar_code = p.pillar_code
        WHERE p.project_publication_status = 'published'
          AND p.map_visible = true
          AND p.project_name IS NOT NULL
          AND trim(p.project_name) <> ''
        ORDER BY p.project_name, p.project_id
      `);

      for (const project of projects.rows) {
        const slug = projectPillar(project);
        if (!slug) continue;
        pillars[slug].projects.push({
          id: project.project_id,
          title: project.project_name,
          summary: project.project_summary || '',
          approved: true,
          visibility: 'public',
        });
      }

      // The two existing media fixtures have no project/pillar relationship.
      // Keep them in an additive homepage collection rather than inventing one.
      const story = await readPublicMedia('story');
      if (isPublishableMedia(story)) {
        homepage.stories.push({
          id: story.id,
          title: story.title,
          summary: story.body,
          approved: true,
          visibility: 'public',
        });
      }

      const photo = await readPublicMedia('photo');
      if (isPublishableMedia(photo) && photo.alt && photo.alt.trim()) {
        homepage.photos.push({
          id: photo.id,
          title: photo.title,
          url: '/api/public/local-photo',
          alt: photo.alt,
          approved: true,
          visibility: 'public',
        });
      }

      response.set('Cache-Control', 'no-store').json({ results, pillars, homepage });
    } catch (error) {
      console.error('Local public content read failed:', error.message);
      response.status(503).json({ error: 'Public content is unavailable.' });
    }
  });

  return router;
};
