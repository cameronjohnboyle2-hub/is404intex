// The public React context loads approved website text and a consented hero photo while retaining catalog defaults when content cannot load.
import React, { createContext, useContext, useEffect, useState } from 'react';
import catalog from '../../../public-page-sections.json';
import { normalizeSiteContent } from './site-copy.js';

const defaults = new Map();
for (const page of catalog.pages) {
  for (const section of page.sections) defaults.set(page.key + '.' + section.key, section);
}
const SiteCopyContext = createContext({sections: {}, heroPhoto: null});

// Provide normalized published copy and the hero photo to public React screens, with catalog fallbacks.
export function SiteCopyProvider({children}) {
  const [content, setContent] = useState({sections: {}, heroPhoto: null});
  useEffect(() => {
    const controller = new AbortController();
    // Load the published section text and hero photo and update React state after the service responds.
    async function load() {
      try {
        const response = await fetch('/api/public/site-content', {
          cache: 'no-store', redirect: 'error', signal: controller.signal,
        });
        if (!response.ok) throw new Error('Website text unavailable.');
        const next = normalizeSiteContent(await response.json(), catalog);
        if (!controller.signal.aborted) setContent(next);
      } catch (error) {
        // The fixed site text still works when a deployment has no editing service.
        if (error.name !== 'AbortError') setContent({sections: {}, heroPhoto: null});
      }
    }
    load();
    return () => controller.abort();
  }, []);
  return <SiteCopyContext.Provider value={content}>{children}</SiteCopyContext.Provider>;
}

// Components provide old published-copy values only while the new feed is unavailable.
// Return a section lookup that merges catalog defaults with normalized published text.
export function useSiteCopy() {
  const {sections} = useContext(SiteCopyContext);
  return (pageKey, sectionKey, fallback = {}) => {
    const key = pageKey + '.' + sectionKey;
    const base = defaults.get(key) || {title:'', body:''};
    return {
      title: base.title,
      body: base.body,
      ...fallback,
      ...sections[key],
    };
  };
}

// Read the current public hero photo from the website content context.
export function useHeroPhoto() {
  return useContext(SiteCopyContext).heroPhoto;
}

// Render supplied text with React line breaks so text is not interpreted as HTML.
export function LineBreaks({text}) {
  return String(text || '').split('\n').map((line, index) => (
    <React.Fragment key={index}>{index > 0 && <br/>}{line}</React.Fragment>
  ));
}
