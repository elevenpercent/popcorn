/**
 * Exact streaming & VPN availability resolver.
 * Keeps base Prime Video (9, 119, 2100) and Apple TV+ (350, 2243) strictly
 * isolated from Store rentals (10, 2) and paid third-party channel add-ons.
 */
import type { Movie, StreamingConfig } from '../types';
import {
  DEFAULT_VPN_HUBS,
  SERVICE_BY_ID,
  friendlyProviderName,
  isAddonChannelId,
  providerLogoUrl,
} from '../data/providers';

export type AvailabilityStatus =
  | 'home'
  | 'vpn'
  | 'addon_trap'
  | 'other_sub'
  | 'rent_only'
  | 'unavailable'
  | 'unknown';

export interface AvailabilityBadge {
  status: AvailabilityStatus;
  pill: string;
  serviceLabel?: string;
  logoUrl?: string | null;
  region?: string;
  isVpnHop?: boolean;
}

export interface ProviderRow {
  id: number;
  name: string;
  logoUrl: string | null;
  owned: boolean;
}

export interface VpnHopRow {
  serviceName: string;
  logoUrl: string | null;
  owned: boolean;
  countries: string[];
}

export interface StreamingBreakdown {
  region: string;
  homeIncluded: ProviderRow[];
  homeAddons: ProviderRow[];
  homeFree: ProviderRow[];
  homeRentBuy: ProviderRow[];
  vpnHops: VpnHopRow[];
}

export function hasActiveProviderFilter(cfg: StreamingConfig): boolean {
  return cfg.mode !== 'any' && (cfg.services.length > 0 || cfg.customProviders.length > 0);
}

export function hasSelectedServices(cfg: StreamingConfig): boolean {
  return cfg.services.length > 0 || cfg.customProviders.length > 0;
}

export function allowedVpnCountries(cfg: StreamingConfig): string[] {
  if (!cfg.vpnEnabled) return [];
  const pool = cfg.vpnMode === 'global' ? DEFAULT_VPN_HUBS : cfg.vpnCountries;
  return Array.from(new Set(pool.map((c) => c.toUpperCase()))).filter((c) => c !== cfg.country);
}

interface RegionSets {
  sub: Map<number, string>; // tmdbId -> short display label
  free: Map<number, string>;
  rentBuy: Map<number, string>;
}

export function providerSetsForRegion(cfg: StreamingConfig, region: string, isVpnHop: boolean): RegionSets {
  const sub = new Map<number, string>();
  const free = new Map<number, string>();
  const rentBuy = new Map<number, string>();

  for (const serviceId of cfg.services) {
    const svc = SERVICE_BY_ID.get(serviceId);
    if (!svc) continue;
    if (isVpnHop && !svc.roamsWithVpn) continue;
    if (svc.homeRegions && !svc.homeRegions.includes(region) && isVpnHop) continue;

    const label = svc.shortLabel ?? svc.label;
    const target = svc.kind === 'sub' ? sub : svc.kind === 'free' ? free : rentBuy;
    for (const id of svc.tmdbIds) target.set(id, label);
    if (cfg.matchChannelEquivalents && svc.channelTmdbIds && svc.kind === 'sub') {
      for (const id of svc.channelTmdbIds) target.set(id, label);
    }
  }

  // Custom TMDB providers picked via search apply to home country (and stay on home unless portable).
  if (!isVpnHop) {
    for (const cp of cfg.customProviders) {
      if (!sub.has(cp.id)) sub.set(cp.id, cp.name);
      if (!free.has(cp.id)) free.set(cp.id, cp.name);
    }
  }

  return { sub, free, rentBuy };
}

function matchRegion(movie: Movie, region: string, sets: RegionSets): { id: number; label: string; kind: 'sub' | 'free' | 'rentBuy' } | null {
  const rp = movie.watchProviders?.[region];
  if (!rp) return null;
  for (const id of rp.sub ?? []) {
    const label = sets.sub.get(id);
    if (label) return { id, label, kind: 'sub' };
  }
  for (const id of rp.free ?? []) {
    const label = sets.free.get(id);
    if (label) return { id, label, kind: 'free' };
  }
  for (const id of rp.rentBuy ?? []) {
    const label = sets.rentBuy.get(id);
    if (label) return { id, label, kind: 'rentBuy' };
  }
  return null;
}

const MAJOR_SCAN_IDS = new Set([8, 1796, 9, 119, 2100, 350, 337, 1899, 384, 11, 531]);

