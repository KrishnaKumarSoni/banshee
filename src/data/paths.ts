// Relative URLs for every data and results file (Req 2.6).
// Paths are built from the Vite base (import.meta.env.BASE_URL, "./" in this
// project) and resolve against document.baseURI, so the static build works
// from a GitHub Pages sub-path. A returned path never starts with "/".

/** Normalize a base so it is relative and ends with "/". "/" or "/repo/" become "./". */
export function relativeBase(base: string | undefined): string {
  if (base === undefined || base === "" || base.startsWith("/")) return "./";
  return base.endsWith("/") ? base : `${base}/`;
}

const defaultBase = (): string => relativeBase(import.meta.env?.BASE_URL);

/** URL of a file under public/data/, e.g. dataUrl("manifest.json") -> "./data/manifest.json". */
export function dataUrl(file: string, base: string = defaultBase()): string {
  return `${relativeBase(base)}data/${file.replace(/^\/+/, "")}`;
}

/** URL of a file under public/results/, e.g. resultsUrl("benchmark.json"). */
export function resultsUrl(file: string, base: string = defaultBase()): string {
  return `${relativeBase(base)}results/${file.replace(/^\/+/, "")}`;
}

export const manifestUrl = (base?: string): string => dataUrl("manifest.json", base);
export const recordUrl = (id: string, base?: string): string =>
  dataUrl(`${encodeURIComponent(id)}.json`, base);
