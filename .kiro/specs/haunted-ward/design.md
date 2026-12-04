# Design Document

## Overview

`haunted-ward` is the Banshee UI: a static Vite + React + TypeScript (strict) app styled as an ICU bedside monitor in a haunted ward. It is a presentation layer over `alibi-engine`. Every verdict, Decision_Rule, Channel_Report, beat time, possession and metric comes from the engine API or from `benchmark.json`. The UI computes none of them.

### Design assumptions (headless, no questions asked)

- A1. **Display labels export.** alibi-engine Req 7.9 requires the engine to expose the two display labels but its design gives no export name. The UI imports `DISPLAY_LABELS: Record<Verdict, string>` from `src/engine/index.ts`. If the engine uses another name, the UI follows the engine (requirements Assumption 1).
- A2. **Engine imports.** The UI imports only from `src/engine/index.ts`: `decode`, `decide`, `naiveFilter`, `detectBeats`, `DISPLAY_LABELS`, `disconnect`, `noise`, `freeze`, `ghostPulse`, `GRID_POSSESSIONS`, `ATTACK_FAMILIES`, `computeMetrics`, `runHorde`, and the types `ProcessedRecord`, `Channel`, `EngineInput`, `Verdict`, `ChannelReport`, `DecisionRule`, `Explanation`, `HordeProgress`, `HordeResult`, `GhostParams`.
- A3. **`runHorde` yields with a macrotask** (`setTimeout(0)` or equivalent) between batches, so the worker can receive a stop message and `shouldCancel` sees it. If it yields only with microtasks, the stop fallback below still works.
- A4. **`benchmark.json` shape** follows alibi-engine Req 13.2-13.4. The UI parses it with a hand-written validator (`parseBenchmark`) and treats any shape mismatch as "missing" (Req 8.7).
- A5. **`computeMetrics` in the UI** is used only by the Horde summary, if at all. The grid shows metrics exactly as stored in `benchmark.json` and never recomputes them.

## Architecture

```mermaid
flowchart LR
  subgraph Static["public/ (relative paths)"]
    MAN[data/manifest.json]
    REC[data/&lt;id&gt;.json]
    BEN[results/benchmark.json]
  end
  subgraph Main["Main thread (React)"]
    DS[dataStore: fetch + decode + cache]
    AN[analysis: memoized decide / naiveFilter / detectBeats]
    APP[App reducer]
    VIEWS[Views]
    MON[MonitorCanvas rAF loop]
    AUD[AudioEngine]
  end
  subgraph W["Horde Web Worker"]
    HW[hordeWorker: fetch all records, decode, runHorde]
  end
  MAN --> DS
  REC --> DS
  DS --> AN --> VIEWS
  BEN --> VIEWS
  APP <--> VIEWS
  VIEWS --> MON
  VIEWS --> AUD
  VIEWS <-- postMessage --> HW
  REC --> HW
```

**Horde runs in a Web Worker.** The engine is pure TS with no DOM, so it is worker-safe. A worker keeps 50,000 attacks off the main thread, which makes Req 11 (100 ms input latency, 30 fps Swarm) hold regardless of batch timing. The worker fetches and decodes the 122 records itself, so no large data crosses `postMessage`.

### File layout

