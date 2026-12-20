export interface Country {
  code: string;
  name: string;
  quick?: boolean;
}

export const COUNTRIES: Country[] = [
  { code: 'US', name: 'United States', quick: true },
  { code: 'GB', name: 'United Kingdom', quick: true },
  { code: 'CA', name: 'Canada', quick: true },
  { code: 'AU', name: 'Australia', quick: true },
  { code: 'DE', name: 'Germany', quick: true },
  { code: 'FR', name: 'France', quick: true },
  { code: 'IN', name: 'India', quick: true },
  { code: 'JP', name: 'Japan', quick: true },
  { code: 'IE', name: 'Ireland', quick: true },
  { code: 'NZ', name: 'New Zealand', quick: true },
  { code: 'NL', name: 'Netherlands', quick: true },
  { code: 'KR', name: 'South Korea', quick: true },
  { code: 'SE', name: 'Sweden' },
  { code: 'NO', name: 'Norway' },
  { code: 'DK', name: 'Denmark' },
  { code: 'FI', name: 'Finland' },
  { code: 'IS', name: 'Iceland' },
  { code: 'ES', name: 'Spain' },
  { code: 'IT', name: 'Italy' },
  { code: 'PT', name: 'Portugal' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'AT', name: 'Austria' },
  { code: 'BE', name: 'Belgium' },
  { code: 'PL', name: 'Poland' },
  { code: 'CZ', name: 'Czech Republic' },
  { code: 'HU', name: 'Hungary' },
  { code: 'RO', name: 'Romania' },
  { code: 'GR', name: 'Greece' },
  { code: 'TR', name: 'Turkey' },
  { code: 'BR', name: 'Brazil' },
  { code: 'MX', name: 'Mexico' },
  { code: 'AR', name: 'Argentina' },
  { code: 'CO', name: 'Colombia' },
  { code: 'CL', name: 'Chile' },
  { code: 'SG', name: 'Singapore' },
  { code: 'HK', name: 'Hong Kong' },
  { code: 'TW', name: 'Taiwan' },
  { code: 'TH', name: 'Thailand' },
  { code: 'ID', name: 'Indonesia' },
  { code: 'PH', name: 'Philippines' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'IL', name: 'Israel' },
  { code: 'UA', name: 'Ukraine' },
  { code: 'BG', name: 'Bulgaria' },
  { code: 'HR', name: 'Croatia' },
];

export const DEFAULT_VPN_HUBS = ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'JP', 'NL', 'IE', 'IN', 'KR', 'SE'];

const COUNTRY_MAP = new Map(COUNTRIES.map((c) => [c.code, c.name]));

export function countryName(code: string): string {
  return COUNTRY_MAP.get(code.toUpperCase()) ?? code.toUpperCase();
}

export function detectDefaultCountry(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
    if (/London|Belfast/.test(tz)) return 'GB';
    if (/Dublin/.test(tz)) return 'IE';
    if (/Toronto|Vancouver|Montreal|Edmonton|Winnipeg|Halifax/.test(tz)) return 'CA';
    if (/Sydney|Melbourne|Brisbane|Perth|Adelaide/.test(tz)) return 'AU';
    if (/Auckland/.test(tz)) return 'NZ';
    if (/Berlin|Munich/.test(tz)) return 'DE';
    if (/Paris/.test(tz)) return 'FR';
    if (/Kolkata|Calcutta|Mumbai/.test(tz)) return 'IN';
    if (/Tokyo/.test(tz)) return 'JP';
    if (/Seoul/.test(tz)) return 'KR';
    if (/Amsterdam/.test(tz)) return 'NL';
    if (/Stockholm/.test(tz)) return 'SE';
    if (/Oslo/.test(tz)) return 'NO';
    if (/Copenhagen/.test(tz)) return 'DK';
    if (/Helsinki/.test(tz)) return 'FI';
    if (/Madrid/.test(tz)) return 'ES';
    if (/Rome/.test(tz)) return 'IT';
    if (/Zurich/.test(tz)) return 'CH';
    if (/Vienna/.test(tz)) return 'AT';
    if (/Brussels/.test(tz)) return 'BE';
    if (/Sao_Paulo/.test(tz)) return 'BR';
    if (/Mexico_City/.test(tz)) return 'MX';
    if (/Singapore/.test(tz)) return 'SG';
    const lang = navigator.language ?? '';
    const region = lang.split('-')[1]?.toUpperCase();
    if (region && COUNTRY_MAP.has(region)) return region;
  } catch {
    // Fallback below
  }
  return 'US';
}