export function resolveAvailability(movie: Movie, cfg: StreamingConfig): AvailabilityBadge {
  const wp = movie.watchProviders;
  if (!wp) return { status: 'unknown', pill: '' };

  const home = wp[cfg.country];
  const hasOwned = hasSelectedServices(cfg);

  if (hasOwned) {
    const homeSets = providerSetsForRegion(cfg, cfg.country, false);
    const homeHit = matchRegion(movie, cfg.country, homeSets);
    if (homeHit) {
      return {
        status: 'home',
        pill: `● ${homeHit.label.toUpperCase()} · ${cfg.country}`,
        serviceLabel: homeHit.label,
        logoUrl: providerLogoUrl(homeHit.id),
        region: cfg.country,
      };
    }

    if (cfg.vpnEnabled) {
      for (const hub of allowedVpnCountries(cfg)) {
        const vpnSets = providerSetsForRegion(cfg, hub, true);
        const hit = matchRegion(movie, hub, vpnSets);
        if (hit) {
          return {
            status: 'vpn',
            pill: `⇄ VPN → ${hub} · ${hit.label.toUpperCase()}`,
            serviceLabel: hit.label,
            logoUrl: providerLogoUrl(hit.id),
            region: hub,
            isVpnHop: true,
          };
        }
      }
    }

    // Anti-trap callout: user owns Prime/Apple TV+ and film is ONLY on a paid Prime/Apple add-on channel
    const watchesPrimeOrApple = cfg.services.includes('prime_included') || cfg.services.includes('apple_tv_plus');
    if (watchesPrimeOrApple && home?.sub?.length) {
      const trapId = home.sub.find((id) => id !== 2243 && isAddonChannelId(id));
      const cleanSub = home.sub.find((id) => !isAddonChannelId(id));
      if (!cleanSub && trapId !== undefined) {
        return {
          status: 'addon_trap',
          pill: `⚠ PAID ADD-ON · ${friendlyProviderName(trapId).toUpperCase()}`,
          region: cfg.country,
        };
      }
    }
  }

  // Informational fallback for cfg.country (used both when mode === 'any' and when none of user's apps have it)
  if (home?.sub?.length) {
    const directSub = home.sub.find((id) => !isAddonChannelId(id));
    if (directSub !== undefined) {
      return {
        status: 'other_sub',
        pill: `ON ${friendlyProviderName(directSub).toUpperCase()} · ${cfg.country}`,
        region: cfg.country,
      };
    }
    const addon = home.sub[0];
    return {
      status: 'addon_trap',
      pill: `ADD-ON · ${friendlyProviderName(addon).toUpperCase()}`,
      region: cfg.country,
    };
  }
  if (home?.free?.length) {
    return {
      status: 'other_sub',
      pill: `FREE W/ ADS · ${friendlyProviderName(home.free[0]).toUpperCase()}`,
      region: cfg.country,
    };
  }
  if (home?.rentBuy?.length) {
    return {
      status: 'rent_only',
      pill: `RENT / BUY · ${cfg.country}`,
      region: cfg.country,
    };
  }

  // Even in 'any' mode, if VPN is enabled show where the film streams internationally!
  if (cfg.vpnEnabled) {
    for (const hub of allowedVpnCountries(cfg)) {
      const sub = wp[hub]?.sub?.find((id) => MAJOR_SCAN_IDS.has(id));
      if (sub !== undefined) {
        return {
          status: 'other_sub',
          pill: `⇄ ${friendlyProviderName(sub).toUpperCase()} IN ${hub}`,
          region: hub,
          isVpnHop: true,
        };
      }
    }
  }

  return {
    status: 'unavailable',
    pill: `NOT STREAMING · ${cfg.country}`,
    region: cfg.country,
  };
}

