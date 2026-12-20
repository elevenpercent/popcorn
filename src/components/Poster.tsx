import { useState } from 'react';
import type { Movie } from '../types';
import { posterUrl } from '../api/tmdb';

/**
 * Poster with a monochrome typographic fallback (used when a poster is
 * missing or fails to load). Posters are the only colour in the app.
 */
export function Poster({
  movie,
  size = 'w780',
  className = '',
  eager = false,
}: {
  movie: Movie;
  size?: 'w92' | 'w185' | 'w342' | 'w780';
  className?: string;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const src = posterUrl(movie.posterPath, size);
  const small = size === 'w92' || size === 'w185';

  return (
    <div className={`relative overflow-hidden bg-ink ${className}`} style={{ aspectRatio: '2 / 3', containerType: 'inline-size' }}>
      {(!src || failed || !loaded) && (
        <div className="grain absolute inset-0 flex flex-col justify-between border border-line p-[8%]">
          <span className="font-mono text-[11px] tracking-[0.12em] text-mute">{movie.year || '—'}</span>
          {!small && (
            <span className="text-balance text-[clamp(18px,6cqw,34px)] font-semibold leading-[1.02] tracking-[-0.02em]">
              {movie.title}
            </span>
          )}
          {small && <span className="text-[11px] font-semibold leading-tight">{movie.title}</span>}
        </div>
      )}
      {src && !failed && (
        <img
          src={src}
          alt={`${movie.title} poster`}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  );
}