export interface ExactService {
  id: string;
  label: string;
  shortLabel?: string;
  exactTag?: string;
  clarifier?: string;
  kind: 'sub' | 'free' | 'rent_buy';
  tmdbIds: number[];
  /** Equivalent add-on channel IDs (matched ONLY when user owns the parent service + matchChannelEquivalents is on) */
  channelTmdbIds?: number[];
  roamsWithVpn: boolean;
  homeRegions?: string[];
  popularIn?: string[];
  spotlight?: boolean;
}

export const EXACT_PROVIDERS: ExactService[] = [
  // ---- Spotlight Amazon & Apple Exact Disambiguation ----
  {
    id: 'prime_included',
    label: 'Prime Video',
    shortLabel: 'Prime Video',
    exactTag: 'INCLUDED W/ PRIME',
    clarifier: 'Strictly base Prime subscription (flatrate). Excludes paid Prime Channels & yellow-bag store rentals.',
    kind: 'sub',
    tmdbIds: [9, 119, 2100],
    roamsWithVpn: true,
    spotlight: true,
  },
  {
    id: 'apple_tv_plus',
    label: 'Apple TV+',
    shortLabel: 'Apple TV+',
    exactTag: 'SUBSCRIPTION',
    clarifier: 'Apple TV+ monthly subscription only. Excludes $3.99 Apple TV Store rentals & paid add-on channels.',
    kind: 'sub',
    tmdbIds: [350, 2243],
    roamsWithVpn: true,
    spotlight: true,
  },
  {
    id: 'amazon_store',
    label: 'Amazon Video Store',
    shortLabel: 'Amazon Store',
    exactTag: 'RENT / BUY ($)',
    clarifier: 'Pay-per-movie digital rentals & purchases inside Amazon / Prime Video.',
    kind: 'rent_buy',
    tmdbIds: [10],
    roamsWithVpn: false,
    spotlight: true,
  },
  {
    id: 'apple_store',
    label: 'Apple TV Store',
    shortLabel: 'Apple Store',
    exactTag: 'RENT / BUY ($)',
    clarifier: 'Pay-per-movie iTunes / Apple TV app rentals & purchases (not Apple TV+).',
    kind: 'rent_buy',
    tmdbIds: [2],
    roamsWithVpn: false,
    spotlight: true,
  },

  // ---- Subscriptions ----
  {
    id: 'netflix',
    label: 'Netflix',
    kind: 'sub',
    tmdbIds: [8, 1796],
    roamsWithVpn: true,
    popularIn: ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'IN', 'JP', 'IE', 'NZ', 'NL', 'KR'],
  },
  {
    id: 'max',
    label: 'Max (HBO)',
    shortLabel: 'Max',
    kind: 'sub',
    tmdbIds: [1899, 384],
    channelTmdbIds: [1825],
    roamsWithVpn: true,
    popularIn: ['US', 'GB', 'DE', 'FR', 'NL', 'SE'],
  },
  {
    id: 'disney_plus',
    label: 'Disney+',
    kind: 'sub',
    tmdbIds: [337],
    roamsWithVpn: true,
    popularIn: ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'IE', 'NZ', 'NL'],
  },
  {
    id: 'hulu',
    label: 'Hulu',
    kind: 'sub',
    tmdbIds: [15],
    roamsWithVpn: false,
    homeRegions: ['US', 'JP'],
    popularIn: ['US'],
  },
  {
    id: 'paramount_plus',
    label: 'Paramount+',
    kind: 'sub',
    tmdbIds: [531, 2303, 2616],
    channelTmdbIds: [582, 1853],
    roamsWithVpn: true,
    popularIn: ['US', 'GB', 'CA', 'AU', 'DE', 'FR'],
  },
  {
    id: 'peacock',
    label: 'Peacock',
    kind: 'sub',
    tmdbIds: [386, 387],
    roamsWithVpn: false,
    homeRegions: ['US'],
    popularIn: ['US'],
  },
  {
    id: 'mubi',
    label: 'MUBI',
    kind: 'sub',
    tmdbIds: [11],
    channelTmdbIds: [201],
    roamsWithVpn: true,
    popularIn: ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'IN'],
  },
  {
    id: 'criterion',
    label: 'Criterion Channel',
    shortLabel: 'Criterion',
    kind: 'sub',
    tmdbIds: [258],
    roamsWithVpn: true,
    homeRegions: ['US', 'CA'],
    popularIn: ['US', 'CA'],
  },
  {
    id: 'shudder',
    label: 'Shudder',
    kind: 'sub',
    tmdbIds: [99],
    channelTmdbIds: [204, 2049],
    roamsWithVpn: true,
    popularIn: ['US', 'GB', 'CA', 'AU'],
  },
  {
    id: 'amc_plus',
    label: 'AMC+',
    kind: 'sub',
    tmdbIds: [526],
    channelTmdbIds: [613, 1854],
    roamsWithVpn: false,
    homeRegions: ['US', 'CA', 'AU'],
    popularIn: ['US', 'CA'],
  },
  {
    id: 'mgm_plus',
    label: 'MGM+',
    kind: 'sub',
    tmdbIds: [34],
    channelTmdbIds: [583],
    roamsWithVpn: false,
    homeRegions: ['US', 'GB', 'DE'],
    popularIn: ['US', 'GB'],
  },
  {
    id: 'starz',
    label: 'Starz',
    kind: 'sub',
    tmdbIds: [43],
    channelTmdbIds: [1794, 1855],
    roamsWithVpn: false,
    homeRegions: ['US'],
    popularIn: ['US'],
  },
  {
    id: 'crunchyroll',
    label: 'Crunchyroll',
    kind: 'sub',
    tmdbIds: [283],
    channelTmdbIds: [1968],
    roamsWithVpn: true,
    popularIn: ['US', 'GB', 'CA', 'AU', 'DE', 'IN'],
  },
  {
    id: 'crave',
    label: 'Crave',
    kind: 'sub',
    tmdbIds: [230],
    channelTmdbIds: [2604],
    roamsWithVpn: false,
    homeRegions: ['CA'],
    popularIn: ['CA'],
  },
  {
    id: 'now_cinema',
    label: 'NOW Cinema / Sky',
    shortLabel: 'NOW / Sky',
    kind: 'sub',
    tmdbIds: [591, 39, 29],
    roamsWithVpn: false,
    homeRegions: ['GB', 'IE'],
    popularIn: ['GB', 'IE'],
  },
  {
    id: 'stan',
    label: 'Stan',
    kind: 'sub',
    tmdbIds: [21],
    roamsWithVpn: false,
    homeRegions: ['AU'],
    popularIn: ['AU'],
  },
  {
    id: 'binge',
    label: 'BINGE',
    kind: 'sub',
    tmdbIds: [385],
    roamsWithVpn: false,
    homeRegions: ['AU'],
    popularIn: ['AU'],
  },
  {
    id: 'jiohotstar',
    label: 'JioHotstar',
    kind: 'sub',
    tmdbIds: [2336, 122],
    roamsWithVpn: false,
    homeRegions: ['IN'],
    popularIn: ['IN'],
  },
  {
    id: 'britbox',
    label: 'BritBox',
    kind: 'sub',
    tmdbIds: [151],
    channelTmdbIds: [197, 1852],
    roamsWithVpn: false,
    homeRegions: ['US', 'CA', 'AU', 'GB'],
    popularIn: ['US', 'CA', 'AU', 'GB'],
  },
  {
    id: 'wow_de',
    label: 'WOW (Sky)',
    shortLabel: 'WOW',
    kind: 'sub',
    tmdbIds: [30],
    roamsWithVpn: false,
    homeRegions: ['DE', 'AT'],
    popularIn: ['DE', 'AT'],
  },

  // ---- Free / Ad-Supported & Library ----
  {
    id: 'kanopy',
    label: 'Kanopy',
    kind: 'free',
    tmdbIds: [191],
    roamsWithVpn: false,
    popularIn: ['US', 'CA', 'AU', 'NZ'],
  },
  {
    id: 'bbc_iplayer',
    label: 'BBC iPlayer',
    kind: 'free',
    tmdbIds: [38],
    roamsWithVpn: true,
    homeRegions: ['GB'],
    popularIn: ['GB'],
  },
  {
    id: 'itvx',
    label: 'ITVX',
    kind: 'free',
    tmdbIds: [41],
    roamsWithVpn: true,
    homeRegions: ['GB'],
    popularIn: ['GB'],
  },
  {
    id: 'channel_4',
    label: 'Channel 4',
    kind: 'free',
    tmdbIds: [103],
    roamsWithVpn: true,
    homeRegions: ['GB'],
    popularIn: ['GB'],
  },
  {
    id: 'tubi',
    label: 'Tubi',
    kind: 'free',
    tmdbIds: [73],
    roamsWithVpn: true,
    popularIn: ['US', 'CA', 'GB', 'AU', 'IN'],
  },
  {
    id: 'pluto',
    label: 'Pluto TV',
    kind: 'free',
    tmdbIds: [300],
    roamsWithVpn: true,
    popularIn: ['US', 'GB', 'CA', 'DE'],
  },
  {
    id: 'plex',
    label: 'Plex Free',
    shortLabel: 'Plex',
    kind: 'free',
    tmdbIds: [538],
    roamsWithVpn: true,
    popularIn: ['US', 'GB', 'CA', 'AU'],
  },

  // ---- Additional Digital Store ----
  {
    id: 'youtube_store',
    label: 'YouTube / Google / Fandango Store',
    shortLabel: 'Rent/Buy Store',
    exactTag: 'RENT / BUY ($)',
    kind: 'rent_buy',
    tmdbIds: [192, 3, 7],
    roamsWithVpn: false,
  },
];

