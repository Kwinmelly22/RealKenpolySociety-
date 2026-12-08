import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { get, postJson, remove } from '../lib/api.js';
import { MapIcon, PinIcon, ArrowRightIcon } from '../components/icons.jsx';

const CATEGORY_ICON = {
  Campus: '🎓',
  Market: '🛒',
  Health: '🏥',
  Transport: '🚌',
  Worship: '⛪',
  School: '🏫',
  Landmark: '📍',
};

const FALLBACK_CENTER = { lat: 4.6748, lng: 7.3656 };
const FALLBACK_BOUNDS = { minLat: 4.605, maxLat: 4.745, minLng: 7.295, maxLng: 7.435 };

function pinIcon(category, active) {
  return L.divIcon({
    className: `bori-pin ${active ? 'is-active' : ''}`.trim(),
    html: `<span>${CATEGORY_ICON[category] || '📍'}</span>`,
    iconSize: [34, 34],
    iconAnchor: [17, 30],
    popupAnchor: [0, -26],
  });
}

export default function MapPage({ user, meta }) {
  const [landmarks, setLandmarks] = useState([]);
  const [config, setConfig] = useState(null);
  const [category, setCategory] = useState('All');
  const [active, setActive] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [searchNote, setSearchNote] = useState('');
  const [searching, setSearching] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState({ name: '', category: 'Landmark', description: '', lat: '', lng: '' });
  const [saving, setSaving] = useState(false);

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const markersRef = useRef(new Map());

  const center = config?.center || FALLBACK_CENTER;
  const bbox = config?.bbox || FALLBACK_BOUNDS;

  const loadLandmarks = useCallback(async () => {
    const data = await get('/landmarks');
    setLandmarks(data.landmarks || []);
    return data.landmarks || [];
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [mapConfig] = await Promise.all([get('/map/config'), loadLandmarks()]);
        if (alive) setConfig(mapConfig);
      } catch (err) {
        if (alive) setError(err.message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadLandmarks]);

  // Build the real OpenStreetMap-backed map once, restricted to Bori town.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;
    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: config?.zoom || 14,
      minZoom: config?.minZoom || 12,
      maxZoom: config?.maxZoom || 18,
      maxBounds: [
        [bbox.minLat, bbox.minLng],
        [bbox.maxLat, bbox.maxLng],
      ],
      maxBoundsViscosity: 0.8,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      markersRef.current.clear();
    };
  }, [bbox.maxLat, bbox.maxLng, bbox.minLat, bbox.minLng, center.lat, center.lng, config?.maxZoom, config?.minZoom, config?.zoom]);

  const visible = useMemo(
    () => (category === 'All' ? landmarks : landmarks.filter((item) => item.category === category)),
    [landmarks, category],
  );

  // Draw only the pins currently in view; each pin carries real data.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    markersRef.current.clear();

    visible.forEach((landmark) => {
      const marker = L.marker([landmark.lat, landmark.lng], {
        icon: pinIcon(landmark.category, active?.id === landmark.id),
        title: landmark.name,
      }).addTo(layer);

      marker.bindPopup(
        `<div class="bori-popup">
           <strong>${landmark.name}</strong>
           <em>${landmark.category}</em>
           <p>${landmark.description || ''}</p>
           <a href="https://www.openstreetmap.org/?mlat=${landmark.lat}&mlon=${landmark.lng}#map=18/${landmark.lat}/${landmark.lng}" target="_blank" rel="noreferrer">Open in OpenStreetMap</a>
         </div>`,
      );
      marker.on('click', () => setActive(landmark));
      markersRef.current.set(landmark.id, marker);
    });
  }, [active?.id, visible]);

  function focusLandmark(landmark) {
    setActive(landmark);
    const map = mapRef.current;
    if (!map) return;
    map.flyTo([landmark.lat, landmark.lng], Math.max(16, map.getZoom()));
    const marker = markersRef.current.get(landmark.id);
    if (marker) marker.openPopup();
  }

  async function search(event) {
    event.preventDefault();
    const term = query.trim();
    setSearchNote('');
    if (!term) return;

    const local = landmarks.filter((item) =>
      `${item.name} ${item.category} ${item.description || ''}`.toLowerCase().includes(term.toLowerCase()),
    );
    if (local.length) {
      focusLandmark(local[0]);
      setSearchNote(`${local.length} verified place${local.length === 1 ? '' : 's'} in Bori match “${term}”.`);
      return;
    }

    // Fall back to OpenStreetMap search, but keep it inside Bori's bounds so
    // the map never drifts to Port Harcourt or other towns.
    setSearching(true);
    try {
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('q', `${term}, Bori, Khana, Rivers State, Nigeria`);
      url.searchParams.set('limit', '5');
      url.searchParams.set('viewbox', `${bbox.minLng},${bbox.maxLat},${bbox.maxLng},${bbox.minLat}`);
      url.searchParams.set('bounded', '1');
      const response = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('search failed');
      const results = await response.json();
      if (!results.length) {
        setSearchNote(`No verified location found for “${term}” inside Bori.`);
        return;
      }
      const hit = results[0];
      const lat = Number(hit.lat);
      const lng = Number(hit.lon);
      mapRef.current?.flyTo([lat, lng], 17);
      setSearchNote(`${hit.display_name} (OpenStreetMap)`);
    } catch {
      setSearchNote('Location search is unavailable right now. Try the landmark list below.');
    } finally {
      setSearching(false);
    }
  }

  function resetView() {
    mapRef.current?.flyTo([center.lat, center.lng], config?.zoom || 14);
    setActive(null);
    setSearchNote('');
  }

  async function saveLandmark(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const lat = Number(draft.lat);
      const lng = Number(draft.lng);
      if (!draft.name.trim() || Number.isNaN(lat) || Number.isNaN(lng)) {
        throw new Error('A name and numeric coordinates are required.');
      }
      await postJson('/landmarks', {
        name: draft.name.trim(),
        category: draft.category,
        description: draft.description.trim(),
        lat,
        lng,
      });
      await loadLandmarks();
      setDraft({ name: '', category: 'Landmark', description: '', lat: '', lng: '' });
      setEditorOpen(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteLandmark(landmark) {
    if (!window.confirm(`Remove “${landmark.name}” from the map?`)) return;
    try {
      await remove(`/landmarks/${landmark.id}`);
      await loadLandmarks();
      if (active?.id === landmark.id) setActive(null);
    } catch (err) {
      setError(err.message);
    }
  }

  const categories = useMemo(
    () => ['All', ...new Set(landmarks.map((item) => item.category))],
    [landmarks],
  );

  return (
    <div className="page map-page">
      <section className="card map-head">
        <div className="rail-head">
          <span className="rail-icon">
            <MapIcon size={18} />
          </span>
          <h1>Bori Map</h1>
        </div>
        <p>
          A real OpenStreetMap view of Bori town, Khana Local Government Area, Rivers State. Pins come from verified
          map records — campus, market, health, transport, worship and community landmarks.
        </p>

        <form className="map-search" onSubmit={search}>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search a place in Bori…"
            aria-label="Search places in Bori"
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={searching}>
            {searching ? 'Searching…' : 'Search'}
          </button>
        </form>
        {searchNote ? <p className="map-search-note">{searchNote}</p> : null}

        <div className="chip-row">
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              className={`chip chip-action ${category === item ? 'is-active' : ''}`.trim()}
              onClick={() => setCategory(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </section>

      {error ? <p className="form-error">{error}</p> : null}

      <section className="card map-canvas-card">
        <div className="map-canvas" ref={containerRef} role="application" aria-label="Interactive map of Bori town" />
        <div className="map-toolbar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={resetView}>
            Back to Bori
          </button>
          {user?.isOwner ? (
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setEditorOpen((value) => !value)}>
              {editorOpen ? 'Close editor' : 'Add / edit places'}
            </button>
          ) : null}
        </div>
        {loading ? <p className="map-loading">Loading the Bori map…</p> : null}
        <p className="map-note">
          Map data © OpenStreetMap contributors, available under the Open Database Licence. Zoom, drag and tap a pin for
          details.
        </p>
      </section>

      {editorOpen && user?.isOwner ? (
        <section className="card">
          <h2>Verified places</h2>
          <p className="muted-note">
            Only add places you can confirm in Bori. Coordinates are stored exactly as entered and shown to every
            student.
          </p>
          <form className="map-editor" onSubmit={saveLandmark}>
            <input
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder="Place name"
              maxLength={120}
              aria-label="Place name"
            />
            <select
              value={draft.category}
              onChange={(event) => setDraft({ ...draft, category: event.target.value })}
              aria-label="Category"
            >
              {Object.keys(CATEGORY_ICON).map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <input
              value={draft.lat}
              onChange={(event) => setDraft({ ...draft, lat: event.target.value })}
              placeholder="Latitude (e.g. 4.6745)"
              aria-label="Latitude"
            />
            <input
              value={draft.lng}
              onChange={(event) => setDraft({ ...draft, lng: event.target.value })}
              placeholder="Longitude (e.g. 7.3668)"
              aria-label="Longitude"
            />
            <input
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              placeholder="Description"
              maxLength={240}
              aria-label="Description"
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Saving…' : 'Add place'}
            </button>
          </form>

          <div className="landmark-list">
            {landmarks.map((landmark) => (
              <article className="landmark-card" key={landmark.id}>
                <div className="landmark-top">
                  <span className="landmark-icon">{CATEGORY_ICON[landmark.category] || '📍'}</span>
                  <div>
                    <strong>{landmark.name}</strong>
                    <small>
                      {landmark.category} · {Number(landmark.lat).toFixed(5)}, {Number(landmark.lng).toFixed(5)}
                    </small>
                  </div>
                </div>
                <div className="landmark-actions">
                  <button type="button" className="link-btn" onClick={() => focusLandmark(landmark)}>
                    Show on map
                  </button>
                  <button type="button" className="link-btn is-danger" onClick={() => deleteLandmark(landmark)}>
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {active ? (
        <section className="card map-detail">
          <div className="map-detail-head">
            <span className="chip chip-sm">{active.category}</span>
            <h2>{active.name}</h2>
          </div>
          <p>{active.description}</p>
          <a
            className="btn btn-soft"
            href={`https://www.openstreetmap.org/directions?from=&to=${active.lat}%2C${active.lng}#map=17/${active.lat}/${active.lng}`}
            target="_blank"
            rel="noreferrer"
          >
            Get directions
            <ArrowRightIcon size={16} />
          </a>
        </section>
      ) : null}

      <div className="section-head">
        <h2>{category === 'All' ? 'Verified places in Bori' : category}</h2>
        <span className="section-sub">
          {visible.length} place{visible.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="landmark-list">
        {visible.map((landmark) => (
          <article className="card landmark-card" key={landmark.id}>
            <div className="landmark-top">
              <span className="landmark-icon">
                <PinIcon size={16} />
              </span>
              <div>
                <strong>{landmark.name}</strong>
                <small>{landmark.category}</small>
              </div>
            </div>
            <p>{landmark.description}</p>
            <button type="button" className="link-btn" onClick={() => focusLandmark(landmark)}>
              Show on map
            </button>
          </article>
        ))}
        {!loading && !visible.length ? (
          <p className="empty-note">No verified places in this category yet.</p>
        ) : null}
      </div>
    </div>
  );
}
