import { describe, expect, it } from 'vitest';
import { complete } from './completion.js';
import { fillTemplate, splitCursor } from './completion-data.js';
import { diagnose } from './diagnostics.js';
import { locateErrorStart, refineLogEntries, unclosedMath } from './errorlocate.js';
import { collectMacros } from './macros.js';
import { loadSnippets, parseSnippet, SAMPLE_SNIPPETS, SNIPPET_CURSOR } from './snippets.js';
import { loadKeymap } from './config/keymap.js';
import { loadToolbars } from './config/toolbars.js';

const ctx = (text: string) => ({
  text: text.replace('|', ''),
  pos: text.indexOf('|'),
  labels: [],
  citations: [],
  macros: collectMacros([]),
});

describe('completion inserts whole environments (Update010)', () => {
  it('offers environments by name after a backslash, with \\begin…\\end', () => {
    const r = complete(ctx('\\enum|'));
    const env = r?.options.find((o) => o.label === '\\enumerate');
    expect(env?.display).toBe('\\begin{enumerate}');
    expect(env?.apply).toBe('\\begin{enumerate}\n  \\item |\n\\end{enumerate}');
    expect(r?.from).toBe(0);
  });
  it('keeps commands ahead of environments (\\item before \\itemize)', () => {
    const labels = complete(ctx('\\item|'))?.options.map((o) => o.label) ?? [];
    expect(labels.indexOf('\\item')).toBeLessThan(labels.indexOf('\\itemize'));
  });
  it('\\begin and \\end reopen completion instead of leaving an empty {}', () => {
    const begin = complete(ctx('\\begi|'))?.options.find((o) => o.label === '\\begin');
    expect(begin).toMatchObject({ apply: '\\begin{', reopen: true });
  });
  it('\\begin{name completes the whole environment', () => {
    const r = complete(ctx('x \\begin{equ|}'));
    expect(r?.from).toBe(2);
    expect(r?.to).toBe(13);
    expect(r?.options[0]?.apply).toContain('\\end{equation}');
  });
});

describe('fillTemplate (wrapping a selection)', () => {
  it('puts the selection at the cursor marker', () => {
    expect(fillTemplate('\\textbf{|}', 'word')).toEqual({
      text: '\\textbf{word}',
      from: 8,
      to: 12,
    });
  });
  it('indents template lines and selected lines inside an environment', () => {
    const r = fillTemplate('\\begin{itemize}\n  \\item |\n\\end{itemize}', 'a\nb', '  ');
    expect(r.text).toBe('\\begin{itemize}\n    \\item a\n    b\n  \\end{itemize}');
    const env = fillTemplate('\\begin{center}\n  |\n\\end{center}', 'a\nb', '');
    expect(env.text).toBe('\\begin{center}\n  a\n  b\n\\end{center}');
    expect(env.text.slice(env.from, env.to)).toBe('a\n  b');
  });
  it('keeps the selection when the template has no marker', () => {
    expect(fillTemplate('\\alpha', 'x').text).toBe('\\alpha x');
  });
  it('supports another marker (snippets use <cursor>)', () => {
    expect(fillTemplate('\\begin{tabular}{l|c}<cursor>', 'T', '', SNIPPET_CURSOR).text).toBe(
      '\\begin{tabular}{l|c}T',
    );
    expect(splitCursor('a<cursor>b', SNIPPET_CURSOR)).toEqual({ text: 'ab', cursor: 1 });
  });
});

describe('error start location (Update010)', () => {
  const src = [
    '\\documentclass{article}', // 1
    '\\begin{document}', // 2
    'Price is \\$5 and $x = 1 here.', // 3  ($ opened, never closed)
    'More text on the next line.', // 4
    '', // 5  TeX reports Missing $ at the paragraph end
    'Fine $y$.', // 6
    '\\end{document}', // 7
  ].join('\n');
  it('finds the unclosed $ of the paragraph', () => {
    expect(unclosedMath(src)).toHaveLength(1);
    expect(locateErrorStart(src, 5, 'Missing $ inserted.')).toEqual({
      line: 3,
      hint: '$ opened here is never closed',
    });
  });
  it('ignores escaped dollars, comments and closed $$…$$', () => {
    expect(unclosedMath('a \\$ b % $ c\n$$x$$ and $y$')).toEqual([]);
  });
  it('finds the unclosed { for runaway arguments', () => {
    const t = 'a\n\\textbf{bold\nmore\n\nnext';
    expect(locateErrorStart(t, 4, 'Paragraph ended before \\textbf  was complete.')?.line).toBe(2);
  });
  it('uses "on input line N" from the message', () => {
    expect(
      locateErrorStart(
        'a\nb\nc\nd',
        4,
        '\\begin{itemize} on input line 2 ended by \\end{enumerate}.',
      )?.line,
    ).toBe(2);
  });
  it('refines error entries and keeps the reported line', () => {
    const [e] = refineLogEntries(
      [{ type: 'error', file: '/p/main.tex', line: 5, text: 'Missing $ inserted.' }],
      () => src,
    );
    expect(e).toMatchObject({ line: 3, reportedLine: 5 });
  });
  it('flags an unclosed $ in the editor diagnostics at the $', () => {
    const d = diagnose(src, { labels: new Set(), citekeys: null }).find((x) =>
      x.message.startsWith('Inline math'),
    );
    expect(d?.from).toBe(src.indexOf('$x'));
  });
});

describe('snippets (Update010)', () => {
  it('parses name, description and body', () => {
    const s = parseSnippet('Beamer/frame.tex', '% description: A slide\n\\begin{frame}<cursor>\n');
    expect(s).toEqual({
      name: 'Beamer / frame',
      path: 'Beamer/frame.tex',
      description: 'A slide',
      body: '\\begin{frame}<cursor>',
    });
  });
  it('keeps only .tex files, sorted by name', () => {
    const list = loadSnippets(SAMPLE_SNIPPETS);
    expect(list.every((s) => s.path.endsWith('.tex'))).toBe(true);
    expect(list.map((s) => s.name)).toEqual(
      [...list.map((s) => s.name)].sort((a, b) => a.localeCompare(b)),
    );
    expect(list.every((s) => s.body.includes(SNIPPET_CURSOR))).toBe(true);
  });
});

describe('Problems renamed to Log (Update010)', () => {
  it('maps the old pane.toggleProblems id in keymap.json and toolbars.json', () => {
    const known = new Set(['pane.toggleLog']);
    const k = loadKeymap('[{ "key": "Mod-Alt-l", "command": "pane.toggleProblems" }]', known);
    expect(k.errors).toEqual([]);
    expect(k.value.bindings).toContainEqual({ key: 'Alt-Cmd-l', command: 'pane.toggleLog' });
    const t = loadToolbars('[{ "id": "x", "items": ["pane.toggleProblems"] }]', known);
    expect(t.errors).toEqual([]);
    expect(t.value[0]?.items[0]).toEqual({ command: 'pane.toggleLog' });
  });
});
