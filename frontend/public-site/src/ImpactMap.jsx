// The public React impact page displays validated, approved public locations using an SVG map that avoids a remote map dependency.
import { useEffect, useMemo, useState } from 'react';
import outline from './map-data/solomon-islands-outline.json';
import { normalizePublicImpactItems, sameOriginFeedPath } from './impact-map-data.js';
import './impact-map.css';
import {useSiteCopy} from './SiteCopy.jsx';

const SOLOMON_ISLANDS_BOUNDS = Object.freeze({
  west: 155.2,
  east: 167.8,
  south: -12.3,
  north: -6.1,
});

const CATEGORY_LABELS = Object.freeze({
  project: 'Project',
  business: 'Business',
});

const MAJOR_ISLANDS = [
  { name: 'Choiseul', latitude: -7.1, longitude: 159.9 },
  { name: 'New Georgia', latitude: -8.25, longitude: 157.6 },
  { name: 'Santa Isabel', latitude: -8, longitude: 159.1 },
  { name: 'Malaita', latitude: -9, longitude: 161 },
  { name: 'Guadalcanal', latitude: -9.6, longitude: 160.2 },
  { name: 'Makira', latitude: -10.6, longitude: 161.85 },
];

// Project latitude/longitude into the SVG view box using the fixed Solomon Islands bounds.
function plotPosition(latitude, longitude) {
  const { west, east, south, north } = SOLOMON_ISLANDS_BOUNDS;
  const x = 42 + ((longitude - west) / (east - west)) * 916;
  const y = 38 + ((north - latitude) / (north - south)) * 450;
  return { x, y };
}

// Render approved locations as selectable SVG markers using the items and selection callback props.
function LocationMap({ items, selectedId, onSelect }) {
  const longitudes = [156, 160, 164, 167];
  const latitudes = [-7, -9, -11];

  return (
    <svg
      className="impact-map__plot"
      viewBox={outline.viewBox}
      role="group"
      aria-label="Map of the Solomon Islands with approved public locations"
    >
      <rect x="0" y="0" width="1000" height="560" rx="12" className="impact-map__plot-bg" />
      {longitudes.map((longitude) => {
        const { x } = plotPosition(-9, longitude);
        return (
          <g key={longitude} aria-hidden="true">
            <line x1={x} x2={x} y1="38" y2="488" className="impact-map__grid-line" />
            <text x={x} y="525" textAnchor="middle" className="impact-map__axis-label">{longitude}°E</text>
          </g>
        );
      })}
      {latitudes.map((latitude) => {
        const { y } = plotPosition(latitude, 155.2);
        return (
          <g key={latitude} aria-hidden="true">
            <line x1="42" x2="958" y1={y} y2={y} className="impact-map__grid-line" />
            <text x="31" y={y + 4} textAnchor="end" className="impact-map__axis-label">{Math.abs(latitude)}°S</text>
          </g>
        );
      })}
      <g className="impact-map__islands" aria-hidden="true">
        {outline.paths.map((path, index) => <path key={index} d={path} />)}
      </g>
      {MAJOR_ISLANDS.map((island) => {
        const { x, y } = plotPosition(island.latitude, island.longitude);
        return (
          <text
            key={island.name}
            x={x}
            y={y}
            textAnchor="middle"
            className="impact-map__island-label"
            aria-hidden="true"
          >
            {island.name}
          </text>
        );
      })}
      {items.map((item) => {
        const { x, y } = plotPosition(item.location.latitude, item.location.longitude);
        const selected = item.id === selectedId;
        return (
          <g
            key={item.id}
            className={`impact-map__marker impact-map__marker--${item.type}${selected ? ' is-selected' : ''}`}
            role="button"
            tabIndex="0"
            aria-label={`${CATEGORY_LABELS[item.type]}: ${item.title}, ${item.location.label}`}
            aria-pressed={selected}
            onClick={() => onSelect(item.id)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(item.id);
              }
            }}
            transform={`translate(${x} ${y})`}
          >
            <circle r="16" className="impact-map__marker-hit-area" />
            {item.type === 'business'
              ? <rect x="-7" y="-7" width="14" height="14" rx="2" className="impact-map__marker-shape" />
              : <circle r="7" className="impact-map__marker-shape" />}
          </g>
        );
      })}
    </svg>
  );
}

