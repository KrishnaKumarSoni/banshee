// BansheeFigure: the veiled wraith that rises out of the ECG flatline (Req 4.5, 4.6, 13.5).
//
// Decorative only (aria-hidden). The verdict is always shown as text elsewhere.
// Meaning: the green hem is the flatline the monitor alarmed on; the wraith is
// that alarm's voice. RETAIN: she rises with alarm-red eyes. SUPPRESS: she sinks
// back below the flatline and fades. Hidden: nothing is rendered.
//
// Self-contained for reuse: explicit props only, no app state, colours from the
// theme.css tokens (--ecg, --wraith, --alarm, --alarm-glow, --ecg-glow).

import { useId, type CSSProperties } from "react";
import "./BansheeFigure.css";

export type BansheePose = "rise" | "sink" | "hidden";

export interface BansheeFigureProps {
  pose: BansheePose;
  /** Static poses only: no rise/sink transition, final pose shown directly. */
  reducedMotion: boolean;
  className?: string;
  /** Figure height (number = px, or any CSS length). Defaults to filling its container's height. */
  size?: number | string;
}

/** Veil outline. The bottom runs well below the hem (y = 250) and is clipped there. */
const VEIL =
  "M100 16 C126 16 142 40 143 70 C144 94 152 110 165 130 C181 156 186 206 190 400 L10 400 " +
  "C14 206 19 156 35 130 C48 110 56 94 57 70 C58 40 74 16 100 16 Z";
/** Faint cloth folds. */
const FOLDS = [
  "M70 128 C64 170 58 210 54 250",
  "M100 120 C101 170 99 210 100 250",
  "M130 128 C137 170 143 210 147 250",
];
const HEM_Y = 250;

export function BansheeFigure({ pose, reducedMotion, className, size }: BansheeFigureProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  if (pose === "hidden") return null;

  const classes = ["banshee", reducedMotion ? "banshee--static" : "banshee--animated", className]
    .filter(Boolean)
    .join(" ");
  const style: CSSProperties | undefined =
    size === undefined ? undefined : ({ "--banshee-h": typeof size === "number" ? `${size}px` : size } as CSSProperties);
  const clip = `banshee-clip-${uid}`;
  const cloth = `banshee-cloth-${uid}`;
  const fade = `banshee-fade-${uid}`;
  const hem = `banshee-hem-${uid}`;
  const hollow = `banshee-hollow-${uid}`;

  return (
    <div className={classes} data-pose={pose} style={style} aria-hidden="true">
      <svg className="banshee-svg" viewBox="0 0 200 262" focusable="false" aria-hidden="true">
        <defs>
          <clipPath id={clip}>
            <rect x="-20" y="-200" width="240" height={HEM_Y + 200} />
          </clipPath>
          {/* Torn cloth edge: static displacement, never animated. */}
          <filter id={cloth} x="-15%" y="-10%" width="130%" height="125%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035 0.06" numOctaves="2" seed="7" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G" result="d" />
            <feGaussianBlur in="d" stdDeviation="1.1" />
          </filter>
          {/* Fades the veil out toward the hem, in user space (the path runs below the clip). */}
          <linearGradient id={fade} gradientUnits="userSpaceOnUse" x1="0" y1="16" x2="0" y2={HEM_Y}>
            <stop offset="0" className="banshee-stop-top" />
            <stop offset="0.75" className="banshee-stop-mid" />
            <stop offset="1" className="banshee-stop-low" />
          </linearGradient>
          {/* Hollow of the hood: darkness that softens toward the cloth. */}
          <radialGradient id={hollow} cx="0.5" cy="0.45" r="0.55">
            <stop offset="0" className="banshee-hollow-stop" />
            <stop offset="0.7" className="banshee-hollow-stop" />
            <stop offset="1" className="banshee-hollow-stop banshee-hollow-stop--clear" />
          </radialGradient>
          {/* The flatline fades in and out at its ends so it reads as part of the trace. */}
          <linearGradient id={hem} gradientUnits="userSpaceOnUse" x1="-140" y1="0" x2="214" y2="0">
            <stop offset="0" className="banshee-hem-stop banshee-hem-stop--clear" />
            <stop offset="0.35" className="banshee-hem-stop" />
            <stop offset="0.92" className="banshee-hem-stop" />
            <stop offset="1" className="banshee-hem-stop banshee-hem-stop--clear" />
          </linearGradient>
        </defs>

        <g clipPath={`url(#${clip})`}>
          <g className="banshee-veil">
            <path className="banshee-shroud" d={VEIL} fill={`url(#${fade})`} filter={`url(#${cloth})`} />
            {FOLDS.map((d) => (
              <path key={d} className="banshee-fold" d={d} />
            ))}
            <ellipse className="banshee-face" cx="100" cy="78" rx="27" ry="34" fill={`url(#${hollow})`} />
            <ellipse className="banshee-eye" cx="89" cy="70" rx="5.5" ry="3" transform="rotate(12 89 70)" />
            <ellipse className="banshee-eye" cx="111" cy="70" rx="5.5" ry="3" transform="rotate(-12 111 70)" />
            <ellipse className="banshee-mouth" cx="100" cy="95" rx="4.5" ry="9" />
          </g>
        </g>

        {/* The hem: the ECG flatline, running past the veil on both sides. */}
        <line className="banshee-hem" x1="-140" y1={HEM_Y} x2="214" y2={HEM_Y} stroke={`url(#${hem})`} />
      </svg>
    </div>
  );
}
