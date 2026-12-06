import { EditorState, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  BookmarkStore,
  bookmarks,
  flagLines,
  minimalChange,
  neighbourFlag,
  setFlags,
  toggleFlag,
} from './bookmarks.js';

const start = (doc: string, lines: number[]) =>
  EditorState.create({ doc, extensions: bookmarks() }).update({ effects: setFlags.of(lines) })
    .state;
const after = (s: EditorState, t: TransactionSpec) => flagLines(s.update(t).state);

describe('bookmark flags (Update013)', () => {
  const doc = 'one\ntwo\nthree\nfour';
  it('toggles a line and clamps saved lines to the document', () => {
    const s = start(doc, [3, 99, 3]);
    expect(flagLines(s)).toEqual([3, 4]);
    expect(after(s, { effects: toggleFlag.of(3) })).toEqual([4]);
    expect(after(s, { effects: toggleFlag.of(1) })).toEqual([1, 3, 4]);
  });
  it('follows its line while text is added and removed', () => {
    const s = start(doc, [2]); // "two" is 4..7
    expect(after(s, { changes: { from: 0, insert: 'zero\n' } })).toEqual([3]);
    expect(after(s, { changes: { from: 4, insert: '\n' } })).toEqual([3]); // Enter at its start
    expect(after(s, { changes: { from: 4, insert: 'x' } })).toEqual([2]);
    expect(after(s, { changes: { from: 7, insert: '\n' } })).toEqual([2]); // Enter at its end
    expect(after(s, { changes: { from: 4, to: 7, insert: 'TWO' } })).toEqual([2]);
    expect(after(s, { changes: { from: 4, to: 7 } })).toEqual([2]); // emptied, not deleted
    expect(after(s, { changes: { from: 0, to: 4 } })).toEqual([1]);
  });
  it('goes away with its line, without moving to the next one', () => {
    expect(after(start(doc, [2]), { changes: { from: 4, to: 8 } })).toEqual([]);
    expect(after(start(doc, [2, 4]), { changes: { from: 4, to: 8 } })).toEqual([3]);
  });
  it('keeps flags in place when the file reloads from disk', () => {
    const next = 'one\nNEW\nNEW\ntwo\nthree\nfour';
    const c = minimalChange(doc, next);
    expect(doc.slice(0, c.from) + c.insert + doc.slice(c.to)).toBe(next);
    expect(after(start(doc, [1, 3]), { changes: c })).toEqual([1, 5]);
    expect(minimalChange('aa', 'aaa')).toEqual({ from: 2, to: 2, insert: 'a' });
  });
});

describe('jumping between flags (Update013)', () => {
  const flags: Record<string, number[]> = { a: [2, 9], b: [], c: [5] };
  const go = (cur: string, line: number, dir: 1 | -1) =>
    neighbourFlag(['a', 'b', 'c'], (p) => flags[p] ?? [], cur, line, dir);
  it('moves within the file, then through the other tabs, and wraps', () => {
    expect(go('a', 1, 1)).toEqual({ path: 'a', line: 2 });
    expect(go('a', 2, 1)).toEqual({ path: 'a', line: 9 });
    expect(go('a', 9, 1)).toEqual({ path: 'c', line: 5 });
    expect(go('c', 5, 1)).toEqual({ path: 'a', line: 2 });
    expect(go('c', 5, -1)).toEqual({ path: 'a', line: 9 });
    expect(go('a', 2, -1)).toEqual({ path: 'c', line: 5 });
    expect(go('b', 1, -1)).toEqual({ path: 'a', line: 9 });
  });
  it('finds nothing without flags', () => {
    expect(neighbourFlag(['a'], () => [], 'a', 1, 1)).toBeNull();
  });
});

describe('BookmarkStore (Update013)', () => {
  it('saves changes only, drops empty files and survives bad data', () => {
    const saves: string[] = [];
    const s = new BookmarkStore('{"a":[1,"x",0,4],"b":3}', (j) => saves.push(j));
    expect(s.get('a')).toEqual([1, 4]);
    expect(s.get('b')).toEqual([]);
    s.set('a', [1, 4]);
    expect(saves).toEqual([]);
    s.set('c', [7]);
    s.set('a', []);
    expect(saves.at(-1)).toBe('{"c":[7]}');
    expect(new BookmarkStore('not json', () => undefined).get('a')).toEqual([]);
  });
});
