// Audio_Engine: all sound is synthesized with the Web Audio API. No audio files (Req 10.1).
// Graph: sources -> voice nodes -> bus (limiter) -> voiceGain -> masterGain -> destination
// (design "AudioEngine"). Muted means masterGain.gain = 0.
//
// The engine never decides when to wail. Callers gate playWail() on RETAIN (Req 10.4).

/** "locked": not unlocked yet. "ready": context running. "unavailable": no Web Audio. */
export type AudioStatus = "locked" | "ready" | "unavailable";

/** Returns a new AudioContext, or null when Web Audio is not available. */
export type ContextFactory = () => AudioContext | null;

/** Optional settings for playAlarmTone(). Existing callers pass nothing. */
export interface AlarmToneOptions {
  /** Bursts to play before the tone stops by itself. Default ALARM_DEFAULT_BURSTS. */
  maxBursts?: number;
}

const MASTER_LEVEL = 0.8;
const VOICE_LEVEL = 0.5;

// ── Monitor alarm tone (IEC 60601-1-8-style high-priority burst, Req 10.2) ──
export const ALARM_FREQ_HZ = 523;
export const ALARM_PULSE_S = 0.15;
/** Silence between pulses inside a group, and between groups. */
const ALARM_PULSE_GAP_S = 0.1;
const ALARM_GROUP_GAP_S = 0.35;
/** 10 pulses: 3 + 2, then 3 + 2 again. */
const ALARM_GROUPS = [3, 2, 3, 2];
/** Relative amplitudes of the fundamental and harmonics 2x, 3x, 4x. */
const ALARM_HARMONICS = [1, 0.5, 0.33, 0.25];
const ALARM_PULSE_LEVEL = 0.3;
/** Silence from the end of one burst to the start of the next (IEC interburst interval). */
export const ALARM_INTERBURST_S = 2.5;
/**
 * Default bursts per playAlarmTone() call. The engine cannot see the end of the
 * alarm phase on a SUPPRESS verdict, so the repetition is bounded; stopAll() and
 * stopAlarmTone() end it earlier, and playWail() cancels the bursts not yet started.
 */
export const ALARM_DEFAULT_BURSTS = 2;
/** Schedule the next burst this long before it is due. */
const ALARM_LOOKAHEAD_S = 0.2;

/** Onset of each pulse relative to the burst start, in seconds. */
export const ALARM_PULSE_OFFSETS_S: readonly number[] = (() => {
  const out: number[] = [];
  let t = 0;
  ALARM_GROUPS.forEach((count, g) => {
    if (g > 0) t += ALARM_GROUP_GAP_S - ALARM_PULSE_GAP_S;
    for (let i = 0; i < count; i++) {
      out.push(round3(t));
      t += ALARM_PULSE_S + ALARM_PULSE_GAP_S;
    }
  });
  return out;
})();
export const ALARM_BURST_S = round3(
  (ALARM_PULSE_OFFSETS_S[ALARM_PULSE_OFFSETS_S.length - 1] ?? 0) + ALARM_PULSE_S,
);
/** Start-to-start time of consecutive bursts. */
export const ALARM_PERIOD_S = round3(ALARM_BURST_S + ALARM_INTERBURST_S);

// ── Banshee_Wail (Req 10.3) ──
export const WAIL_DETUNE_CENTS = [-12, 0, 9];
export const WAIL_LOW_HZ = 220;
export const WAIL_PEAK_HZ = 880;
export const WAIL_END_HZ = 330;
const WAIL_RISE_S = 1.2;
const WAIL_HOLD_S = 1.5;
const WAIL_FALL_S = 1.3;
const WAIL_TOTAL_S = WAIL_RISE_S + WAIL_HOLD_S + WAIL_FALL_S;
const WAIL_ATTACK_S = 0.15;
const WAIL_RELEASE_S = 0.4;
const WAIL_OSC_LEVEL = 0.18;
const VIBRATO_HZ = 5.5;
const VIBRATO_CENTS = 25;
/** Formant bandpasses: "ah" at the start, "ee" at the peak. */
export const FORMANTS_AH = [
  { hz: 800, q: 8, gain: 1 },
  { hz: 1150, q: 6, gain: 0.7 },
  { hz: 2900, q: 10, gain: 0.35 },
];
export const FORMANTS_EE_HZ = [270, 2300, 3000];
const WAIL_DRY = 0.6;
const WAIL_WET = 0.4;
/** Reverb impulse response: seeded stereo noise with exponential decay. */
export const REVERB_SECONDS = 2.5;
export const REVERB_SEED = 0x0b4e5ee;

