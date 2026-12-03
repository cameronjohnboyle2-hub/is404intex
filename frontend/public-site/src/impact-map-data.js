/* Validation and normalization for public map feed URLs and records, including approval, visibility, generalized coordinates and safe image requirements. */
const PUBLIC_TYPES = new Set(['project', 'business']);

export const DEFAULT_PUBLIC_IMPACT_FEED_URL = '/api/public/impact';

// The same-site default lets production builds load the approved feed without a local .env file.
// Uses the configured feed path or the documented public API default.
export function configuredImpactFeedUrl(envValue) {
  const trimmed = typeof envValue === 'string' ? envValue.trim() : '';
  return trimmed || DEFAULT_PUBLIC_IMPACT_FEED_URL;
}

const SOLOMON_ISLANDS_BOUNDS = Object.freeze({
  west: 155.2,
  east: 167.8,
  south: -12.3,
  north: -6.1,
});

/** Convert a configured feed URL to an origin-relative path or reject it. */
// Rejects external, protocol-relative, and malformed feed URLs before a browser request.
export function sameOriginFeedPath(configuredPath, pageOrigin) {
  if (typeof configuredPath !== 'string') return '';
  const candidate = configuredPath.trim();
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('#')) return '';

  try {
    const url = new URL(candidate, pageOrigin);
    if (url.origin !== pageOrigin || url.username || url.password) return '';
    return `${url.pathname}${url.search}`;
  } catch {
    return '';
  }
}

/**
 * Accept only records explicitly approved for public display. Feed locations
 * must be generalized coordinates, never exact beneficiary addresses.
 */
// Filters to approved public records with generalized in-bounds coordinates and presentation-safe fields.
export function normalizePublicImpactItems(payload) {
  if (!payload || !Array.isArray(payload.items)) return [];
  const seenIds = new Set();

  return payload.items.flatMap((item) => {
    if (
      !item
      || item.visibility !== 'public'
      || item.approved !== true
      || typeof item.id !== 'string'
      || !item.id.trim()
      || seenIds.has(item.id.trim())
      || !PUBLIC_TYPES.has(item.type)
      || typeof item.title !== 'string'
      || !item.title.trim()
      || typeof item.summary !== 'string'
      || !item.summary.trim()
      || typeof item.location?.label !== 'string'
      || !item.location.label.trim()
      || !Number.isFinite(item.location.latitude)
      || !Number.isFinite(item.location.longitude)
      || item.location.latitude < SOLOMON_ISLANDS_BOUNDS.south
      || item.location.latitude > SOLOMON_ISLANDS_BOUNDS.north
      || item.location.longitude < SOLOMON_ISLANDS_BOUNDS.west
      || item.location.longitude > SOLOMON_ISLANDS_BOUNDS.east
    ) {
      return [];
    }

    seenIds.add(item.id.trim());
    const imageUrl = typeof item.imageUrl === 'string' ? safePublicUrl(item.imageUrl) : '';
    const imageAlt = typeof item.imageAlt === 'string' ? item.imageAlt.trim() : '';

    return [{
      id: item.id.trim(),
      type: item.type,
      title: item.title.trim(),
      summary: item.summary.trim(),
      location: {
        label: item.location.label.trim(),
        latitude: item.location.latitude,
        longitude: item.location.longitude,
      },
      imageUrl: imageUrl && imageAlt ? imageUrl : '',
      imageAlt: imageUrl && imageAlt ? imageAlt : '',
      detailsUrl: typeof item.detailsUrl === 'string' ? safePublicUrl(item.detailsUrl) : '',
    }];
  });
}

// Allows only safe public image URLs with the metadata required for accessible display.
function safePublicUrl(value) {
  try {
    const url = new URL(value, 'https://srca.example');
    if (url.origin === 'https://srca.example') return `${url.pathname}${url.search}${url.hash}`;
    if (url.protocol === 'https:') return url.href;
    return '';
  } catch {
    return '';
  }
}
