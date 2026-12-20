import type { SVGProps } from 'react';

const base = (p: SVGProps<SVGSVGElement>) => ({
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  ...p,
});

export const IconFeed = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <rect x="5" y="3" width="14" height="18" rx="2" />
    <path d="M10 9.5v5l4-2.5z" />
  </svg>
);
export const IconLists = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M4 6h16M4 12h10M4 18h13" />
  </svg>
);
export const IconRoom = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="9" cy="8" r="3" />
    <circle cx="17" cy="9" r="2.3" />
    <path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5M15 14.2c2.6-.4 4.8 1.3 5.4 4.3" />
  </svg>
);
export const IconKey = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="8" cy="15" r="4" />
    <path d="M10.8 12.2 20 3M16 7l2.5 2.5M18.5 4.5 21 7" />
  </svg>
);
export const IconInfo = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);
export const IconClose = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const IconBookmark = (p: SVGProps<SVGSVGElement> & { filled?: boolean }) => {
  const { filled, ...rest } = p;
  return (
    <svg {...base(rest)} fill={filled ? 'currentColor' : 'none'}>
      <path d="M7 3.5h10v17l-5-3.5-5 3.5z" />
    </svg>
  );
};
export const IconSkip = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M6 12h12M14 8l4 4-4 4" />
  </svg>
);
export const IconEye = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.6" />
  </svg>
);
export const IconEyeOff = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M3 3l18 18M10.6 5.6c.5-.1.9-.1 1.4-.1 6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.9 3.6M6.4 6.9C3.9 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1.1" />
  </svg>
);
export const IconHeart = (p: SVGProps<SVGSVGElement> & { filled?: boolean }) => {
  const { filled, ...rest } = p;
  return (
    <svg {...base(rest)} fill={filled ? 'currentColor' : 'none'}>
      <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" />
    </svg>
  );
};
export const IconThumb = (p: SVGProps<SVGSVGElement> & { down?: boolean }) => {
  const { down, ...rest } = p;
  return (
    <svg {...base(rest)} style={down ? { transform: 'rotate(180deg)' } : undefined}>
      <path d="M7 10.5v9H4v-9zM7 10.5l4-7c1.4 0 2.3 1 2 2.4L12.4 9H18a2 2 0 0 1 2 2.3l-1.1 6.5a2 2 0 0 1-2 1.7H7" />
    </svg>
  );
};
export const IconChevron = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);
export const IconCheck = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
export const IconBack = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M15 6l-6 6 6 6" />
  </svg>
);
export const IconGlobe = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18" />
  </svg>
);
export const IconSearch = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  </svg>
);
export const IconUndo = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>
);
export const IconPlay = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)} fill="currentColor">
    <path d="M8 6.5v11l9-5.5z" />
  </svg>
);
export const IconExternal = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M14 5h5v5M19 5l-9 9M17 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h5" />
  </svg>
);
export const IconUnicorn = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M14.5 9.5 21 3l-4.2 8.2" />
    <path d="M5 19.5c.3-3.4 2-5.7 4.4-7.2l2.2-4.3 3.2 1.8 3.2 3.1-2.2 2.4-3.1-.4-1.7 4.6" />
    <circle cx="13.2" cy="12" r="0.8" fill="currentColor" />
    <path d="M5.5 6.5v2.4M4.3 7.7h2.4" />
  </svg>
);
export const IconHome = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />
  </svg>
);
export const IconUser = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="12" cy="8.2" r="3.6" />
    <path d="M5 19.5c1-3.5 3.6-5.3 7-5.3s6 1.8 7 5.3" />
  </svg>
);
export const IconVolume = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M5 9.5h3.5L13 5.5v13l-4.5-4H5z" />
    <path d="M16.5 8.8a4.5 4.5 0 0 1 0 6.4M19 6.5a7.8 7.8 0 0 1 0 11" />
  </svg>
);
export const IconVolumeOff = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M5 9.5h3.5L13 5.5v13l-4.5-4H5z" />
    <path d="M16.5 9.5l4.5 5M21 9.5l-4.5 5" />
  </svg>
);
export const IconTrash = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <path d="M4.5 7h15M9.5 7V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7M7 7l.8 12.2a1.5 1.5 0 0 0 1.5 1.3h5.4a1.5 1.5 0 0 0 1.5-1.3L17 7" />
    <path d="M10 11v5.5M14 11v5.5" />
  </svg>
);
/** Authentic iOS-style neutral face (:|) — consistent across iOS, Android, and desktop */
export const IconIosNeutral = ({ width = 26, height = 26, className = '' }: { width?: number; height?: number; className?: string }) => (
  <svg width={width} height={height} viewBox="0 0 36 36" fill="none" aria-hidden="true" className={className}>
    <defs>
      <radialGradient id="iosFaceN" cx="35%" cy="28%" r="72%">
        <stop offset="0%" stopColor="#FFF078" />
        <stop offset="62%" stopColor="#FFD233" />
        <stop offset="100%" stopColor="#F5A600" />
      </radialGradient>
    </defs>
    <circle cx="18" cy="18" r="16.5" fill="url(#iosFaceN)" />
    <ellipse cx="12.6" cy="15.2" rx="1.95" ry="2.45" fill="#4A2E0B" />
    <ellipse cx="23.4" cy="15.2" rx="1.95" ry="2.45" fill="#4A2E0B" />
    <line x1="12.2" y1="23.4" x2="23.8" y2="23.4" stroke="#4A2E0B" strokeWidth="2.3" strokeLinecap="round" />
  </svg>
);
/** Authentic iOS-style warm smile face (:)) — consistent across iOS, Android, and desktop */
export const IconIosSmile = ({ width = 26, height = 26, className = '' }: { width?: number; height?: number; className?: string }) => (
  <svg width={width} height={height} viewBox="0 0 36 36" fill="none" aria-hidden="true" className={className}>
    <defs>
      <radialGradient id="iosFaceS" cx="35%" cy="28%" r="72%">
        <stop offset="0%" stopColor="#FFF078" />
        <stop offset="62%" stopColor="#FFD233" />
        <stop offset="100%" stopColor="#F5A600" />
      </radialGradient>
    </defs>
    <circle cx="18" cy="18" r="16.5" fill="url(#iosFaceS)" />
    <ellipse cx="12.6" cy="14.8" rx="1.95" ry="2.45" fill="#4A2E0B" />
    <ellipse cx="23.4" cy="14.8" rx="1.95" ry="2.45" fill="#4A2E0B" />
    <path d="M11.8 22.1c1.7 2.8 4 4.1 6.2 4.1s4.5-1.3 6.2-4.1" stroke="#4A2E0B" strokeWidth="2.35" strokeLinecap="round" />
  </svg>
);
export const IconSettings = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);
