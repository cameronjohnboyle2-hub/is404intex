// IS 403: route tests use an in-memory fake pool/provider to verify privacy and authorization without SQL execution.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const inquiryRouter = require('../local-staff-inquiries');

const result = { source: 'TypeSafe Jev', model: 'jev-test', inquiryType: { suggestion: 'other', confidence: .7 }, program: { suggestion: 'unassessed', confidence: .8 }, priority: { suggestion: 1.2, confidence: .6 }, spam: .02 };

async function fixture({ migration = true, owner = 'editor', cached = null } = {}) {
  const state = { migration, owner, cached, providerCalls: [], saved: null };
  const query = async (sql, params = []) => {
    if (sql.includes('to_regclass')) return { rows: [{ present: state.migration, allowed: state.migration }] };
    if (sql.includes('SELECT inquiry_owner_staff_id')) return { rowCount: 1, rows: [{ inquiry_owner_staff_id: state.owner }] };
    if (sql.includes('SELECT result, analyzed_at')) { const item = state.saved || state.cached; return { rowCount: item ? 1 : 0, rows: item ? [{ result: item, analyzed_at: '2026-12-03T12:00:00Z' }] : [] }; }
    if (sql.includes('SELECT i.inquiry_program')) return { rowCount: 1, rows: [{ inquiry_program: 'education', interests: ['donation', 'raw-private-value'] }] };
    if (sql.includes('INSERT INTO srca_demo.inquiry_triage')) { if (!state.saved) state.saved = JSON.parse(params[1]); return { rowCount: 1, rows: [] }; }
    return { rowCount: 1, rows: [] };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const app = express();
  const allow = (_req, _res, next) => next();
  const access = { read: allow, export: allow, assign: allow, requestRemoval: allow, manage: (req, res, next) => {
    const role = req.headers['x-role'] || 'Editor';
    if (role === 'Viewer') return res.status(403).json({ error: 'Forbidden' });
    req.localStaff = { staff_role: role, staff_id: role === 'Admin' ? 'admin' : 'editor' };
    next();
  } };
  app.use('/api', inquiryRouter(express, pool, access, (req, origin) => origin === 'http://localhost', { analyzeInquiry: async (text, routing) => { state.providerCalls.push({ text, routing }); return result; } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(method, path, body, role = 'Editor', origin = 'http://localhost') {
    return new Promise((resolve, reject) => {
      const req = http.request(base + path, { method, headers: { 'x-role': role, origin, ...(body ? { 'content-type': 'application/json' } : {}) } }, res => {
        const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString() || '{}') }));
      });
      req.on('error', reject); if (body) req.write(JSON.stringify(body)); req.end();
    });
  }
  return { state, request, close: () => new Promise(resolve => server.close(resolve)) };
}

test('route enforces role, owner, origin, and migration preflight before provider calls', async () => {
  const f = await fixture({ owner: 'another-editor' });
  try {
    const path = '/api/staff/inquiries/i-1/triage';
    assert.equal((await f.request('POST', path, { text: 'Fictional request' }, 'Viewer')).status, 403);
    assert.equal((await f.request('GET', path, null, 'Editor')).status, 403);
    assert.equal((await f.request('POST', path, { text: 'Fictional request' }, 'Admin')).status, 200);
    assert.equal((await f.request('POST', path, { text: 'Fictional request' }, 'Admin', 'http://foreign.invalid')).status, 403);
    assert.deepEqual(f.state.providerCalls[0], { text: 'Fictional request', routing: { supportInterests: ['donation'], programCodes: ['education'] } });
  } finally { await f.close(); }
  const absent = await fixture({ migration: false });
  try {
    const response = await absent.request('POST', '/api/staff/inquiries/i-1/triage', { text: 'Fictional request' });
    assert.equal(response.status, 503); assert.equal(absent.state.providerCalls.length, 0);
  } finally { await absent.close(); }
});

test('route reuses a saved triage row without another provider call', async () => {
  const f = await fixture({ cached: result });
  try {
    const response = await f.request('POST', '/api/staff/inquiries/i-1/triage', { text: 'Fictional request' });
    assert.equal(response.status, 200); assert.equal(response.json.triage.source, 'TypeSafe Jev'); assert.equal(f.state.providerCalls.length, 0);
  } finally { await f.close(); }
});
