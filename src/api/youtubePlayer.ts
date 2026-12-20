/**
 * Singleton loader for the official YouTube IFrame Player API.
 * Lets us:
 *  - Avoid `playlist=` (which triggers YouTube's Next/Prev overlay buttons)
 *  - Wait until YT.PlayerState.PLAYING (+ settle) before revealing the video,
 *    so YouTube's center Play button and buffering chrome never flash on screen
 *  - Seamlessly loop via seekTo() in JS on ENDED
 *  - Unlock playback on iOS/Android from a user tap when autoplay is restricted
 */

export interface YTPlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  mute: () => void;
  unMute: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTApi {
  Player: new (
    el: HTMLElement,
    opts: {
      host?: string;
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayer }) => void;
        onStateChange?: (e: { data: number; target: YTPlayer }) => void;
        onError?: () => void;
      };
    },
  ) => YTPlayer;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTApi | null> | null = null;

export function loadYouTubeApi(): Promise<YTApi | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<YTApi | null>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT ?? null);
    };

    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    }

    // Safety timeout in case YouTube is unreachable in offline/sandboxed mode
    window.setTimeout(() => {
      if (window.YT?.Player) resolve(window.YT);
      else resolve(null);
    }, 8000);
  });

  return apiPromise;
}
