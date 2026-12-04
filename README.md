# Banshee

**Banshee: the alarm that checks for an alibi before it screams.**

> **Research prototype, not a medical device.** Banshee makes no clinical claims. Results describe performance on the PhysioNet/CinC Challenge 2015 asystole training records only.

Banshee is a browser-based lab for ICU asystole alarms. One heartbeat shows up on several independent sensors (ECG, arterial blood pressure, PLETH). Banshee suppresses an asystole alarm only when a sensor that passes every trust check shows a pulse, and no clean, connected sensor sees silence. When in doubt, it screams.

Kiroween 2026 hackathon entry, Frankenstein category.

## Getting started

Requires Node 20 or later.

```sh
npm install
npm run dev        # local dev server
npm run build      # static build in dist/ (relative base path, works from a GitHub Pages sub-path)
npm test           # unit and property tests (Vitest + fast-check), single run
npm run bench      # full benchmark, writes public/results/benchmark.json
npm run datacheck  # per-witness report on the 22 true alarms
```

Data preparation uses Python 3 in a venv at `.venv`:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python scripts/prepare_data.py
```

Raw downloads go to `data/raw/` (gitignored). Processed records go to `public/data/` (committed).

## Data attribution

Banshee uses the public training set of the **PhysioNet/Computing in Cardiology Challenge 2015: Reducing False Arrhythmia Alarms in the ICU** (asystole alarms only: 122 alarms, 22 true and 100 false).

- Source: https://physionet.org/content/challenge-2015/1.0.0/
- Clifford GD, Silva I, Moody B, Li Q, Kella D, Shahin A, Kooistra T, Perry D, Mark RG. *The PhysioNet/Computing in Cardiology Challenge 2015: Reducing False Arrhythmia Alarms in the ICU.* Computing in Cardiology 2015; 42:273-276.
- Goldberger AL, Amaral LAN, Glass L, Hausdorff JM, Ivanov PCh, Mark RG, Mietus JE, Moody GB, Peng C-K, Stanley HE. *PhysioBank, PhysioToolkit, and PhysioNet: Components of a New Research Resource for Complex Physiologic Signals.* Circulation 101(23):e215-e220, 2000.

The dataset is made available under the [Open Data Commons Attribution License v1.0](https://opendatacommons.org/licenses/by/1-0/). The processed files in `public/data/` are derived from it (trimmed to the 30 s before alarm onset, resampled to 125 Hz, integer-encoded).

## License

Code: MIT (see `LICENSE`). Data: Open Data Commons Attribution License v1.0, as above.