```
src/
  main.tsx              # mount, global CSS import
  App.tsx               # reducer, view switch, hotkeys, footer
  strings.ts            # ALL user-visible copy, each tagged
  scenes.ts             # Scene_Presets
  theme.css             # tokens (CSS custom properties)
  styles.css            # layout + components, hand-written
  data/
    dataStore.ts        # manifest + lazy record fetch/decode/cache
    benchmark.ts        # fetch + parseBenchmark validator
    analysis.ts         # memoized engine calls per (recordId, possessionKey)
    paths.ts            # relative URLs built from import.meta.env.BASE_URL
  ui/
    witness.ts          # witnessClass(), checkPhrase()
    gridModel.ts        # benchmark -> grid view model (pure, no formulas)
  audio/
    AudioEngine.ts      # Web Audio graph, mute, stopAll
  horde/
    hordeWorker.ts      # worker entry
    hordeClient.ts      # start/stop, message typing
  views/
    StartScreen.tsx
    WardView.tsx
    PossessionLab.tsx
    VerificationGrid.tsx
    HordeView.tsx
  components/
    MonitorCanvas.tsx   # canvas, one rAF loop
    BansheeFigure.tsx   # SVG wraith
    AlibiReport.tsx     # case file
    WitnessCard.tsx
    VerdictBanner.tsx
    RecordPicker.tsx
    PossessionControls.tsx
    VerdictMatrix.tsx   # 2x2 naive vs Banshee
    RecordStrip.tsx
    Swarm.tsx           # canvas ghosts, driven by HordeProgress
    HotkeyLegend.tsx
    Footer.tsx          # disclaimer + attribution + mute indicator
```

## Components and Interfaces

### Component tree

```
App
├─ StartScreen                      (view = "start")
└─ Shell                            (all other views)
   ├─ TopBar: wordmark, view tabs, mute indicator
   ├─ WardView                      (scenes 1-2)
   │  ├─ RecordPicker
   │  ├─ MonitorCanvas (clean record, beats, gaps, windows)
   │  ├─ ReplayControls (play/pause/restart, 1×/2×/3×/6×, Skip)
   │  ├─ AlarmIndicator "ASYSTOLE"
   │  ├─ AlibiReport → WitnessCard × n, rule, VerdictBanner, Expert label
   │  └─ BansheeFigure
   ├─ PossessionLab                 (scene 3)
   │  ├─ PossessionControls (channel, GRID_POSSESSIONS, start, strength, rate, jitter, seed + reroll)
   │  ├─ MonitorCanvas (possessed record, violet segment)
   │  ├─ VerdictMatrix (naive/Banshee × clean/possessed)
   │  ├─ WitnessCard (possessed channel)
   │  └─ Headline (real arrest silenced by naive filter)
   ├─ VerificationGrid              (scene 4a)
   │  ├─ MetricsTable, RecordStrip × 5, Tooltip, FN-sweep + veto cost, generatedAt
   │  └─ MissedTrueAlarmBanner (if any)
   ├─ HordeView                     (scene 4b)
   │  ├─ BudgetPicker (1k/10k/50k), seed, Unleash/Stop
   │  ├─ Counters (true alarms silenced = largest), per-family counts, P2 count, elapsed
   │  ├─ Swarm (or static bar under Reduced_Motion)
   │  └─ CounterexampleCard × n (opens Possession_Lab)
   ├─ HotkeyLegend (hideable)
   └─ Footer (disclaimer, PhysioNet attribution + ODC-By link)
```

### Key module interfaces

```ts
// data/dataStore.ts
loadManifest(): Promise<Manifest>
loadRecord(id: string): Promise<ProcessedRecord>   // fetch -> decode -> cache; rejects with RecordLoadError{id, reason}

// data/analysis.ts  (memoized by recordId + possessionKey)
analyse(rec: ProcessedRecord): Analysis
interface Analysis {
  verdict: Verdict; explanation: Explanation;        // from decide({recordId, channels})
  naive: ReturnType<typeof naiveFilter>;            // from naiveFilter(rec)
  beats: Record<string, number[]>;                  // detectBeats(channel) per channel name
}
toEngineInput(rec: ProcessedRecord): EngineInput    // {recordId, channels} only (Req 5.4)
bannerText(v: Verdict): string                      // DISPLAY_LABELS[v] (Req 5.3)

// ui/witness.ts
type WitnessClass = "Alibi witness" | "Silent witness" | "No evidence";
witnessClass(r: ChannelReport): WitnessClass        // trusted → Alibi; else silentWitness → Silent; else No evidence
checkPhrase(n: 1|2|3|4|5|6): string                 // fixed table from strings.ts

// ui/gridModel.ts
buildGrid(b: Benchmark, manifest: Manifest): GridModel  // copies numbers; no arithmetic on metrics

// horde/hordeClient.ts
startHorde(budget: number, seed: number, onProgress: (p: HordeProgress) => void,
           onDone: (r: HordeResult, partial: boolean) => void): { stop(): void }

// audio/AudioEngine.ts
unlock(): Promise<void>; playAlarmTone(): void; playWail(): void;
stopAll(): void; setMuted(m: boolean): void; muted: boolean
```

