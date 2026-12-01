import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { contentForMode } from '../src/content.js';

test('production content has no sample results or inquiry targets', () => {
  const production = contentForMode(false);
  assert.deepEqual(production.results, []);
  assert.equal(production.links.inquiries.donor, null);
  assert.equal(production.links.inquiries.university, null);
  assert.equal(production.links.inquiries.business, null);
});

test('local sample results are explicitly fictional and period-labeled', () => {
  const sample = contentForMode(true);
  assert.equal(sample.results.length, 2);
  assert.ok(sample.results.every((result) => result.evidence && result.period));
  assert.ok(sample.results.some((result) => result.period.includes('Example reporting period')));
});

test('primary navigation targets working in-page sections and staff links to /staff/sign-in', async () => {
  const app = await readFile(new URL('../src/main.jsx', import.meta.url), 'utf8');
  for (const id of ['story', 'work', 'results', 'support']) {
    assert.match(app, new RegExp(`id="${id}"`));
    assert.match(app, new RegExp(`href="#${id}"`));
  }
  const production = contentForMode(false);
  assert.equal(production.links.staff, '/staff/sign-in');
  assert.match(app, /href=\{content\.links\.staff\}/);
});
