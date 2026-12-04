// Engine purity guard (Requirement 1.6).
// Fails if any source file under src/engine/ uses Math.random, imports react,
// or references window or document. The engine must stay pure, seeded and
// runnable in Node and the browser.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ENGINE_DIR = dirname(fileURLToPath(import.meta.url));
const SELF = basename(fileURLToPath(import.meta.url));
const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

interface Stripped {
  /** Source with comments removed; string literals kept (for import checks). */
  noComments: string;
  /** Source with comments and string/template text blanked (for identifier checks). */
  codeOnly: string;
}

/**
 * Minimal JS/TS scanner. Removes comments, and blanks string and template
 * text, so prose such as "the evidence window" in a comment or a rule text
 * does not count as a reference to the global `window`. Template `${...}`
 * expressions are kept as code. Regex literals are not special-cased; the
 * scanner errs toward treating their text as code (stricter, not looser).
 */
export function stripSource(src: string): Stripped {
  let noComments = "";
  let codeOnly = "";
  // Stack of brace depths for open template expressions.
  const templateStack: number[] = [];
  let braceDepth = 0;
  let i = 0;
  const n = src.length;

  const emitBoth = (s: string) => {
    noComments += s;
    codeOnly += s;
  };
  // Keep newlines so line numbers stay meaningful; blank everything else.
  const blank = (s: string) => s.replace(/[^\n]/g, " ");

  const scanTemplateText = () => {
    // Called just after an opening backtick or a closing `}` of `${...}`.
    while (i < n) {
      const c = src.charAt(i);
      if (c === "\\") {
        const s = src.slice(i, i + 2);
        noComments += s;
        codeOnly += blank(s);
        i += 2;
      } else if (c === "`") {
        emitBoth("`");
        i++;
        return;
      } else if (c === "$" && src[i + 1] === "{") {
        emitBoth("${");
        i += 2;
        templateStack.push(braceDepth);
        braceDepth++;
        return;
      } else {
        noComments += c;
        codeOnly += blank(c);
        i++;
      }
    }
  };

  while (i < n) {
    const c = src.charAt(i);
    const next = src[i + 1];
    if (c === "/" && next === "/") {
      while (i < n && src[i] !== "\n") i++;
    } else if (c === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      const nl = blank(src.slice(i, stop)).replace(/ /g, "");
      emitBoth(nl);
      i = stop;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      const lit = src.slice(i, Math.min(j + 1, n));
      noComments += lit;
      codeOnly += c + blank(lit.slice(1, -1)) + c;
      i = j + 1;
    } else if (c === "`") {
      emitBoth("`");
      i++;
      scanTemplateText();
    } else if (c === "{") {
      braceDepth++;
      emitBoth(c);
      i++;
    } else if (c === "}") {
      braceDepth--;
      emitBoth(c);
      i++;
      if (templateStack.length > 0 && templateStack[templateStack.length - 1] === braceDepth) {
        templateStack.pop();
        scanTemplateText();
      }
    } else {
      emitBoth(c);
      i++;
    }
  }
  return { noComments, codeOnly };
}

interface Violation {
  rule: string;
  line: number;
  text: string;
}

const IDENTIFIER_RULES: { rule: string; re: RegExp }[] = [
  { rule: "Math.random", re: /\bMath\s*(\?\.|\.)\s*random\b/g },
  // Bare global references. Property access like `evidence.window` is allowed;
  // `globalThis.window` / `self.document` style access is caught separately.
  { rule: "window", re: /(?<![.\w$])window\b/g },
  { rule: "document", re: /(?<![.\w$])document\b/g },
  {
    rule: "global window/document",
    re: /\b(globalThis|self|global)\s*(\?\.|\.)\s*(window|document)\b/g,
  },
];