Possession in the Lab: `GRID_POSSESSIONS` supplies the four functions; the Lab calls the chosen one as `fn(cleanRecord, channel, startSec, strength, seed, ghostParams)`. The clean record is never mutated (engine guarantees purity; Lab test re-checks, Req 7.8).

### MonitorCanvas

- One `<canvas>` per Monitor, one `requestAnimationFrame` loop per mounted Monitor, stopped on unmount and when paused (redraw only on change).
- DPR-aware: backing store = CSS size × `devicePixelRatio`, `ctx.setTransform(dpr,0,0,dpr,0,0)`, re-sized via `ResizeObserver`.
- Static layer cached in an `OffscreenCanvas` (or second canvas): grid, Evidence_Window / Reference_Segment fills and labels, full trace paths pre-built as `Path2D` per channel (min/max decimation to one point pair per device pixel column).
- Per frame: blit static background, then clip to `x ≤ cursor` and stroke trace paths twice: a glow pass (`shadowBlur = 8`, colour at 60% alpha, line width 2) then a crisp pass (line width 1.25, no shadow). Beat ticks and Long_Gap highlights drawn only for times ≤ cursor.
- NaN samples break the path (`moveTo` after a NaN run), Req 3.8.
- Long_Gap computed from engine beat times only: intervals in the Evidence_Window between [14.0, first beat], consecutive beats, [last beat, 30.0] that are ≥ 4.0 s. This is display geometry over engine output; it does not decide anything.
- Live HR numeric: count of engine beats ≤ cursor within the last 10 s → bpm display. Labelled "HR (display)"; the Witness_Card HR comes from the Channel_Report.
- Possessed segment: same path stroked in violet for t ≥ startSec; glitch = per-frame horizontal slice offset of ±3 px on 3 random bands (UI-only `Math.random` is allowed outside `src/engine/`), disabled under Reduced_Motion.

### Alibi check sequence (WardView)

State machine: `idle → sweeping → alarm → witnesses(i) → rule → verdict`.
- At cursor = 30.0 s: show ASYSTOLE, `playAlarmTone()`.
- After 600 ms: reveal Witness_Cards one per 400 ms (≥ 300 ms, Req 4.2).
- Then rule text + id, then VerdictBanner with `bannerText(verdict)`.
- RETAIN: `playWail()`, red edge pulse, BansheeFigure rises. SUPPRESS: figure recedes, neutral calm banner (`--calm`).
- Skip: jump to `verdict` phase, calls the same end-state effects once (Req 4.8).

### BansheeFigure

An inline SVG veiled wraith whose hem is the ECG flatline: the bottom edge of the veil is a horizontal polyline drawn in ECG green that continues the Monitor baseline, and the veil rises out of it as a pale grey-white translucent shape (`fill: var(--wraith)` at 35% opacity, `feTurbulence` displacement for the cloth edge). Meaning: the flatline is the alarm; the wraith is the alarm's voice.
- RETAIN: veil translates up 40% of its height over 900 ms, mouth opening scales open, eyes glow alarm red.
- SUPPRESS: veil sinks back below the flatline over 900 ms and fades to 10% opacity.
- Reduced_Motion: no translation or turbulence animation; RETAIN shows the risen pose statically with an alarm-red outline, SUPPRESS shows the sunk pose. Pose change is instant.

### AudioEngine (Web Audio)

