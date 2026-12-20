# Popcorn

A minimalist, monochrome (strictly black & white), mobile-first movie discovery and 2–N player group-matching PWA built with React, Vite, and Tailwind CSS.

## Features

- **Strict B&W Design System (`100dvh`)**: Pure OLED black (`#000000`), pure white (`#FFFFFF`), muted `#888888`, and `1px solid #222222` hairline dividers. Zero color accents, zero gradients, zero shadows — movie posters are the only color on screen.
- **Vertical Snap Feed**: Full-screen `scroll-snap-type: y mandatory` cards with crisp `2:3` posters, monospace metadata (`YEAR · RUNTIME · % MATCH`), a 1-line recommendation reason, and a two-step thumb-zone action dock (`Haven't Seen` → `Save` / `Skip`, `Seen It` → `Hate` / `Like` / `Love`).
- **4-Signal Recommendation Engine**:
  - `src/engine/algo.ts` — Pure local math: explicit taste vector (`Love +3.0`, `Save +1.5`, `Like +1.0`, `Skip -0.5`, `Hate -3.0`), implicit dwell time (`<1.5s: -0.25`, `>4s / details: +0.3`), 70/15/15 epsilon-greedy weaving, and N-player taste merging + hard vetoes.
  - `src/engine/sourcing.ts` — TMDB graph (`/movie/{id}/recommendations`) and `/discover/movie` pulls (English, non-adult, `vote_count >= 150`) with wildcards and genre/combo filters, plus a built-in 50-film offline fallback catalog.
  - `src/engine/aiReranker.ts` — Optional Gemini REST API vibe reranker (`gemini-3.5-flash-lite` default or `gemini-4-hydrogen`) returning structured JSON rankings and ≤6-word monospace reasons. Seamlessly falls back to local algos when unconfigured or unavailable.
- **On-Device Storage & PWA Cache**:
  - `IndexedDB` stores the taste profile, interaction log (with timestamps and dwell time), cached movie metadata, and lists (`To Watch`, `Loved`, `Liked`, `Hated`).
  - `manifest.json` + `public/sw.js` cache fetched TMDB posters (`w780`) in `popcorn-posters-v1` (up to 600 posters) for offline scrolling.
  - 1-tap `Export JSON` / `Import JSON` backup in the `Keys` drawer (strips all API keys on export).
- **2–N Player Group Room**:
  - Generates a 4-letter room code and merges every player's taste vector (averages positive weights, hard-vetoes seen films and strong dislikes).
  - Supports **Pass the Phone** mode out of the box (plus optional guest JSON import) and **Live Room** sync via Supabase Realtime Broadcast & Presence.
  - Triggers a full-screen monochrome `100% MATCH` overlay the moment every player votes `Yes` on the same film.

## Getting Started

```bash
npm install
npm run dev
```

Open the **Keys** icon (top right) to optionally add:
- **TMDB API key** (v3) or Read Access Token (v4) for the unlimited live catalog
- **Gemini API key** (`gemini-3.5-flash-lite` or `gemini-4-hydrogen`) for AI vibe reranking
- **Supabase URL + anon key** for multi-device Realtime Group Rooms

Without any keys, Popcorn runs immediately against the built-in 50-film English catalog and Pass-the-Phone Group Rooms.

## Build

```bash
npm run build
npm run preview
```
