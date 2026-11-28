/**
 * Auto-\end: closing the brace of `\begin{name}` (typed, or stepped over when
 * the editor auto-inserted it) adds the matching `\end{name}` on a new line
 * just below the current line, indented like the \begin line. Nothing is
 * added when the environment is already balanced (as many \end{name} as
 * \begin{name} in the document), inside comments/verbatim, or for
 * `\begin{document}` that already has its \end.
 * Pure: returns an edit for the editor to apply, or null.
 */
import type { TextEdit } from './autoitem.js';
import { isEscaped, maskNonCode } from './text.js';

const BEGIN_BEFORE_RE = /\\begin\s*\{([A-Za-z@*:-]+)\}$/;

function count(masked: string, kind: 'begin' | 'end', name: string): number {
  const re = new RegExp(`\\\\${kind}\\s*\\{${name.replace(/[*]/g, '\\*')}\\}`, 'g');
  let n = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) if (!isEscaped(masked, m.index)) n++;
  return n;
}

/** `pos` is the cursor, just after the `}` that closed `\begin{name}`. */
export function autoEndOnClose(text: string, pos: number): TextEdit | null {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  const masked = maskNonCode(text);
  const before = masked.slice(lineStart, pos);
  const m = BEGIN_BEFORE_RE.exec(before);
  const name = m?.[1];
  if (m === null || name === undefined) return null;
  if (isEscaped(masked, lineStart + m.index)) return null;
  if (count(masked, 'begin', name) <= count(masked, 'end', name)) return null;
  const lineEndAt = text.indexOf('\n', pos);
  const lineEnd = lineEndAt === -1 ? text.length : lineEndAt;
  const indent = /^[ \t]*/.exec(text.slice(lineStart, pos))?.[0] ?? '';
  return { from: lineEnd, to: lineEnd, insert: `\n${indent}\\end{${name}}`, cursor: pos };
}