const STRING_RULES: { rule: string; re: RegExp }[] = [
  // Math["random"] / Math['random'] (string kept in this view).
  { rule: "Math.random", re: /\bMath\s*\[\s*["'`]random["'`]\s*\]/g },
  // import ... from "react" | "react-dom" | "react/..." ; import "react"; export ... from "react"
  {
    rule: "react import",
    re: /\b(import|export)\b[^;]*?\bfrom\s*["'`]react(-dom)?(\/[^"'`]*)?["'`]/g,
  },
  { rule: "react import", re: /\bimport\s*["'`]react(-dom)?(\/[^"'`]*)?["'`]/g },
  // require("react") / import("react")
  {
    rule: "react import",
    re: /\b(require|import)\s*\(\s*["'`]react(-dom)?(\/[^"'`]*)?["'`]\s*\)/g,
  },
  // globalThis["window"] style access.
  {
    rule: "global window/document",
    re: /\b(globalThis|self|global)\s*\[\s*["'`](window|document)["'`]\s*\]/g,
  },
];

export function findViolations(src: string): Violation[] {
  const { noComments, codeOnly } = stripSource(src);
  const out: Violation[] = [];
  const lineOf = (text: string, idx: number) => text.slice(0, idx).split("\n").length;
  const scan = (text: string, rules: { rule: string; re: RegExp }[]) => {
    for (const { rule, re } of rules) {
      for (const m of text.matchAll(re)) {
        const line = lineOf(text, m.index ?? 0);
        out.push({ rule, line, text: src.split("\n")[line - 1]?.trim() ?? "" });
      }
    }
  };
  scan(codeOnly, IDENTIFIER_RULES);
  scan(noComments, STRING_RULES);
  return out;
}

function listEngineFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...listEngineFiles(full));
    else if (SOURCE_EXT.test(entry) && !(dir === ENGINE_DIR && entry === SELF)) files.push(full);
  }
  return files.sort();
}

describe("engine purity guard (Req 1.6)", () => {
  it("no file under src/engine/ uses Math.random, imports react, or references window/document", () => {
    const files = listEngineFiles(ENGINE_DIR);
    expect(files.length).toBeGreaterThan(0);
    const problems: string[] = [];
    for (const f of files) {
      for (const v of findViolations(readFileSync(f, "utf8"))) {
        problems.push(`${relative(ENGINE_DIR, f)}:${v.line} [${v.rule}] ${v.text}`);
      }
    }
    expect(problems, `Engine purity violations:\n${problems.join("\n")}`).toEqual([]);
  });

  describe("detector self-checks", () => {
    const flagged = (src: string) => findViolations(src).map((v) => v.rule);

    it.each([
      ["const x = Math.random();", "Math.random"],
      ["const x = Math . random();", "Math.random"],
      ["const x = Math['random']();", "Math.random"],
      ['import React from "react";', "react import"],
      ["import { useState } from 'react';", "react import"],
      ['import { createRoot } from "react-dom/client";', "react import"],
      ['import type { FC } from "react";', "react import"],
      ['import "react";', "react import"],
      ['const R = require("react");', "react import"],
      ['const R = await import("react");', "react import"],
      ["const w = window.innerWidth;", "window"],
      ["document.getElementById('x');", "document"],
      ["if (typeof window !== 'undefined') {}", "window"],
      ["const d = globalThis.document;", "global window/document"],
      ['const d = globalThis["window"];', "global window/document"],
      ["const s = `t=${window.x}`;", "window"],
    ])("flags %s", (src, rule) => {
      expect(flagged(src)).toContain(rule);
    });

    it.each([
      "// never use Math.random, window or document here",
      "/* import React from 'react' */",
      'const text = "beats throughout the evidence window";',
      "const t = `last 16 s of the evidence window: ${gap}`;",
      "const w = evidence.window;",
      "const windowStart = 14; const documentId = 'a';",
      'import { decode } from "./reactive";',
      'import x from "preact";',
      "const r = rng.random();",
    ])("does not flag %s", (src) => {
      expect(flagged(src)).toEqual([]);
    });
  });
});
