import { useEffect, useMemo, useState } from 'react';
import type { ExplicitAction, Movie, ThemeFilter } from '../types';
import { useApp } from '../state/AppContext';
import { genreName } from '../data/genres';
import { countryName } from '../data/providers';
import { allowedVpnCountries, inspectMovieStreaming, type ProviderRow } from '../engine/availability';
import { getWatchmodeSources, type WatchmodeLink } from '../api/watchmode';
import { Sheet } from './Sheet';
import { Poster } from './Poster';
import { fmtRuntime } from './format';
import { IconBookmark, IconExternal, IconHeart, IconPlay, IconThumb } from './Icons';

/** Filter out generic technical TMDB keywords so only real explorable themes appear. */
const BORING_KEYWORDS = new Set([
  'aftercreditsstinger',
  'duringcreditsstinger',
  'based on novel or book',
  'based on book',
  'based on comic',
  'based on true story',
  'woman director',
  'sequel',
  'remake',
  'reboot',
  '3d',
  'imax',
  'independent film',
  'feature film',
  'film',
]);

const ACRONYMS = new Set(['fbi', 'cia', 'ai', 'nypd', 'lapd', 'wwii', 'ufo', 'nyc', 'la', 'uk', 'us', 'tv']);

function titleCase(s: string) {
  return s
    .split(/\s+/)
    .map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w.replace(/^\w/, (c) => c.toUpperCase())))
    .join(' ');
}

function ProviderPills({ items, accent }: { items: ProviderRow[]; accent?: 'addon' }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((p) => (
        <span
          key={`${p.id}-${p.name}`}
          className={`inline-flex items-center gap-1.5 rounded-full border py-1 ${p.logoUrl ? 'pl-1.5' : 'pl-3'} pr-3 text-[12px] font-medium ${
            p.owned
              ? 'border-paper bg-paper text-surface'
              : accent === 'addon'
                ? 'border-paper bg-surface text-paper'
                : 'hairline bg-surface text-paper'
          }`}
        >
          {p.logoUrl && (
            <img
              src={p.logoUrl}
              alt=""
              aria-hidden="true"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="h-5 w-5 rounded-[5px] object-cover"
            />
          )}
          <span>{p.name}</span>
        </span>
      ))}
    </div>
  );
}

