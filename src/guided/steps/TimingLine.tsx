// "Analysed in your browser in N ms · S samples" (guided-experience Req A5.1, A5.2).
// A small secondary line under the verdict. The numbers come from liveTiming.ts
// (runtime measurement and record data) and render in JetBrains Mono, tabular.

import { Fragment } from "react";
import { STRINGS } from "../../strings";
import { formatCount, formatMs, type LiveTiming } from "../liveTiming";

export function TimingLine({ timing }: { timing: LiveTiming }) {
  const values: Readonly<Record<string, string>> = { ms: formatMs(timing.ms), samples: formatCount(timing.samples) };
  // Split the template on its {placeholders} so each number gets its own numeric span.
  const parts = STRINGS["guided.timing.line"].text.split(/\{(\w+)\}/);
  return (
    <p className="verdict-timing">
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="verdict-timing-num">
            {values[part] ?? `{${part}}`}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </p>
  );
}