export function inspectMovieStreaming(movie: Movie, cfg: StreamingConfig): StreamingBreakdown {
  const wp = movie.watchProviders ?? {};
  const home = wp[cfg.country] ?? {};
  const homeSets = providerSetsForRegion(cfg, cfg.country, false);

  const toRow = (id: number, owned: boolean): ProviderRow | null => {
    const name = friendlyProviderName(id);
    if (!name) return null;
    return { id, name, logoUrl: providerLogoUrl(id), owned };
  };

  const homeIncluded: ProviderRow[] = [];
  const homeAddons: ProviderRow[] = [];
  for (const id of home.sub ?? []) {
    const row = toRow(id, homeSets.sub.has(id));
    if (!row) continue;
    if (id !== 2243 && isAddonChannelId(id)) homeAddons.push(row);
    else homeIncluded.push(row);
  }
  const dedupeRows = (rows: ProviderRow[]): ProviderRow[] => {
    const seen = new Set<string>();
    const out: ProviderRow[] = [];
    for (const r of rows) {
      const key = r.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(r);
    }
    return out;
  };

  const homeFree: ProviderRow[] = dedupeRows(
    (home.free ?? []).map((id) => toRow(id, homeSets.free.has(id))).filter((r): r is ProviderRow => !!r),
  );
  const homeRentBuy: ProviderRow[] = dedupeRows(
    (home.rentBuy ?? []).map((id) => toRow(id, homeSets.rentBuy.has(id))).filter((r): r is ProviderRow => !!r),
  );

  // Global VPN Hop scan across user's hubs + major international hubs
  const scanCountries = Array.from(new Set([...allowedVpnCountries(cfg), ...DEFAULT_VPN_HUBS])).filter(
    (c) => c !== cfg.country,
  );
  const hopMap = new Map<string, { owned: boolean; logoUrl: string | null; countries: Set<string> }>();
  for (const country of scanCountries) {
    const subs = wp[country]?.sub ?? [];
    const vpnSets = providerSetsForRegion(cfg, country, true);
    for (const id of subs) {
      if (isAddonChannelId(id)) continue;
      const owned = vpnSets.sub.has(id);
      if (!owned && !MAJOR_SCAN_IDS.has(id)) continue;
      const name = friendlyProviderName(id);
      if (!name) continue;
      const entry = hopMap.get(name) ?? { owned: false, logoUrl: providerLogoUrl(id), countries: new Set<string>() };
      entry.owned = entry.owned || owned;
      if (!entry.logoUrl) entry.logoUrl = providerLogoUrl(id);
      entry.countries.add(country);
      hopMap.set(name, entry);
    }
  }
  const vpnHops: VpnHopRow[] = Array.from(hopMap.entries())
    .map(([serviceName, data]) => ({
      serviceName,
      logoUrl: data.logoUrl,
      owned: data.owned,
      countries: Array.from(data.countries),
    }))
    .sort((a, b) => Number(b.owned) - Number(a.owned) || b.countries.length - a.countries.length)
    .slice(0, 6);

  return {
    region: cfg.country,
    homeIncluded: dedupeRows(homeIncluded),
    homeAddons: dedupeRows(homeAddons),
    homeFree,
    homeRentBuy,
    vpnHops,
  };
}

function monetizationTypes(cfg: StreamingConfig): string {
  const types = new Set<string>();
  for (const serviceId of cfg.services) {
    const svc = SERVICE_BY_ID.get(serviceId);
    if (!svc) continue;
    if (svc.kind === 'sub') types.add('flatrate');
    if (svc.kind === 'free') {
      types.add('free');
      types.add('ads');
    }
    if (svc.kind === 'rent_buy') {
      types.add('rent');
      types.add('buy');
    }
  }
  if (cfg.customProviders.length) {
    types.add('flatrate');
    types.add('free');
    types.add('ads');
  }
  return Array.from(types).join('|') || 'flatrate';
}

export function discoveryProviderParams(
  cfg: StreamingConfig,
  round: number,
): { homeQuery: Record<string, string> | null; vpnQuery: { region: string; params: Record<string, string> } | null } {
  if (!hasActiveProviderFilter(cfg)) return { homeQuery: null, vpnQuery: null };
  const monetize = monetizationTypes(cfg);
  const homeSets = providerSetsForRegion(cfg, cfg.country, false);
  const homeIds = Array.from(new Set([...homeSets.sub.keys(), ...homeSets.free.keys(), ...homeSets.rentBuy.keys()]));
  const homeQuery = homeIds.length
    ? {
        watch_region: cfg.country,
        with_watch_providers: homeIds.join('|'),
        with_watch_monetization_types: monetize,
      }
    : null;

  const hubs = allowedVpnCountries(cfg);
  let vpnQuery: { region: string; params: Record<string, string> } | null = null;
  if (hubs.length) {
    const hub = hubs[round % hubs.length];
    const vpnSets = providerSetsForRegion(cfg, hub, true);
    const vpnIds = Array.from(new Set([...vpnSets.sub.keys(), ...vpnSets.free.keys()]));
    if (vpnIds.length) {
      vpnQuery = {
        region: hub,
        params: {
          watch_region: hub,
          with_watch_providers: vpnIds.join('|'),
          with_watch_monetization_types: 'flatrate|free|ads',
        },
      };
    }
  }

  return { homeQuery, vpnQuery };
}
