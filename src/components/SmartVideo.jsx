import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A feed video that behaves like TikTok/modern social feeds:
 *  - only the video in focus plays; everything else stays paused
 *  - muted by default, with an explicit sound toggle
 *  - progress bar, tap-to-pause, expand to a larger viewing mode
 *  - poster image until playback starts, retry button if loading fails
 *  - respects the browser's autoplay policy and data-saver preferences
 */
export default function SmartVideo({
  src,
  poster,
  className = '',
  caption = '',
  expandable = true,
  onEnded,
}) {
  const videoRef = useRef(null);
  const shellRef = useRef(null);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const dataSaver =
    typeof navigator !== 'undefined' &&
    (navigator.connection?.saveData === true ||
      ['slow-2g', '2g'].includes(navigator.connection?.effectiveType || ''));

  const tryPlay = useCallback(async () => {
    const node = videoRef.current;
    if (!node) return;
    try {
      node.muted = muted;
      await node.play();
      setBlocked(false);
    } catch {
      // Autoplay policy refused (or the tab is in the background): show the
      // poster with a play control instead of forcing playback.
      setBlocked(true);
      setPlaying(false);
    }
  }, [muted]);

  // Only the element that is genuinely in the viewport is allowed to play.
  useEffect(() => {
    const node = shellRef.current;
    const video = videoRef.current;
    if (!node || !video) return undefined;
    if (dataSaver) {
      setBlocked(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const focused = entry.isIntersecting && entry.intersectionRatio >= 0.6;
        if (focused) {
          if (expanded) return;
          tryPlay();
        } else if (!video.paused) {
          video.pause();
        }
      },
      { threshold: [0, 0.6, 1] }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [dataSaver, expanded, tryPlay]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.muted = muted;
  }, [muted]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video || failed) return;
    if (video.paused) {
      tryPlay();
    } else {
      video.pause();
    }
  };

  const retry = () => {
    setFailed(false);
    setReady(false);
    setProgress(0);
    setAttempt((value) => value + 1);
    const video = videoRef.current;
    if (video) video.load();
  };

  const seek = (event) => {
    const video = videoRef.current;
    if (!video || !video.duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    video.currentTime = ratio * video.duration;
  };

  return (
    <div className={`smart-video ${expanded ? 'is-expanded' : ''} ${className}`.trim()} ref={shellRef}>
      {expanded ? (
        <button
          type="button"
          className="smart-video-backdrop"
          aria-label="Exit large view"
          onClick={() => setExpanded(false)}
        />
      ) : null}

      <div className="smart-video-stage" onClick={togglePlay} role="presentation">
        {poster && !ready ? (
          <img className="smart-video-poster" src={poster} alt="" aria-hidden="true" />
        ) : null}

        {failed ? (
          <div className="smart-video-failed">
            <p>This video could not load.</p>
            <button type="button" className="btn btn-soft btn-sm" onClick={retry}>
              Try again
            </button>
          </div>
        ) : (
          <video
            key={attempt}
            ref={videoRef}
            src={src}
            poster={poster || undefined}
            playsInline
            muted={muted}
            preload={dataSaver ? 'none' : 'metadata'}
            onLoadedData={() => setReady(true)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(event) => {
              const video = event.currentTarget;
              if (!video.duration) return;
              setProgress((video.currentTime / video.duration) * 100);
            }}
            onEnded={() => {
              setPlaying(false);
              onEnded?.();
            }}
            onError={() => setFailed(true)}
          />
        )}

        {!playing && !failed ? (
          <span className="smart-video-play" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
        ) : null}

        {blocked && !failed ? (
          <p className="smart-video-hint">
            {dataSaver ? 'Data saver is on — tap to play' : 'Tap to play'}
          </p>
        ) : null}
      </div>

      <div className="smart-video-controls">
        <button
          type="button"
          className="smart-video-btn"
          onClick={togglePlay}
          aria-label={playing ? 'Pause video' : 'Play video'}
          disabled={failed}
        >
          {playing ? (
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="smart-video-btn"
          onClick={() => setMuted((value) => !value)}
          aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
          aria-pressed={!muted}
          disabled={failed}
        >
          {muted ? (
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3 2.5 2.5-1.5 1.5L15 13.5 12.5 16 11 14.5 13.5 12 11 9.5 12.5 8 15 10.5 17.5 8 19 9.5 16.5 12z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M4 9v6h4l5 4V5L8 9H4zm12 3a4 4 0 0 0-2-3.46v6.92A4 4 0 0 0 16 12zm-2-7.5v2.06a6 6 0 0 1 0 10.88v2.06a8 8 0 0 0 0-15z" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="smart-video-progress"
          onClick={seek}
          aria-label={`Video progress ${Math.round(progress)} percent`}
        >
          <span style={{ width: `${progress}%` }} />
        </button>

        {expandable ? (
          <button
            type="button"
            className="smart-video-btn"
            onClick={() => setExpanded((value) => !value)}
            aria-label={expanded ? 'Exit large view' : 'Open video in large view'}
          >
            {expanded ? (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                <path d="M14 4h6v6h-2V6.4l-4.3 4.3-1.4-1.4L16.6 6H14V4zM4 14h2v3.6l4.3-4.3 1.4 1.4L7.4 18H10v2H4v-6z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                <path d="M4 4h6v2H6.4l4.3 4.3-1.4 1.4L5 7.4V10H4V4zm16 16h-6v-2h3.6l-4.3-4.3 1.4-1.4L19 16.6V14h1v6z" />
              </svg>
            )}
          </button>
        ) : null}
      </div>

      {expanded && caption ? <p className="smart-video-caption">{caption}</p> : null}
    </div>
  );
}