Graph: `sources → voiceGain → masterGain → destination`. `masterGain.gain = muted ? 0 : 0.8`. One `AudioContext`, created or resumed in the "Enter the ward" click handler.
- **Monitor alarm tone:** IEC 60601-1-8-style high-priority burst: 10 pulses, pattern 3 + 2 (pulse spacing 0.1 s within a group, 0.35 s between the groups of 3 and 2), 150 ms pulses, repeated every 2.5 s while the alarm phase lasts. Each pulse: fundamental 523 Hz (C5) plus harmonics at 2×, 3×, 4× with decreasing gain (the standard calls for ≥ 4 harmonics), 20 ms attack/release envelope. Synthesized by scheduling `OscillatorNode`s on the context clock.
- **Banshee wail:** 3 sawtooth oscillators detuned −12/0/+9 cents. Pitch glide: 220 Hz → 880 Hz over 1.2 s (exponential ramp), hold with 5.5 Hz vibrato (LFO ±25 cents) for 1.5 s, fall to 330 Hz over 1.3 s. Formants: 3 parallel `BiquadFilter` bandpasses at 800, 1150, 2900 Hz (Q 8, 6, 10) approximating an "ah" vowel, shifting toward "ee" (270/2300/3000 Hz) at the peak. Reverb: `ConvolverNode` with an impulse response generated at unlock: 2.5 s stereo noise × exponential decay (seeded, no files). Wet/dry 0.4/0.6. Total ~4 s.
- `playWail()` is only called from the RETAIN branch of VerdictBanner/Lab headline effects (Req 10.4).
- `stopAll()` stops all scheduled nodes; called on every view change and every new verdict sequence (Req 10.6).
- `M` toggles `setMuted`; mute indicator in TopBar shows "SOUND ON"/"MUTED" text plus icon.

### Horde worker protocol

```ts
// main → worker
{ type: "start", budget, seed, batchSize: 200, baseUrl }
{ type: "stop" }
// worker → main
{ type: "loading", loaded, total }          // Req 9.10
{ type: "progress", progress: HordeProgress, perFamily: Record<string, number> }
{ type: "done", result: HordeResult, partial: boolean }
{ type: "error", message }
```
- Worker: fetch manifest and all 122 records, `decode` each, then `runHorde({ records, budget, batchSize, seed, onBatch: p => postMessage(progress), shouldCancel: () => stopFlag })`.
- `perFamily`: if `HordeProgress` has no per-family counts, the worker reports what the engine reports and the UI hides the per-family row. The UI never re-derives attacks itself.
- Stop: sets `stopFlag`; if no `done` arrives within 2 s, the client terminates the worker and shows the last progress as partial (Req 9.8).
- **Swarm:** `onProgress` pushes `delta = attacksTried − previousAttacksTried` into a spawn queue. Swarm spawns `ceil(delta / attacksPerGhost)` ghosts, `attacksPerGhost = max(1, budget / 2000)`, capped at 300 live ghosts (excess drops; counters are exact). A ghost is a small canvas wisp flung from the screen edge at the mini-monitor and dissolving on hit. Ghosts in a batch that contained a counterexample flash alarm red. No progress event → no ghost (Req 9.4).

### Hotkeys and scenes

`App` owns one `keydown` listener. Ignored when `event.target` is an `input`, `textarea`, `select` or contenteditable (Req 12.7).

| Key | Action |
|-----|--------|
| 1 | Ward_View, `SCENES.alibi` record, start replay |
| 2 | Ward_View, `SCENES.trueAsystole` record, start replay |
| 3 | Possession_Lab, `SCENES.possession[step]`; pressing again advances noise → ghost pulse |
| 4 | Verification_Grid; pressing again opens Horde_View |
| Space | Ward_View play/pause |
| M | toggle mute |
| ? | toggle hotkey legend |

```ts
// src/scenes.ts
interface ScenePreset {
  id: "alibi" | "trueAsystole" | "possessionNoise" | "possessionGhost";
  view: "ward" | "lab"; recordId: string; captionKey: StringKey;
  expectedVerdict: Verdict;
  possession?: { family: "noise" | "ghostPulse"; channel: string; startSec: number;
                 strength: number; seed: number; ghost?: GhostParams };
}
```
Placeholder ids until a late task picks real ones from `benchmark.json`. Missing id → error naming preset and id (12.8). Engine verdict ≠ `expectedVerdict` → show engine verdict + `console.warn` (12.9).

