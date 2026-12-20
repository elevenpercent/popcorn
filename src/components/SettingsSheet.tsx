import { useEffect, useMemo, useRef, useState } from 'react';
import type { StreamingConfig } from '../types';
import { useApp } from '../state/AppContext';
import { COUNTRIES, DEFAULT_VPN_HUBS, EXACT_PROVIDERS, countryName, serviceLogoUrl } from '../data/providers';
import { Sheet } from './Sheet';
import { IconCheck } from './Icons';

const STORE_SERVICE_IDS = ['amazon_store', 'apple_store', 'youtube_store'];

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, updateSettings, updateStreaming, exportJson, importJson, resetTaste } = useApp();
  const s = settings.streaming;

  const [draft, setDraft] = useState<StreamingConfig>(s);
  const [watchWay, setWatchWay] = useState<'legit' | 'poof'>(s.mode === 'any' && s.setupComplete ? 'poof' : 'legit');
  const [countryQuery, setCountryQuery] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setDraft(s);
      setWatchWay(s.mode === 'any' && s.setupComplete ? 'poof' : 'legit');
      setCountryQuery('');
      setConfirmReset(false);
      setMsg('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const countryMatches = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return [];
    return COUNTRIES.filter(
      (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
    ).slice(0, 8);
  }, [countryQuery]);

  const subscriptionProviders = useMemo(() => {
    const relevant = new Set([
      draft.country,
      ...(draft.vpnEnabled ? (draft.vpnMode === 'global' ? DEFAULT_VPN_HUBS : draft.vpnCountries) : []),
    ]);
    return EXACT_PROVIDERS.filter((p) => p.kind === 'sub').sort((a, b) => {
      const aSpot = a.spotlight ? 2 : a.popularIn?.some((r) => relevant.has(r)) ? 1 : 0;
      const bSpot = b.spotlight ? 2 : b.popularIn?.some((r) => relevant.has(r)) ? 1 : 0;
      return bSpot - aSpot;
    });
  }, [draft.country, draft.vpnEnabled, draft.vpnMode, draft.vpnCountries]);

  const toggleService = (id: string) => {
    setDraft((d) => ({
      ...d,
      services: d.services.includes(id) ? d.services.filter((x) => x !== id) : [...d.services, id],
    }));
  };

  const toggleVpnCountry = (code: string) => {
    setDraft((d) => {
      const has = d.vpnCountries.includes(code);
      const next = has ? d.vpnCountries.filter((c) => c !== code) : [...d.vpnCountries, code];
      return { ...d, vpnCountries: next.length ? next : [d.country] };
    });
  };

  const setAllowRentBuy = (allow: boolean) => {
    setDraft((d) => {
      const clean = d.services.filter((id) => !STORE_SERVICE_IDS.includes(id));
      return {
        ...d,
        allowRentBuy: allow,
        services: allow ? [...clean, ...STORE_SERVICE_IDS] : clean,
      };
    });
  };

  const saveStreaming = () => {
    if (watchWay === 'poof') {
      updateStreaming({
        ...draft,
        setupComplete: true,
        mode: 'any',
      });
      onClose();
      return;
    }

    const baseSubs = draft.services.filter((id) => !STORE_SERVICE_IDS.includes(id));
    const finalServices = draft.allowRentBuy ? [...baseSubs, ...STORE_SERVICE_IDS] : baseSubs;
    const hasAny = finalServices.length > 0 || draft.customProviders.length > 0;
    updateStreaming({
      ...draft,
      setupComplete: true,
      services: finalServices,
      mode: hasAny ? 'boost' : 'any',
    });
    onClose();
  };

  const theme = settings.theme ?? 'light';

  return (
    <Sheet open={open} onClose={onClose} title="Settings" id="settings-sheet">
      <div className="space-y-6 pb-2">
        {/* Top-top slider: Legitimate | Poof */}
        <div className="space-y-3">
          <div className="relative grid h-11 grid-cols-2 rounded-full bg-surface p-1" role="tablist" aria-label="Watch mode">
            <span
              aria-hidden="true"
              style={{ transform: watchWay === 'legit' ? 'translateX(0%)' : 'translateX(100%)' }}
              className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-paper transition-transform duration-200 ease-out"
            />
            <button
              type="button"
              id="settings-mode-legit"
              role="tab"
              aria-selected={watchWay === 'legit'}
              onClick={() => setWatchWay('legit')}
              className={`relative z-10 rounded-full text-[13px] font-medium transition-colors ${
                watchWay === 'legit' ? 'text-surface' : 'text-mute hover:text-paper'
              }`}
            >
              Legitimate
            </button>
            <button
              type="button"
              id="settings-mode-poof"
              role="tab"
              aria-selected={watchWay === 'poof'}
              onClick={() => setWatchWay('poof')}
              className={`relative z-10 rounded-full text-[13px] font-medium transition-colors ${
                watchWay === 'poof' ? 'text-surface' : 'text-mute hover:text-paper'
              }`}
            >
              Poof
            </button>
          </div>

          {watchWay === 'poof' ? (
            <div className="rise space-y-3 rounded-[16px] bg-surface p-4">
              <p className="text-[13px] leading-relaxed text-mute">
                You’ll figure out your own way to watch — provider filtering stays off while streaming badges still show in your feed.
              </p>
              <button type="button" id="settings-save-btn" className="btn btn-solid w-full" onClick={saveStreaming}>
                Save
              </button>
            </div>
          ) : (
            <div className="rise space-y-5">
              {/* 1. Country — search only, no cluttered preset grid */}
              <section className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <h3 className="text-[13px] font-semibold text-paper">Country</h3>
                  <span className="text-[12px] font-medium text-mute">{countryName(draft.country)}</span>
                </div>
                <input
                  id="settings-country-search"
                  className="field"
                  value={countryQuery}
                  placeholder={`Search country (${countryName(draft.country)})…`}
                  onChange={(e) => setCountryQuery(e.target.value)}
                />
                {countryMatches.length > 0 && (
                  <div className="divide-y divide-line overflow-hidden rounded-[12px] border hairline bg-surface">
                    {countryMatches.map((c) => {
                      const active = draft.country === c.code;
                      return (
                        <button
                          key={c.code}
                          type="button"
                          onClick={() => {
                            setDraft((d) => ({ ...d, country: c.code }));
                            setCountryQuery('');
                          }}
                          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] text-paper hover:bg-ink"
                        >
                          <span>{c.name}</span>
                          {active ? (
                            <IconCheck width={15} height={15} />
                          ) : (
                            <span className="text-[12px] text-mute">{c.code}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 2. Do you have a VPN? */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold text-paper">Do you have a VPN?</h3>
                  <div className="flex rounded-full bg-surface p-0.5">
                    <button
                      type="button"
                      id="settings-vpn-no"
                      onClick={() => setDraft((d) => ({ ...d, vpnEnabled: false }))}
                      className={`h-8 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
                        !draft.vpnEnabled ? 'bg-paper text-surface' : 'text-mute hover:text-paper'
                      }`}
                    >
                      No
                    </button>
                    <button
                      type="button"
                      id="settings-vpn-yes"
                      onClick={() => setDraft((d) => ({ ...d, vpnEnabled: true }))}
                      className={`h-8 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
                        draft.vpnEnabled ? 'bg-paper text-surface' : 'text-mute hover:text-paper'
                      }`}
                    >
                      Yes
                    </button>
                  </div>
                </div>

                {draft.vpnEnabled && (
                  <div className="rise space-y-2 rounded-[14px] bg-surface p-3">
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDraft((d) => ({ ...d, vpnMode: 'global' }))}
                        className={`h-8 flex-1 rounded-full text-[12px] font-medium ${
                          draft.vpnMode === 'global' ? 'bg-paper text-surface' : 'bg-ink text-mute'
                        }`}
                      >
                        Any country
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraft((d) => ({ ...d, vpnMode: 'custom' }))}
                        className={`h-8 flex-1 rounded-full text-[12px] font-medium ${
                          draft.vpnMode === 'custom' ? 'bg-paper text-surface' : 'bg-ink text-mute'
                        }`}
                      >
                        Pick hubs
                      </button>
                    </div>
                    {draft.vpnMode === 'custom' && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {DEFAULT_VPN_HUBS.map((code) => {
                          const on = draft.vpnCountries.includes(code);
                          return (
                            <button
                              key={code}
                              type="button"
                              onClick={() => toggleVpnCountry(code)}
                              className={`h-8 rounded-full px-3 text-[12px] font-medium ${
                                on ? 'bg-paper text-surface' : 'bg-ink text-paper'
                              }`}
                            >
                              {code}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* 3. What providers do you have? */}
              <section className="space-y-2.5">
                <div className="flex items-baseline justify-between">
                  <h3 className="text-[13px] font-semibold text-paper">What providers do you have?</h3>
                  <span className="text-[12px] text-mute">
                    {draft.services.filter((id) => !STORE_SERVICE_IDS.includes(id)).length} selected
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {subscriptionProviders.map((p) => {
                    const on = draft.services.includes(p.id);
                    const logo = serviceLogoUrl(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleService(p.id)}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-full ${logo ? 'pl-2' : 'pl-3.5'} pr-3.5 text-[12px] font-medium transition-colors ${
                          on ? 'bg-paper text-surface' : 'bg-surface text-paper hover:border-paper'
                        }`}
                      >
                        {logo ? (
                          <img
                            src={logo}
                            alt=""
                            aria-hidden="true"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="h-5 w-5 rounded-[5px] object-cover"
                          />
                        ) : (
                          on && <IconCheck width={13} height={13} />
                        )}
                        <span>{p.shortLabel ?? p.label}</span>
                        {logo && on && <IconCheck width={12} height={12} />}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 4. Rent / Buy for a cost? */}
              <section className="flex items-center justify-between gap-3 rounded-[16px] bg-surface p-3.5">
                <div className="min-w-0">
                  <h3 className="text-[13px] font-semibold text-paper">Okay with renting or buying?</h3>
                  <p className="mt-0.5 text-[12px] text-mute">YouTube, Prime Video Store, Apple TV, etc.</p>
                </div>
                <div className="flex shrink-0 rounded-full bg-ink p-0.5">
                  <button
                    type="button"
                    id="settings-rent-no"
                    onClick={() => setAllowRentBuy(false)}
                    className={`h-8 rounded-full px-3 text-[12px] font-medium transition-colors ${
                      !draft.allowRentBuy ? 'bg-paper text-surface' : 'text-mute'
                    }`}
                  >
                    No
                  </button>
                  <button
                    type="button"
                    id="settings-rent-yes"
                    onClick={() => setAllowRentBuy(true)}
                    className={`h-8 rounded-full px-3 text-[12px] font-medium transition-colors ${
                      draft.allowRentBuy ? 'bg-paper text-surface' : 'text-mute'
                    }`}
                  >
                    Yes
                  </button>
                </div>
              </section>

              <button type="button" id="settings-save-btn" className="btn btn-solid w-full" onClick={saveStreaming}>
                Save
              </button>
            </div>
          )}
        </div>

        {/* Theme */}
        <section className="flex items-center justify-between border-t hairline pt-5">
          <h3 className="text-[13px] font-semibold text-paper">Theme</h3>
          <div className="flex rounded-full bg-surface p-0.5">
            <button
              type="button"
              id="settings-theme-light"
              onClick={() => updateSettings({ theme: 'light' })}
              className={`h-8 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
                theme === 'light' ? 'bg-paper text-surface' : 'text-mute hover:text-paper'
              }`}
            >
              Light Grey
            </button>
            <button
              type="button"
              id="settings-theme-dark"
              onClick={() => updateSettings({ theme: 'dark' })}
              className={`h-8 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
                theme === 'dark' ? 'bg-paper text-surface' : 'text-mute hover:text-paper'
              }`}
            >
              Dark
            </button>
          </div>
        </section>

        {/* Export / Import / Reset */}
        <section className="space-y-2.5 border-t hairline pt-5">
          <h3 className="text-[13px] font-semibold text-paper">Your Data</h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              id="settings-export"
              className="btn h-10"
              onClick={async () => {
                await exportJson();
                setMsg('Backup exported');
              }}
            >
              Export my data
            </button>
            <button type="button" className="btn h-10" onClick={() => fileRef.current?.click()}>
              Import backup
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                await importJson(f);
                setMsg('Backup imported');
              } catch {
                setMsg('Could not read backup file');
              }
              e.target.value = '';
            }}
          />
          {!confirmReset ? (
            <button
              type="button"
              id="settings-reset"
              className="btn h-10 w-full text-mute"
              onClick={() => setConfirmReset(true)}
            >
              Reset all data
            </button>
          ) : (
            <button
              type="button"
              id="settings-reset-confirm"
              className="btn btn-solid h-10 w-full"
              onClick={async () => {
                await resetTaste();
                setConfirmReset(false);
                setMsg('All taste data cleared');
              }}
            >
              Tap again to confirm reset
            </button>
          )}
          {msg && <p className="text-center text-[12px] font-medium text-mute">{msg}</p>}
        </section>
      </div>
    </Sheet>
  );
}
