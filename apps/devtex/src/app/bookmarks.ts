/**
 * Bookmarks (Update013): red flags in the editor's left gutter. A right-click
 * in the gutter toggles one. Flags follow their line while the text is edited
 * and are remembered per file (absolute path), never written into the file.
 */
import { RangeSet, StateEffect, StateField, type EditorState, type Text } from '@codemirror/state';
import type { ChangeDesc, Extension } from '@codemirror/state';
import { EditorView, gutter, GutterMarker } from '@codemirror/view';

/** Set every flag of the document at once (1-based line numbers). */
export const setFlags = StateEffect.define<readonly number[]>();
/** Add or remove the flag of one line (1-based). */
export const toggleFlag = StateEffect.define<number>();

/** Line starts for `lines`, clamped to the document, sorted, without duplicates. */
function startsOf(doc: Text, lines: readonly number[]): number[] {
  const ns = lines.map((n) => Math.max(1, Math.min(n, doc.lines)));
  return [...new Set(ns)].sort((a, b) => a - b).map((n) => doc.line(n).from);
}

/** Move flags through an edit. A flag goes away only when its whole line is deleted. */
function mapFlags(
  flags: readonly number[],
  changes: ChangeDesc,
  before: Text,
  after: Text,
): number[] {
  const out = new Set<number>();
  for (const from of flags) {
    const to = before.lineAt(from).to;
    const end = Math.min(to + 1, before.length); // with its line break
    if (end > from && changes.mapPos(from, -1) === changes.mapPos(end, 1)) continue;
    out.add(after.lineAt(changes.mapPos(from, 1)).from);
  }
  return [...out].sort((a, b) => a - b);
}

/** Start positions of the flagged lines, ascending. */
const flagField = StateField.define<readonly number[]>({
  create: () => [],
  update(flags, tr) {
    let next = flags;
    if (tr.docChanged && next.length > 0)
      next = mapFlags(next, tr.changes, tr.startState.doc, tr.newDoc);
    for (const e of tr.effects) {
      if (e.is(setFlags)) next = startsOf(tr.newDoc, e.value);
      else if (e.is(toggleFlag)) {
        const [at] = startsOf(tr.newDoc, [e.value]);
        if (at === undefined) continue;
        next = next.includes(at)
          ? next.filter((p) => p !== at)
          : [...next, at].sort((a, b) => a - b);
      }
    }
    return next;
  },
});

/** Flagged line numbers (1-based), ascending. */
export function flagLines(state: EditorState): number[] {
  return (state.field(flagField, false) ?? []).map((p) => state.doc.lineAt(p).number);
}

class FlagMarker extends GutterMarker {
  override eq(): boolean {
    return true;
  }
  override toDOM(): Node {
    const s = document.createElement('span');
    s.className = 'dt-bookmark';
    s.textContent = '⚑︎';
    s.title = 'Bookmark (right-click to remove)';
    return s;
  }
}
const FLAG = new FlagMarker();

/** The flag column, plus right-click anywhere in the left gutter. */
export function bookmarks(): Extension {
  return [
    flagField,
    gutter({
      class: 'cm-dt-flags',
      markers: (v) => RangeSet.of(v.state.field(flagField).map((p) => FLAG.range(p))),
      initialSpacer: () => FLAG,
    }),
    EditorView.theme({
      '.cm-dt-flags .cm-gutterElement': { color: 'var(--dt-error)', padding: '0 2px 0 4px' },
      // a right-click would otherwise select the line number
      '.cm-gutters': { WebkitUserSelect: 'none', userSelect: 'none' },
      '.dt-bookmark': { fontSize: '1.25em', lineHeight: '1' },
    }),
  ];
}

/** Toggle a flag when the left gutter (flags, line numbers or folds) is right-clicked. */
export function gutterRightClick(view: EditorView): void {
  view.dom.addEventListener('contextmenu', (ev) => {
    if (!(ev.target instanceof Element) || ev.target.closest('.cm-gutters') === null) return;
    ev.preventDefault();
    const h = ev.clientY - view.documentTop;
    if (h > view.contentHeight) return; // below the last line
    const block = view.lineBlockAtHeight(h);
    view.dispatch({ effects: toggleFlag.of(view.state.doc.lineAt(block.from).number) });
  });
}

export interface FlagPlace {
  path: string;
  line: number;
}

/**
 * The flag after (1) or before (-1) `line` of `current`, going on through the
 * other open `files` in tab order and wrapping around. Null without flags.
 */
export function neighbourFlag(
  files: readonly string[],
  linesOf: (path: string) => readonly number[],
  current: string,
  line: number,
  dir: 1 | -1,
): FlagPlace | null {
  const all = files.flatMap((path, file) => linesOf(path).map((n) => ({ path, file, line: n })));
  const cur = files.indexOf(current);
  if (dir === -1) all.reverse();
  const hit = all.find((f) => (f.file - cur || f.line - line) * dir > 0) ?? all[0];
  return hit === undefined ? null : { path: hit.path, line: hit.line };
}

/** Flagged lines per file, kept between launches. */
export class BookmarkStore {
  private readonly files = new Map<string, readonly number[]>();

  constructor(
    saved: string | null,
    private readonly save: (json: string) => void,
  ) {
    try {
      const raw: unknown = JSON.parse(saved ?? '{}');
      if (typeof raw !== 'object' || raw === null) return;
      for (const [path, lines] of Object.entries(raw)) {
        if (!Array.isArray(lines)) continue;
        const ok = lines.filter((n): n is number => Number.isInteger(n) && (n as number) > 0);
        if (ok.length > 0) this.files.set(path, ok);
      }
    } catch {
      // unreadable: start without bookmarks
    }
  }

  get(path: string): readonly number[] {
    return this.files.get(path) ?? [];
  }

  /** Remember `lines` for `path`; saves only when they changed. */
  set(path: string, lines: readonly number[]): void {
    if (this.get(path).join() === lines.join()) return;
    if (lines.length === 0) this.files.delete(path);
    else this.files.set(path, [...lines]);
    this.save(JSON.stringify(Object.fromEntries(this.files)));
  }
}

/** The smallest single edit turning `a` into `b`, so a reload keeps flags outside it in place. */
export function minimalChange(a: string, b: string): { from: number; to: number; insert: string } {
  const max = Math.min(a.length, b.length);
  let s = 0;
  while (s < max && a[s] === b[s]) s++;
  let e = 0;
  while (e < max - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { from: s, to: a.length - e, insert: b.slice(s, b.length - e) };
}
