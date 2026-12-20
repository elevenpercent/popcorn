# Popcorn — Design System

## Aesthetic Direction
Strict OLED cinema monochrome. Zero color accents, zero gradients, zero drop shadows — `2:3` film posters are the sole color on screen.

## Color Tokens
- `--color-ink: #000000` — Primary canvas, OLED pure black
- `--color-paper: #FFFFFF` — Primary text, active fills, focus rings, key actions
- `--color-mute: #888888` — Secondary metadata, inactive labels, placeholders
- `--color-line: #222222` — `1px solid` hairline dividers and resting borders

No other hex values, gradients, box shadows, or text shadows are permitted anywhere in the UI.

## Typography
- **Display & Body:** `Inter Tight` (sans-serif) for film titles, headings, and readable prose.
- **UI, Metadata & Controls:** `JetBrains Mono` (monospace) for match scores, runtime/year lines, tags, pills, buttons, and tabs.
- **Hard Readability Floors:**
  - All functional UI labels, buttons, chips, pills, and navigation tabs: **`>= 11px`**
  - All `<p>` metadata lines, clarifiers, hints, and prose copy: **`>= 12px`** (preferred `14px–15px` for primary body text)
- **Text Wrapping:** `text-wrap: balance` on headings (`h1–h4`), `text-wrap: pretty` on paragraphs (`p`).

## Layout & Spacing
- Phone-first `100dvh` locked viewport (`max-w-md` centered column on desktop) with `env(safe-area-inset-*)` padding applied on `#root` and `TabBar`.
- Single unified `TopBar` hosted in `App.tsx` (eliminates duplicate landmarks, repeated headers, and duplicate IDs).
- Tactile swipe card stack (`SwipeDeck`) in both `Feed` and `Room`, with 60fps pointer physics, monochrome stamps, a peeking next card, and `2:3` posters framed at maximum unobscured scale.
- Progressive disclosure inside drawers (`StreamSetupSheet`): core choices immediately visible; infrequent options (`Free / Library`, `Additional Store`, channel equivalents toggle, custom provider search) collapsed behind a 1-tap disclosure.

## Interaction, Touch & Accessibility
- Minimum chip/pill tap height: **`36px` (`h-9`)**. Primary action controls: **`40px–48px`**.
- Keyboard focus: global `:focus-visible` outline (`1.5px solid #FFFFFF`, `outline-offset: 2px`).
- Modal backdrops use non-focusable `div[aria-hidden="true"]` overlays; `Escape` dismisses all sheets.
- Feed swipe & keyboard shortcuts: `←`/`x` skip (or hate), `→`/`s` save (or love), `↑`/`l` love (or like), `e` toggle Seen It mode, `i` details, `z` undo. Room swiping: `←` no, `→` yes.
- Full `prefers-reduced-motion` support disabling transitions and animations.
