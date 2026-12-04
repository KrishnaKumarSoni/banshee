// Audio_Engine: all sound is synthesized with the Web Audio API. No audio files.
// Graph: sources -> voiceGain -> masterGain -> destination (design "AudioEngine").
// This is the minimal version from task 1.4: playAlarmTone() and playWail() are
// short placeholder beeps. Full synthesis arrives in task 11.1.
//
// The engine never decides when to wail. Callers gate playWail() on RETAIN (Req 10.4).

/** "locked": not unlocked yet. "ready": context running. "unavailable": no Web Audio. */
export type AudioStatus = "locked" | "ready" | "unavailable";

/** Returns a new AudioContext, or null when Web Audio is not available. */
export type ContextFactory = () => AudioContext | null;

const MASTER_LEVEL = 0.8;
const VOICE_LEVEL = 0.5;

/** Placeholder alarm: one 3 + 2 burst of 150 ms pulses at 523 Hz (C5). */
const ALARM_FREQ_HZ = 523;
const ALARM_PULSE_S = 0.15;
const ALARM_PULSE_STARTS_S = [0, 0.25, 0.5, 1.0, 1.25];

/** Placeholder wail: one sawtooth glide 220 -> 880 -> 330 Hz, about 1.2 s. */
const WAIL_LOW_HZ = 220;
const WAIL_PEAK_HZ = 880;
const WAIL_END_HZ = 330;
const WAIL_RISE_S = 0.4;
const WAIL_TOTAL_S = 1.2;

/** Envelope attack/release in seconds, avoids clicks. */
const RAMP_S = 0.02;

function defaultContextFactory(): AudioContext | null {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private readonly active = new Set<AudioScheduledSourceNode>();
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

  /** Stops every scheduled or playing source (Req 10.6). */
  stopAll(): void {
    for (const node of this.active) {
      try {
        node.stop();
      } catch {
        // Already stopped.
      }
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.active.clear();
  }

  /** Placeholder monitor alarm tone: one 3 + 2 burst. */
  playAlarmTone(): void {
    const ctx = this.readyContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.01;
    for (const offset of ALARM_PULSE_STARTS_S) {
      const start = t0 + offset;
      const stop = start + ALARM_PULSE_S;
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.setValueAtTime(ALARM_FREQ_HZ, start);
      this.startVoice(ctx, osc, start, stop, 0.35);
    }
  }

  /** Placeholder Banshee_Wail: one sawtooth glide. Callers play it only on RETAIN. */
  playWail(): void {
    const ctx = this.readyContext();
    if (!ctx) return;
    const start = ctx.currentTime + 0.01;
    const stop = start + WAIL_TOTAL_S;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(WAIL_LOW_HZ, start);
    osc.frequency.exponentialRampToValueAtTime(WAIL_PEAK_HZ, start + WAIL_RISE_S);
    osc.frequency.exponentialRampToValueAtTime(WAIL_END_HZ, stop);
    this.startVoice(ctx, osc, start, stop, 0.3);
  }

  private readyContext(): AudioContext | null {
    if (this._status !== "ready" || !this.ctx || !this.voiceGain) return null;
    return this.ctx;
  }

  /** osc -> envelope -> voiceGain, with a short attack/release envelope. */
  private startVoice(
    ctx: AudioContext,
    osc: OscillatorNode,
    start: number,
    stop: number,
    level: number,
  ): void {
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(level, start + RAMP_S);
    env.gain.setValueAtTime(level, stop - RAMP_S);
    env.gain.linearRampToValueAtTime(0, stop);
    osc.connect(env);
    env.connect(this.voiceGain as GainNode);
    this.active.add(osc);
    osc.onended = () => {
      this.active.delete(osc);
      try {
        env.disconnect();
      } catch {
        // Already disconnected.
      }
    };
    osc.start(start);
    osc.stop(stop);
  }
}

/** The app-wide Audio_Engine. One AudioContext per session. */
export const audioEngine = new AudioEngine();