### Strings module

`src/strings.ts` exports `STRINGS: Record<StringKey, { text: string; tag: "ui" | "metric" | "legend" }>` and `t(key, vars?)`. Every component renders copy only via `t`. Only `metric`/`legend` entries may contain "false alarm". Plain-language check phrases (1 "flat or disconnected", 2 "clipped or frozen", 3 "drowned in noise", 4 "implausible rate", 5 "too regular to be a real heart (ghost pulse)", 6 "pulse shape unlike its own earlier beats") live here. Engine-provided text (Decision_Rule text, DISPLAY_LABELS) is rendered as-is; the engine guarantees it is free of "false alarm".

### Deploy

- `vite.config.ts`: `base: "./"`. All fetches use `paths.ts` → `new URL("data/manifest.json", document.baseURI)` style relative URLs (worker gets `baseUrl` in its start message).
- Fonts: Google Fonts `<link>` with `display=swap`; system fallbacks so offline still renders.
- `.github/workflows/pages.yml`: on push to default branch → `actions/checkout`, `actions/setup-node` (Node 20, npm cache), `npm ci`, `npm test`, `npm run build`, `actions/upload-pages-artifact` (`dist/`), `actions/deploy-pages`. Permissions `pages: write`, `id-token: write`, `contents: read`.
- README "Deploy" section: create repo, push, Settings → Pages → Source: GitHub Actions; PhysioNet attribution + ODC-By link; research-prototype disclaimer.

## Data Models

### App state (one `useReducer` in `App.tsx`; no state library)

```ts
type View = "start" | "ward" | "lab" | "grid" | "horde";
interface AppState {
  view: View;
  sceneStep: { lab: 0 | 1; four: 0 | 1 };
  selectedRecordId: string | null;
  replay: { playing: boolean; speed: 1 | 2 | 3 | 6; cursorSec: number;  // 0..30
            phase: "idle" | "sweeping" | "alarm" | "witnesses" | "rule" | "verdict"; revealed: number };
  possession: { channel: string | null; family: "disconnect" | "noise" | "freeze" | "ghostPulse";
                startSec: number;   // 0..30, step 0.5 (Onset-30..Onset)
                strength: number;   // 0..1
                ghost: { rateBpm: number; jitter: number };  // 30..200, 0..0.20
                seed: number };
  muted: boolean;
  legendVisible: boolean;
  horde: { status: "idle" | "loading" | "running" | "done" | "stopped" | "error";
           budget: 1000 | 10000 | 50000; seed: number; loaded: number;
           last: HordeProgress | null; perFamily: Record<string, number> | null;
           startedAt: number | null; result: HordeResult | null };
  error: { kind: "record" | "preset" | "benchmark"; message: string } | null;
}
```

Derived (not stored): decoded records (dataStore cache, a `Map<string, ProcessedRecord>`), `Analysis` (memo `Map` keyed by `recordId|possessionKey`), grid model (from parsed benchmark). `cursorSec` advances in the Monitor rAF loop and is committed to state at most every 100 ms (React does not re-render per frame).

### Benchmark view model (parsed from `benchmark.json`)

```ts
type Condition = "clean" | "disconnect" | "noise" | "freeze" | "ghostPulse";
interface Benchmark {
  generatedAt: string;
  records: { recordId: string; condition: Condition; banshee: Verdict; naive: Verdict; rule: string }[];
  metrics: { split: "dev" | "test"; condition: Condition; filter: "banshee" | "naive";
             tp: number; fn: number; tn: number; fp: number;
             falseAlarmsCaught: number | null; trueAlarmsMissed: number; physionetScore: number | null }[];
  fnSweep: { attacks: number; suppressed: { recordId: string; condition: string; params: unknown }[] };
  vetoDevCost: number;
}
```
Cell state = from manifest Label + stored Banshee verdict: `true+SUPPRESS → "MISSED TRUE ALARM"`, `false+RETAIN → "retained false alarm"` (legend tag), else `"correct"`. This is a lookup, not a metric formula. True-alarm count N for "X of N" = `tp + fn` as stored.

