// Local role names follow STAFF_ADMIN_FEATURES.md. Unknown roles grant no access.
// The old fictional Staff fixture keeps its existing rights as an Editor.
const readPermissions = {
  'field.read': true,
  'inquiry.read': true,
  'content.read': true,
  'results.read': true,
};

const editorPermissions = {
  ...readPermissions,
  'field.submit': true,
  'content.edit': true,
  'content.publish': true,
  'inquiry.owned.update': true,
  'inquiry.details': true,
  'inquiry.removal.request': true,
};

const adminPermissions = {
  ...editorPermissions,
  'inquiry.update': true,
  'inquiry.export': true,
  'staff.manage': true,
  'inquiry.assign': true,
  'field.review': true,
  'media.review': true,
  'field.evidence.read': true,
  'records.delete': true, // permanent deletion (Admin only; the server checks again)
};

// IS 403: Keep adaptive-capture capabilities opt-in so existing Website callers retain their exact map.
const editorCapturePermissions = { 'capture.use': true };
const adminCapturePermissions = {
  'capture.use': true,
  'capture.review': true,
  'capture.report': true,
  'capture.manage': true,
};

function normalizeRole(databaseRole) {
  // Collapse stored role labels to supported roles before any route grants access.
  if (typeof databaseRole !== 'string') return null;

  const role = databaseRole.trim().toLowerCase();
  if (role === 'admin') return 'Admin';
  if (role === 'editor' || role === 'staff') return 'Editor';
  if (role === 'viewer') return 'Viewer';
  return null;
}

function permissionsForRole(databaseRole) {
  // Return a fresh capability map so callers cannot mutate shared role definitions.
  const role = normalizeRole(databaseRole);
  if (role === 'Admin') return { ...adminPermissions };
  if (role === 'Editor') return { ...editorPermissions };
  if (role === 'Viewer') return { ...readPermissions };
  return {};
}

function permissionsWithCaptureForRole(databaseRole, { adaptiveCapture = false } = {}) {
  const capabilities = permissionsForRole(databaseRole);
  if (adaptiveCapture !== true) return capabilities;
  const role = normalizeRole(databaseRole);
  if (role === 'Admin') return { ...capabilities, ...adminCapturePermissions };
  if (role === 'Editor') return { ...capabilities, ...editorCapturePermissions };
  return capabilities;
}

module.exports = { normalizeRole, permissionsForRole };
module.exports.permissionsWithCaptureForRole = permissionsWithCaptureForRole;
