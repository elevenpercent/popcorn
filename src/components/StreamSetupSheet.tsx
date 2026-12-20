import { useEffect, useMemo, useState } from 'react';
import type { CustomProviderPick, ProviderMode, StreamingConfig } from '../types';
import { useApp } from '../state/AppContext';
import {
  COUNTRIES,
  DEFAULT_VPN_HUBS,
  EXACT_PROVIDERS,
  countryName,
} from '../data/providers';
import { fetchRegionProviders } from '../api/tmdb';
import { Sheet } from './Sheet';
import { IconCheck, IconClose } from './Icons';

const EXTRA_SERVICE_IDS = [
  'kanopy',
  'bbc_iplayer',
  'itvx',
  'channel_4',
  'tubi',
  'pluto',
  'plex',
  'youtube_store',
];

export function StreamSetupSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, updateStreaming } = useApp();
  const s = settings.streaming;

  const [draft, setDraft] = useState<StreamingConfig>(s);
  const [countryQuery, setCountryQuery] = useState('');
  const [providerQuery, setProviderQuery] = useState('');
  const [regionList, setRegionList] = useState<{ id: number; name: string }[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(false);
  const [showMore, setShowMore] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(s);
      setCountryQuery('');
      setProviderQuery('');
      setShowMore(
        s.services.some((id) => EXTRA_SERVICE_IDS.includes(id)) ||
          s.customProviders.length > 0 ||
          !s.matchChannelEquivalents,
      );
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch exact TMDB provider list for the selected country when user searches custom providers
  useEffect(() => {
    if (!open || !settings.tmdbKey || providerQuery.trim().length < 2) return;
    let alive = true;
    setLoadingProviders(true);
    fetchRegionProviders(settings.tmdbKey, draft.country)
      .then((list) => {
        if (alive) setRegionList(list);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingProviders(false);
      });
    return () => {
      alive = false;
    };
  }, [open, settings.tmdbKey, draft.country, providerQuery]);

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return COUNTRIES.filter((c) => c.quick || c.code === draft.country);
    return COUNTRIES.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)).slice(0, 18);
  }, [countryQuery, draft.country]);

  const spotlight = useMemo(() => EXACT_PROVIDERS.filter((p) => p.spotlight), []);
  const sortByRegion = (list: typeof EXACT_PROVIDERS) => {
    const relevant = new Set([
      draft.country,
      ...(draft.vpnEnabled ? (draft.vpnMode === 'global' ? DEFAULT_VPN_HUBS : draft.vpnCountries) : []),
    ]);
    return [...list].sort((a, b) => {
      const aPop = a.popularIn?.some((r) => relevant.has(r)) ? 1 : 0;
      const bPop = b.popularIn?.some((r) => relevant.has(r)) ? 1 : 0;
      return bPop - aPop;
    });
  };
  const subs = useMemo(
    () => sortByRegion(EXACT_PROVIDERS.filter((p) => !p.spotlight && p.kind === 'sub')),
    [draft.country, draft.vpnEnabled, draft.vpnMode, draft.vpnCountries], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const freeApps = useMemo(
    () => sortByRegion(EXACT_PROVIDERS.filter((p) => !p.spotlight && p.kind === 'free')),
    [draft.country, draft.vpnEnabled, draft.vpnMode, draft.vpnCountries], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const otherStores = useMemo(() => EXACT_PROVIDERS.filter((p) => !p.spotlight && p.kind === 'rent_buy'), []);

  const customResults = useMemo(() => {
    const q = providerQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const chosen = new Set(draft.customProviders.map((c) => c.id));
    return regionList.filter((p) => p.name.toLowerCase().includes(q) && !chosen.has(p.id)).slice(0, 12);
  }, [providerQuery, regionList, draft.customProviders]);

  const toggleService = (id: string) => {
    setDraft((d) => {
      const has = d.services.includes(id);
      const services = has ? d.services.filter((x) => x !== id) : [...d.services, id];
      const mode: ProviderMode = !has && d.mode === 'any' ? 'strict' : d.mode;
      return { ...d, services, mode };
    });
  };

  const toggleVpnCountry = (code: string) => {
    setDraft((d) => {
      const has = d.vpnCountries.includes(code);
      return {
        ...d,
        vpnCountries: has ? d.vpnCountries.filter((c) => c !== code) : [...d.vpnCountries, code],
      };
    });
  };

  const addCustom = (p: CustomProviderPick) => {
    setDraft((d) => ({
      ...d,
      customProviders: [...d.customProviders, p],
      mode: d.mode === 'any' ? 'strict' : d.mode,
    }));
    setProviderQuery('');
  };

  const removeCustom = (id: number) => {
    setDraft((d) => ({ ...d, customProviders: d.customProviders.filter((c) => c.id !== id) }));
  };

  const handleDismiss = () => {
    if (!s.setupComplete) {
      updateStreaming({ setupComplete: true });
    }
    onClose();
  };

  const handleDontWorry = () => {
    updateStreaming({
      ...draft,
      setupComplete: true,
      mode: 'any',
    });
    onClose();
  };

  const handleSave = () => {
    updateStreaming({
      ...draft,
      setupComplete: true,
    });
    onClose();
  };

  const totalPicked = draft.services.length + draft.customProviders.length;

  return (
    <Sheet open={open} onClose={handleDismiss} title="Where & How You Watch" id="stream-setup-sheet">
      <div className="space-y-6">
        {/* 1-tap escape hatch */}
        <button id="stream-dw-button" className="btn w-full" onClick={handleDontWorry}>
          Don&rsquo;t worry about providers &mdash; show all films
        </button>

        {/* 1. Country */}
        <section className="space-y-3 border-t hairline pt-5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="label !text-paper">1 · Country</h3>
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-mute">
              {countryName(draft.country)} ({draft.country})
            </span>
          </div>
          <input
            id="stream-country-search"
            className="field"
            value={countryQuery}
            placeholder="Search country (UK, Japan, Sweden)…"
            onChange={(e) => setCountryQuery(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {filteredCountries.map((c) => {
              const active = draft.country === c.code;
              return (
                <button
                  key={c.code}
                  id={`country-${c.code}`}
                  onClick={() => setDraft((d) => ({ ...d, country: c.code }))}
                  className={`h-9 rounded-full border px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                    active ? 'border-paper bg-paper text-ink' : 'hairline text-paper hover:border-mute'
                  }`}
                >
                  {c.code} · {c.name}
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. VPN Interchangeability */}
        <section className="space-y-3 border-t hairline pt-5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="label !text-paper">2 · VPN Interchangeability</h3>
            <span className="font-mono text-[11px] text-mute">
              {!draft.vpnEnabled ? 'Off' : draft.vpnMode === 'global' ? '12 hubs' : `${draft.vpnCountries.length} hubs`}
            </span>
          </div>
          <div className="grid grid-cols-3 rounded-full border hairline p-0.5">
            {[
              { id: 'vpn-none', label: 'No VPN', on: !draft.vpnEnabled, set: () => setDraft((d) => ({ ...d, vpnEnabled: false })) },
              {
                id: 'vpn-global',
                label: 'VPN · Any',
                on: draft.vpnEnabled && draft.vpnMode === 'global',
                set: () => setDraft((d) => ({ ...d, vpnEnabled: true, vpnMode: 'global' })),
              },
              {
                id: 'vpn-custom',
                label: 'VPN · Pick',
                on: draft.vpnEnabled && draft.vpnMode === 'custom',
                set: () => setDraft((d) => ({ ...d, vpnEnabled: true, vpnMode: 'custom' })),
              },
            ].map((opt) => (
              <button
                key={opt.id}
                id={opt.id}
                onClick={opt.set}
                className={`h-9 rounded-full font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                  opt.on ? 'bg-paper text-ink' : 'text-mute hover:text-paper'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {draft.vpnEnabled && draft.vpnMode === 'custom' && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {DEFAULT_VPN_HUBS.filter((c) => c !== draft.country).map((code) => {
                const on = draft.vpnCountries.includes(code);
                return (
                  <button
                    key={code}
                    onClick={() => toggleVpnCountry(code)}
                    className={`h-9 rounded-full border px-3 font-mono text-[11px] uppercase tracking-[0.06em] ${
                      on ? 'border-paper bg-paper text-ink' : 'hairline text-mute hover:border-mute hover:text-paper'
                    }`}
                  >
                    {on ? '● ' : ''}
                    {code} · {countryName(code)}
                  </button>
                );
              })}
            </div>
          )}
          <p className="text-[12px] leading-relaxed text-mute">
            Portable logins (Netflix, Prime, Disney+, Apple TV+, MUBI, Max, Paramount+, plus free UK/US apps) match across your VPN hubs; region-locked apps stay in their home country.
          </p>
        </section>

        {/* 3. Filter Mode + Exact Providers */}
        <section className="space-y-4 border-t hairline pt-5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="label !text-paper">3 · Provider Mode &amp; Exact Apps</h3>
            <span className="font-mono text-[11px] text-mute">{totalPicked} picked</span>
          </div>
          <div className="grid grid-cols-3 rounded-full border hairline p-0.5">
            {(
              [
                { id: 'pmode-strict', mode: 'strict', label: 'Strict' },
                { id: 'pmode-boost', mode: 'boost', label: 'Prefer' },
                { id: 'pmode-any', mode: 'any', label: 'All Films' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                id={opt.id}
                onClick={() => setDraft((d) => ({ ...d, mode: opt.mode }))}
                className={`h-9 rounded-full font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                  draft.mode === opt.mode ? 'bg-paper text-ink' : 'text-mute hover:text-paper'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Spotlight Amazon & Apple Exact Disambiguation */}
          <div className="space-y-2.5 border hairline p-3.5">
            <p className="label !text-paper">Amazon &amp; Apple &mdash; Exact Match (No Traps)</p>
            <div className="grid grid-cols-1 gap-2">
              {spotlight.map((svc) => {
                const on = draft.services.includes(svc.id);
                const clarifier =
                  svc.id === 'apple_store'
                    ? 'Pay-per-title rentals and purchases in the Apple TV app — separate from Apple TV+.'
                    : svc.clarifier;
                return (
                  <button
                    key={svc.id}
                    id={`svc-${svc.id}`}
                    onClick={() => toggleService(svc.id)}
                    className={`w-full rounded-[10px] border p-3 text-left transition-colors ${
                      on ? 'border-paper bg-paper text-ink' : 'hairline text-paper hover:border-mute'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[14px] font-semibold tracking-[-0.01em]">{svc.label}</span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.06em] ${
                          on ? 'border-ink text-ink' : 'hairline text-mute'
                        }`}
                      >
                        {on ? '✓ ' : ''}
                        {svc.exactTag}
                      </span>
                    </div>
                    <p className={`mt-1.5 text-[12px] leading-relaxed ${on ? 'text-ink/80' : 'text-mute'}`}>{clarifier}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Subscriptions */}
          <div className="space-y-2">
            <p className="label">Subscriptions</p>
            <div className="flex flex-wrap gap-1.5">
              {subs.map((svc) => {
                const on = draft.services.includes(svc.id);
                return (
                  <button
                    key={svc.id}
                    id={`svc-${svc.id}`}
                    onClick={() => toggleService(svc.id)}
                    className={`h-9 rounded-full border px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                      on ? 'border-paper bg-paper text-ink' : 'hairline text-paper hover:border-mute'
                    }`}
                  >
                    {on ? '✓ ' : ''}
                    {svc.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Progressive disclosure for less frequent controls */}
          <button
            id="stream-more-toggle"
            type="button"
            aria-expanded={showMore}
            onClick={() => setShowMore((v) => !v)}
            className="flex h-10 w-full items-center justify-center rounded-full border hairline font-mono text-[11px] uppercase tracking-[0.08em] text-mute transition-colors hover:border-paper hover:text-paper"
          >
            {showMore ? 'Hide extra options ▴' : 'More apps, free services & local search ▾'}
          </button>

          {showMore && (
            <div className="rise space-y-4">
              {/* Free / Library */}
              <div className="space-y-2">
                <p className="label">Free / Library (Ad-Supported)</p>
                <div className="flex flex-wrap gap-1.5">
                  {freeApps.map((svc) => {
                    const on = draft.services.includes(svc.id);
                    return (
                      <button
                        key={svc.id}
                        id={`svc-${svc.id}`}
                        onClick={() => toggleService(svc.id)}
                        className={`h-9 rounded-full border px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                          on ? 'border-paper bg-paper text-ink' : 'hairline text-paper hover:border-mute'
                        }`}
                      >
                        {on ? '✓ ' : ''}
                        {svc.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Other digital store */}
              <div className="space-y-2">
                <p className="label">Additional Store</p>
                <div className="flex flex-wrap gap-1.5">
                  {otherStores.map((svc) => {
                    const on = draft.services.includes(svc.id);
                    return (
                      <button
                        key={svc.id}
                        id={`svc-${svc.id}`}
                        onClick={() => toggleService(svc.id)}
                        className={`h-9 rounded-full border px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors ${
                          on ? 'border-paper bg-paper text-ink' : 'hairline text-paper hover:border-mute'
                        }`}
                      >
                        {on ? '✓ ' : ''}
                        {svc.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Channel equivalents toggle */}
              <button
                id="toggle-channel-equiv"
                onClick={() => setDraft((d) => ({ ...d, matchChannelEquivalents: !d.matchChannelEquivalents }))}
                className="flex w-full items-start justify-between gap-3 border hairline p-3 text-left"
              >
                <div>
                  <span className="block font-mono text-[11px] uppercase tracking-[0.08em] text-paper">
                    Match Prime / Apple channels for services I own
                  </span>
                  <p className="mt-1 text-[12px] leading-relaxed text-mute">
                    If you select Max, also match HBO Max Amazon Channel. Owning only Prime Video never matches paid add-on channels.
                  </p>
                </div>
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border ${
                    draft.matchChannelEquivalents ? 'border-paper bg-paper text-ink' : 'hairline text-ink'
                  }`}
                >
                  {draft.matchChannelEquivalents && <IconCheck width={12} height={12} />}
                </span>
              </button>

              {/* Live TMDB custom provider search */}
              {settings.tmdbKey && (
                <div className="space-y-2">
                  <p className="label">Add any local TMDB provider ({draft.country})</p>
                  <input
                    id="stream-provider-search"
                    className="field"
                    value={providerQuery}
                    placeholder="Search local apps (Canal+, Zee5, Joyn)…"
                    onChange={(e) => setProviderQuery(e.target.value)}
                  />
                  {loadingProviders && <p className="blink font-mono text-[12px] text-mute">Loading {draft.country} providers…</p>}
                  {customResults.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {customResults.map((p) => (
                        <button
                          key={p.id}
                          onClick={() => addCustom(p)}
                          className="h-9 rounded-full border hairline px-3 font-mono text-[11px] uppercase tracking-[0.06em] text-paper hover:border-paper"
                        >
                          + {p.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {draft.customProviders.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {draft.customProviders.map((cp) => (
                        <button
                          key={cp.id}
                          onClick={() => removeCustom(cp.id)}
                          className="flex h-9 items-center gap-1.5 rounded-full border border-paper bg-paper px-3 font-mono text-[11px] uppercase tracking-[0.06em] text-ink"
                        >
                          <span>{cp.name}</span>
                          <IconClose width={12} height={12} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        <button id="stream-save-button" className="btn btn-solid w-full" onClick={handleSave}>
          Save Setup
          {draft.mode === 'any'
            ? ' · Show All Films'
            : totalPicked > 0
              ? ` · ${draft.country}${draft.vpnEnabled ? '+VPN' : ''} (${totalPicked})`
              : ''}
        </button>
      </div>
    </Sheet>
  );
}