// Load the approved public feed and coordinate map markers, type filters and the selected location details.
export default function ImpactMap() {
  const copy = useSiteCopy();
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [status, setStatus] = useState('loading');
  const configuredUrl = import.meta.env.VITE_PUBLIC_IMPACT_FEED_URL?.trim() ?? '';
  const feedPath = sameOriginFeedPath(configuredUrl, window.location.origin);

  useEffect(() => {
    if (!configuredUrl) {
      setStatus('unconfigured');
      return undefined;
    }
    if (!feedPath) {
      setStatus('invalid-config');
      return undefined;
    }

    const controller = new AbortController();
    // Fetch and normalize the configured approved-location feed; canceled requests must not update stale UI.
    async function loadApprovedLocations() {
      try {
        const response = await fetch(feedPath, {
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Impact feed request failed (${response.status}).`);
        const payload = await response.json();
        const approvedItems = normalizePublicImpactItems(payload);
        setItems(approvedItems);
        setSelectedId(approvedItems[0]?.id ?? '');
        setStatus('ready');
      } catch (error) {
        if (error.name !== 'AbortError') setStatus('unavailable');
      }
    }

    loadApprovedLocations();
    return () => controller.abort();
  }, [configuredUrl, feedPath]);

  const visibleItems = useMemo(
    () => filter === 'all' ? items : items.filter((item) => item.type === filter),
    [filter, items],
  );
  const selectedItem = visibleItems.find((item) => item.id === selectedId) ?? visibleItems[0];

  // Update the location type filter and select the first item still visible in that filter.
  function changeFilter(nextFilter) {
    setFilter(nextFilter);
    const nextSelection = nextFilter === 'all'
      ? items[0]
      : items.find((item) => item.type === nextFilter);
    setSelectedId(nextSelection?.id ?? '');
  }

  return (
    <section className="impact-map" aria-labelledby="impact-map-title">
      <header className="impact-map__intro">
        <p className="eyebrow">Our work across the islands</p>
        <h1 id="impact-map-title">{copy("impact", "intro").title}</h1>
        <p>{copy("impact", "intro").body}</p>
      </header>

      <div className="impact-map__toolbar" aria-label="Filter map locations">
        <span className="impact-map__filter-label">Show</span>
        {[
          ['all', 'All locations'],
          ['project', 'Projects'],
          ['business', 'Businesses'],
        ].map(([value, label]) => (
          <button
            key={value}
            className="impact-map__filter"
            type="button"
            aria-pressed={filter === value}
            onClick={() => changeFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {status === 'loading' && <p className="impact-map__notice" role="status">Loading approved locations…</p>}
      {status === 'unconfigured' && (
        <p className="impact-map__notice" role="status">
          Public locations will appear after the approved project feed is connected.
        </p>
      )}
      {status === 'invalid-config' && (
        <p className="impact-map__notice" role="alert">
          The public location feed must use a same-site path before it can be connected.
        </p>
      )}
      {status === 'unavailable' && (
        <p className="impact-map__notice" role="alert">
          The public location feed is temporarily unavailable. Please try again later.
        </p>
      )}
      {status === 'ready' && items.length === 0 && (
        <p className="impact-map__notice" role="status">
          No locations have been approved for public sharing yet.
        </p>
      )}
      {status === 'ready' && items.length > 0 && visibleItems.length === 0 && (
        <p className="impact-map__notice" role="status">
          No {filter === 'project' ? 'projects' : 'businesses'} have been approved for public sharing yet.
        </p>
      )}

      {status === 'ready' && visibleItems.length > 0 && (
        <>
          <p className="impact-map__caption">
            Geographic outline from Natural Earth 1:50m. Island labels are approximate. Markers use generalized, approved coordinates.
          </p>
          <div className="impact-map__layout">
            <div className="impact-map__canvas" aria-label="Approved public locations map">
              <LocationMap items={visibleItems} selectedId={selectedItem?.id} onSelect={setSelectedId} />
              <div className="impact-map__legend" aria-label="Map legend">
                <span><i className="impact-map__legend-dot" aria-hidden="true" /> Project</span>
                <span><i className="impact-map__legend-square" aria-hidden="true" /> Business</span>
              </div>
            </div>

            <div className="impact-map__results">
              <p className="impact-map__count" aria-live="polite">
                {visibleItems.length} {visibleItems.length === 1 ? 'location' : 'locations'}
              </p>
              <ul className="impact-map__list" aria-label="Approved locations">
                {visibleItems.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`impact-map__location${selectedItem?.id === item.id ? ' is-selected' : ''}`}
                      aria-pressed={selectedItem?.id === item.id}
                      onClick={() => setSelectedId(item.id)}
                    >
                      <span className={`impact-map__list-marker impact-map__list-marker--${item.type}`} aria-hidden="true" />
                      <span><strong>{item.title}</strong><small>{item.location.label}</small></span>
                      <span className="impact-map__type">{CATEGORY_LABELS[item.type]}</span>
                    </button>
                  </li>
                ))}
              </ul>

              {selectedItem && (
                <article className="impact-map__detail" aria-live="polite" aria-label="Selected location details">
                  <p className="eyebrow">{CATEGORY_LABELS[selectedItem.type]} · {selectedItem.location.label}</p>
                  <h2>{selectedItem.title}</h2>
                  {selectedItem.imageUrl && (
                    <img
                      src={selectedItem.imageUrl}
                      alt={selectedItem.imageAlt}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <p>{selectedItem.summary}</p>
                  {selectedItem.detailsUrl && <a href={selectedItem.detailsUrl}>Read more <span aria-hidden="true">↗</span></a>}
                </article>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
