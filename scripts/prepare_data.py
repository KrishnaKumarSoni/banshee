#!/usr/bin/env python3
"""Banshee data preparation (Requirements 2.1-2.11).

Downloads the PhysioNet/CinC Challenge 2015 asystole training records,
keeps the 30 s before alarm onset (onset = 300 s), resamples every ECG,
ABP and PLETH channel to 125 Hz, integer-encodes it, assigns a fixed-seed
stratified dev/test split and writes public/data/.

Data: PhysioNet/CinC Challenge 2015, Open Data Commons Attribution License v1.0.
Research prototype, not a medical device.

Usage: .venv/bin/python scripts/prepare_data.py
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly

try:  # Requirement 2.4: prefer wfdb, fall back to scipy + hand-parsed header.
    import wfdb  # type: ignore

    HAVE_WFDB = True
except Exception:  # pragma: no cover - depends on the environment
    wfdb = None
    HAVE_WFDB = False

BASE_URL = "https://physionet.org/files/challenge-2015/1.0.0/training/"
ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
OUT_DIR = ROOT / "public" / "data"

ONSET_SEC = 300.0  # alarm onset in the raw record
WINDOW_SEC = 30.0  # keep [onset - 30 s, onset)
PAD_SEC = 2.0  # extra pre-window context for the anti-alias filter (all before onset)
FS_OUT = 125
N_OUT = int(WINDOW_SEC * FS_OUT)  # 3750

SPLIT_SEED = 2015
DEV_TRUE, DEV_FALSE = 15, 70
TEST_TRUE, TEST_FALSE = 7, 30
EXPECTED_TRUE, EXPECTED_FALSE = 22, 100
MAX_BYTES = 15 * 1000 * 1000  # "under 15 MB", decimal megabytes (the stricter reading)

DOWNLOAD_RETRIES = 3
DOWNLOAD_TIMEOUT_SEC = 60

ECG_NAMES = {"I", "II", "III", "V", "aVR", "aVL", "aVF", "MCL"}

# Fallback quantisation step per role, used only when a channel has no finite range.
DEFAULT_SCALE = {"ECG": 0.001, "ABP": 0.1, "PLETH": 0.001}
# Minimum number of quantisation levels across a channel's peak-to-peak range.
MIN_LEVELS = 1000


def log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- downloads


def download(name: str) -> None:
    """Download one file into data/raw/, skipping existing files (Req 2.2, 2.3)."""
    dest = RAW_DIR / name
    if dest.exists() and dest.stat().st_size > 0:
        return
    url = BASE_URL + name
    last_err: Exception | None = None
    for attempt in range(1, DOWNLOAD_RETRIES + 1):
        tmp = dest.with_suffix(dest.suffix + ".part")
        try:
            with urllib.request.urlopen(url, timeout=DOWNLOAD_TIMEOUT_SEC) as resp:
                data = resp.read()
            if not data:
                raise IOError("empty response")
            tmp.write_bytes(data)
            os.replace(tmp, dest)  # never leave a partial file under the real name
            return
        except (urllib.error.URLError, OSError, IOError) as err:
            last_err = err
            if tmp.exists():
                tmp.unlink()
            log(f"  download failed ({attempt}/{DOWNLOAD_RETRIES}): {name}: {err}")
            time.sleep(1.0 * attempt)
    raise RuntimeError(f"failed to download {name} after {DOWNLOAD_RETRIES} attempts: {last_err}")


def download_all(names: list[str]) -> None:
    failed: list[str] = []

    def task(n: str) -> None:
        try:
            download(n)
        except RuntimeError as err:
            log(f"ERROR: {err}")
            failed.append(n)

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(task, names))
    if failed:
        log("ERROR: download failed for: " + ", ".join(sorted(failed)))
        sys.exit(2)


# ---------------------------------------------------------------- reading


def read_alarms() -> list[tuple[str, bool]]:
    """Asystole records from the ALARMS file as (record_id, is_true_alarm) (Req 2.1)."""
    download("ALARMS")
    rows: list[tuple[str, bool]] = []
    for line in (RAW_DIR / "ALARMS").read_text().splitlines():
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 3 or parts[1] != "Asystole":
            continue
        if parts[2] not in ("0", "1"):
            raise ValueError(f"ALARMS: bad label in line {line!r}")
        rows.append((parts[0], parts[2] == "1"))
    rows.sort()
    return rows


def read_record_wfdb(rec_id: str) -> tuple[float, list[str], list[str], np.ndarray, list[str]]:
    rec = wfdb.rdrecord(str(RAW_DIR / rec_id))
    sig = np.asarray(rec.p_signal, dtype=np.float64)  # samples x channels, NaN = missing
    return float(rec.fs), list(rec.sig_name), list(rec.units), sig.T.copy(), list(rec.comments or [])


def parse_header(path: Path) -> dict:
    """Minimal WFDB header parser for the fallback path (single-segment records)."""
    lines = [ln.strip() for ln in path.read_text().splitlines()]
    comments = [ln[1:].strip() for ln in lines if ln.startswith("#")]
    body = [ln for ln in lines if ln and not ln.startswith("#")]
    rec_fields = body[0].split()
    n_sig = int(rec_fields[1])
    fs = float(rec_fields[2].split("/")[0])
    sigs = []
    for ln in body[1 : 1 + n_sig]:
        f = ln.split()
        fmt = f[1].split("+")[0].split("x")[0].split(":")[0]
        gain_field = f[2]
        units = ""
        if "/" in gain_field:
            gain_field, units = gain_field.split("/", 1)
        baseline = None
        if "(" in gain_field:
            gain_field, rest = gain_field.split("(", 1)
            baseline = int(rest.rstrip(")"))
        gain = float(gain_field) or 200.0
        adc_zero = int(f[4]) if len(f) > 4 else 0
        if baseline is None:
            baseline = adc_zero
        sigs.append({"fmt": fmt, "gain": gain, "baseline": baseline, "units": units, "name": f[-1]})
    return {"fs": fs, "sigs": sigs, "comments": comments}


def read_record_scipy(rec_id: str) -> tuple[float, list[str], list[str], np.ndarray, list[str]]:
    from scipy.io import loadmat

    hdr = parse_header(RAW_DIR / f"{rec_id}.hea")
    val = np.asarray(loadmat(str(RAW_DIR / f"{rec_id}.mat"))["val"], dtype=np.float64)
    out = np.empty_like(val)
    for i, s in enumerate(hdr["sigs"]):
        row = val[i]
        phys = (row - s["baseline"]) / s["gain"]
        if s["fmt"] == "16":
            phys[row == -32768] = np.nan  # WFDB invalid-sample sentinel for format 16
        out[i] = phys
    return (
        hdr["fs"],
        [s["name"] for s in hdr["sigs"]],
        [s["units"] for s in hdr["sigs"]],
        out,
        hdr["comments"],
    )


def read_record(rec_id: str):
    return read_record_wfdb(rec_id) if HAVE_WFDB else read_record_scipy(rec_id)


def role_of(name: str, units: str) -> str | None:
    if name in ECG_NAMES:
        return "ECG"
    if name == "ABP":
        return "ABP"
    if name == "PLETH":
        return "PLETH"
    return None


# ---------------------------------------------------------------- signal processing


def resample_window(x: np.ndarray, fs: float) -> np.ndarray:
    """Cut [onset-30 s, onset), anti-alias resample to 125 Hz, NaN where input was missing.

    Only samples strictly before onset are read (no lookahead). The filter gets
    PAD_SEC of earlier context, and the right edge is padded with the last
    pre-onset value rather than with post-onset data.
    """
    ratio = Fraction(FS_OUT) / Fraction(fs).limit_denominator(1000)
    up, down = ratio.numerator, ratio.denominator
    onset_i = int(round(ONSET_SEC * fs))
    start_i = int(round((ONSET_SEC - WINDOW_SEC) * fs))
    pad_i = int(round(PAD_SEC * fs))
    if onset_i > len(x):
        raise ValueError(f"record shorter than onset ({len(x)} < {onset_i} samples)")
    seg = x[start_i - pad_i : onset_i].astype(np.float64)
    missing = ~np.isfinite(seg)

    if missing.all():
        return np.full(N_OUT, np.nan)

    filled = seg.copy()
    if missing.any():  # linear interpolation over gaps, only so the filter can run
        idx = np.arange(len(seg))
        filled[missing] = np.interp(idx[missing], idx[~missing], seg[~missing])

    y = resample_poly(filled, up, down, padtype="edge")
    n_pad_out = int(round(PAD_SEC * FS_OUT))
    y = y[n_pad_out : n_pad_out + N_OUT]
    if len(y) != N_OUT:
        raise ValueError(f"resampled length {len(y)} != {N_OUT}")

    if missing.any():  # an output sample is missing if any input in its span was missing
        miss_in = missing[pad_i:]
        span = fs / FS_OUT
        for j in range(N_OUT):
            a = int(math.floor(j * span))
            b = int(math.ceil((j + 1) * span))
            if miss_in[max(a - 1, 0) : min(b + 1, len(miss_in))].any():
                y[j] = np.nan
    return y


def choose_scale(y: np.ndarray, role: str) -> float:
    finite = y[np.isfinite(y)]
    ptp = float(finite.max() - finite.min()) if finite.size else 0.0
    if ptp <= 0:
        return DEFAULT_SCALE[role]
    exp = math.floor(math.log10(ptp / MIN_LEVELS))
    return 10.0 ** exp


def clean_float(v: float) -> float:
    """Round to 12 significant digits so JSON floats are short and reproducible."""
    return float(f"{v:.12g}")


def encode_channel(y: np.ndarray, role: str) -> tuple[float, float, list[int | None]]:
    """physical = stored * scale + offset; |decoded - y| <= scale/2 (Req 2.7)."""
    scale = clean_float(choose_scale(y, role))
    finite = y[np.isfinite(y)]
    mid = float((finite.max() + finite.min()) / 2) if finite.size else 0.0
    offset = clean_float(round(mid / scale) * scale)
    stored: list[int | None] = []
    for v in y:
        if not math.isfinite(v):
            stored.append(None)
            continue
        q = int(round((v - offset) / scale))
        stored.append(q)
    # Verify the precision guarantee (tiny float tolerance for the arithmetic itself).
    for v, q in zip(y, stored):
        if q is None:
            continue
        if abs(q * scale + offset - v) > scale / 2 * (1 + 1e-9) + 1e-12:
            raise AssertionError("encoding error exceeds scale/2")
    return scale, offset, stored


# ---------------------------------------------------------------- split


def assign_splits(rows: list[tuple[str, bool]]) -> dict[str, str]:
    """Fixed-seed stratified split, independent of library versions (Req 2.8)."""

    def key(rec_id: str) -> str:
        return hashlib.sha256(f"{SPLIT_SEED}:{rec_id}".encode()).hexdigest()

    splits: dict[str, str] = {}
    for label, n_dev in ((True, DEV_TRUE), (False, DEV_FALSE)):
        ids = sorted((r for r, lab in rows if lab == label), key=key)
        for i, rec_id in enumerate(ids):
            splits[rec_id] = "dev" if i < n_dev else "test"
    return splits


# ---------------------------------------------------------------- main


def write_json(path: Path, obj) -> None:
    text = json.dumps(obj, sort_keys=True, separators=(",", ":"), allow_nan=False)
    path.write_text(text + "\n", encoding="utf-8")


def process_record(rec_id: str, label: bool, split: str, problems: list[str]) -> dict:
    fs, names, units, sig, comments = read_record(rec_id)
    header_true = any(c.strip().lower() == "true alarm" for c in comments)
    header_false = any(c.strip().lower() == "false alarm" for c in comments)
    if (header_true and not label) or (header_false and label):
        problems.append(f"{rec_id}: ALARMS label disagrees with header comment (ALARMS wins)")

    channels = []
    for name, unit, x in zip(names, units, sig):
        role = role_of(name, unit)
        if role is None:
            log(f"  {rec_id}: dropping signal {name!r} ({unit})")
            continue
        y = resample_window(x, fs)
        n_missing = int((~np.isfinite(y)).sum())
        if n_missing == N_OUT:
            problems.append(f"{rec_id}/{name}: all samples missing in window")
        elif n_missing:
            problems.append(f"{rec_id}/{name}: {n_missing} of {N_OUT} samples missing in window")
        scale, offset, stored = encode_channel(y, role)
        channels.append({"name": name, "role": role, "scale": scale, "offset": offset, "samples": stored})

    roles = {c["role"] for c in channels}
    if not channels:
        problems.append(f"{rec_id}: no usable channels")
    elif not roles & {"ABP", "PLETH"}:
        problems.append(f"{rec_id}: no pulse channel (ABP/PLETH)")
    elif "ECG" not in roles:
        problems.append(f"{rec_id}: no ECG channel")

    return {
        "recordId": rec_id,
        "label": label,
        "split": split,
        "fs": FS_OUT,
        "onsetSec": WINDOW_SEC,
        "channels": channels,
    }


def main() -> int:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    log(f"reader: {'wfdb ' + wfdb.__version__ if HAVE_WFDB else 'scipy fallback'}")

    rows = read_alarms()
    log(f"ALARMS: {len(rows)} Asystole records")
    download_all([f"{r}.{ext}" for r, _ in rows for ext in ("hea", "mat")])

    splits = assign_splits(rows)
    problems: list[str] = []
    manifest_records = []
    written = {"manifest.json"}
    for rec_id, label in rows:
        rec = process_record(rec_id, label, splits[rec_id], problems)
        write_json(OUT_DIR / f"{rec_id}.json", rec)
        written.add(f"{rec_id}.json")
        manifest_records.append(
            {
                "recordId": rec_id,
                "label": label,
                "split": rec["split"],
                "channels": [{"name": c["name"], "role": c["role"]} for c in rec["channels"]],
            }
        )

    counts = {
        "trueDev": sum(1 for r in manifest_records if r["label"] and r["split"] == "dev"),
        "falseDev": sum(1 for r in manifest_records if not r["label"] and r["split"] == "dev"),
        "trueTest": sum(1 for r in manifest_records if r["label"] and r["split"] == "test"),
        "falseTest": sum(1 for r in manifest_records if not r["label"] and r["split"] == "test"),
    }
    write_json(
        OUT_DIR / "manifest.json",
        {"generatedWith": "wfdb" if HAVE_WFDB else "scipy", "records": manifest_records, "counts": counts},
    )

    stale = sorted(p.name for p in OUT_DIR.iterdir() if p.is_file() and p.name not in written)
    for name in stale:
        log(f"  warning: unexpected file in public/data/: {name}")

    total = sum(p.stat().st_size for p in OUT_DIR.rglob("*") if p.is_file())
    n_true = sum(1 for r in manifest_records if r["label"])
    n_false = len(manifest_records) - n_true

    log("")
    log("problems found:" if problems else "problems found: none")
    for p in problems:
        log(f"  {p}")
    log("")
    log(f"records: {len(manifest_records)} ({n_true} true, {n_false} false)")
    log(f"  dev:  {counts['trueDev']} true, {counts['falseDev']} false")
    log(f"  test: {counts['trueTest']} true, {counts['falseTest']} false")
    log(f"public/data/ size: {total} bytes ({total / 1e6:.2f} MB)")

    ok = True
    if len(manifest_records) != EXPECTED_TRUE + EXPECTED_FALSE or n_true != EXPECTED_TRUE or n_false != EXPECTED_FALSE:
        log(f"ERROR: expected 122 records (22 true, 100 false)")
        ok = False
    if counts != {"trueDev": DEV_TRUE, "falseDev": DEV_FALSE, "trueTest": TEST_TRUE, "falseTest": TEST_FALSE}:
        log("ERROR: split counts differ from 15/70 dev, 7/30 test")
        ok = False
    if total >= MAX_BYTES:
        log(f"ERROR: public/data/ is {total} bytes, limit is under {MAX_BYTES}")
        ok = False
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
