import React, { createContext, useContext, useEffect, useState } from 'react';
import catalog from '../../../public-page-sections.json';
import { normalizeSiteContent } from './site-copy.js';

const defaults = new Map();
for (const page of catalog.pages) {
  for (const section of page.sections) defaults.set(page.key + '.' + section.key, section);
}
const SiteCopyContext = createContext({sections: {}, heroPhoto: null});

export function SiteCopyProvider({children}) {
  const [content, setContent] = useState({sections: {}, heroPhoto: null});
  useEffect(() => {
    const controller = new AbortController();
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

export function useHeroPhoto() {
  return useContext(SiteCopyContext).heroPhoto;
}

export function LineBreaks({ text, highlight }) {
  const title = String(text || '');
  // Callers supply a fixed keyword. Live editorial copy may omit it.
  const match = highlight && new RegExp('\\b' + highlight + '\\b', 'i').exec(title);
  const parts = match
    ? [title.slice(0, match.index), <mark className="hl" key="highlight">{match[0]}</mark>, title.slice(match.index + match[0].length)]
    : [title];
  return parts.map((part, partIndex) => typeof part === 'string'
    ? part.split('\n').map((line, lineIndex) => (
      <React.Fragment key={partIndex + '-' + lineIndex}>
        {lineIndex > 0 && <> <br className="heading-break" /></>}{line}
      </React.Fragment>
    ))
    : part);
}
