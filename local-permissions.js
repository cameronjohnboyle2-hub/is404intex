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
  'inquiry.owned.export': true,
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
};

const editorCapturePermissions = {
  'capture.use': true,
};

const adminCapturePermissions = {
  'capture.use': true,
  'capture.review': true,
  'capture.report': true,
  'capture.manage': true,
};

function normalizeRole(databaseRole) {
  if (typeof databaseRole !== 'string') return null;

  const role = databaseRole.trim().toLowerCase();
  if (role === 'admin') return 'Admin';
  if (role === 'editor' || role === 'staff') return 'Editor';
  if (role === 'viewer') return 'Viewer';
  return null;
}

function permissionsForRole(databaseRole, { adaptiveCapture = false } = {}) {
  const role = normalizeRole(databaseRole);
  if (role === 'Admin') {
    return adaptiveCapture ? { ...adminPermissions, ...adminCapturePermissions } : { ...adminPermissions };
  }
  if (role === 'Editor') {
    return adaptiveCapture ? { ...editorPermissions, ...editorCapturePermissions } : { ...editorPermissions };
  }
  if (role === 'Viewer') return { ...readPermissions };
  return {};
}

module.exports = { normalizeRole, permissionsForRole };
