import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { isCompletePdf, reloadSpec } from './reload.js';

/** Reload `doc` (cursor at `head`) with `text`: the new document and the cursor's line and column. */
function reload(doc: string, head: number, text: string) {
  const s = EditorState.create({ doc, selection: { anchor: head } });
  const n = s.update(reloadSpec(s, text)).state;
  const h = n.selection.main.head;
  const line = n.doc.lineAt(h);
  return { doc: n.doc.toString(), line: line.number, col: h - line.from };
}

describe('reloadSpec (Update015)', () => {
  const doc = 'one\ntwo\nthree\nfour';
  it('moves the cursor with its text when lines change above or below it', () => {
    expect(reload(doc, 10, `zero\n${doc}`)).toEqual({ doc: `zero\n${doc}`, line: 4, col: 2 });
    expect(reload(doc, 10, `${doc}\nfive`)).toEqual({ doc: `${doc}\nfive`, line: 3, col: 2 });
  });
  it('keeps the line and column when the edit covers the cursor', () => {
    expect(reload(doc, 10, 'ONE\ntwo\nTHREE\nFOUR')).toMatchObject({ line: 3, col: 2 });
    expect(reload(doc, 10, 'x')).toEqual({ doc: 'x', line: 1, col: 1 });
    expect(reload(doc, 18, '')).toEqual({ doc: '', line: 1, col: 0 });
  });
  it('takes CRLF text without extra lines or an out-of-range cursor', () => {
    const crlf = doc.replaceAll('\n', '\r\n');
    expect(reload(doc, doc.length, crlf)).toEqual({ doc, line: 4, col: 4 });
    expect(reload(doc, doc.length, `${crlf}\r\nfive`).doc).toBe(`${doc}\nfive`);
  });
});

describe('isCompletePdf (Update015)', () => {
  const pdf = (s: string) => isCompletePdf(new TextEncoder().encode(s));
  it('needs the end-of-file marker', () => {
    expect(pdf(`%PDF-1.7\n${'x'.repeat(5000)}\nstartxref\n9\n%%EOF\n`)).toBe(true);
    expect(pdf(`%PDF-1.7\n${'x'.repeat(5000)}`)).toBe(false);
    expect(pdf('')).toBe(false);
  });
});
