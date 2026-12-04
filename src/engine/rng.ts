// Seeded_RNG: mulberry32. The only source of randomness in the engine (Req 10.10).
// Pure: the step function maps a state to (value, next state). The object wrapper
// keeps its state private, so two generators from the same seed give the same stream.

/** Normalise any number to an unsigned 32-bit seed. */
export function toSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 0;
  return Math.trunc(seed) >>> 0;
}

/** One mulberry32 step: returns a float in [0, 1) and the next state. */
export function mulberry32Step(state: number): { value: number; state: number } {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, state: next };
}

export interface SeededRng {
  /** Float in [0, 1). */
  next(): number;
  /** Float in [min, max). */
  uniform(min: number, max: number): number;
  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Standard normal sample (Box-Muller). */
  normal(): number;
}

export function createRng(seed: number): SeededRng {
  let state = toSeed(seed);
  const next = (): number => {
    const r = mulberry32Step(state);
    state = r.state;
    return r.value;
  };
  return {
    next,
    uniform: (min, max) => min + (max - min) * next(),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    normal: () => {
      // 1 - u keeps the log argument in (0, 1].
      const u1 = 1 - next();
      const u2 = next();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    },
  };
}