export function DetailsSheet({
  movie,
  onClose,
  onExploreTheme,
  why,
}: {
  movie: Movie | null;
  onClose: () => void;
  onExploreTheme?: (theme: ThemeFilter) => void;
  why?: string;
}) {
  const { hydrate, settings, lists, act } = useApp();
  const [full, setFull] = useState<Movie | null>(movie);
  const [wmLinks, setWmLinks] = useState<WatchmodeLink[]>([]);
  const [wmLoading, setWmLoading] = useState(false);
  const [expandedReviews, setExpandedReviews] = useState<Set<string>>(new Set());

  useEffect(() => {
    setFull(movie);
    setWmLinks([]);
    setExpandedReviews(new Set());
    if (!movie) return;

    let alive = true;
    const needHydrate = !movie.detailed || (!!settings.tmdbKey && (!movie.watchProviders || !movie.reviews));
    if (needHydrate) {
      hydrate(movie).then((res) => {
        if (alive) setFull(res);
      });
    }

    if (settings.watchmodeKey) {
      const regions = [settings.streaming.country, ...allowedVpnCountries(settings.streaming).slice(0, 3)];
      setWmLoading(true);
      getWatchmodeSources(settings.watchmodeKey, movie.id, regions)
        .then((links) => {
          if (alive) setWmLinks(links);
        })
        .finally(() => {
          if (alive) setWmLoading(false);
        });
    }

    return () => {
      alive = false;
    };
  }, [movie, hydrate, settings.tmdbKey, settings.watchmodeKey, settings.streaming]);

  const m = full ?? movie;
  const currentList = m ? lists.get(m.id) : undefined;
  const breakdown = useMemo(
    () => (m?.watchProviders ? inspectMovieStreaming(m, settings.streaming) : null),
    [m, settings.streaming],
  );

  // Build specific explorable themes (meaningful TMDB keywords + movie genres)
  const explorableThemes = useMemo<ThemeFilter[]>(() => {
    if (!m) return [];
    const seen = new Set<string>();
    const out: ThemeFilter[] = [];
    for (const k of m.keywords) {
      const clean = k.name.trim().toLowerCase();
      if (!clean || !k.id || BORING_KEYWORDS.has(clean) || seen.has(clean)) continue;
      seen.add(clean);
      out.push({ kind: 'keyword', id: k.id, label: titleCase(clean) });
      if (out.length >= 8) break;
    }
    for (const g of m.genres) {
      const name = genreName(g);
      if (seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({ kind: 'genre', id: g, label: name });
    }
    return out;
  }, [m]);

  const quickAct = (a: ExplicitAction) => {
    if (!m) return;
    act(m, a, { source: 'details' });
  };

  return (
    <Sheet open={!!movie} onClose={onClose} title="Details" id="details-sheet">
      {m && (
        <div className="rise space-y-5">
          <div className="flex gap-4">
            <Poster movie={m} size="w342" className="w-24 shrink-0 rounded-[8px]" />
            <div className="min-w-0 pt-0.5">
              <h3 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-paper">{m.title}</h3>
              <p className="mt-1.5 text-[13px] tabular-nums text-mute">
                {[m.year, fmtRuntime(m.runtime), `★ ${m.voteAverage.toFixed(1)}`].filter(Boolean).join(' · ')}
              </p>
              <p className="mt-1 text-[12px] text-mute">{m.genres.map(genreName).join(' · ')}</p>
              {m.trailerKey && (
                <a
                  id="details-trailer-link"
                  href={`https://www.youtube.com/watch?v=${m.trailerKey}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-full border hairline bg-surface px-3 text-[12px] font-medium text-paper transition-colors hover:border-paper"
                >
                  <IconPlay width={11} height={11} /> Trailer ↗
                </a>
              )}
            </div>
          </div>

          {/* Quick rate/save strip */}
          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                { a: 'save', label: 'Save', active: currentList === 'watch', Icon: IconBookmark },
                { a: 'hate', label: 'Hate', active: currentList === 'hated', Icon: IconThumb },
                { a: 'like', label: 'Like', active: currentList === 'liked', Icon: IconThumb },
                { a: 'love', label: 'Love', active: currentList === 'loved', Icon: IconHeart },
              ] as const
            ).map(({ a, label, active, Icon }) => (
              <button
                key={a}
                type="button"
                id={`details-act-${a}`}
                onClick={() => quickAct(a)}
                className={`btn h-9 px-2 text-[12px] ${active ? 'btn-solid' : ''}`}
              >
                <Icon
                  width={13}
                  height={13}
                  {...(a === 'hate' ? { down: true } : {})}
                  {...(a === 'love' ? { filled: active } : {})}
                  {...(a === 'save' ? { filled: active } : {})}
                />
                {label}
              </button>
            ))}
          </div>

          {why && <p className="border-l-2 border-paper pl-3 text-[13px] font-medium text-paper">{why}</p>}
          <p className="text-[14px] leading-relaxed text-paper/90">{m.overview || 'No synopsis available.'}</p>

          {/* Explorable Specific Themes & Micro-Genres */}
          {explorableThemes.length > 0 && (
            <section className="space-y-2 border-t hairline pt-4" id="details-themes">
              <div className="flex items-baseline justify-between">
                <h4 className="text-[13px] font-semibold text-paper">Explore Themes</h4>
                {onExploreTheme && <span className="text-[12px] text-mute">Tap any to watch feed</span>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {explorableThemes.map((t) =>
                  onExploreTheme ? (
                    <button
                      key={`${t.kind}-${t.id}`}
                      type="button"
                      onClick={() => {
                        onClose();
                        onExploreTheme(t);
                      }}
                      className="inline-flex h-8 items-center rounded-full border hairline bg-surface px-3 text-[12px] font-medium text-paper transition-colors hover:border-paper active:scale-95"
                    >
                      {t.label} →
                    </button>
                  ) : (
                    <span
                      key={`${t.kind}-${t.id}`}
                      className="inline-flex h-8 items-center rounded-full border hairline bg-surface px-3 text-[12px] text-paper"
                    >
                      {t.label}
                    </span>
                  ),
                )}
              </div>
            </section>
          )}

          {/* Where to Watch with Official Provider Logos */}
          {breakdown && (
            <section id="details-where-to-watch" className="space-y-3 border-t hairline pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-[13px] font-semibold text-paper">
                  Where to Watch · {countryName(breakdown.region)}
                </h4>
                {settings.streaming.vpnEnabled && <span className="text-[12px] text-mute">VPN scan on</span>}
              </div>

              {breakdown.homeIncluded.length > 0 && (
                <div className="space-y-1.5">
                  <div className="label">Included</div>
                  <ProviderPills items={breakdown.homeIncluded} />
                </div>
              )}

              {breakdown.homeAddons.length > 0 && (
                <div className="space-y-1.5 rounded-[14px] border hairline bg-surface p-3">
                  <div className="text-[12px] font-semibold text-paper">Paid Channel Add-ons</div>
                  <ProviderPills items={breakdown.homeAddons} accent="addon" />
                  <p className="text-[12px] text-mute">
                    Requires a separate channel subscription (not base Prime or Apple TV+).
                  </p>
                </div>
              )}

              {breakdown.homeFree.length > 0 && (
                <div className="space-y-1.5">
                  <div className="label">Free w/ Ads</div>
                  <ProviderPills items={breakdown.homeFree} />
                </div>
              )}

              {breakdown.homeRentBuy.length > 0 && (
                <div className="space-y-1.5">
                  <div className="label">Rent / Buy</div>
                  <ProviderPills items={breakdown.homeRentBuy} />
                </div>
              )}

              {!breakdown.homeIncluded.length &&
                !breakdown.homeAddons.length &&
                !breakdown.homeFree.length &&
                !breakdown.homeRentBuy.length && (
                  <p className="text-[13px] text-mute">No offers listed in {countryName(breakdown.region)} right now.</p>
                )}

              {breakdown.vpnHops.length > 0 && (
                <div className="space-y-2 border-t hairline pt-3">
                  <div className="text-[12px] font-semibold text-paper">Available via VPN</div>
                  <ul className="space-y-1.5">
                    {breakdown.vpnHops.map((hop) => (
                      <li
                        key={hop.serviceName}
                        className={`flex items-center justify-between gap-2 rounded-[12px] border px-3 py-2 text-[12px] ${
                          hop.owned ? 'border-paper bg-paper text-surface' : 'hairline bg-surface text-paper'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2 font-medium">
                          {hop.logoUrl && (
                            <img
                              src={hop.logoUrl}
                              alt=""
                              aria-hidden="true"
                              className="h-5 w-5 shrink-0 rounded-[5px] object-cover"
                            />
                          )}
                          <span className="truncate">{hop.serviceName}</span>
                        </span>
                        <span className={hop.owned ? 'shrink-0 text-surface/80' : 'shrink-0 text-mute'}>
                          {hop.countries.slice(0, 4).join(' · ')}
                          {hop.countries.length > 4 ? ` +${hop.countries.length - 4}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Watchmode Direct Play Links */}
          {(wmLoading || wmLinks.length > 0) && (
            <section id="details-direct-links" className="space-y-2 border-t hairline pt-4">
              <div className="flex items-baseline justify-between">
                <h4 className="text-[13px] font-semibold text-paper">Direct Play Links</h4>
                {wmLoading && <span className="blink text-[12px] text-mute">Loading…</span>}
              </div>
              {wmLinks.length > 0 && (
                <ul className="divide-y divide-line overflow-hidden rounded-[14px] border hairline bg-surface">
                  {wmLinks.slice(0, 6).map((l) => (
                    <li key={`${l.sourceId}-${l.region}-${l.type}`}>
                      <a
                        href={l.webUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px] text-paper transition-colors hover:bg-ink"
                      >
                        <span className="truncate font-medium">
                          {l.name}
                          <span className="ml-1.5 text-[12px] font-normal text-mute">{l.region}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2 text-[12px] text-mute">
                          {l.format && <span>{l.format}</span>}
                          <span>
                            {l.type === 'sub' ? 'Included' : l.type === 'free' ? 'Free' : l.price ? `$${l.price.toFixed(2)}` : l.type}
                          </span>
                          <IconExternal width={13} height={13} />
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Cast & Crew */}
          <dl className="grid grid-cols-[84px_1fr] gap-y-2 border-t hairline pt-4 text-[13px]">
            {m.director && (
              <>
                <dt className="text-mute">Director</dt>
                <dd className="font-medium text-paper">{m.director}</dd>
              </>
            )}
            {m.cast.length > 0 && (
              <>
                <dt className="text-mute">Cast</dt>
                <dd className="text-paper">{m.cast.join(', ')}</dd>
              </>
            )}
          </dl>

          {/* Human Reviews */}
          {m.reviews && m.reviews.length > 0 && (
            <section id="details-reviews" className="space-y-2.5 border-t hairline pt-4">
              <h4 className="text-[13px] font-semibold text-paper">Reviews</h4>
              <div className="space-y-2.5">
                {m.reviews.slice(0, 3).map((r) => {
                  const expanded = expandedReviews.has(r.id);
                  const long = r.content.length > 210;
                  return (
                    <article key={r.id} className="rounded-[14px] border hairline bg-surface p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-paper">{r.author}</span>
                        {r.rating !== null && (
                          <span className="shrink-0 rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-paper">
                            ★ {r.rating}/10
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-paper/85">
                        {expanded || !long ? r.content : `${r.content.slice(0, 210).trim()}…`}
                      </p>
                      {long && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedReviews((prev) => {
                              const next = new Set(prev);
                              if (next.has(r.id)) next.delete(r.id);
                              else next.add(r.id);
                              return next;
                            })
                          }
                          className="mt-1.5 text-[12px] font-medium text-mute hover:text-paper"
                        >
                          {expanded ? 'Show less' : 'Read more'}
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </Sheet>
  );
}