### Visual tokens (`theme.css`)

| Token | Value | Use |
|-------|-------|-----|
| `--bg` | `#000000` | background |
| `--panel` | `#0b0d10` | case-file panels, 1 px border `#1c2128` |
| `--text` | `#d8dde3` | body text (≈ 15:1 on black) |
| `--text-dim` | `#8b95a1` | secondary (≈ 6.7:1) |
| `--ecg` | `#39ff6a` | ECG traces |
| `--abp` | `#ff7a7a` | ABP traces: soft coral-rose, desaturated, thinner glow |
| `--pleth` | `#3fd8ff` | PLETH traces |
| `--possessed` | `#a66bff` | possessed channel only |
| `--alarm` | `#ff1f2e` | alarms, RETAIN, MISSED TRUE ALARM only |
| `--calm` | `#d8dde3` on `--panel` | SUPPRESS banner (neutral, not green, so it never reads as "all clear") |
| `--wraith` | `#e9e6f2` | banshee veil |
| `--focus` | `#ffd75e` | 2 px focus ring, offset 2 px |

ABP vs alarm red: ABP is coral `#ff7a7a` as a thin line on the trace only; alarm red `#ff1f2e` is saturated and always appears as a filled block or bold text with a text label ("ASYSTOLE", "BANSHEE SCREAMS", "MISSED TRUE ALARM"). They never share an element type.

Fonts: wordmark **Cinzel** 600, letter-spacing 0.2em (fallback `"Trajan Pro", Georgia, serif`). Numerics **JetBrains Mono** 400/700 with `font-variant-numeric: tabular-nums` (fallback `ui-monospace, Menlo, monospace`). UI text **Inter** 400/600 (fallback `system-ui, sans-serif`). Case-file headings use JetBrains Mono uppercase, letter-spaced, to read like a typed dossier.

Layout: CSS grid, `100vh` shell, no page scroll at 1920×1080. Ward: Monitor 62% width left, Alibi_Report right column; banshee figure overlays the Monitor's bottom-right. At 1280×720 the report column narrows to 380 px and the report scrolls internally.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Properties target the pure UI layer (`analysis.ts`, `witness.ts`, `gridModel.ts`, `benchmark.ts`, `strings.ts`, reducer, Monitor geometry helpers, Swarm spawn logic). Rendering, layout, audio quality and frame rate are covered by examples and manual checks, not properties.

### Property 1: Verdict banner equals the engine display label

*For any* record (real or synthetic, clean or possessed), the Verdict_Banner text equals `DISPLAY_LABELS[v]` where `v` is the verdict returned by `decide(toEngineInput(record))`.

**Validates: Requirements 4.5, 4.6, 5.3, 5.5**

### Property 2: The UI never shows the engine the answer

*For any* record, `toEngineInput(record)` has exactly the keys `recordId` and `channels`, and changing the record's Label or Split leaves the rendered Verdict_Banner text, Decision_Rule id and text, and every Witness_Card view model identical.

**Validates: Requirements 5.4, 5.6**

### Property 3: Witness class mapping is total and faithful

*For any* `ChannelReport`, `witnessClass` returns exactly one of "Alibi witness" (when `trusted`), "Silent witness" (when not `trusted` and `silentWitness`), or "No evidence" (otherwise); the Witness_Card view model shows `checkPhrase(failedCheck)` if and only if `failedCheck` is not null, shows "—" if and only if `heartRateBpm` is null, and shows `longestGapSec` rounded to one decimal place.

**Validates: Requirements 4.3**

### Property 4: Honest wording

