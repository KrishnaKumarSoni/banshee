// Swarm (haunted-ward Req 9.4, 9.5, 11.3, 13.5; design "Swarm").
//
// Canvas ghosts flung from the stage edge at the ward monitor, dissolving on hit.
// Ghosts are spawned ONLY from `spawn`, which the Horde_View fills from a
// reported HordeProgress (hordeModel.foldProgress → lastSpawn). No spawn, no
// ghost. The live cap is enforced by hordeModel.ghostsToSpawn. A batch that
// contained a counterexample flashes alarm red.
//
// Under Reduced_Motion there is no canvas and no motion: a static progress bar
// plus the counters in the Horde_View carry the state.

import { useEffect, useRef } from "react";
import { ghostsToSpawn } from "../horde/hordeModel";
import { t } from "../strings";

export interface SwarmSpawn {
  /** Increments once per progress event; a new value spawns `count` ghosts. */
  seq: number;
  /** Ghosts requested by that event (hordeModel `lastSpawn`). */
  count: number;
  /** The event added a counterexample: these ghosts flash alarm red. */
  alarm: boolean;
}

export interface SwarmProps {
  spawn: SwarmSpawn | null;
  reducedMotion: boolean;
  /** Bar fill, 0..1, from reported attacks over budget (hordeFormat.progressFraction). */
  fraction: number;
  /** Text for the bar, e.g. "1,200 of 5,000 attacks". */
  progressText: string;
  /** Attacks represented by one ghost, for the legend. */
  attacksPerGhost: string;
}

interface Ghost {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Perpendicular sway amplitude (px) and phase. */
  sway: number;
  phase: number;
  born: number;
  /** Flight time (ms). */
  life: number;
  size: number;
  alarm: boolean;
}

const DISSOLVE_MS = 320;
const TRAIL_STEPS = 6;
/** Half-size of the target monitor drawn by CSS (.swarm-target). */
const TARGET_HALF_W = 170;
const TARGET_HALF_H = 56;

