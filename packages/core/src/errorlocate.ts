/**
 * Where a LaTeX error *starts*. TeX reports an error where it noticed it,
 * often well after the cause: a missing closing `$` is reported at the end of
 * the paragraph, a missing `}` at the next paragraph or the end of the file.
 * These helpers scan the source to find the opening that was never closed,
 * so the Log and the editor can point at the real cause.
 */
import type { LogEntry } from './latexlog.js';
import { lineOfOffset, lineStarts, maskNonCode } from './text.js';

export interface MathProblem {
  from: number;
  to: number;
  message: string;
}

/** Paragraph spans [from, to) of `text`: TeX ends a paragraph at a blank line. */
function paragraphs(text: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  const re = /\n[ \t]*\n/g;
  let start = 0;
  for (const m of text.matchAll(re)) {
    out.push({ from: start, to: m.index });
    start = m.index + 1;
  }
  out.push({ from: start, to: text.length });
  return out;
}

/** `$`/`$$` math opened and never closed within its paragraph (masked text: comments/verbatim ignored). */
export function unclosedMath(text: string): MathProblem[] {
  const masked = maskNonCode(text);
  const out: MathProblem[] = [];
  for (const p of paragraphs(masked)) {
    let open: { kind: '$' | '$$'; at: number } | null = null;
    for (let i = p.from; i < p.to; i++) {
      const ch = masked[i];
      if (ch === '\\') {
        i++; // skip the escaped character (\$, \\, …)
        continue;
      }
      if (ch !== '$') continue;
      const dbl = masked[i + 1] === '$';
      if (open === null) {
        open = { kind: dbl ? '$$' : '$', at: i };
        if (dbl) i++;
      } else if (open.kind === '$$') {
        if (dbl) {
          open = null;
          i++;
        }
        // a lone `$` inside $$…$$ is left for TeX to report
      } else {
        open = null; // `$` closes inline math (a following `$` opens new math)
      }
    }
    if (open !== null)
      out.push({
        from: open.at,
        to: open.at + open.kind.length,
        message:
          open.kind === '$'
            ? 'Inline math $ is not closed in this paragraph'
            : 'Display math $$ is not closed in this paragraph',
      });
  }
  return out;
}

/** Offset of the innermost `{` still open at `pos` (masked text), or -1. */
function unclosedBraceBefore(masked: string, pos: number): number {
  const stack: number[] = [];
  for (let i = 0; i < pos && i < masked.length; i++) {
    const ch = masked[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '{') stack.push(i);
    else if (ch === '}') stack.pop();
  }
  return stack.length > 0 ? (stack[stack.length - 1] ?? -1) : -1;
}

export interface ErrorStart {
  /** 1-based line where the problem starts. */
  line: number;
  /** Short explanation of what was found there. */
  hint: string;
}

const MISSING_DOLLAR = /Missing \$ inserted|Display math should end with \$\$/;
const RUNAWAY = /Runaway argument|File ended while scanning|Paragraph ended before .* was complete/;
const MISSING_BRACE = /Missing \} inserted/;
const INPUT_LINE = /on input line (\d+)/;

/**
 * Find where the error TeX reported at `reportedLine` of `text` starts.
 * Returns null when the reported line is already the best answer.
 */
export function locateErrorStart(
  text: string,
  reportedLine: number,
  message: string,
): ErrorStart | null {
  const starts = lineStarts(text);
  if (reportedLine < 1 || reportedLine > starts.length) return null;
  // e.g. "\begin{itemize} on input line 12 ended by \end{enumerate}"
  const input = INPUT_LINE.exec(message);
  if (input && input[1] !== undefined) {
    const n = Number.parseInt(input[1], 10);
    if (n >= 1 && n < reportedLine) return { line: n, hint: 'opened here' };
  }
  const lineEnd = (starts[reportedLine] ?? text.length + 1) - 1;
  if (MISSING_DOLLAR.test(message)) {
    // the last unclosed $ at or before the reported line
    const open = unclosedMath(text)
      .filter((p) => p.from <= lineEnd)
      .pop();
    if (open !== undefined) {
      const line = lineOfOffset(starts, open.from);
      return {
        line,
        hint: `${text.slice(open.from, open.to)} opened here is never closed`,
      };
    }
    return null;
  }
  if (RUNAWAY.test(message) || MISSING_BRACE.test(message)) {
    const masked = maskNonCode(text);
    const at = unclosedBraceBefore(masked, lineEnd);
    if (at !== -1) {
      const line = lineOfOffset(starts, at);
      if (line !== reportedLine) return { line, hint: '{ opened here is never closed' };
    }
  }
  return null;
}

/**
 * Point each error at the line where it starts. `read` returns the source
 * text of a log entry's file (as compiled), or undefined when unknown. The
 * reported line is kept in `reportedLine` when it moves.
 */
export function refineLogEntries(
  entries: readonly LogEntry[],
  read: (file: string) => string | undefined,
): LogEntry[] {
  return entries.map((e) => {
    if (e.type !== 'error') return e;
    const text = read(e.file);
    if (text === undefined) return e;
    const start = locateErrorStart(text, e.line, e.text);
    if (start === null || start.line === e.line) return e;
    return { ...e, line: start.line, reportedLine: e.line, hint: start.hint };
  });
}
