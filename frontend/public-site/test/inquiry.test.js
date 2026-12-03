// Public-site verification uses Node.js to check public inquiry prefills, validation, payloads and submission failures. Fixtures are test evidence, not proof of deployed services.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInquiryPayload, inquiryPrefill, submitInquiry, validateInquiry, validateInquiryEndpoint } from '../src/inquiry.js';

const completeInquiry = {
  name: 'Ari Example',
  email: 'ari@example.org',
  phone: '+677 700 0000',
  organization: 'Example University',
  location: 'Honiara',
  supportInterests: ['university', 'mentor'],
  givingRange: '',
  program: 'education',
  message: 'I would like to learn about a possible partnership.',
  consentToContact: true,
};

test('valid inquiries accept contact consent and one or more support interests', () => {
  assert.deepEqual(validateInquiry(completeInquiry), {});
});

test('inquiry validation requires a name, valid email, interest, message, and contact consent', () => {
  const errors = validateInquiry({ ...completeInquiry, name: ' ', email: 'bad', supportInterests: [], message: '', consentToContact: false });
  assert.deepEqual(Object.keys(errors), ['name', 'email', 'supportInterests', 'message', 'consentToContact']);
});

test('payload builder trims contact fields and exposes the documented API shape', () => {
  const payload = buildInquiryPayload({ ...completeInquiry, name: ' Ari Example ', email: ' ari@example.org ', message: ' Partnership. ', supportInterests: ['university'] });
  assert.deepEqual(payload, {
    contact: { name: 'Ari Example', email: 'ari@example.org', phone: '+677 700 0000' },
    organization: 'Example University',
    location: 'Honiara',
    supportInterests: ['university'],
    givingRange: '',
    program: 'education',
    message: 'Partnership.',
    consentToContact: true,
  });
});

test('an unconfigured inquiry endpoint does not send contact information', async () => {
  let requestCount = 0;
  await assert.rejects(
    submitInquiry(buildInquiryPayload(completeInquiry), async () => { requestCount += 1; }),
    /not connected yet/,
  );
  assert.equal(requestCount, 0);
});

test('endpoint validation rejects protocol-relative, backslash, control character, and cross-origin paths', () => {
  assert.equal(validateInquiryEndpoint('/api/inquiries', 'https://srnc.example'), '/api/inquiries');
  const invalidEndpoints = ['//other.example/inquiries', String.raw`/\other.example/inquiries`, `/api/${String.fromCharCode(10)}inquiries`, 'https://other.example/inquiries'];
  for (const endpoint of invalidEndpoints) {
    assert.throws(() => validateInquiryEndpoint(endpoint, 'https://srnc.example'));
  }
});

test("prefill accepts the team allowed inquiry and program values only", () => {
  assert.deepEqual(inquiryPrefill('?type=own-entry&program=basic-needs'), { supportInterest: 'other', program: 'basic-needs' });
  assert.deepEqual(inquiryPrefill('?type=toString&program=constructor'), { supportInterest: '', program: '' });
});

test('submission disables redirects and treats a redirect as a failed request', async () => {
  let requestOptions;
  await assert.rejects(
    submitInquiry(buildInquiryPayload(completeInquiry), async (_endpoint, options) => {
      requestOptions = options;
      throw new TypeError('redirect mode error');
    }, '/api/inquiries'),
    /could not confirm your inquiry/,
  );
  assert.equal(requestOptions.redirect, 'error');
});

test('a 2xx HTML response is not reported as a successful inquiry', async () => {
  await assert.rejects(
    submitInquiry(buildInquiryPayload(completeInquiry), async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/html' }),
    }), '/api/inquiries'),
    /unexpected response/,
  );
});

test('a JSON 2xx response or explicit 204 is accepted', async () => {
  const jsonResponse = { ok: true, status: 201, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ id: 'inquiry-1' }) };
  assert.equal(await submitInquiry(buildInquiryPayload(completeInquiry), async () => jsonResponse, '/api/inquiries'), jsonResponse);
  const noContentResponse = { ok: true, status: 204, headers: new Headers() };
  assert.equal(await submitInquiry(buildInquiryPayload(completeInquiry), async () => noContentResponse, '/api/inquiries'), noContentResponse);
});

test('server validation preserves field errors while database failures stay generic', async () => {
  const payload = buildInquiryPayload(completeInquiry);
  const invalid = async () => ({ok:false,status:400,json:async()=>({error:'Check the inquiry fields.',fields:{email:'Enter a valid email address.'}})});
  await assert.rejects(submitInquiry(payload, invalid, '/api/inquiries'), error => error.fields.email === 'Enter a valid email address.');
  const failed = async () => ({ok:false,status:503,json:async()=>({error:'PRIVATE SQL PASSWORD'})});
  await assert.rejects(submitInquiry(payload, failed, '/api/inquiries'), error => !error.message.includes('PRIVATE') && !error.fields);
  const limited = async () => ({ok:false,status:429,json:async()=>({})});
  await assert.rejects(submitInquiry(payload, limited, '/api/inquiries'), /Please wait/);
});

test('inquiry form validates the same text limits as the database endpoint', () => {
  const errors = validateInquiry({...completeInquiry,name:'x'.repeat(201),message:'x'.repeat(10001)});
  assert(errors.name); assert(errors.message);
});
