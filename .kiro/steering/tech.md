---
inclusion: always
---

# Banshee: Tech

## Stack
- Vite + React + TypeScript (strict). No backend.
- Static build deployable to GitHub Pages (relative base path).
- Minimal dependencies. No UI component libraries. Hand-written CSS. Canvas for waveforms.
- The UI loads records lazily.

## Engine (`src/engine/`)
- Pure TypeScript. No DOM or React imports.
- Deterministic: seeded RNG only, never `Math.random()`.
- Runs in the browser and in Node.

## Tests and benchmark
- Vitest + fast-check.
- `npm test` runs unit and property tests.
- `npm run bench` runs the full benchmark in Node, writes `public/results/benchmark.json`, prints a summary, and exits non-zero if any true alarm is suppressed under any condition.

## Data prep (`scripts/prepare_data.py`)
- Python 3, venv at `.venv`.
- Reads the ALARMS file. Downloads the Asystole records (.hea + .mat) from https://physionet.org/files/challenge-2015/1.0.0/training/ into `data/raw/` (gitignored).
- Writes processed files into `public/data/` (committed): `manifest.json` (record id, label true/false, split dev/test, available channels) and one JSON file per record.
- Use the `wfdb` package if it installs on this Python. Otherwise read .mat with scipy and parse .hea by hand.

## Processed record format
- Only the last 30 s before alarm onset (onset = 300 s into the record), resampled to 125 Hz.
- Channels: every ECG lead, ABP, PLETH. Drop RESP.
- Stored as integers with a per-channel scale and offset (physical = stored × scale + offset), rounded to sensible precision. Missing samples are `null`.
- All of `public/data/` under 15 MB.

## Split
- Fixed seed, stratified, about 70% dev / 30% test.
- Thresholds may be tuned on dev records only. Never tune on test.
