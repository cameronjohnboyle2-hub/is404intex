// IS 403: Verify the disabled capture page reservation uses exact route families and preserves Website lookalikes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { isCapturePagePath } = require('../capture-paths');

test('capture page paths match only admin and field capture families at segment boundaries', () => {
  for (const path of [
    '/staff/admin/capture', '/staff/admin/capture/', '/staff/admin/capture/forms',
    '/staff/field/capture', '/staff/field/capture/', '/staff/field/capture/note',
  ]) assert.equal(isCapturePagePath(path), true, path);
  for (const path of [
    '/staff/admin/captures', '/staff/admin/capturex', '/staff/admin/capture-app',
    '/staff/field/captures', '/staff/field/capturex', '/staff/field-app',
    '/staff/field-app/', '/staff/field', '/staff/admin', '/staff/administer/capture', null,
  ]) assert.equal(isCapturePagePath(path), false, String(path));
});
