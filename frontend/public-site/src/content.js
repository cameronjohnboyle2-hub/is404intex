/* Default public copy and adapters for optional approved impact feeds; normalization limits content to presentation fields and same-origin links. */
import { sameOriginFeedPath } from "./impact-map-data.js";
import localSampleResults from './sample-results.js';

const content = {
  organization: 'Solomon Rise & Care Association',
  eyebrow: 'Solomon Islands / community rooted',
  headline: 'Locally led support for Solomon Islands families.',
  mission:
    'Solomon Rise and Care works alongside families and communities in the Solomon Islands through education, safe homes, clean water, and humanitarian support.',
  vision:
    'To uplift families in the Solomon Islands by bridging the gap between need and opportunity, empowering lives of dignity, faith, and self-reliance.',
  purpose:
    'We listen to local needs and work with communities to extend practical support with care, respect, and accountability.',
  pillars: [
    {
      slug: 'education',
      title: 'Education support',
      shortTitle: 'Education',
      detail: 'Helping children and young people take part in learning.',
      description:
        'SR&C supports tuition for learners from nursery through Form 7, along with school essentials for families who need them. The association also describes mentoring and pathways to higher education and vocational training as part of its education work.',
      activities: [
        'Tuition support for children and youth from nursery to Form 7.',
        'Uniforms, books, and school essentials for families in genuine need.',
        'Mentoring and support for further education and vocational training where possible.',
      ],
    },
    {
      slug: 'basic-needs',
      title: 'Basic needs',
      shortTitle: 'Safe homes and clean water',
      detail: 'Practical support for safer homes, water, sanitation, and urgent needs.',
      description:
        'SR&C describes work to improve safe and liveable homes, expand access to clean water and sanitation, and assist families during emergencies. Local needs and community guidance shape this support.',
      activities: [
        'Repairs and improvements that help make homes safe and liveable.',
        'Water tanks, washing sinks, and hygiene and sanitation support.',
        'Humanitarian assistance for urgent needs and emergencies.',
      ],
    },
    {
      slug: 'livelihoods',
      title: 'Community livelihoods',
      shortTitle: 'Livelihoods',
      detail: 'Building capacity for families to sustain their own progress.',
      description:
        'SR&C’s vision includes self-reliance and stronger livelihoods. The association notes that community members may be engaged in projects, and that it plans to develop sustainable support over time.',
      activities: [
        'Community participation and locally informed project work.',
        'Opportunities to contribute skills and service to community projects.',
        'Further livelihood activities and measures are pending SR&C confirmation.',
      ],
    },
  ],
  values: [
    {
      name: 'Faith in action',
      description: 'Service guided by faith and a commitment to care.',
    },
    {
      name: 'Compassion',
      description: 'Listening with empathy and responding with respect.',
    },
    {
      name: 'Integrity',
      description: 'Honesty and accountability in decisions and stewardship.',
    },
    {
      name: 'Self-reliance',
      description: 'Building capacity for families to sustain their progress.',
    },
    {
      name: 'Family-centred support',
      description: 'Recognizing strong families as the foundation of strong communities.',
    },
  ],
  results: [],
  organizationEmail: 'solomonriseandcare@gmail.com',
  links: {
    staff: '/staff/sign-in',
    inquiries: { donor: null, university: null, business: null },
  },
};

// Selects live-safe defaults or explicitly enabled fictional result examples.
export function contentForMode(isLocalSampleMode) {
  return {
    ...content,
    results: isLocalSampleMode ? localSampleResults : content.results,
  };
}

const CONTENT_COLLECTIONS = ['projects', 'stories', 'photos', 'results'];

// Trims a feed string and caps its length before it reaches public presentation.
function cleanText(value, maxLength = 500) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

// Accepts only links resolving to the current site origin.
function cleanPublicLink(value) {
  const candidate = cleanText(value, 1000);
  if (!candidate) return '';
  try {
    const currentOrigin = globalThis.window?.location?.origin ?? 'https://example.invalid';
    const url = new URL(candidate, currentOrigin);
    return url.origin === currentOrigin ? url.href : '';
  } catch {
    return '';
  }
}

// Keeps approved public presentation fields and excludes records missing required photo or metric details.
function approvedPublicItems(items, kind) {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    if (!item || item.approved !== true || item.visibility !== 'public') return [];
    const id = cleanText(item.id, 120);
    const title = cleanText(item.title, 180);
    if (!id || !title) return [];
    const summary = cleanText(item.summary, 1200);
    const url = cleanPublicLink(item.url);
    const alt = cleanText(item.alt, 300);
    if (kind === 'photos' && (!url || !alt)) return [];
    const value = kind === 'results' ? cleanText(item.value, 80) : '';
    const label = kind === 'results' ? cleanText(item.label, 160) : '';
    if (kind === 'results' && (!value || !label)) return [];
    // Projects may carry an approved photo (already checked by the server on every request).
    const imageUrl = kind === 'projects' ? cleanPublicLink(item.imageUrl) : '';
    const imageAlt = imageUrl ? cleanText(item.imageAlt, 300) : '';
    return [{ id, title, summary, url, alt, value, label, period: cleanText(item.period, 100), ...(imageUrl && imageAlt ? { imageUrl, imageAlt } : {}) }];
  });
}

/**
 * Public feed contract for Nolan's publishing API. Every item must carry
 * approved: true and visibility: "public". This adapter returns only
 * presentation fields and intentionally drops private notes, evidence,
 * contacts, consent records, and unapproved records.
 */
export function normalizePublicContent(payload) {
  if (!payload || typeof payload !== 'object') {
    return { results: [], pillars: {}, homepage: { stories: [], photos: [] } };
  }
  const pillars = {};
  for (const pillar of content.pillars) {
    const source = payload.pillars?.[pillar.slug];
    pillars[pillar.slug] = Object.fromEntries(CONTENT_COLLECTIONS.map((kind) => [
      kind,
      approvedPublicItems(source?.[kind], kind),
    ]));
  }
  return {
    results: approvedPublicItems(payload.results, 'results'),
    pillars,
    // Optional extension for existing homepage media without a pillar association.
    homepage: {
      stories: approvedPublicItems(payload.homepage?.stories, 'stories'),
      photos: approvedPublicItems(payload.homepage?.photos, 'photos'),
    },
  };
}

// Chooses the configured or default same-origin content feed path.
export function publicContentEndpoint() {
  // Fetch reviewed results from the same-origin API even in builds without a Vite override.
  const endpoint = import.meta.env?.VITE_PUBLIC_CONTENT_FEED_ENDPOINT || '/api/public-content';
  return sameOriginFeedPath(endpoint, window.location.origin);
}
