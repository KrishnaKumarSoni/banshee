// TermChip (guided-experience Req 5.2, 5.3, 5.7): the Plain_Term as primary
// text, the Technical_Term as a smaller secondary label, and a Toggletip with
// its Term_Definition. A Technical_Term is never shown without its Plain_Term:
// when the plain text sits elsewhere (e.g. the Verdict_Headline above), the
// caller passes `plain={null}` and places the chip next to it.

import type { ReactNode } from "react";
import { Toggletip } from "./Toggletip";
import type { Term } from "./vocabulary";

export interface TermChipProps {
  /** Primary text; null when the caller shows the Plain_Term itself. */
  plain: ReactNode | null;
  /** Secondary Technical_Term label. */
  tech: string;
  /** Term_Definition (≤25 words). */
  definition: string;
  className?: string;
}

export function TermChip({ plain, tech, definition, className }: TermChipProps) {
  return (
    <span className={className ? `term-chip ${className}` : "term-chip"}>
      {plain === null ? null : <span className="term-plain">{plain}</span>}
      <span className="term-tech term-tech-chip">
        {tech}
        <Toggletip term={tech} definition={definition} />
      </span>
    </span>
  );
}

/** A Vocabulary Term as a chip. */
export function VocabChip({ term, plain, className }: { term: Term; plain?: ReactNode | null; className?: string }) {
  return (
    <TermChip
      plain={plain === undefined ? term.plain : plain}
      tech={term.tech}
      definition={term.def}
      className={className}
    />
  );
}
