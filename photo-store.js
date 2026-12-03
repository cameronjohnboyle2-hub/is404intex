// Shared image handling for every photo workflow (homepage, content, field evidence).
// Images are validated and shrunk here, then stored as bytes in PostgreSQL (never on local disk),
// so they survive restarts and work the same on every Elastic Beanstalk instance.
const crypto = require('node:crypto');
const multer = require('multer');
const sharp = require('sharp');
const { sendError } = require('./api-errors');

// Limits chosen for low-cost phones: phones already shrink photos before upload, so the
// accepted upload is small; the stored copy is smaller still.
const LIMITS = {
  uploadBytes: 6 * 1024 * 1024,   // largest file accepted from a browser
  decodedPixels: 40_000_000,      // refuse "decompression bomb" images
  longestSidePx: 1600,            // stored copy is at most this wide or tall
  storedBytes: 2 * 1024 * 1024,   // matches the database CHECK constraint
  webpQuality: 78,
};

function problem(status, message) {
  return Object.assign(new Error(message), { statusCode: status });
}

// Validate the real image content (not the file name or browser label), fix rotation,
// strip metadata (EXIF/GPS) by re-encoding, and shrink. Returns what the database stores.
async function normalizeImage(buffer) {
  let decoder;
  try {
    decoder = sharp(buffer, { limitInputPixels: LIMITS.decodedPixels, failOn: 'warning' });
    const info = await decoder.metadata();
    if (!['jpeg', 'png', 'webp'].includes(info.format) || (info.pages || 1) !== 1) {
      throw problem(400, 'Choose a single JPEG, PNG or WebP photo.');
    }
    const { data, info: out } = await decoder
      .rotate()
      .resize({ width: LIMITS.longestSidePx, height: LIMITS.longestSidePx, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: LIMITS.webpQuality })
      .toBuffer({ resolveWithObject: true });
    if (data.length > LIMITS.storedBytes) throw problem(413, 'This photo is too detailed. Choose a smaller photo.');
    return {
      bytes: data,
      mimeType: 'image/webp',
      byteSize: data.length,
      sha256: crypto.createHash('sha256').update(data).digest('hex'),
      widthPx: out.width,
      heightPx: out.height,
    };
  } catch (error) {
    if (error.statusCode) throw error;
    throw problem(400, 'This photo could not be read. Choose a different JPEG, PNG or WebP photo.');
  }
}

// Multer keeps the upload in memory and enforces strict size/count limits.
// Use it AFTER authentication, permission and origin checks so nobody unauthorized
// can make the server buffer a file.
const receiveOneImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITS.uploadBytes, files: 1, fields: 20, fieldSize: 20 * 1024, parts: 22 },
}).single('image');

function acceptImageUpload(req, res, next) {
  receiveOneImage(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return sendError(res, 413, 'Choose a photo under 6 MB.');
    if (error.name === 'MulterError') return sendError(res, 400, 'The upload could not be read. Try again.');
    return next(error);
  });
}

// Send stored bytes. "private, no-store" keeps browsers and proxies from holding a copy
// after a photo is withdrawn.
function sendImage(res, image, { downloadName } = {}) {
  res.set({
    'Content-Type': image.mime_type,
    'Content-Length': String(image.byte_size),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    ETag: `"${image.sha256}"`,
    // Admins can save the photo to reuse it elsewhere; the name is fixed by the server.
    ...(downloadName ? { 'Content-Disposition': `attachment; filename="${downloadName}"` } : {}),
  });
  res.end(image.image_bytes);
}

module.exports = { LIMITS, problem, normalizeImage, acceptImageUpload, sendImage };
