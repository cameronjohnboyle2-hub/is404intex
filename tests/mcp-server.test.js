'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { createMcpRouter } = require('../server/mcp');

async function fixture(enabled = true, keys = ' test-key, ,second-key ') {
  const seen = [];
  const pool = { query: async (sql, params) => {
    assert.match(sql.trim(), /^SELECT\b/i);
    assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|DROP|ALTER)\b/i);
    seen.push({ sql, params });
    if (/SELECT i\.inquiry_id/.test(sql)) return { rows: [{ inquiry_id: 'fictional-1', first_name: 'Alex', last_name: 'Example', inquiry_organization: 'Example Org', inquiry_message: 'Please follow up.', inquiry_submitted_at: '2026-12-03T12:00:00Z', inquiry_owner_staff_id: null, inquiry_responded_at: null, type: 'other', program: null, priority: null, spam: null }] };
    if (/count\(\*\)::int AS total/.test(sql)) return { rows: [{ total: 1 }] };
    if (/AS status,count/.test(sql)) return { rows: [{ status: 'awaiting_response', count: 1 }] };
    if (/AS type,count/.test(sql)) return { rows: [{ type: 'untriaged', count: 1 }] };
    if (/AS priority,count/.test(sql)) return { rows: [{ priority: 'untriaged', count: 1 }] };
    if (/SELECT staff_id::text/.test(sql)) return { rows: [{ staff_id: 'staff-1', display_name: 'Sam Example', staff_role: 'Editor', staff_email: 'private@example.test', staff_phone: '555-0100', api_key: 'fake-secret' }] };
    return { rows: [] };
  } };
  const app = express(); app.use('/mcp', createMcpRouter(express, pool, keys, () => true, enabled));
  const server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/mcp`;
  return { url, seen, close: () => new Promise(resolve => server.close(resolve)) };
}
const init = { jsonrpc:'2.0', id:1, method:'initialize', params:{ protocolVersion:'2025-11-25', capabilities:{}, clientInfo:{name:'test',version:'1'} } };

test('MCP is disabled by default and authentication fails closed', async t => {
  const off = await fixture(false); t.after(off.close);
  assert.equal((await fetch(off.url,{method:'POST',body:JSON.stringify(init)})).status,404);
  const empty = await fixture(true,' , '); t.after(empty.close);
  const noKey = await fetch(empty.url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(init)});
  assert.equal(noKey.status,401); assert.equal(noKey.headers.get('www-authenticate'),'Bearer');
  const f = await fixture(); t.after(f.close);
  for (const token of ['', 'wrong']) {
    const response = await fetch(f.url,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:JSON.stringify(init)});
    assert.equal(response.status,401); assert.equal(response.headers.get('www-authenticate'),'Bearer');
  }
});

test('valid key supports stateless initialize and tools/list; methods require auth', async t => {
  const f = await fixture(); t.after(f.close);
  const headers = {authorization:'Bearer test-key','content-type':'application/json',accept:'application/json, text/event-stream'};
  const initialized = await fetch(f.url,{method:'POST',headers,body:JSON.stringify(init)});
  assert.equal(initialized.status,200); assert.equal(initialized.headers.get('mcp-session-id'),null);
  const listed = await fetch(f.url,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'})});
  assert.equal(listed.status,200); assert.equal(listed.headers.get('mcp-session-id'),null);
  const body = await listed.json();
  assert.deepEqual(body.result.tools.map(x=>x.name),['list_inquiries','get_inquiry','list_staff_owners','list_projects','get_summary_stats']);
  assert.ok(body.result.tools.every(x=>x.annotations.readOnlyHint === true));
  const called=await fetch(f.url,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'list_inquiries',arguments:{search:'Alex',limit:3}}})});
  assert.equal(called.status,200);
  const callBody=await called.json();
  assert.equal(callBody.result.isError,undefined);
  const output=JSON.parse(callBody.result.content[0].text);
  assert.equal(output[0].inquiry_id,'fictional-1'); assert.equal(output[0].status,'awaiting_response');
  assert.equal(Object.hasOwn(output[0],'inquiry_email'),false); assert.equal(Object.hasOwn(output[0],'inquiry_phone'),false);
  assert.deepEqual(f.seen[0].params,['%Alex%',3]);
  for (const name of ['get_summary_stats','list_staff_owners']) {
    const response = await fetch(f.url,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:name,method:'tools/call',params:{name,arguments:{}}})});
    assert.equal(response.status,200);
    const result = await response.json();
    const serialized = result.result.content[0].text;
    assert.equal(result.result.isError,undefined);
    assert.doesNotMatch(serialized, /email|phone|api.?key|secret/i);
    if (name === 'get_summary_stats') {
      const stats = JSON.parse(serialized);
      assert.equal(stats.total,1);
      assert.equal(stats.by_status[0].status,'awaiting_response');
      assert.equal(stats.by_type[0].type,'untriaged');
      assert.equal(stats.by_priority[0].priority,'untriaged');
    }
  }
  for (const method of ['GET','DELETE']) {
    const response=await fetch(f.url,{method,headers:{authorization:'Bearer test-key'}});
    assert.equal(response.status,405); assert.equal(response.headers.get('allow'),'POST');
  }
  assert.equal(f.seen.length,6);
});
