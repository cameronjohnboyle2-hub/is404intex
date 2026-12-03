// IS 403: Express path matcher reserves only the two adaptive-capture SPA families at segment boundaries.
const CAPTURE_PAGE_PATH = /^\/staff\/(?:admin|field)\/capture(?:\/|$)/;

function isCapturePagePath(pathname) {
  return typeof pathname === 'string' && CAPTURE_PAGE_PATH.test(pathname);
}

module.exports = { isCapturePagePath };
