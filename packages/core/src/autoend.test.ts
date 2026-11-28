import { describe, expect, it } from 'vitest';
import { autoEndOnClose } from './autoend.js';
import { complete } from './completion.js';
import { collectMacros } from './macros.js';

/** Apply autoEndOnClose at `|` and return the text with the cursor marked, or null. */
function run(doc: string): string | null {
  const pos = doc.indexOf('|');
  const text = doc.replace('|', '');
  const e = autoEndOnClose(text, pos);
  if (e === null) return null;
  const out = text.slice(0, e.from) + e.insert + text.slice(e.to);
  return `${out.slice(0, e.cursor)}|${out.slice(e.cursor)}`;
}

describe('auto-\\end on closing \\begin{…} (Update007)', () => {
  it('adds \\end{name} on the line just below', () => {
    expect(run('\\begin{enumerate}|')).toBe('\\begin{enumerate}|\n\\end{enumerate}');
    expect(run('a\n\\begin{enumerate}|\nb')).toBe('a\n\\begin{enumerate}|\n\\end{enumerate}\nb');
  });
  it('keeps the indentation of the \\begin line and puts \\end after the rest of the line', () => {
    expect(run('  \\begin{frame}|{Title}\n')).toBe('  \\begin{frame}|{Title}\n  \\end{frame}\n');
  });
  it('handles starred names and nested environments of the same name', () => {
    expect(run('\\begin{align*}|')).toBe('\\begin{align*}|\n\\end{align*}');
    const nested = '\\begin{itemize}\n  \\item a\n  \\begin{itemize}|\n\\end{itemize}';
    expect(run(nested)).toBe(
      '\\begin{itemize}\n  \\item a\n  \\begin{itemize}|\n  \\end{itemize}\n\\end{itemize}',
    );
  });
  it('does nothing when the environment is already closed', () => {
    expect(run('\\begin{itemize}|\n  \\item a\n\\end{itemize}')).toBeNull();
    expect(run('\\begin{document}|\n\\end{document}')).toBeNull();
  });
  it('does nothing in comments, after \\\\begin, or away from a \\begin', () => {
    expect(run('% \\begin{itemize}|')).toBeNull();
    expect(run('\\textbf{x}|')).toBeNull();
    expect(run('\\begin{itemize} x|')).toBeNull();
    expect(run('\\\\begin{itemize}|')).toBeNull();
  });
});

describe('\\begin{ completion replaces an auto-inserted } (Update007)', () => {
  const ctx = (text: string) => ({
    text: text.replace('|', ''),
    pos: text.indexOf('|'),
    labels: [],
    citations: [],
    macros: collectMacros([]),
  });
  it('extends the replaced range over the rest of the name and the }', () => {
    const doc = '\\begin{enu|}\nafter';
    const r = complete(ctx(doc));
    expect(r?.from).toBe(0);
    expect(r?.to).toBe(doc.indexOf('|') + 1);
    const tail = complete(ctx('\\begin{enu|merate}'));
    expect(tail?.to).toBe('\\begin{enumerate}'.length);
  });
  it('leaves the range at the cursor when no } follows', () => {
    expect(complete(ctx('\\begin{enu|'))?.to).toBeUndefined();
    expect(complete(ctx('\\begin{enu| x}'))?.to).toBeUndefined();
  });
});
