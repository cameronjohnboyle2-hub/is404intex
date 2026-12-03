// Shared API validation uses plain JavaScript to bound text and check email shape before values reach PostgreSQL.
// Shared basic checks; workflow-specific rules stay beside their endpoints.
// Return whether the supplied text meets the allowed length and required-content rules.
function text(value, maximum, required = false) {
  return typeof value === 'string' && value.length <= maximum && (!required || value.trim().length > 0);
}
// Check that a bounded, nonblank string has the supported email-address shape.
function email(value) {
  return text(value, 254, true) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
module.exports = { text, email };