/** Envelope attack/release in seconds, avoids clicks. */
const RAMP_S = 0.02;

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/** mulberry32: small seeded PRNG local to the audio module. Returns values in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fills a 2.5 s stereo impulse response: seeded noise × exp decay (about -60 dB at the end). */
export function createImpulseResponse(ctx: BaseAudioContext, seed = REVERB_SEED): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.round(rate * REVERB_SECONDS));
  const buffer = ctx.createBuffer(2, length, rate);
  const rand = seededRandom(seed);
  const decay = Math.log(1000) / REVERB_SECONDS;
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (rand() * 2 - 1) * Math.exp((-decay * i) / rate);
    }
  }
  return buffer;
}

function defaultContextFactory(): AudioContext | null {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

type SoundKind = "alarm" | "wail";

/** One scheduled sound: its sources (stopped) and helper nodes (disconnected). */
interface Sound {
  kind: SoundKind;
  sources: Set<AudioScheduledSourceNode>;
  nodes: AudioNode[];
}

function safeStop(node: AudioScheduledSourceNode): void {
  try {
    node.stop();
  } catch {
    // Already stopped.
  }
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // Already disconnected.
  }
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  /** Entry point for every voice: a limiter in front of voiceGain, or voiceGain itself. */
  private bus: AudioNode | null = null;
  private impulse: AudioBuffer | null = null;
  private readonly sounds = new Set<Sound>();
  private alarmTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly createContext: ContextFactory;
  private _muted = false;
  private _status: AudioStatus = "locked";

  constructor(createContext: ContextFactory = defaultContextFactory) {
    this.createContext = createContext;
  }

  get muted(): boolean {
    return this._muted;
  }

  get status(): AudioStatus {
    return this._status;
  }

  /**
   * Creates the single AudioContext on first call, resumes it otherwise (Req 1.2).
   * Call from the "Enter the ward" click handler: the context is created
   * synchronously inside the user gesture. Never rejects.
   */
  async unlock(): Promise<void> {
    if (this._status === "unavailable") return;
    if (!this.ctx) {
      let ctx: AudioContext | null = null;
      try {
        ctx = this.createContext();
      } catch {
        ctx = null;
      }
      if (!ctx) {
        this._status = "unavailable";
        return;
      }
      this.ctx = ctx;
      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this._muted ? 0 : MASTER_LEVEL;
      this.voiceGain = ctx.createGain();
      this.voiceGain.gain.value = VOICE_LEVEL;
      this.voiceGain.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);
      this.bus = this.createLimiter(ctx) ?? this.voiceGain;
      try {
        this.impulse = createImpulseResponse(ctx);
      } catch {
        this.impulse = null; // The wail then plays dry.
      }
    }
    if (this.ctx.state === "suspended") {
      try {
        await this.ctx.resume();
      } catch {
        // Browser refused to resume. Stay "locked" so a later gesture can retry.
        return;
      }
    }
    this._status = "ready";
  }

  /** masterGain.gain = muted ? 0 : 0.8 (Req 10.5). */
  setMuted(muted: boolean): void {
    this._muted = muted;
    if (!this.ctx || !this.masterGain) return;
    const gain = this.masterGain.gain;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(muted ? 0 : MASTER_LEVEL, now);
  }

  /** Stops every scheduled or playing source, its reverb tail and the alarm repetition (Req 10.6). */
  stopAll(): void {
    this.clearAlarmTimer();
    for (const sound of [...this.sounds]) this.silence(sound);
  }

  /** Stops the monitor alarm tone and its repetition, leaving any wail playing. Additive. */
  stopAlarmTone(): void {
    this.clearAlarmTimer();
    for (const sound of [...this.sounds]) if (sound.kind === "alarm") this.silence(sound);
  }

  /**
   * Monitor alarm tone (Req 10.2): a 10-pulse 3 + 2 + 3 + 2 burst of 150 ms pulses
   * at 523 Hz with harmonics 2x-4x, repeated after a 2.5 s interburst silence until
   * stopAll(), stopAlarmTone(), playWail() or `maxBursts` bursts. A new call restarts it.
   * The next burst is scheduled on the context clock by a timer just before it is due.
   */
  playAlarmTone(options: AlarmToneOptions = {}): void {
    const ctx = this.readyContext();
    if (!ctx) return;
    this.stopAlarmTone();
    const maxBursts = Math.max(1, options.maxBursts ?? ALARM_DEFAULT_BURSTS);
    const t0 = ctx.currentTime + 0.01;
    let wave: PeriodicWave | null = null;
    try {
      const real = new Float32Array(ALARM_HARMONICS.length + 1);
      const imag = new Float32Array(ALARM_HARMONICS.length + 1);
      ALARM_HARMONICS.forEach((a, i) => (imag[i + 1] = a));
      wave = ctx.createPeriodicWave(real, imag);
    } catch {
      wave = null; // Falls back to a plain sine fundamental.
    }

    const scheduleBurst = (index: number): void => {
      this.alarmTimer = null;
      if (this.ctx !== ctx || this._status !== "ready") return;
      const start = Math.max(t0 + index * ALARM_PERIOD_S, ctx.currentTime + 0.01);
      this.guard(() => this.scheduleAlarmBurst(ctx, start, wave));
      if (index + 1 >= maxBursts) return;
      const nextAt = t0 + (index + 1) * ALARM_PERIOD_S;
      const delayMs = Math.max(0, (nextAt - ALARM_LOOKAHEAD_S - ctx.currentTime) * 1000);
      this.alarmTimer = setTimeout(() => scheduleBurst(index + 1), delayMs);
    };
    scheduleBurst(0);
  }

  /**
   * Banshee_Wail (Req 10.3): three detuned sawtooths gliding 220 -> 880 Hz, holding
   * with vibrato, falling to 330 Hz, through "ah" -> "ee" formant bandpasses and a
   * seeded-noise reverb. Ends the alarm repetition (the burst already sounding
   * finishes). Callers play it only on RETAIN.
   */
  playWail(): void {
    const ctx = this.readyContext();
    if (!ctx) return;
    this.clearAlarmTimer();
    this.guard(() => this.scheduleWail(ctx));
  }

  private readyContext(): AudioContext | null {
    if (this._status !== "ready" || !this.ctx || !this.bus) return null;
    return this.ctx;
  }

  /** A sound that fails to build (partial Web Audio support) is dropped, never thrown into the UI. */
  private guard(build: () => void): void {
    try {
      build();
    } catch {
      // Leave the app silent rather than broken.
    }
  }

  private createLimiter(ctx: AudioContext): AudioNode | null {
    if (typeof ctx.createDynamicsCompressor !== "function") return null;
    try {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 6;
      comp.ratio.value = 12;
      comp.attack.value = 0.003;
      comp.release.value = 0.25;
      comp.connect(this.voiceGain as GainNode);
      return comp;
    } catch {
      return null;
    }
  }

  private newSound(kind: SoundKind): Sound {
    const sound: Sound = { kind, sources: new Set(), nodes: [] };
    this.sounds.add(sound);
    return sound;
  }

  /** Registers a source; when the last source of a sound ends, its helper nodes are disconnected. */
  private track(sound: Sound, src: AudioScheduledSourceNode): void {
    sound.sources.add(src);
    src.onended = () => {
      sound.sources.delete(src);
      safeDisconnect(src);
      if (sound.sources.size === 0) this.release(sound);
    };
  }

  private silence(sound: Sound): void {
    for (const src of sound.sources) {
      safeStop(src);
      safeDisconnect(src);
    }
    sound.sources.clear();
    this.release(sound);
  }

  private release(sound: Sound): void {
    sound.nodes.forEach(safeDisconnect);
    sound.nodes = [];
    this.sounds.delete(sound);
  }

  private clearAlarmTimer(): void {
    if (this.alarmTimer !== null) clearTimeout(this.alarmTimer);
    this.alarmTimer = null;
  }

  private scheduleAlarmBurst(ctx: AudioContext, t0: number, wave: PeriodicWave | null): void {
    const sound = this.newSound("alarm");
    for (const offset of ALARM_PULSE_OFFSETS_S) {
      const start = t0 + offset;
      const stop = start + ALARM_PULSE_S;
      const osc = ctx.createOscillator();
      if (wave) osc.setPeriodicWave(wave);
      else osc.type = "sine";
      osc.frequency.setValueAtTime(ALARM_FREQ_HZ, start);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(ALARM_PULSE_LEVEL, start + RAMP_S);
      env.gain.setValueAtTime(ALARM_PULSE_LEVEL, stop - RAMP_S);
      env.gain.linearRampToValueAtTime(0, stop);
      osc.connect(env);
      env.connect(this.bus as AudioNode);
      sound.nodes.push(env);
      this.track(sound, osc);
      osc.start(start);
      osc.stop(stop);
    }
  }

  private scheduleWail(ctx: AudioContext): void {
    const sound = this.newSound("wail");
    const bus = this.bus as AudioNode;
    const t0 = ctx.currentTime + 0.01;
    const tPeak = t0 + WAIL_RISE_S;
    const tHoldEnd = tPeak + WAIL_HOLD_S;
    const tEnd = t0 + WAIL_TOTAL_S;
    // Sources keep running through the reverb tail so the voice is released only after it.
    const tSourcesEnd = tEnd + (this.impulse ? REVERB_SECONDS : 0);

    // Amplitude envelope shared by the three voices.
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(1, t0 + WAIL_ATTACK_S);
    env.gain.setValueAtTime(1, tEnd - WAIL_RELEASE_S);
    env.gain.linearRampToValueAtTime(0, tEnd);
    sound.nodes.push(env);

    // Vibrato LFO, in cents on each oscillator's detune, only around the held peak.
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.setValueAtTime(VIBRATO_HZ, t0);
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t0);
    depth.gain.setValueAtTime(0, tPeak - 0.2);
    depth.gain.linearRampToValueAtTime(VIBRATO_CENTS, tPeak + 0.2);
    depth.gain.setValueAtTime(VIBRATO_CENTS, tHoldEnd);
    depth.gain.linearRampToValueAtTime(VIBRATO_CENTS * 0.4, tEnd);
    lfo.connect(depth);
    sound.nodes.push(depth);

    for (const cents of WAIL_DETUNE_CENTS) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.detune.setValueAtTime(cents, t0);
      osc.frequency.setValueAtTime(WAIL_LOW_HZ, t0);
      osc.frequency.exponentialRampToValueAtTime(WAIL_PEAK_HZ, tPeak);
      osc.frequency.setValueAtTime(WAIL_PEAK_HZ, tHoldEnd);
      osc.frequency.exponentialRampToValueAtTime(WAIL_END_HZ, tEnd);
      depth.connect(osc.detune);
      const level = ctx.createGain();
      level.gain.setValueAtTime(WAIL_OSC_LEVEL, t0);
      osc.connect(level);
      level.connect(env);
      sound.nodes.push(level);
      this.track(sound, osc);
      osc.start(t0);
      osc.stop(tEnd);
    }

    // Parallel formant bandpasses, "ah" shifting to "ee" by the peak.
    const voice = ctx.createGain();
    voice.gain.setValueAtTime(1, t0);
    sound.nodes.push(voice);
    FORMANTS_AH.forEach((f, i) => {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.setValueAtTime(f.q, t0);
      bp.frequency.setValueAtTime(f.hz, t0);
      bp.frequency.exponentialRampToValueAtTime(FORMANTS_EE_HZ[i] ?? f.hz, tPeak);
      const g = ctx.createGain();
      g.gain.setValueAtTime(f.gain, t0);
      env.connect(bp);
      bp.connect(g);
      g.connect(voice);
      sound.nodes.push(bp, g);
    });

    // Dry/wet mix into the limiter bus.
    const dry = ctx.createGain();
    dry.gain.setValueAtTime(this.impulse ? WAIL_DRY : 1, t0);
    voice.connect(dry);
    dry.connect(bus);
    sound.nodes.push(dry);
    if (this.impulse) {
      const verb = ctx.createConvolver();
      verb.buffer = this.impulse;
      const wet = ctx.createGain();
      wet.gain.setValueAtTime(WAIL_WET, t0);
      voice.connect(verb);
      verb.connect(wet);
      wet.connect(bus);
      sound.nodes.push(verb, wet);
    }

    this.track(sound, lfo);
    lfo.start(t0);
    lfo.stop(tSourcesEnd);
  }
}

/** The app-wide Audio_Engine. One AudioContext per session. */
export const audioEngine = new AudioEngine();
