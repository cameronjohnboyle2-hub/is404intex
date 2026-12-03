// Public-site verification uses Node.js to check public content defaults and explicit opt-in sample data. Fixtures are test evidence, not proof of deployed services.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { contentForMode, normalizePublicContent } from '../src/content.js';

test('production content has no sample results or inquiry targets', () => {
  const production = contentForMode(false);
  assert.deepEqual(production.results, []);
  assert.equal(production.links.inquiries.donor, null);
  assert.equal(production.links.inquiries.university, null);
  assert.equal(production.links.inquiries.business, null);
});

test('local sample impact figures are identified as fictional', () => {
  const sample = contentForMode(true);
  assert.equal(sample.results.length, 2);
  assert.ok(sample.results.every((result) => result.evidence.includes('Fictional example only')));
});

test('public content adapter accepts only approved public records and drops private fields', () => {
  const result = { id: 'result-1', title: 'Education support', label: 'Students supported', value: '12', summary: 'A reviewed public summary.', approved: true, visibility: 'public', privateEvidence: 'private receipt' };
  const normalized = normalizePublicContent({ results: [result, { ...result, id: 'draft', visibility: 'private' }] });
  assert.deepEqual(normalized.results, [{ id: 'result-1', title: 'Education support', summary: 'A reviewed public summary.', url: '', alt: '', value: '12', label: 'Students supported', period: '' }]);
});

test('primary navigation uses implemented pages and staff links to /staff/sign-in', async () => {
  const app = await readFile(new URL('../src/main.jsx', import.meta.url), 'utf8');
  for (const route of ['/about', '/work', '/impact', '/contact', '/privacy', '/inquire']) assert.ok(app.includes(`'${route}'`) || app.includes(`"${route}"`));
  for (const slug of ['education', 'basic-needs', 'livelihoods']) assert.ok(contentForMode(false).pillars.some((pillar) => pillar.slug === slug));
  const production = contentForMode(false);
  assert.equal(production.links.staff, '/staff/sign-in');
  assert.match(app, /href=\{content\.links\.staff\}/);
  assert.match(app, /InquiryPage from '\.\/InquiryPage\.jsx'/);
  assert.match(app, /ImpactMap from '\.\/ImpactMap\.jsx'/);
});
