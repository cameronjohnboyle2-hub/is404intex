// Shared API errors use Express/Node.js to return consistent status codes and field errors without exposing database internals.
// Small shared responses: public messages never contain SQL or connection details.
const codes = {
  400: 'VALIDATION_ERROR', 401: 'SIGN_IN_REQUIRED', 403: 'PERMISSION_DENIED',
  404: 'NOT_FOUND', 409: 'CONFLICT', 413: 'REQUEST_TOO_LARGE',
  429: 'RATE_LIMITED', 500: 'SERVER_ERROR', 503: 'SERVICE_UNAVAILABLE',
};

// Build a JSON error body from the HTTP status, message and optional field errors.
function errorBody(status, message, fields) {
  const body = { error: message, code: codes[status] || 'REQUEST_FAILED' };
  if (fields && Object.keys(fields).length) body.fields = fields;
  return body;
}

// Write a non-cacheable Express error response using the shared JSON format.
function sendError(res, status, message, fields) {
  return res.status(status).set('Cache-Control', 'no-store').json(errorBody(status, message, fields));
}

// Translate known PostgreSQL constraints into safe HTTP errors; use the supplied fallback for other failures.
function databaseError(res, error, fallback) {
  if (error.code === '23505') {
    if (error.constraint === 'staff_email_unique') {
      return sendError(res, 409, 'That email address is already in use.', { email: 'Use a different email address.' });
    }
    return sendError(res, 409, 'A matching record already exists. Refresh the list before trying again.');
  }
  if (error.code === '23503') return sendError(res, 409, 'A related record prevents this change. Refresh the record and try again.');
  if (['23502', '23514', '22P02', '22003'].includes(error.code)) {
    return sendError(res, 400, 'Some values are invalid. Check the form and try again.');
  }
  if (['40001', '40P01'].includes(error.code)) {
    return sendError(res, 409, 'The record changed during this save. Reload it before trying again.');
  }
  return sendError(res, 503, fallback);
}

// Return middleware that rejects malformed route IDs before they reach SQL queries.
function recordId(name = 'id', numeric = false) {
  return /* Validate the requested identifier and continue only when it fits the supported database key format. */ function checkRecordId(req, res, next) {
    const id = req.params[name];
    const valid = typeof id === 'string' && (numeric
      ? /^[1-9][0-9]{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n
      : /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id));
    if (!valid) return sendError(res, 400, 'The record ID is invalid. Open the record again from its list.');
    next();
  };
}

// Handle Express parser and request failures without writing a second response after headers are sent.
function errorHandler(error, _req, res, next) {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.too.large') return sendError(res, 413, 'This request is too large. Shorten the text or remove attachments.');
  if (error.type === 'entity.parse.failed') return sendError(res, 400, 'The request could not be read. Check the form and try again.');
  return sendError(res, 500, 'The request could not be completed. Please try again.');
}

module.exports = { errorBody, sendError, databaseError, recordId, errorHandler };
