import { useEffect, useMemo, useState } from 'react';
import type { ExplicitAction, Movie } from '../types';
import { useApp } from '../state/AppContext';
import { genreName } from '../data/genres';
import { countryName } from '../data/providers';
import { allowedVpnCountries, inspectMovieStreaming, type ProviderRow } from '../engine/availability';
import { getWatchmodeSources, type WatchmodeLink } from '../api/watchmode';
import { Sheet } from './Sheet';
import { Poster } from './Poster';
import { fmtRuntime } from './format';
import { IconBookmark, IconExternal, IconHeart, IconPlay, IconThumb } from './Icons';

function ProviderPills({ items, accent }: { items: ProviderRow[]; accent?: 'addon' }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((p) => (
        <span
          key={`${p.id}-${p.name}`}
          className={`inline-block border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.06em] ${
            p.owned
              ? 'border-paper bg-paper text-ink'
              : accent === 'addon'
                ? 'border-paper text-paper'
                : 'hairline text-paper'
          }`}
        >
          {p.owned ? '● ' : ''}
          {p.name}
        </span>
      ))}
    </div>
  );
}

export function DetailsSheet({
  movie,
  onClose,
  why,
}: {
  movie: Movie | null;
  onClose: () => void;
  why?: string;
}) {
  const { hydrate, settings, lists, act } = useApp();
  const [full, setFull] = useState<Movie | null>(movie);
  const [wmLinks, setWmLinks] = useState<WatchmodeLink[]>([]);
  const [wmLoading, setWmLoading] = useState(false);

  useEffect(() => {
    setFull(movie);
    setWmLinks([]);
    if (!movie) return;

    let alive = true;
    const needHydrate = !movie.detailed || (!!settings.tmdbKey && !movie.watchProviders);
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
  const breakdown = useMemo(() => (m?.watchProviders ? inspectMovieStreaming(m, settings.streaming) : null), [m, settings.streaming]);

  const quickAct = (a: ExplicitAction) => {
    if (!m) return;
    act(m, a, { source: 'details' });
  };

  return (
    <Sheet open={!!movie} onClose={onClose} title="Details" id="details-sheet">
      {m && (
        <div className="rise space-y-5">
          <div className="flex gap-4">
            <Poster movie={m} size="w342" className="w-28 shrink-0 rounded-[4px]" />
            <div className="min-w-0 pt-1">
              <h3 className="text-[22px] font-semibold leading-[1.05] tracking-[-0.02em]">{m.title}</h3>
              <p className="mt-2 font-mono text-[12px] uppercase tracking-[0.08em] text-mute">
                {[m.year, fmtRuntime(m.runtime), `★ ${m.voteAverage.toFixed(1)}`].filter(Boolean).join(' · ')}
              </p>
              <p className="mt-1.5 font-mono text-[12px] uppercase tracking-[0.06em] text-mute">{m.genres.map(genreName).join(' / ')}</p>
              {m.trailerKey && (
                <a
                  id="details-trailer-link"
                  href={`https://www.youtube.com/watch?v=${m.trailerKey}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full border border-paper px-3.5 font-mono text-[11px] uppercase tracking-[0.1em] text-paper transition-colors hover:bg-paper hover:text-ink"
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
                id={`details-act-${a}`}
                onClick={() => quickAct(a)}
                className={`btn h-10 px-2 text-[11px] tracking-[0.06em] ${active ? 'btn-solid' : ''}`}
              >
                <Icon
                  width={13}
                  height={13}
                  {...(a === 'hate' ? { down: true } : {})}
                  {...(a === 'love' ? { filled: active } : {})}
                />
                {label}
              </button>
            ))}
          </div>

          {why && <p className="border-l border-paper pl-3 font-mono text-[12px] text-paper">{why}</p>}
          <p className="text-[15px] leading-relaxed text-paper/90">{m.overview || 'No synopsis available.'}</p>

          {/* Exact Where to Watch + Anti-Trap Add-on Quarantine + VPN Hops */}
          {breakdown && (
            <section id="details-where-to-watch" className="space-y-3 border-t hairline pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="label !text-paper">Where to Watch · {countryName(breakdown.region)} ({breakdown.region})</h4>
                {settings.streaming.vpnEnabled && <span className="label">VPN scan on</span>}
              </div>

              {breakdown.homeIncluded.length > 0 && (
                <div className="space-y-1.5">
                  <div className="label">Included (Subscription)</div>
                  <ProviderPills items={breakdown.homeIncluded} />
                </div>
              )}

              {breakdown.homeAddons.length > 0 && (
                <div className="space-y-1.5 border hairline p-3">
                  <div className="label !text-paper">Paid Channel Add-ons (Not Base Prime / Apple TV+)</div>
                  <ProviderPills items={breakdown.homeAddons} accent="addon" />
                  <p className="text-[12px] leading-relaxed text-mute">
                    Requires a separate channel subscription billed through Prime Video, Apple TV, or Roku.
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
                  <div className="label">Rent / Buy ($)</div>
                  <ProviderPills items={breakdown.homeRentBuy} />
                </div>
              )}

              {!breakdown.homeIncluded.length &&
                !breakdown.homeAddons.length &&
                !breakdown.homeFree.length &&
                !breakdown.homeRentBuy.length && (
                  <p className="font-mono text-[12px] text-mute">Not listed on any provider in {breakdown.region}.</p>
                )}

              {breakdown.vpnHops.length > 0 && (
                <div id="details-vpn-hops" className="space-y-2 border-t hairline pt-3">
                  <div className="label">VPN Interchangeability</div>
                  <ul className="space-y-1.5">
                    {breakdown.vpnHops.map((hop) => (
                      <li key={hop.serviceName} className="flex items-center justify-between gap-3 font-mono text-[12px]">
                        <span className={hop.owned ? 'text-paper' : 'text-mute'}>
                          {hop.owned ? '● ' : '⇄ '}
                          {hop.serviceName}
                        </span>
                        <span className="text-right text-[11px] tracking-[0.08em] text-mute">
                          {hop.countries.slice(0, 5).join(', ')}
                          {hop.countries.length > 5 ? ` +${hop.countries.length - 5}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Watchmode Direct Deep Links & Pricing */}
          {settings.watchmodeKey && (wmLoading || wmLinks.length > 0) && (
            <section id="details-watchmode-links" className="space-y-2.5 border-t hairline pt-4">
              <div className="flex items-baseline justify-between gap-2">
                <h4 className="label !text-paper">Direct Play &amp; Pricing · Watchmode</h4>
                {wmLoading && <span className="blink font-mono text-[11px] uppercase tracking-[0.1em] text-mute">Fetching…</span>}
              </div>
              {wmLinks.length > 0 && (
                <div className="grid grid-cols-1 gap-1.5">
                  {wmLinks.slice(0, 8).map((l) => (
                    <a
                      key={`${l.sourceId}-${l.type}-${l.region}`}
                      href={l.webUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-2 border hairline px-3 py-2.5 text-left transition-colors hover:border-paper"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[12px] text-paper">
                          {l.cleanName}
                          <span className="ml-1.5 text-[11px] text-mute">{l.region}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.08em] text-mute">
                          {[
                            l.type === 'sub' ? (l.isAddonChannel ? 'ADD-ON SUB' : 'INCLUDED') : l.type.toUpperCase(),
                            l.format || null,
                            l.price !== null ? `$${l.price.toFixed(2)}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <IconExternal width={15} height={15} className="shrink-0 text-mute" />
                    </a>
                  ))}
                </div>
              )}
            </section>
          )}

          <dl className="divide-y divide-line border-y hairline font-mono text-[12px]">
            {m.director && (
              <div className="flex justify-between gap-4 py-3">
                <dt className="uppercase tracking-[0.1em] text-mute">Director</dt>
                <dd className="text-right">{m.director}</dd>
              </div>
            )}
            {m.cast.length > 0 && (
              <div className="flex justify-between gap-4 py-3">
                <dt className="uppercase tracking-[0.1em] text-mute">Cast</dt>
                <dd className="text-right">{m.cast.join(', ')}</dd>
              </div>
            )}
            {m.keywords.length > 0 && (
              <div className="flex justify-between gap-4 py-3">
                <dt className="shrink-0 uppercase tracking-[0.1em] text-mute">Tags</dt>
                <dd className="text-right text-mute">{m.keywords.slice(0, 8).map((k) => k.name).join(' · ')}</dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </Sheet>
  );
}