export const SERVICE_BY_ID = new Map(EXACT_PROVIDERS.map((s) => [s.id, s]));

/** Dynamic map of TMDB provider_id -> raw TMDB provider_name */
const PROVIDER_NAMES = new Map<number, string>([
  [2, 'Apple TV Store'],
  [3, 'Google Play Movies'],
  [7, 'Fandango At Home'],
  [8, 'Netflix'],
  [9, 'Amazon Prime Video'],
  [10, 'Amazon Video'],
  [11, 'MUBI'],
  [15, 'Hulu'],
  [21, 'Stan'],
  [29, 'Sky Go'],
  [30, 'WOW'],
  [34, 'MGM Plus'],
  [35, 'Rakuten TV'],
  [38, 'BBC iPlayer'],
  [39, 'Now TV'],
  [41, 'ITVX'],
  [43, 'Starz'],
  [73, 'Tubi TV'],
  [99, 'Shudder'],
  [103, 'Channel 4'],
  [119, 'Amazon Prime Video'],
  [122, 'Hotstar'],
  [130, 'Sky Store'],
  [151, 'BritBox'],
  [191, 'Kanopy'],
  [192, 'YouTube'],
  [197, 'BritBox Amazon Channel'],
  [201, 'MUBI Amazon Channel'],
  [204, 'Shudder Amazon Channel'],
  [230, 'Crave'],
  [232, 'Zee5'],
  [237, 'Sony Liv'],
  [258, 'Criterion Channel'],
  [283, 'Crunchyroll'],
  [300, 'Pluto TV'],
  [337, 'Disney Plus'],
  [350, 'Apple TV'],
  [384, 'HBO Max'],
  [385, 'BINGE'],
  [386, 'Peacock Premium'],
  [387, 'Peacock Premium Plus'],
  [526, 'AMC+'],
  [531, 'Paramount Plus'],
  [538, 'Plex'],
  [582, 'Paramount+ Amazon Channel'],
  [583, 'MGM+ Amazon Channel'],
  [591, 'Now TV Cinema'],
  [613, 'AMC+ Amazon Channel'],
  [1794, 'Starz Amazon Channel'],
  [1796, 'Netflix Standard with Ads'],
  [1825, 'HBO Max Amazon Channel'],
  [1852, 'Britbox Apple TV channel'],
  [1853, 'Paramount+ Apple TV channel'],
  [1854, 'AMC+ Apple TV channel'],
  [1855, 'Starz Apple TV channel'],
  [1899, 'HBO Max'],
  [1968, 'Crunchyroll Amazon Channel'],
  [2049, 'Shudder Apple TV channel'],
  [2100, 'Amazon Prime Video with Ads'],
  [2243, 'Apple TV Amazon Channel'],
  [2303, 'Paramount Plus Premium'],
  [2336, 'JioHotstar'],
  [2528, 'YouTube TV'],
  [2604, 'Crave Amazon Channel'],
  [2616, 'Paramount Plus Essential'],
]);

