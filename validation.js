// Shared basic checks; workflow-specific rules stay beside their endpoints.
function text(value, maximum, required = false) {
  return typeof value === 'string' && value.length <= maximum && (!required || value.trim().length > 0);
}
function email(value) {
  return text(value, 254, true) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
module.exports = { text, email };
