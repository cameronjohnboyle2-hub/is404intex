/* React impact page and Leaflet map; same-origin feed validation and approved-record normalization keep public markers within the reviewed data contract. */
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { configuredImpactFeedUrl, normalizePublicImpactItems, sameOriginFeedPath } from './impact-map-data.js';
import './impact-map.css';
import {useSiteCopy, LineBreaks } from './SiteCopy.jsx';

const ISLANDS_CENTER = [-9.43, 159.95];
const ISLANDS_ZOOM = 7;

const CATEGORY_LABELS = Object.freeze({
  project: 'Project',
  business: 'Business',
});

// Creates and cleans up Leaflet layers while keeping selectable markers synchronized with the accessible result list.
function LocationMap({ items, selectedId, onSelect, markersRef }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);

  useEffect(() => {
    const map = L.map(containerRef.current, {
      minZoom: 6,
      maxZoom: 12,
      scrollWheelZoom: false,
    }).setView(ISLANDS_CENTER, ISLANDS_ZOOM);
    mapRef.current = map;

    // Leaflet uses OpenStreetMap's public tile URL because it requires no API key.
    // Beanstalk can serve the production bundle without provisioning a separate map credential.
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      subdomains: 'abc',
      maxZoom: 12,
    }).addTo(map);

    return () => map.remove();
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const markers = markersRef.current;
    const layer = L.featureGroup().addTo(map);

    for (const item of items) {
      // The public feed supplies generalized community or province coordinates to protect beneficiary addresses.
      const marker = L.marker([item.location.latitude, item.location.longitude], {
        title: `${CATEGORY_LABELS[item.type]}: ${item.title}, ${item.location.label}`,
        // A divIcon lets Vite bundle the marker styling without relying on Leaflet's default image paths.
        icon: L.divIcon({
          className: `impact-map__marker impact-map__marker--${item.type}`,
          iconSize: [24, 24],
          popupAnchor: [0, -12],
        }),
      }).addTo(layer);

      const popup = document.createElement('div');
      const title = document.createElement('strong');
      const location = document.createElement('div');
      const summary = document.createElement('p');
      title.textContent = item.title;
      location.textContent = item.location.label;
      summary.textContent = item.summary;
      popup.append(title, location, summary);
      marker.bindPopup(popup).on('click', () => onSelect(item.id));

      const markerElement = marker.getElement();
      markerElement.setAttribute('aria-label', marker.options.title);
      markerElement.addEventListener('keydown', (event) => {
        if (event.key === ' ') {
          event.preventDefault();
          markerElement.click();
        }
      });
      markers.set(item.id, marker);
    }

    if (markers.size) {
      map.fitBounds(layer.getBounds(), { padding: [28, 28], maxZoom: 9, animate: false });
    } else {
      map.setView(ISLANDS_CENTER, ISLANDS_ZOOM, { animate: false });
    }

    return () => {
      layer.clearLayers();
      layer.remove();
      markers.clear();
    };
  }, [items, markersRef, onSelect]);

  useEffect(() => {
    for (const [id, marker] of markersRef.current) {
      const selected = id === selectedId;
      marker.getElement().classList.toggle('is-selected', selected);
      marker.getElement().setAttribute('aria-pressed', String(selected));
      marker.setZIndexOffset(selected ? 1000 : 0);
    }
  }, [items, markersRef, selectedId]);

  return (
    <div
      ref={containerRef}
      className="impact-map__leaflet"
      role="group"
      aria-label="Map of the Solomon Islands with approved public locations"
    />
  );
}

// Loads the public feed, filters its normalized records, and reports loading, empty, invalid-config, or failure states.
export default function ImpactMap({ banner }) {
  const copy = useSiteCopy();
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [status, setStatus] = useState('loading');
  const markersRef = useRef(new Map());
  const configuredUrl = configuredImpactFeedUrl(import.meta.env.VITE_PUBLIC_IMPACT_FEED_URL);
  const feedPath = sameOriginFeedPath(configuredUrl, window.location.origin);

  useEffect(() => {
    if (!feedPath) {
      setStatus('invalid-config');
      return undefined;
    }

    const controller = new AbortController();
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
  }, [feedPath]);

  const visibleItems = useMemo(
    () => filter === 'all' ? items : items.filter((item) => item.type === filter),
    [filter, items],
  );
  const selectedItem = visibleItems.find((item) => item.id === selectedId) ?? visibleItems[0];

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
        <h1 id="impact-map-title"><LineBreaks text={copy("impact", "intro").title} highlight="work" /></h1>
        <p>{copy("impact", "intro").body}</p>
      </header>
      {banner}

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

      <p className="impact-map__caption">
        Markers use generalized, approved coordinates.
      </p>
      <div className="impact-map__layout">
        <div className="impact-map__canvas">
          <LocationMap items={visibleItems} selectedId={selectedItem?.id} onSelect={setSelectedId} markersRef={markersRef} />
          <div className="impact-map__legend" aria-label="Map legend">
            <span><i className="impact-map__legend-dot" aria-hidden="true" /> Project</span>
            <span><i className="impact-map__legend-square" aria-hidden="true" /> Business</span>
          </div>
        </div>

        {/* The list keeps every location and its details available through native keyboard controls. */}
        {status === 'ready' && visibleItems.length > 0 && (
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
                    onClick={() => {
                      setSelectedId(item.id);
                      markersRef.current.get(item.id)?.openPopup();
                    }}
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
                    width="800"
                    height="600"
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
        )}
      </div>
    </section>
  );
}
