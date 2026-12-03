// The public React story list fetches approved stories and cancels obsolete requests when the selected pillar or mounted screen changes.
import React, { useEffect, useState } from 'react';
import { normalizeStories, storyPillar } from './site-copy.js';

// Stories have their own reviewed feed. They never use private field notes as copy.
// Render the selected pillar's public stories with distinct loading, empty and unavailable states.
export default function StoryUpdates({pillar = ''}) {
  const [state, setState] = useState({status:'loading', items:[]});
  useEffect(() => {
    const controller = new AbortController();
    // Load the approved public story list and update React state after the service responds.
    async function load() {
      try {
        const response = await fetch('/api/public/stories', {
          headers:{Accept:'application/json'}, cache:'no-store', redirect:'error', signal:controller.signal,
        });
        if (!response.ok) throw new Error('Stories unavailable.');
        const items = normalizeStories(await response.json());
        if (!controller.signal.aborted) setState({status:'ready',items});
      } catch (error) {
        if (error.name !== 'AbortError') setState({status:'error',items:[]});
      }
    }
    load();
    return () => controller.abort();
  }, []);
  if (state.status === 'loading') return <p role="status">Loading stories…</p>;
  if (state.status === 'error') return <p role="status">Stories could not be loaded. Please try again later.</p>;
  const stories = pillar ? state.items.filter(item => storyPillar(item.pillar) === pillar) : state.items;
  if (!stories.length) return <p>No stories are ready to share yet.</p>;
  return <div className="pillar-updates" aria-label="Stories from our work">{stories.map(story => (
    <article key={story.id}>
      <p className="eyebrow">Story{story.projectName ? ' · ' + story.projectName : ''}</p>
      <h3>{story.title}</h3>
      <p style={{whiteSpace:'pre-wrap'}}>{story.body}</p>
    </article>
  ))}</div>;
}
