/**
 * Wrapping selected text with a command or environment.
 *
 * Typing `\` over a selection normally deletes it. Here the deleted text is
 * kept aside (a state field) while a command name is typed after the `\`;
 * accepting a completion then inserts the command around it:
 * select "word", type `\textb`, accept → `\textbf{word}`; type `\enum`,
 * accept → `\begin{enumerate} \item word \end{enumerate}`. Typing anything
 * that is not part of a command name forgets the text (it stays deleted, as
 * in any editor). The same template filling serves palette and snippet
 * insertion with a selection.
 */
import {
  EditorSelection,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import { fillTemplate } from '@devtex/core';

export interface PendingWrap {
  /** Offset of the typed `\` (where a completion's range starts). */
  at: number;
  text: string;
  /** The cursor was at the end of the selection (dragged forwards), not the start. */
  atEnd: boolean;
}

const clearWrap = StateEffect.define<null>();

/** Text after the `\` while a command (or \begin{name) is still being typed. */
const TYPING = /^\\[A-Za-z@]*(?:\{[A-Za-z@*:-]*\}?)?$/;

const wrapField = StateField.define<PendingWrap | null>({
  create: () => null,
  update(value, tr) {
    if (tr.effects.some((e) => e.is(clearWrap))) return null;
    const sel = tr.startState.selection;
    // `\` typed over a single non-empty selection: remember what it replaced
    if (tr.isUserEvent('input.type') && sel.ranges.length === 1 && !sel.main.empty) {
      let typed: { from: number; text: string } | null = null;
      const atEnd = sel.main.head === sel.main.to;
      let count = 0;
      tr.changes.iterChanges((fromA, toA, fromB, _toB, ins) => {
        count++;
        if (fromA === sel.main.from && toA === sel.main.to && ins.toString() === '\\')
          typed = { from: fromB, text: tr.startState.sliceDoc(fromA, toA) };
      });
      if (typed !== null && count === 1) {
        const t: { from: number; text: string } = typed;
        return { at: t.from, text: t.text, atEnd };
      }
    }
    if (value === null) return null;
    const at = tr.changes.mapPos(value.at, 1);
    const head = tr.state.selection.main.head;
    if (tr.state.selection.ranges.length !== 1 || head <= at) return null;
    if (!TYPING.test(tr.state.sliceDoc(at, head))) return null;
    return at === value.at ? value : { ...value, at };
  },
});

export function selectionWrap(): Extension {
  return wrapField;
}

export function pendingWrap(state: EditorState): PendingWrap | null {
  return state.field(wrapField, false) ?? null;
}

interface Target {
  state: EditorState;
  dispatch: (spec: TransactionSpec) => void;
}

/**
 * Replace [from, to) with `template` (cursor marker `marker`), putting `text`
 * at the marker. `cursor` 'select' selects the wrapped text (palettes,
 * snippets); 'after' leaves the cursor just past the whole wrapper; 'start' /
 * 'end' put it back where it was in the text, at its start or end (the `\`
 * typed over a selection, Update012: \textbf{word|} when `word` was selected
 * forwards). Template lines are indented like the line they
 * start on; a multi-line `text` is re-indented to the marker's column.
 */
export function wrapInsert(
  view: Target,
  from: number,
  to: number,
  template: string,
  text: string,
  marker = '|',
  cursor: 'select' | 'after' | 'start' | 'end' = 'select',
): void {
  const { state } = view;
  const line = state.doc.lineAt(from);
  let indent = /^[ \t]*/.exec(line.text)?.[0] ?? '';
  let body = text;
  // whole lines selected: keep the final newline outside the wrapper
  let trail = '';
  if (body.endsWith('\n')) {
    body = body.slice(0, -1);
    trail = '\n';
  }
  // selection began at column 0: its own leading whitespace is the indent, kept before the wrapper
  let lead = '';
  if (from === line.from) {
    lead = /^[ \t]*/.exec(body)?.[0] ?? '';
    body = body.slice(lead.length);
    indent = lead;
  }
  // later lines carry the base indent already; drop it so fillTemplate doesn't double it
  body = body
    .split('\n')
    .map((l, i) => (i > 0 && l.startsWith(indent) ? l.slice(indent.length) : l))
    .join('\n');
  const filled = fillTemplate(template, body, indent, marker);
  const start = from + lead.length;
  view.dispatch({
    changes: { from, to, insert: lead + filled.text + trail },
    selection:
      cursor === 'after'
        ? EditorSelection.cursor(start + filled.text.length)
        : cursor === 'start'
          ? EditorSelection.cursor(start + filled.from)
          : cursor === 'end'
            ? EditorSelection.cursor(start + filled.to)
            : EditorSelection.range(start + filled.from, start + filled.to),
    effects: clearWrap.of(null),
    userEvent: 'input.complete',
    scrollIntoView: true,
  });
}