*For any* entry in `STRINGS` and *for any* numeric values substituted into its template, the rendered text contains no Forbidden_Claim_Word as a whole word (case-insensitive), contains "false alarm" only when the entry is tagged `metric` or `legend`, and the missed/clean templates render exactly as "X of N true alarms missed" and "No counterexample found in X attacks". `DISPLAY_LABELS` values also contain neither "false alarm" nor a Forbidden_Claim_Word.

**Validates: Requirements 6.1, 6.2, 6.3, 6.5**

### Property 5: Grid numbers equal benchmark.json

*For any* generated valid `Benchmark` object, every number in `buildGrid(benchmark, manifest)` (each metric per split, condition and filter; "X of N" counts; FN sweep attacks and missed count; veto dev cost) and the `generatedAt` text equal the corresponding values in the input object.

**Validates: Requirements 8.2, 8.5, 8.6**

### Property 6: Grid cell states and missed-true-alarm banner

*For any* benchmark and manifest, each Record_Strip cell is "MISSED TRUE ALARM" exactly when the Label is true and Banshee's stored verdict is SUPPRESS, "retained false alarm" exactly when the Label is false and the verdict is RETAIN, and "correct" otherwise; every cell carries its state as text; and the red banner lists exactly the (record, condition) pairs in the MISSED TRUE ALARM state plus every FN sweep suppression.

**Validates: Requirements 8.3, 8.8, 13.7**

### Property 7: Malformed benchmark fails closed

*For any* JSON value that does not match the `Benchmark` shape (including truncated, wrong-typed or missing fields), `parseBenchmark` returns a failure without throwing, and the grid view model is the "No benchmark results yet" state.

**Validates: Requirements 8.7**

### Property 8: Horde display mirrors HordeProgress

*For any* sequence of `HordeProgress` events with non-decreasing `attacksTried`, the displayed counters equal the fields of the last event, the final "No counterexample found in X attacks" text uses X = the last `attacksTried`, and the number of ghosts requested by the Swarm equals the sum over events of `ceil(delta / attacksPerGhost)`, with zero ghosts for any event whose delta is zero.

**Validates: Requirements 9.2, 9.4, 9.6**

### Property 9: Wail and headline gating

*For any* sequence of displayed Banshee verdicts, `playWail` is called once per RETAIN reveal and never for a SUPPRESS reveal; and *for any* (Label, naive possessed verdict, Banshee possessed verdict), the Possession_Lab headline is shown if and only if Label is true, the naive verdict is SUPPRESS and Banshee's is RETAIN.

**Validates: Requirements 4.6, 7.6, 10.4**

### Property 10: Monitor geometry is faithful to engine output

*For any* sorted beat list in [0, 30) and cursor in [0, 30], the visible ticks are exactly the beats at or before the cursor; the highlighted Long_Gaps are exactly the Evidence_Window intervals (14.0 → first beat, consecutive beats, last beat → 30.0, or the whole 16.0 s with no beats) of length ≥ 4.0 s; and *for any* sample array, no drawn path segment spans a NaN sample.

**Validates: Requirements 3.6, 3.7, 3.8**

### Property 11: Possession Lab stays in range and never mutates the clean record

*For any* sequence of raw control inputs, the reducer's possession config stays within Assumption 8 ranges (start in [0, 30] on a 0.5 s grid, strength in [0, 1], rate in [30, 200], jitter in [0, 0.20]); and *for any* record and config, applying the possession leaves the cached clean record deep-equal to its state before.

**Validates: Requirements 7.1, 7.8**

### Property 12: Hotkeys are inert while typing

*For any* app state, any hotkey in {`1`, `2`, `3`, `4`, `M`, Space} and any editable event target, the hotkey handler leaves the state unchanged.

**Validates: Requirements 12.7**

## Error Handling

