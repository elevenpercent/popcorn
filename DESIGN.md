# Popcorn — Design System

## Aesthetic Direction
Strict OLED cinema monochrome. Zero color accents, zero gradients, zero drop shadows — `2:3` film posters are the sole color on screen.

## Color Tokens
- `--color-ink: #000000` — Primary canvas, OLED pure black
- `--color-paper: #FFFFFF` — Primary text, active fills, focus rings, key actions
- `--color-mute: #888888` — Secondary metadata, inactive labels, placeholders
- `--color-line: #222222` — `1px solid` hairline dividers and resting borders

No other hex values, gradients, box shadows, or text shadows are permitted anywhere in the UI.

## Typography (Geist Only)
- **Display & Body:** `Geist` (sans-serif) for film titles, headings, and readable prose.
- **UI, Metadata & Controls:** `Geist Mono` (monospace) for match scores, runtime/year lines, tags, pills, buttons, and navigation sliders.
- **Hard Readability Floors:**
  - All functional UI labels, buttons, chips, pills, and navigation tabs: **`>= 11px`**
  - All `<p>` metadata lines, clarifiers, hints, and prose copy: **`>= 12px`** (preferred `14px–15px` for primary body text)
- **Text Wrapping:** `text-wrap: balance` on headings (`h1–h4`), `text-wrap: pretty` on paragraphs (`p`).

## Layout & Spacing
- Phone-first `100dvh` locked viewport (`max-w-md` centered column on desktop) with `env(safe-area-inset-*)` padding applied on `#root` and bottom navigation.
- Two-zone navigation:
  - **Top Division (`Home`):** `For You` | `Genre` (with quick genres, `More ▾` dropdown, and Unicorn predicted favorite combo chip).
  - **Bottom Slider:** `Home` (left) | `Me` (right — Taste DNA, `See Later` / rated lists, Subscriptions/Country/VPN, Keys, and Group Room).
- Vertical snap feed (`scroll-snap-type: y mandatory`) paired with horizontal card swipes (`← Hate`, `→ See Later`) and a minimal 2-icon right rail (`Heart` for `Like` / double-tap `Love`, `Info` for details).

## Interaction, Touch & Accessibility
- Minimum chip/pill tap height: **`36px` (`h-9`)**. Primary action controls: **`40px–48px`**.
- Keyboard focus: global `:focus-visible` outline (`1.5px solid #FFFFFF`, `outline-offset: 2px`).
- Modal backdrops use non-focusable `div[aria-hidden="true"]` overlays; `Escape` dismisses all sheets.
- Feed shortcuts: `↓`/`j` scroll next, `↑`/`k` scroll previous, `←`/`h` hate, `→`/`s` see later, `l` like/love toggle, `i` details, `z` undo.
- Full `prefers-reduced-motion` support disabling transitions and animations.
