import { describe, expect, it } from "vitest";
import { AudioEngine } from "../AudioEngine";

// Minimal hand-written stand-in for the Web Audio API, enough to observe the graph.
class FakeParam {
  value = 0;
  setValueAtTime(v: number) {
    this.value = v;
    return this;
  }
  linearRampToValueAtTime() {
    return this;
  }
  exponentialRampToValueAtTime() {
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}

class FakeNode {
  outputs: unknown[] = [];
  connect(n: unknown) {
    this.outputs.push(n);
    return n;
  }
  disconnect() {
    this.outputs = [];
  }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeOsc extends FakeNode {
  type = "sine";
  frequency = new FakeParam();
  started = false;
  stopped = false;
  onended: (() => void) | null = null;
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
}

class FakeContext {
  state: "suspended" | "running" = "suspended";
  currentTime = 0;
  destination = new FakeNode();
  gains: FakeGain[] = [];
  oscs: FakeOsc[] = [];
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

  it("alarm tone schedules a 3 + 2 burst of 523 Hz pulses and wail one oscillator", async () => {
    const { engine, contexts } = setup();
    await engine.unlock();
    engine.playAlarmTone();
    const ctx = must(contexts[0]);
    expect(ctx.oscs).toHaveLength(5);
    expect(ctx.oscs.every((o) => o.started && o.frequency.value === 523)).toBe(true);
    engine.playWail();
    expect(ctx.oscs).toHaveLength(6);
    expect(must(ctx.oscs[5]).type).toBe("sawtooth");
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