- **Manifest fetch fails:** Ward_View shows an error panel with the URL and reason and a retry button; other views that need no data (Start, footer) still render.
- **Record fetch or `decode` fails** (`CodecError` or network): error naming the record id and reason; previous record stays selected and usable (Req 2.5). The record is not cached.
- **`decide`/`naiveFilter` throws** (should not; engine returns RETAIN on bad evidence): the UI shows "Engine error" with the message and shows no verdict banner. It never shows SUPPRESS or the SUPPRESS label on error.
- **benchmark.json missing or invalid:** "No benchmark results yet. Run `npm run bench`." (Req 8.7); rest of app usable.
- **Scene preset id missing:** error naming preset and id (Req 12.8). Expected-verdict mismatch: show engine verdict, `console.warn` (Req 12.9).
- **Horde worker error:** status `error`, message shown, last counters kept and labelled partial. Stop without `done` in 2 s → `worker.terminate()`, partial run.
- **AudioContext unavailable or suspended:** app runs silently; mute indicator shows "SOUND UNAVAILABLE". Verdicts are unaffected.
- **Fonts fail to load:** system fallbacks apply.

## Testing Strategy

PBT applies to the pure UI logic listed above; it does not apply to canvas rendering, layout, audio timbre or frame rate.

**Property tests** (Vitest + **fast-check**, already a project dependency):
- One fast-check test per Correctness Property 1-12, each `numRuns ≥ 100`, in `src/**/__tests__/*.property.test.ts`.
- Each test is tagged with a comment: `// Feature: haunted-ward, Property {n}: {property text}`.
- Properties 1-2 use the engine's real `decide` over seeded synthetic records and, when present, records from `public/data/`. They reuse the engine's record/possession generators where exported, so the UI tests the same input space as the engine.
- Property 5-7 use a fast-check `Benchmark` arbitrary; Property 7 uses `fc.anything()` plus mutated valid objects.
- A failing property is fixed in UI code. A property, its generator or its range is never weakened.

**Unit / example tests** (Vitest + `jsdom` dev dependency, rendering with `react-dom/client` and React's `act`; no testing-library, to keep dependencies minimal):
- Start screen content, Enter unlocks audio (mock `AudioContext`), disclaimer/attribution on every view.
- Lazy loading (mock `fetch`: manifest + one record), cache hit, load-failure error keeps previous record.
- Picker filters by id/label/split.
- Alibi sequence with fake timers: alarm at onset, cards ≥ 300 ms apart, rule then banner, Skip end state equals unskipped.
- Reduced_Motion (mock `matchMedia`): no glitch/pulse/ghost animation classes.
- Lab: engine possession called with shown seed; 2×2 matrix; possessed card from possessed explanation.
- Grid: hover/focus tooltip, click opens Ward_View.
- Horde: mocked `runHorde` in worker module; stop sets `shouldCancel`; counterexample card fields; load progress.
- Audio: alarm pulse schedule (3 + 2 pattern) and `stopAll` on view change, with a mocked context.
- Hotkeys 1-4 (including second press), Space, M, legend toggle, missing preset error, expected-verdict mismatch warning.
- Contrast: every text/background token pair ≥ 4.5:1 (exhaustive over the token table).

**Smoke / static tests:**
- UI-logic guard: no file in `src/` outside `src/engine/` defines beat detection, trust checks, decision rules, possessions or metric formulas (scan for engine-only identifiers and patterns such as `tn / (tn + fp)`; UI imports these from `src/engine/`) (Req 5.7).
- Every fetch path is relative (no leading `/`) (Req 2.6); no audio files in `src/` or `public/` (Req 10.1); no UI component library in `package.json` (Req 13.4); `vite.config.ts` has `base: "./"`; workflow file and README sections exist (Req 14.1-14.3).

**Integration / manual:**
- `npm run build`, serve `dist/` under a sub-path (e.g. `/banshee/`), fetch manifest, a record, benchmark and fonts: no 404 (Req 14.4).
- Manual at 1920×1080 and 1280×720: no overlap/clipping (Req 13.3); Monitor 60 fps with ≤ 5% frames over 20 ms measured via a dev-only frame-time recorder (Req 3.9); Lab update ≤ 500 ms (Req 7.7); Horde input latency ≤ 100 ms, counters every ≤ 250 ms, Swarm ≥ 30 fps (Req 11).
