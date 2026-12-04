import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ALARM_FREQ_HZ,
  ALARM_PERIOD_S,
  ALARM_PULSE_S,
  AudioEngine,
  FORMANTS_EE_HZ,
  REVERB_SECONDS,
  WAIL_END_HZ,
  WAIL_LOW_HZ,
  WAIL_PEAK_HZ,
} from "../AudioEngine";

// Minimal hand-written stand-in for the Web Audio API, enough to observe the graph.
type ParamEvent = { kind: "set" | "linear" | "exp"; value: number; time: number };
class FakeParam {
  value = 0;
  events: ParamEvent[] = [];
  setValueAtTime(v: number, time = 0) {
    this.value = v;
    this.events.push({ kind: "set", value: v, time });
    return this;
  }
  linearRampToValueAtTime(v: number, time = 0) {
    this.events.push({ kind: "linear", value: v, time });
    return this;
  }
  exponentialRampToValueAtTime(v: number, time = 0) {
    this.events.push({ kind: "exp", value: v, time });
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}

class FakeNode {
  outputs: unknown[] = [];
  disconnected = 0;
  connect(n: unknown) {
    this.outputs.push(n);
    return n;
  }
  disconnect() {
    this.outputs = [];
    this.disconnected++;
  }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeOsc extends FakeNode {
  type = "sine";
  frequency = new FakeParam();
  detune = new FakeParam();
  wave: unknown = null;
  started = false;
  stopped = false;
  startAt = -1;
  stopAt = -1;
  onended: (() => void) | null = null;
  setPeriodicWave(w: unknown) {
    this.wave = w;
    this.type = "custom";
  }
  start(t = 0) {
    this.started = true;
    this.startAt = t;
  }
  stop(t?: number) {
    if (t === undefined) this.stopped = true;
    else this.stopAt = t;
  }
}

class FakeFilter extends FakeNode {
  type = "lowpass";
  frequency = new FakeParam();
  Q = new FakeParam();
}

class FakeConvolver extends FakeNode {
  buffer: FakeBuffer | null = null;
}

class FakeCompressor extends FakeNode {
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
}

class FakeBuffer {
  channels: Float32Array[];
  constructor(
    public numberOfChannels: number,
    public length: number,
    public sampleRate: number,
  ) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(ch: number) {
    return must(this.channels[ch]);
  }
}

class FakeContext {
  state: "suspended" | "running" = "suspended";
  currentTime = 0;
  sampleRate = 1000;
  destination = new FakeNode();
  gains: FakeGain[] = [];
  oscs: FakeOsc[] = [];
  filters: FakeFilter[] = [];
  convolvers: FakeConvolver[] = [];
  compressors: FakeCompressor[] = [];
  buffers: FakeBuffer[] = [];
  waves: { real: Float32Array; imag: Float32Array }[] = [];
  resumeCalls = 0;
  async resume() {
    this.resumeCalls++;
    this.state = "running";
  }
  createGain() {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createOscillator() {
    const o = new FakeOsc();
    this.oscs.push(o);
    return o;
  }
  createBiquadFilter() {
    const f = new FakeFilter();
    this.filters.push(f);
    return f;
  }
  createConvolver() {
    const c = new FakeConvolver();
    this.convolvers.push(c);
    return c;
  }
  createDynamicsCompressor() {
    const c = new FakeCompressor();
    this.compressors.push(c);
    return c;
  }
  createBuffer(channels: number, length: number, rate: number) {
    const b = new FakeBuffer(channels, length, rate);
    this.buffers.push(b);
    return b;
  }
  createPeriodicWave(real: Float32Array, imag: Float32Array) {
    const w = { real, imag };
    this.waves.push(w);
    return w;
  }
}

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("missing");
  return v;
}

function setup() {
  const contexts: FakeContext[] = [];
  const engine = new AudioEngine(() => {
    const c = new FakeContext();
    contexts.push(c);
    return c as unknown as AudioContext;
  });
  return { engine, contexts };
}

describe("AudioEngine", () => {
  it("unlock creates one context, resumes it, and wires voiceGain -> masterGain -> destination", async () => {
    const { engine, contexts } = setup();
    expect(engine.status).toBe("locked");
    await engine.unlock();
    await engine.unlock();
    expect(contexts).toHaveLength(1);
    const ctx = must(contexts[0]);
    expect(ctx.resumeCalls).toBe(1);
    expect(engine.status).toBe("ready");
    const master = must(ctx.gains[0]);
    const voice = must(ctx.gains[1]);
    expect(voice.outputs).toEqual([master]);
    expect(master.outputs).toEqual([ctx.destination]);
    expect(master.gain.value).toBe(0.8);
  });

  it("setMuted sets the master gain to 0 and back, including before unlock", async () => {
    const { engine, contexts } = setup();
    engine.setMuted(true);
    expect(engine.muted).toBe(true);
    await engine.unlock();
    const master = must(must(contexts[0]).gains[0]);
    expect(master.gain.value).toBe(0);
    engine.setMuted(false);
    expect(master.gain.value).toBe(0.8);
  });

  it("plays nothing before unlock", () => {
    const { engine, contexts } = setup();
    engine.playAlarmTone();
    engine.playWail();
    expect(contexts).toHaveLength(0);
  });

  it("stopAll stops every playing source", async () => {
    const { engine, contexts } = setup();
    await engine.unlock();
    engine.playAlarmTone();
    engine.playWail();
    const ctx = must(contexts[0]);
    ctx.oscs.forEach((o) => (o.stopped = false));
    engine.stopAll();
    expect(ctx.oscs.every((o) => o.stopped)).toBe(true);
  });

  it("is a no-op and reports unavailable when Web Audio is missing", async () => {
    const engine = new AudioEngine(() => null);
    await engine.unlock();
    expect(engine.status).toBe("unavailable");
    expect(() => {
      engine.playAlarmTone();
      engine.playWail();
      engine.setMuted(true);
      engine.stopAll();
    }).not.toThrow();
    expect(engine.status).toBe("unavailable");
  });

  it("reports unavailable when the context constructor throws", async () => {
    const engine = new AudioEngine(() => {
      throw new Error("blocked");
    });
    await engine.unlock();
    expect(engine.status).toBe("unavailable");
  });

  it("default factory reports unavailable in Node, where AudioContext is absent", async () => {
    const engine = new AudioEngine();
    await engine.unlock();
    expect(engine.status).toBe("unavailable");
  });
});

async function ready() {
  const { engine, contexts } = setup();
  await engine.unlock();
  return { engine, ctx: must(contexts[0]) };
}

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

describe("AudioEngine alarm tone", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("schedules 10 pulses of 150 ms at 523 Hz in a 3 + 2 + 3 + 2 pattern", async () => {
    const { engine, ctx } = await ready();
    engine.playAlarmTone();
    expect(ctx.oscs).toHaveLength(10);
    const starts = ctx.oscs.map((o) => o.startAt);
    const t0 = must(starts[0]);
    const rel = starts.map((s) => Math.round((s - t0) * 1000) / 1000);
    expect(rel).toEqual([0, 0.25, 0.5, 1.0, 1.25, 1.75, 2.0, 2.25, 2.75, 3.0]);
    for (const o of ctx.oscs) {
      expect(close(o.stopAt - o.startAt, ALARM_PULSE_S)).toBe(true);
      expect(o.frequency.value).toBe(ALARM_FREQ_HZ);
      expect(o.started).toBe(true);
    }
    // Gaps between pulse onsets: 0.25 inside a group, 0.5 between groups (3 + 2 grouping).
    const gaps = rel.slice(1).map((s, i) => Math.round((s - must(rel[i])) * 100) / 100);
    expect(gaps).toEqual([0.25, 0.25, 0.5, 0.25, 0.5, 0.25, 0.25, 0.5, 0.25]);
  });

  it("uses a waveform with the fundamental plus harmonics 2x-4x at decreasing gain", async () => {
    const { engine, ctx } = await ready();
    engine.playAlarmTone();
    const wave = must(ctx.waves[0]);
    const amps = Array.from(wave.imag).slice(1);
    expect(amps).toHaveLength(4);
    expect(amps.every((a, i) => i === 0 || a < must(amps[i - 1]))).toBe(true);
    expect(ctx.oscs.every((o) => o.wave === wave)).toBe(true);
  });

  it("repeats the burst after a 2.5 s silence and stops repeating on stopAll", async () => {
    vi.useFakeTimers();
    const { engine, ctx } = await ready();
    engine.playAlarmTone({ maxBursts: 3 });
    expect(ctx.oscs).toHaveLength(10);
    ctx.currentTime = 5.6;
    vi.advanceTimersByTime(ALARM_PERIOD_S * 1000);
    expect(ctx.oscs).toHaveLength(20);
    const secondStart = must(ctx.oscs[10]).startAt;
    const firstEnd = must(ctx.oscs[9]).stopAt;
    expect(close(secondStart - firstEnd, 2.5)).toBe(true);
    engine.stopAll();
    vi.advanceTimersByTime(60_000);
    expect(ctx.oscs).toHaveLength(20);
    expect(ctx.oscs.every((o) => o.stopped)).toBe(true);
  });

  it("playWail cancels the bursts that have not started", async () => {
    vi.useFakeTimers();
    const { engine, ctx } = await ready();
    engine.playAlarmTone();
    engine.playWail();
    const count = ctx.oscs.length;
    vi.advanceTimersByTime(60_000);
    expect(ctx.oscs).toHaveLength(count);
  });

  it("stopAlarmTone stops the alarm but leaves the wail", async () => {
    const { engine, ctx } = await ready();
    engine.playWail();
    const wailOscs = [...ctx.oscs];
    engine.playAlarmTone();
    const alarmOscs = ctx.oscs.slice(wailOscs.length);
    engine.stopAlarmTone();
    expect(alarmOscs.every((o) => o.stopped)).toBe(true);
    expect(wailOscs.some((o) => o.stopped)).toBe(false);
  });
});

describe("AudioEngine Banshee_Wail", () => {
  it("uses 3 detuned sawtooths gliding 220 -> 880 -> 330 Hz", async () => {
    const { engine, ctx } = await ready();
    engine.playWail();
    const saws = ctx.oscs.filter((o) => o.type === "sawtooth");
    expect(saws).toHaveLength(3);
    expect(saws.map((o) => must(o.detune.events[0]).value)).toEqual([-12, 0, 9]);
    for (const o of saws) {
      const ev = o.frequency.events;
      expect(must(ev[0])).toMatchObject({ kind: "set", value: WAIL_LOW_HZ });
      const ramps = ev.filter((e) => e.kind === "exp").map((e) => e.value);
      expect(ramps).toEqual([WAIL_PEAK_HZ, WAIL_END_HZ]);
    }
  });

  it("adds a 5.5 Hz vibrato on detune, formant bandpasses shifting ah -> ee, and reverb", async () => {
    const { engine, ctx } = await ready();
    engine.playWail();
    const lfo = must(ctx.oscs.find((o) => o.type === "sine"));
    expect(lfo.frequency.value).toBe(5.5);
    const depth = ctx.gains.find((g) => lfo.outputs.includes(g));
    const saws = ctx.oscs.filter((o) => o.type === "sawtooth");
    expect(saws.every((o) => must(depth).outputs.includes(o.detune))).toBe(true);

    expect(ctx.filters).toHaveLength(3);
    expect(ctx.filters.every((f) => f.type === "bandpass")).toBe(true);
    expect(ctx.filters.map((f) => must(f.frequency.events[0]).value)).toEqual([800, 1150, 2900]);
    expect(ctx.filters.map((f) => must(f.frequency.events.find((e) => e.kind === "exp")).value)).toEqual(
      FORMANTS_EE_HZ,
    );

    const verb = must(ctx.convolvers[0]);
    expect(verb.buffer).toBe(ctx.buffers[0]);
  });

  it("builds the reverb impulse at unlock from seeded noise, identical across sessions", async () => {
    const a = await ready();
    const b = await ready();
    const ir = must(a.ctx.buffers[0]);
    expect(a.ctx.buffers).toHaveLength(1);
    expect(ir.numberOfChannels).toBe(2);
    expect(ir.length).toBe(Math.round(a.ctx.sampleRate * REVERB_SECONDS));
    expect(ir.getChannelData(0)).toEqual(must(b.ctx.buffers[0]).getChannelData(0));
    expect(ir.getChannelData(0)).not.toEqual(ir.getChannelData(1));
    // Decays: the tail is much quieter than the head.
    const peak = (xs: Float32Array) => xs.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    const d = ir.getChannelData(0);
    expect(peak(d.subarray(d.length - 100))).toBeLessThan(peak(d.subarray(0, 100)) / 100);
  });

  it("stopAll stops the wail sources and disconnects its reverb", async () => {
    const { engine, ctx } = await ready();
    engine.playWail();
    engine.stopAll();
    expect(ctx.oscs.every((o) => o.stopped)).toBe(true);
    expect(must(ctx.convolvers[0]).disconnected).toBeGreaterThan(0);
    expect(ctx.filters.every((f) => f.disconnected > 0)).toBe(true);
  });

  it("routes every voice through a limiter in front of voiceGain", async () => {
    const { engine, ctx } = await ready();
    const voice = must(ctx.gains[1]);
    const limiter = must(ctx.compressors[0]);
    expect(limiter.outputs).toEqual([voice]);
    engine.playAlarmTone();
    engine.playWail();
    const intoLimiter = ctx.gains.filter((g) => g.outputs.includes(limiter));
    expect(intoLimiter.length).toBeGreaterThan(0);
    expect(ctx.gains.filter((g) => g.outputs.includes(voice))).toHaveLength(0);
  });

  it("muted keeps the master gain at 0 while sounds are scheduled", async () => {
    const { engine, ctx } = await ready();
    engine.setMuted(true);
    engine.playAlarmTone();
    engine.playWail();
    expect(must(ctx.gains[0]).gain.value).toBe(0);
  });
});
