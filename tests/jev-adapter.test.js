// IS 403: fake-fetch coverage proves provider validation and timeout behavior without network access.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createJevAdapter, buildRequest, SCORE_LEGEND } = require('../server/inquiry-triage/jev-adapter');

function payload() {
  return { model: 'jev-test', usage: { input_tokens: 12, output_tokens: 4 }, answers: {
    inquiryType: { type: 'choice', choice: 'donation', confidence: .8, probabilities: { donation: .8, university: .1, business: 0, volunteer: 0, mentor: 0, other: 0, unassessed: .1 } },
    program: { type: 'choice', choice: 'unassessed', confidence: .7, probabilities: { education: 0, 'basic-needs': 0, housing: 0, water: 0, humanitarian: .3, livelihoods: 0, unassessed: .7 } },
    priority: { type: 'score', score: 1.25, confidence: .6, legend: SCORE_LEGEND, probabilities: { 0: .1, 1: .6, 2: .3 } },
    spam: { type: 'noul', noul: .03 },
  } };
}
const ok = value => ({ ok: true, json: async () => value });

test('sends minimal state and normalizes validated provider answers', async () => {
  let call;
  const analyze = createJevAdapter({ apiKey: () => 'fake-only', fetchImpl: async (...args) => { call = args; return ok(payload()); } });
  const result = await analyze('Reviewed excerpt', { supportInterests: ['donation'], programCodes: ['education'] });
  const body = JSON.parse(call[1].body);
  assert.equal(call[0], 'https://api.typesafe.ai/v1/systemone');
  assert.equal(call[1].redirect, 'error');
  assert.deepEqual(body.state, { reviewedExcerpt: 'Reviewed excerpt', supportInterests: ['donation'], programCodes: ['education'] });
  assert.equal(result.priority.suggestion, 1.25);
  assert.equal(result.spam, .03);
  assert.equal(JSON.stringify(result).includes('Reviewed excerpt'), false);
});

test('times out through response body read', async () => {
  const analyze = createJevAdapter({ apiKey: () => 'fake-only', timeoutMs: 5, fetchImpl: async (_url, options) => ({ ok: true, json: () => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(Object.assign(new Error(), { name: 'AbortError' })))) }) });
  await assert.rejects(analyze('text'), error => error.statusCode === 504);
});

test('sanitizes non-success provider response', async () => {
  const analyze = createJevAdapter({ apiKey: () => 'fake-only', fetchImpl: async () => ({ ok: false, status: 500, text: async () => 'secret upstream text' }) });
  await assert.rejects(analyze('text'), error => error.statusCode === 502 && !error.message.includes('secret'));
});

test('rejects malformed answer structures', async () => {
  const invalid = payload(); invalid.answers.spam.noul = 2;
  const analyze = createJevAdapter({ apiKey: () => 'fake-only', fetchImpl: async () => ok(invalid) });
  await assert.rejects(analyze('text'), error => error.statusCode === 502);
});

test('missing key fails before fetch', async () => {
  let called = false;
  const analyze = createJevAdapter({ apiKey: () => '', fetchImpl: async () => { called = true; } });
  await assert.rejects(analyze('text'), error => error.statusCode === 503);
  assert.equal(called, false);
});

test('question instructions include an unassessed option for both classifications', () => {
  const request = buildRequest('untrusted text', { supportInterests: [], programCodes: [] });
  assert.ok(request.questions.inquiryType.criteria.unassessed);
  assert.ok(request.questions.program.criteria.unassessed);
});
