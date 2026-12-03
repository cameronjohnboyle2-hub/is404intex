// The API role policy uses plain JavaScript capability maps so unknown roles fail closed and routes share the same Admin, Editor and Viewer rules.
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
};

// Normalize known database roles, retaining the legacy Staff-to-Editor mapping and denying unknown roles.
function normalizeRole(databaseRole) {
  if (typeof databaseRole !== 'string') return null;

  const role = databaseRole.trim().toLowerCase();
  if (role === 'admin') return 'Admin';
  if (role === 'editor' || role === 'staff') return 'Editor';
  if (role === 'viewer') return 'Viewer';
  return null;
}

// Return a fresh capability map for the normalized role; unknown roles receive no permissions.
function permissionsForRole(databaseRole) {
  const role = normalizeRole(databaseRole);
  if (role === 'Admin') return { ...adminPermissions };
  if (role === 'Editor') return { ...editorPermissions };
  if (role === 'Viewer') return { ...readPermissions };
  return {};
}

module.exports = { normalizeRole, permissionsForRole };
