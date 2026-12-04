// Recording_Picker and Random_Control (guided-experience Amendment A2.2, A2.3, A7.2).
// A native <select> over every manifest record, in manifest order: the record
// id and its sensors by Plain_Term. It reads only `recordId` and `channels`
// from the manifest: never the label or the split. Asystole records are
// listed like any other record. "Random recording" picks a record from a seed
// taken from the click itself (UI selection only; the engine's seeded RNG is
// not involved).

import { useId, type MouseEvent } from "react";
import type { ManifestEntry } from "../data/manifest";
import { t } from "../strings";
import { roleTerm } from "./vocabulary";

export type PickerEntry = Pick<ManifestEntry, "recordId" | "channels">;

export interface RecordPickerProps {
  /** Manifest records in manifest order; null while the manifest loads. */
  records: readonly PickerEntry[] | null;
  /** The Selected_Record id, or null before the first selection resolves. */
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Layout variant: the landing row or the compact verdict-screen aside. */
  compact?: boolean;
}

/**
 * Option text: the record id plus its sensors by Plain_Term. A role that repeats
 * is named once with its channel names, e.g. "heart's electrical signal (II, V)",
 * so the closed control stays readable. Every sensor is still listed.
 */
export function optionText(entry: PickerEntry): string {
  const groups: { role: PickerEntry["channels"][number]["role"]; names: string[] }[] = [];
  for (const c of entry.channels) {
    const g = groups.find((x) => x.role === c.role);
    if (g) g.names.push(c.name);
    else groups.push({ role: c.role, names: [c.name] });
  }
  const sensors = groups
    .map((g) => {
      const plain = roleTerm(g.role).plain;
      return g.names.length > 1 ? t("guided.picker.group", { plain, channels: g.names.join(", ") }) : plain;
    })
    .join(" \u00b7 ");
  return t("guided.picker.option", { id: entry.recordId, sensors });
}

/**
 * 32-bit seed mixed from the click's event time and the current high-resolution
 * time (FNV-1a over both values' digits, then a final avalanche), so repeated
 * clicks give varying seeds.
 */
export function clickSeed(eventTimeStamp: number, now: number): number {
  let h = 0x811c9dc5;
  for (const ch of `${eventTimeStamp}|${now}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

/**
 * Index chosen by `seed` among `n` records: `seed % n`, moved on by one when it
 * lands on the current record, so a click always changes the recording.
 */
export function randomIndex(seed: number, n: number, currentIndex: number): number {
  if (n <= 0) return -1;
  const i = (seed >>> 0) % n;
  return n > 1 && i === currentIndex ? (i + 1) % n : i;
}

export function RecordPicker({ records, selectedId, onSelect, compact = false }: RecordPickerProps) {
  const selectId = useId();
  const loading = records === null;
  const current = records?.findIndex((r) => r.recordId === selectedId) ?? -1;

  const onRandom = (event: MouseEvent<HTMLButtonElement>) => {
    if (!records || records.length === 0) return;
    const i = randomIndex(clickSeed(event.timeStamp, performance.now()), records.length, current);
    const entry = records[i];
    if (entry) onSelect(entry.recordId);
  };

  return (
    <div className="record-picker" data-compact={compact || undefined}>
      <label className="record-picker-label" htmlFor={selectId}>
        {t("guided.picker.label")}
      </label>
      <div className="record-picker-row">
        <span className="record-picker-select-wrap">
          <select
            id={selectId}
            className="record-picker-select"
            value={current >= 0 ? selectedId! : ""}
            disabled={loading}
            onChange={(e) => {
              if (e.target.value) onSelect(e.target.value);
            }}
          >
            {loading ? <option value="">{t("guided.picker.loading")}</option> : null}
            {!loading && current < 0 ? <option value="" disabled>{t("guided.provenance.pending")}</option> : null}
            {records?.map((r) => (
              <option key={r.recordId} value={r.recordId}>
                {optionText(r)}
              </option>
            ))}
          </select>
          <svg className="record-picker-caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M2 4.5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <button type="button" className="btn-secondary record-picker-random" disabled={loading} onClick={onRandom}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <rect x="2" y="2" width="12" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <circle cx="5.5" cy="5.5" r="1.2" fill="currentColor" />
            <circle cx="10.5" cy="10.5" r="1.2" fill="currentColor" />
            <circle cx="8" cy="8" r="1.2" fill="currentColor" />
          </svg>
          {t("guided.picker.random")}
        </button>
      </div>
    </div>
  );
}