const PROVIDER_LOGOS = new Map<number, string>([
  [8, '/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg'], // Netflix
  [1796, '/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg'],
  [9, '/pvske1MyAoymrs5bguRfVqYiM9a.jpg'], // Prime Video
  [119, '/pvske1MyAoymrs5bguRfVqYiM9a.jpg'],
  [2100, '/pvske1MyAoymrs5bguRfVqYiM9a.jpg'],
  [10, '/seGSXajazLMCKGB5hnRCidtjay1.jpg'], // Amazon Store
  [350, '/2E03IAZsX4ZaUqM7tXlctEPMGWS.jpg'], // Apple TV+
  [2243, '/2E03IAZsX4ZaUqM7tXlctEPMGWS.jpg'],
  [2, '/9ghgSC0MA082EL6HLCW3GalykFD.jpg'], // Apple TV Store
  [337, '/97yvRBw1GzX7fXprcF80er19ot.jpg'], // Disney+
  [1899, '/jbe4gVSfRlbPTdESXhEKpornsfu.jpg'], // Max
  [384, '/jbe4gVSfRlbPTdESXhEKpornsfu.jpg'],
  [15, '/bxBlRPEPpMVDc4jMhSrTf2339DW.jpg'], // Hulu
  [531, '/h5DcR0J2EESLitnhR8xLG1QymTE.jpg'], // Paramount+
  [2303, '/h5DcR0J2EESLitnhR8xLG1QymTE.jpg'],
  [2616, '/h5DcR0J2EESLitnhR8xLG1QymTE.jpg'],
  [386, '/2aGrp1xw3qhwCYvNGAJZPdjfeeX.jpg'], // Peacock
  [387, '/2aGrp1xw3qhwCYvNGAJZPdjfeeX.jpg'],
  [192, '/pTnn5JwWr4p3pG8H6VrpiQo7Vs0.jpg'], // YouTube
  [3, '/8z7rC8uIDaTM91X0ZfkRf04ydj2.jpg'], // Google Play
  [73, '/zLYr7OPvpskMA4S79E3vlCi71iC.jpg'], // Tubi
  [283, '/mXeC4TrcgdU6ltE9bCBCEORwSQR.jpg'], // Crunchyroll
  [11, '/fj9Y8iIMFUC6952HwxbGixTQPb7.jpg'], // MUBI
]);

