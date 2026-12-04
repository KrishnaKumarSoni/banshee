import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Manifest, ManifestChannel, ManifestEntry } from "../data/manifest";
import { t } from "../strings";

/** Expert_Label filter: all, true asystole (label true) or not asystole (label false). */
export type LabelFilter = "all" | "true" | "false";
export type SplitFilter = "all" | "dev" | "test";

export interface PickerFilters {
  query: string;
  label: LabelFilter;
  split: SplitFilter;
}

export const DEFAULT_FILTERS: PickerFilters = { query: "", label: "all", split: "all" };

/** Records matching an id substring (case-insensitive), Expert_Label and Split (Req 2.3). */
export function filterRecords(records: readonly ManifestEntry[], f: PickerFilters): ManifestEntry[] {
  const q = f.query.trim().toLowerCase();
  return records.filter(
    (r) =>
      (q === "" || r.recordId.toLowerCase().includes(q)) &&
      (f.label === "all" || r.label === (f.label === "true")) &&
      (f.split === "all" || r.split === f.split),
  );
}

const ROLE_ORDER = ["ECG", "ABP", "PLETH"] as const;
type RoleName = (typeof ROLE_ORDER)[number];

/** Distinct channel roles in monitor order, with the channel names behind each (Req 2.4). */
export function channelRoles(channels: readonly ManifestChannel[]): { role: RoleName; names: string[] }[] {
  return ROLE_ORDER.map((role) => ({
    role,
    names: channels.filter((c) => c.role === role).map((c) => c.name),
  })).filter((g) => g.names.length > 0);
}

export interface RecordPickerProps {
  /** Null while the manifest is loading. */
  manifest: Manifest | null;
  selectedId: string | null;
  onSelect: (recordId: string) => void;
}

/** Record_Picker: filter and choose an alarm record from the manifest (Req 2.3, 2.4). */
export function RecordPicker({ manifest, selectedId, onSelect }: RecordPickerProps) {
  const [filters, setFilters] = useState<PickerFilters>(DEFAULT_FILTERS);
  const listRef = useRef<HTMLUListElement>(null);
  const uid = useId();

  const records = manifest?.records ?? [];
  const shown = useMemo(() => filterRecords(records, filters), [records, filters]);

  const set = <K extends keyof PickerFilters>(k: K, v: PickerFilters[K]) =>
    setFilters((f) => ({ ...f, [k]: v }));

  /** Arrow keys, Home and End move focus between rows; Enter/Space select (native buttons). */
  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(e.key) || !listRef.current) return;
    const rows = Array.from(listRef.current.querySelectorAll<HTMLButtonElement>("button.picker-row"));
    if (rows.length === 0) return;
    e.preventDefault();
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === "Home" ? 0
      : e.key === "End" ? rows.length - 1
      : e.key === "ArrowDown" ? Math.min(rows.length - 1, i + 1)
      : Math.max(0, i < 0 ? 0 : i - 1);
    rows[next]?.focus();
  };

  return (
    <section className="picker panel" aria-labelledby={`${uid}-title`}>
      <header className="picker-head">
        <h2 id={`${uid}-title`} className="dossier-heading">
          {t("picker.title")}
        </h2>
        {manifest && (
          <span className="picker-count" aria-live="polite">
            {t("picker.count", { shown: shown.length, total: records.length })}
          </span>
        )}
      </header>

      <div className="picker-filters">
        <input
          type="search"
          className="picker-search"
          placeholder={t("picker.search")}
          aria-label={t("picker.search")}
          value={filters.query}
          onChange={(e) => set("query", e.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
        <label className="picker-select">
          <span>{t("picker.filterLabel")}</span>
          <select value={filters.label} onChange={(e) => set("label", e.target.value as LabelFilter)}>
            <option value="all">{t("picker.all")}</option>
            <option value="true">{t("label.true")}</option>
            <option value="false">{t("label.false")}</option>
          </select>
        </label>
        <label className="picker-select">
          <span>{t("picker.filterSplit")}</span>
          <select value={filters.split} onChange={(e) => set("split", e.target.value as SplitFilter)}>
            <option value="all">{t("picker.all")}</option>
            <option value="dev">{t("split.dev")}</option>
            <option value="test">{t("split.test")}</option>
          </select>
        </label>
      </div>

      {!manifest ? (
        <p className="picker-note">{t("picker.loading")}</p>
      ) : shown.length === 0 ? (
        <p className="picker-note">{t("picker.empty")}</p>
      ) : (
        <ul className="picker-list" ref={listRef} onKeyDown={onListKey} aria-labelledby={`${uid}-title`}>
          {shown.map((r) => {
            const selected = r.recordId === selectedId;
            return (
              <li key={r.recordId}>
                <button
                  type="button"
                  className="picker-row"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => onSelect(r.recordId)}
                >
                  <span className="picker-id">{r.recordId}</span>
                  <span className={`picker-label ${r.label ? "is-true" : "is-false"}`}>
                    {t(r.label ? "label.true" : "label.false")}
                  </span>
                  <span className="picker-split">{t(r.split === "dev" ? "split.dev" : "split.test")}</span>
                  <span className="picker-roles">
                    {channelRoles(r.channels).map((g) => (
                      <span
                        key={g.role}
                        className={`role-chip role-${g.role.toLowerCase()}`}
                        title={g.names.join(", ")}
                      >
                        {g.role}
                        {g.names.length > 1 && <span className="role-count">×{g.names.length}</span>}
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
