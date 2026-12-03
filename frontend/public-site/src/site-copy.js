// Public JavaScript normalizers constrain website text to known catalog sections and reject malformed story records before React renders them.
// Only known text slots may change. The feed cannot add markup, routes or controls.
// Accept text only for known catalog sections and normalize the public hero-photo metadata.
export function normalizeSiteContent(payload, catalog) {
  const allowedPages = new Map(catalog.pages.map(page => [page.key, page]));
  const sections = {};
  if (Array.isArray(payload?.pages)) {
    for (const page of payload.pages) {
      const definition = allowedPages.get(page?.key);
      if (!definition || !Array.isArray(page.sections)) continue;
      const allowedSections = new Set(definition.sections.map(section => section.key));
      for (const section of page.sections) {
        if (!section || !allowedSections.has(section.key)) continue;
        if (typeof section.title !== 'string' || section.title.length > 500) continue;
        if (typeof section.body !== 'string' || section.body.length > 10000) continue;
        sections[page.key + '.' + section.key] = { title: section.title, body: section.body };
      }
    }
  }
  let heroPhoto = null;
  if (typeof payload?.heroPhoto?.url === 'string' &&
      /^\/api\/public\/site-photo(?:\/[A-Za-z0-9_-]+)?$/.test(payload.heroPhoto.url) &&
      typeof payload.heroPhoto.alt === 'string' && payload.heroPhoto.alt.trim() && payload.heroPhoto.alt.length <= 500) {
    heroPhoto = {url: payload.heroPhoto.url, alt: payload.heroPhoto.alt};
  }
  return {sections, heroPhoto};
}

// Validate and deduplicate public story records before they enter the display list.
export function normalizeStories(payload) {
  if (!Array.isArray(payload?.items)) throw new Error('The story list could not be read.');
  const seen = new Set();
  return payload.items.flatMap(item => {
    if (!item || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(item.id) || seen.has(item.id)) return [];
    if (typeof item.title !== 'string' || !item.title.trim() || item.title.length > 200) return [];
    if (typeof item.body !== 'string' || !item.body.trim() || item.body.length > 10000) return [];
    seen.add(item.id);
    return [{
      id: item.id, title: item.title, body: item.body,
      projectId: typeof item.projectId === 'string' ? item.projectId : '',
      projectName: typeof item.projectName === 'string' ? item.projectName : '',
      pillar: typeof item.pillar === 'string' ? item.pillar : '',
      publishedAt: typeof item.publishedAt === 'string' ? item.publishedAt : '',
    }];
  });
}

// Translate known pillar aliases into a public slug, returning empty for unknown categories.
export function storyPillar(value) {
  const code = String(value || '').trim().toLowerCase();
  if (['edu','education'].includes(code)) return 'education';
  if (['bhn','basic-needs','basic_needs','basic needs'].includes(code)) return 'basic-needs';
  if (['jobs','job-creation','job creation','livelihoods'].includes(code)) return 'livelihoods';
  return '';
}