const STORAGE_KEY = 'popcorn_provider_meta_v2';

// Hydrate cached provider names & logos from localStorage on module load
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { n?: Record<string, string>; l?: Record<string, string> };
      if (parsed.n) for (const [k, v] of Object.entries(parsed.n)) PROVIDER_NAMES.set(Number(k), v);
      if (parsed.l) for (const [k, v] of Object.entries(parsed.l)) PROVIDER_LOGOS.set(Number(k), v);
    }
  }
} catch {
  // ignore storage errors
}

let persistTimer: number | null = null;
function schedulePersist() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (persistTimer) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      const n: Record<string, string> = {};
      const l: Record<string, string> = {};
      PROVIDER_NAMES.forEach((v, k) => (n[String(k)] = v));
      PROVIDER_LOGOS.forEach((v, k) => (l[String(k)] = v));
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ n, l }));
    } catch {
      // ignore quota errors
    }
  }, 400);
}

export function registerProviderNames(
  entries: { provider_id: number; provider_name: string; logo_path?: string | null }[],
) {
  let changed = false;
  for (const e of entries) {
    if (e && typeof e.provider_id === 'number') {
      if (e.provider_name) {
        const clean = e.provider_name.trim();
        if (PROVIDER_NAMES.get(e.provider_id) !== clean) {
          PROVIDER_NAMES.set(e.provider_id, clean);
          changed = true;
        }
      }
      if (e.logo_path && PROVIDER_LOGOS.get(e.provider_id) !== e.logo_path) {
        PROVIDER_LOGOS.set(e.provider_id, e.logo_path);
        changed = true;
      }
    }
  }
  if (changed) schedulePersist();
}

