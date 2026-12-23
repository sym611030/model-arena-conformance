# Design System

## Visual tone

The product should feel like a precise evaluation workspace. Dense evidence stays readable through hierarchy, spacing, and consistent states. Decorative effects remain secondary to data.

## Tokens

    --bg-0: #0B0F14
    --bg-1: #111820
    --surface: #151E27
    --surface-raised: #1A2530
    --line: #273440
    --line-strong: #3A4A58
    --text: #F4F7FA
    --muted: #8D9AA8
    --blue: #78C7FF
    --green: #53D6A2
    --amber: #F4B860
    --coral: #F27878
    --mono: IBM Plex Mono
    --sans: Geist

## Layout

- 8px spacing base
- 24px page gutters on desktop
- 16px card padding for dense data
- 12px table row height rhythm
- 10px corner radius for cards
- 6px corner radius for controls and status chips

## Components

- Status chip with icon, label, and explanation on hover
- Delta ribbon with absolute value, relative value, and interval
- Evidence drawer with request, response, score, and provenance tabs
- Confidence band chart with exact sample count
- Protocol comparison panel with changed fields highlighted
- Timeline with queued, running, graded, reviewed, and released states
- Data table with pinned model and status columns

## Motion

- 150ms control state transitions
- 220ms panel and drawer transitions
- Streaming output uses a subtle cursor and no background flashing
- Live run progress uses a stable progress line and event count
- Reduced-motion mode disables nonessential transitions
