import { useEffect, useMemo, useState } from 'react';
import { get } from '../lib/api.js';
import { MapIcon, PinIcon, ArrowRightIcon } from '../components/icons.jsx';

export default function MapPage({ meta }) {
  const [landmarks, setLandmarks] = useState([]);
  const [category, setCategory] = useState('All');
  const [active, setActive] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    get('/landmarks')
      .then((data) => {
        if (alive) setLandmarks(data.landmarks || []);
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const categories = useMemo(() => ['All', ...(meta?.landmarkCategories || [])], [meta]);

  const visible = useMemo(
    () => (category === 'All' ? landmarks : landmarks.filter((item) => item.category === category)),
    [landmarks, category],
  );

  const bounds = useMemo(() => {
    if (!landmarks.length) return null;
    const lats = landmarks.map((item) => item.lat);
    const lngs = landmarks.map((item) => item.lng);
    return {
      minLat: Math.min(...lats),
      maxLat: Math.max(...lats),
      minLng: Math.min(...lngs),
      maxLng: Math.max(...lngs),
    };
  }, [landmarks]);

  function position(landmark) {
    if (!bounds) return { left: '50%', top: '50%' };
    const latSpan = bounds.maxLat - bounds.minLat || 1;
    const lngSpan = bounds.maxLng - bounds.minLng || 1;
    const left = 8 + ((landmark.lng - bounds.minLng) / lngSpan) * 84;
    const top = 92 - ((landmark.lat - bounds.minLat) / latSpan) * 84;
    return { left: `${left}%`, top: `${top}%` };
  }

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
          Orientation points around Kenule Beeson Saro-Wiwa Polytechnic and Bori town — campus buildings, the market,
          transport, health and worship. Positions are approximate guides, not survey coordinates.
        </p>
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
        <div className="map-canvas" role="img" aria-label="Sketch map of Bori campus and town landmarks">
          <span className="map-road map-road-h" />
          <span className="map-road map-road-v" />
          <span className="map-label map-label-campus">KENPOLY CAMPUS</span>
          <span className="map-label map-label-town">BORI TOWN</span>
          {visible.map((landmark) => (
            <button
              key={landmark.id}
              type="button"
              className={`map-pin ${active?.id === landmark.id ? 'is-active' : ''}`.trim()}
              style={position(landmark)}
              onClick={() => setActive(landmark)}
              title={landmark.name}
            >
              <PinIcon size={16} />
              <span className="map-pin-label">{landmark.name}</span>
            </button>
          ))}
          {loading ? <p className="map-loading">Loading landmarks…</p> : null}
        </div>
        <p className="map-note">
          Tap a pin to see details. Use the directions link to open the exact spot in Google Maps.
        </p>
      </section>

      {active ? (
        <section className="card map-detail">
          <div className="map-detail-head">
            <span className="chip chip-sm">{active.category}</span>
            <h2>{active.name}</h2>
          </div>
          <p>{active.description}</p>
          <a
            className="btn btn-soft"
            href={`https://www.google.com/maps/search/?api=1&query=${active.lat},${active.lng}`}
            target="_blank"
            rel="noreferrer"
          >
            Get directions
            <ArrowRightIcon size={16} />
          </a>
        </section>
      ) : null}

      <div className="section-head">
        <h2>{category === 'All' ? 'All landmarks' : category}</h2>
        <span className="section-sub">{visible.length} place{visible.length === 1 ? '' : 's'}</span>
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
            <button type="button" className="link-btn" onClick={() => setActive(landmark)}>
              Show on map
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