export function hasKnownProviderName(id: number): boolean {
  return PROVIDER_NAMES.has(id);
}

export function providerLogoUrl(id: number): string | null {
  const path = PROVIDER_LOGOS.get(id);
  return path ? `https://image.tmdb.org/t/p/w92${path}` : null;
}

export function serviceLogoUrl(serviceId: string): string | null {
  const svc = SERVICE_BY_ID.get(serviceId);
  if (!svc) return null;
  for (const id of svc.tmdbIds) {
    const u = providerLogoUrl(id);
    if (u) return u;
  }
  return null;
}

export function rawProviderName(id: number): string {
  return PROVIDER_NAMES.get(id) ?? '';
}

export function isAddonChannelId(id: number): boolean {
  const raw = PROVIDER_NAMES.get(id) ?? '';
  return /amazon channel|apple tv channel|roku channel/i.test(raw);
}

/**
 * Unambiguous human label solving the Prime Video / Apple TV+ vs Store / Paid Add-on confusion.
 */
export function friendlyProviderName(id: number): string {
  if (id === 9 || id === 119 || id === 2100) return 'Prime Video';
  if (id === 10) return 'Amazon Store ($)';
  if (id === 350) return 'Apple TV+';
  if (id === 2243) return 'Apple TV+ (Prime Add-on)';
  if (id === 2) return 'Apple TV Store ($)';
  if (id === 8 || id === 1796) return 'Netflix';
  if (id === 337) return 'Disney+';
  if (id === 1899 || id === 384) return 'Max';
  if (id === 531 || id === 2303 || id === 2616) return 'Paramount+';
  if (id === 386 || id === 387) return 'Peacock';
  if (id === 73) return 'Tubi';
  if (id === 192) return 'YouTube';
  if (id === 3) return 'Google Play';
  if (id === 7) return 'Fandango Store';
  const raw = rawProviderName(id);
  if (!raw) return '';
  if (/amazon channel/i.test(raw)) {
    return `${raw.replace(/\s*amazon channel\s*$/i, '').trim()} (Prime Add-on)`;
  }
  if (/apple tv channel/i.test(raw)) {
    return `${raw.replace(/\s*apple tv channel\s*$/i, '').trim()} (Apple Add-on)`;
  }
  if (/roku channel/i.test(raw)) {
    return `${raw.replace(/\s*roku channel\s*$/i, '').trim()} (Roku Add-on)`;
  }
  return raw;
}
