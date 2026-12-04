---
inclusion: fileMatch
fileMatchPattern: "src/**/*.{tsx,css}"
---

# Banshee: Design Quality

Rules for every component and stylesheet. These make the Guided_Story readable and polished for a first-time, non-technical viewer. Where this file gives an exact value, use it, not a familiar-looking substitute.

## Motion: interruptible and spring-like

- Default reveal: `transition: opacity var(--dur-reveal) var(--ease-spring), transform var(--dur-reveal) var(--ease-spring);` with `--dur-reveal: 400ms` and `--ease-spring: cubic-bezier(0.33, 1, 0.68, 1)`. This approximates a critically damped spring (no overshoot, response ~0.4 s).
- Use **CSS transitions, never `@keyframes`**, for anything a Skip/Replay/Reset can interrupt. Transitions retarget from the current computed value, so a mid-reveal interrupt reverses smoothly. Reserve keyframes for the one-shot alarm glitch.
- Animate only `opacity`, `transform`/`translate`/`scale`, and `filter`. Never animate layout (`height`, `top`). Add `will-change: transform` only on a surface showing first-frame stutter.
- Press feedback: `transform: scale(0.96)` on `:active` over `transform 100ms var(--ease-spring)`. Never below 0.95.
- Enter stagger: break a step into semantic chunks (headline, reason, sensors) and delay each by ~100 ms via `transition-delay`; cap the whole sequence under ~600 ms. Leave high-frequency controls unstaggered.
- Every animated state change also leaves a static cue (colour, icon, or text). Motion is never the only feedback channel.

## Accessibility paths (honour system settings)

- `@media (prefers-reduced-motion: reduce)`: drop all transforms; replace with `opacity` changes ≤150 ms or instant. No glitch, shake, pulse, parallax or flying-ghost motion. The replay shows a fully drawn trace with a stepping time cursor.
- `@media (prefers-reduced-transparency: reduce)`: render every panel, toggletip and overlay with an opaque background; drop `backdrop-filter`.
- `@media (prefers-contrast: more)`: use the `--hc-*` tokens, give body text ≥7:1, and remove glow/`text-shadow` behind text.
- Wrap any opt-in motion in `@media (prefers-reduced-motion: no-preference)` where practical.

## Type scale by role

| Role | 1920×1080 | 1440 / 1280 | line-height | weight | font |
| --- | --- | --- | --- | --- | --- |
| Verdict headline | 72px | 48px | 1.05 | 700 | Inter |
| Reason line | 32px | 24px | 1.3 | 500 | Inter |
| Body | 20px | 16px | 1.5 | 400 | Inter |
| Secondary technical term | 15px | 13px | 1.4 | 500 | Inter |
| Numerics (HR, gap, counts) | match context | — | — | 500 | JetBrains Mono |
| BANSHEE wordmark | ≤56px | ≤40px | 1.1 | 600 | Cinzel |

- The verdict headline is the largest text on screen, above the wordmark.
- Headings descend with level; a child never outsizes its parent.
- Letter-spacing: `-0.02em` on the headline, `0` on body, `+0.05em` on uppercase labels.
- `font-variant-numeric: tabular-nums` on every value that changes, so numbers do not shift the layout.
- Body copy below 18px stays weight 400+. Thin weights are display-only.
- Cap long-form measure at ~65ch. `text-wrap: balance` on headings, `text-wrap: pretty` on descriptions.
- Root: `-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;` once.

## Colour (reuse theme.css tokens by role)

- One hue, one meaning: `--alarm` for RETAIN/alarms only, `--possessed` for faulted channels only, trace hues (`--ecg`/`--abp`/`--pleth`) for their own traces only. Never put an alarm/possession hue on unrelated text.
- Contrast floors (measure the rendered pair, in context): body text ≥4.5:1; large text (≥24px, or ≥18.66px bold) and non-text UI graphics ≥3:1; focus indicator ≥3:1 against adjacent colour; more-contrast body ≥7:1.
- Verified pairs on `#000`/panel `#0b0d10`: `--text` 15.4/14.2; `--text-dim` 6.9/6.4 (not for more-contrast body — use `--hc-dim`); `--alarm` 5.5 (large only); `--pleth` 12.5; `--possessed` 6.2; `--focus` 15.1. More-contrast: `--hc-text` 19.6, `--hc-dim` 12.7.
- Colour is never the only carrier of state: pair it with an icon, shape or label.

## Layout and spacing

- Group by space first, shape second, lines last. Inter-group gap ≥2× intra-group (≥16px vs 8px).
- Most important content near the top and leading edge; the verdict sits high and dominant.
- Use logical properties (`padding-inline`, `margin-inline-start`). No fixed height on text containers; let them grow.
- No page scroll or overlap at 1920×1080 and 1440×900; no overlap or clipping at 1280×720; reflow at 200% zoom / 320px without horizontal scroll.
- Keep critical controls (Play, Skip, Expert Mode) in the normal flow or stable chrome, never where scrolling clips them.

## Controls, focus and hit areas

- Native `<button>`/`<a href>`; no `div onClick`. Verb-first labels ("Play the alarm", "Reset").
- Style `:focus-visible` with `outline: var(--focus-ring); outline-offset: var(--focus-offset);`. Never `outline: none` without a verified replacement.
- Minimum hit area 24×24px (aim 40×40 desktop); extend with a pseudo-element, and give decorative glow `pointer-events: none` so it never swallows clicks.
- Term definitions open by click/tap/Enter/Space on a focusable button (a toggletip), not hover-only; Escape closes and returns focus; the definition is the control's `aria-describedby`. It stays in the viewport and never covers the verdict headline or Play control.
- Announce the verdict and the fault outcome through a polite `role="status"` live region; fire "Alarm: heart stopped" once when the monitor alarm fires.

## Plain-language copy rules

- Plain term first, technical term as a smaller secondary label; never show a technical term without its plain term.
- Sentence case. One voice. Consistent vocabulary (the Vocabulary table is the source).
- Never "false alarm" in any Banshee verdict, reason, annotation or fault explanation; it is allowed only in expert-reveal and problem-statistic copy. Never "safe" or "proven" anywhere.
- Buttons start with a verb; links describe their destination.

## Review checklist (better-interface) and escalation

Before calling a guided screen done, walk it keyboard-only then screen-reader, and check each domain: accessibility, layout, writing, typography, colour, polish. Any of these is a blocker (HIGH) on sight, fix before shipping:

- an interactive control with no accessible name;
- a keyboard-reachable control with no visible focus ring;
- a control reachable by pointer but not keyboard;
- motion that ignores `prefers-reduced-motion`, or a state change carried by motion alone;
- content clipped/overlapped at 1280×720 or 200% zoom;
- a text pair failing its contrast floor;
- meaning carried by colour alone;
- "false alarm" in a verdict, or "safe"/"proven" anywhere.
