// IS 403: Prove opt-in capture roles extend the Website map without changing legacy permissions.
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeRole, permissionsForRole, permissionsWithCaptureForRole } = require('../local-permissions');

test('capture capability opt-in preserves every legacy map and role normalization', () => {
  for (const role of [' Admin ', 'ADMIN', 'Editor', ' staff ', 'Viewer', undefined, null, '', 'Owner', 7]) {
    const baseline = permissionsForRole(role);
    assert.deepEqual(permissionsWithCaptureForRole(role), baseline);
    assert.deepEqual(permissionsWithCaptureForRole(role, { adaptiveCapture: false }), baseline);
    assert.deepEqual(permissionsWithCaptureForRole(role, { adaptiveCapture: true }), {
      ...baseline,
      ...(normalizeRole(role) === 'Admin' ? {
        'capture.use': true, 'capture.review': true, 'capture.report': true, 'capture.manage': true,
      } : normalizeRole(role) === 'Editor' ? { 'capture.use': true } : {}),
    });
  }
  const admin = permissionsWithCaptureForRole('admin', { adaptiveCapture: true });
  for (const key of ['field.evidence.read', 'records.delete', 'inquiry.export', 'inquiry.assign', 'inquiry.update']) {
    assert.equal(admin[key], true, `Website right ${key} remains intact`);
  }
  assert.equal(permissionsWithCaptureForRole('Viewer', { adaptiveCapture: true })['capture.use'], undefined);
});