/** Deterministic visual jitter (mulberry32). Visual only; no engine use. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let z = a;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

const easeIn = (u: number): number => u * u * (1.6 - 0.6 * u);

function ghostAt(g: Ghost, u: number): { x: number; y: number } {
  const e = easeIn(Math.min(1, Math.max(0, u)));
  const dx = g.x1 - g.x0;
  const dy = g.y1 - g.y0;
  const len = Math.hypot(dx, dy) || 1;
  const s = Math.sin(g.phase + u * Math.PI * 2) * g.sway * (1 - e);
  return { x: g.x0 + dx * e + (-dy / len) * s, y: g.y0 + dy * e + (dx / len) * s };
}

export function Swarm({ spawn, reducedMotion, fraction, progressText, attacksPerGhost }: SwarmProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ghosts = useRef<Ghost[]>([]);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const frame = useRef<number | null>(null);
  const random = useRef(rng(0x0b5e55ed));
  const lastSeq = useRef<number | null>(null);
  const drawRef = useRef<() => void>(() => {});

  // Size the canvas to its stage.
  useEffect(() => {
    if (reducedMotion) return;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const fit = () => {
      const r = stage.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = { w: r.width, h: r.height, dpr };
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [reducedMotion]);

  // The render loop runs only while ghosts are alive.
  useEffect(() => {
    if (reducedMotion) {
      ghosts.current = [];
      return;
    }
    const draw = () => {
      frame.current = null;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d") ?? null;
      const now = performance.now();
      ghosts.current = ghosts.current.filter((g) => now - g.born < g.life + DISSOLVE_MS);
      if (ctx && canvas) {
        const { w, h, dpr } = size.current;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.globalCompositeOperation = "lighter";
        for (const g of ghosts.current) drawGhost(ctx, g, now);
        ctx.globalCompositeOperation = "source-over";
      }
      if (ghosts.current.length > 0) frame.current = requestAnimationFrame(draw);
    };
    drawRef.current = () => {
      if (frame.current === null) frame.current = requestAnimationFrame(draw);
    };
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      drawRef.current = () => {};
    };
  }, [reducedMotion]);

  // Spawn from reported progress only.
  useEffect(() => {
    if (spawn === null) {
      lastSeq.current = null;
      ghosts.current = [];
      return;
    }
    if (lastSeq.current === spawn.seq) return;
    lastSeq.current = spawn.seq;
    if (reducedMotion) return;
    const n = ghostsToSpawn(spawn.count, ghosts.current.length);
    if (n <= 0) return;
    const { w, h } = size.current;
    if (!(w > 0 && h > 0)) return;
    const r = random.current;
    const now = performance.now();
    const cx = w / 2;
    const cy = h / 2;
    for (let i = 0; i < n; i++) {
      const edge = Math.floor(r() * 4);
      const along = r();
      const x0 = edge === 0 ? -12 : edge === 1 ? w + 12 : along * w;
      const y0 = edge === 2 ? -12 : edge === 3 ? h + 12 : along * h;
      ghosts.current.push({
        x0,
        y0,
        x1: cx + (r() * 2 - 1) * TARGET_HALF_W * 0.85,
        y1: cy + (r() * 2 - 1) * TARGET_HALF_H * 0.7,
        sway: 10 + r() * 26,
        phase: r() * Math.PI * 2,
        // Stagger births across ~200 ms so a batch reads as a stream, not a pop.
        born: now + r() * 200,
        life: 900 + r() * 700,
        size: 3 + r() * 3.5,
        alarm: spawn.alarm,
      });
    }
    drawRef.current();
  }, [spawn, reducedMotion]);

  const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10;

  return (
    <div className="swarm" data-reduced={reducedMotion ? "true" : "false"}>
      {reducedMotion ? null : (
        <div className="swarm-stage" ref={stageRef}>
          <div className="swarm-target" aria-hidden="true">
            <svg className="swarm-target-trace" viewBox="0 0 300 60" preserveAspectRatio="none">
              <path d="M0 30 H300" />
            </svg>
            <span className="swarm-target-label">{t("horde.swarm.target")}</span>
          </div>
          <canvas
            ref={canvasRef}
            className="swarm-canvas"
            role="img"
            aria-label={t("horde.swarm.label", { n: attacksPerGhost })}
          />
          <span className="swarm-legend">{t("horde.swarm.legend", { n: attacksPerGhost })}</span>
        </div>
      )}
      <div className="swarm-bar-row">
        <div
          className="swarm-bar"
          role="progressbar"
          aria-label={t("horde.progressLabel")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-valuetext={progressText}
        >
          <div className="swarm-bar-fill" style={{ transform: `scaleX(${pct / 100})` }} />
        </div>
        <span className="swarm-bar-text num">{progressText}</span>
      </div>
    </div>
  );
}

function drawGhost(ctx: CanvasRenderingContext2D, g: Ghost, now: number): void {
  const age = now - g.born;
  if (age < 0) return;
  const rgb = g.alarm ? "255, 31, 46" : "233, 230, 242";
  if (age >= g.life) {
    // Dissolve: a faint ring that widens and fades where the ghost hit.
    const d = (age - g.life) / DISSOLVE_MS;
    const p = ghostAt(g, 1);
    ctx.strokeStyle = `rgba(${rgb}, ${0.35 * (1 - d)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, g.size + d * 14, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }
  const u = age / g.life;
  const fadeIn = Math.min(1, age / 180);
  // Trail: earlier positions, smaller and dimmer.
  for (let k = TRAIL_STEPS; k >= 1; k--) {
    const uk = u - k * 0.022;
    if (uk < 0) continue;
    const p = ghostAt(g, uk);
    const a = 0.16 * (1 - k / (TRAIL_STEPS + 1)) * fadeIn;
    ctx.fillStyle = `rgba(${rgb}, ${a})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, g.size * (1 - k / (TRAIL_STEPS + 2)), 0, Math.PI * 2);
    ctx.fill();
  }
  const p = ghostAt(g, u);
  const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, g.size * 3);
  glow.addColorStop(0, `rgba(${rgb}, ${0.55 * fadeIn})`);
  glow.addColorStop(0.35, `rgba(${rgb}, ${0.18 * fadeIn})`);
  glow.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(p.x, p.y, g.size * 3, 0, Math.PI * 2);
  ctx.fill();
}
