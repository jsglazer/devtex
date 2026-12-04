import { CompletionContext, type Completion } from '@codemirror/autocomplete';
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { latexCompletionSource, type ProjectKnowledge } from './assist.js';
import { insertTemplate } from './commands.js';
import { structure } from './structure.js';
import { pendingWrap, selectionWrap } from './wrap.js';

const knowledge: ProjectKnowledge = {
  labels: () => [],
  citations: () => [],
  citekeys: () => null,
  macros: () => new Map(),
};

/** A minimal view: state + dispatch (what completion `apply` functions use). */
function view(doc: string, anchor: number, head = anchor) {
  let state = EditorState.create({
    doc,
    selection: EditorSelection.single(anchor, head),
    extensions: [structure(), selectionWrap()],
  });
  return {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec | import('@codemirror/state').Transaction) {
      state = 'startState' in spec ? spec.state : state.update(spec).state;
    },
    type(text: string) {
      const { from, to } = state.selection.main;
      state = state.update({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        userEvent: 'input.type',
      }).state;
    },
    selected: () => state.sliceDoc(state.selection.main.from, state.selection.main.to),
  };
}

function accept(v: ReturnType<typeof view>, label: string): void {
  const r = latexCompletionSource(knowledge)(
    new CompletionContext(v.state, v.state.selection.main.head, false),
  );
  const c = r?.options.find((o) => o.label === label);
  expect(c, label).toBeDefined();
  const apply = c?.apply;
  expect(typeof apply).toBe('function');
  if (typeof apply === 'function' && r)
    apply(v as never, c as Completion, r.from, r.to ?? v.state.selection.main.head);
}

describe('wrapping a selection by typing \\ and completing (Update010)', () => {
  it('keeps the selected text while a command name is typed', () => {
    const v = view('say hello now', 4, 9);
    v.type('\\');
    expect(pendingWrap(v.state)).toEqual({ at: 4, text: 'hello', atEnd: true });
    v.type('textb');
    expect(pendingWrap(v.state)?.text).toBe('hello');
    v.type(' ');
    expect(pendingWrap(v.state)).toBeNull();
  });
  it('wraps it with a command', () => {
    const v = view('say hello now', 4, 9);
    v.type('\\');
    v.type('textb');
    accept(v, '\\textbf');
    expect(v.state.doc.toString()).toBe('say \\textbf{hello} now');
    expect(pendingWrap(v.state)).toBeNull();
  });
  it('puts the cursor back where it was: end of a forward selection (Update012)', () => {
    const v = view('say hello now', 4, 9);
    v.type('\\');
    v.type('textb');
    accept(v, '\\textbf');
    expect(v.selected()).toBe('');
    expect(v.state.selection.main.head).toBe('say \\textbf{hello'.length);
  });
  it('puts the cursor back where it was: start of a backward selection (Update012)', () => {
    const v = view('say hello now', 9, 4);
    v.type('\\');
    expect(pendingWrap(v.state)?.atEnd).toBe(false);
    v.type('textb');
    accept(v, '\\textbf');
    expect(v.selected()).toBe('');
    expect(v.state.selection.main.head).toBe('say \\textbf{'.length);
  });
  it('wraps selected lines in a whole environment', () => {
    const v = view('a\nb\n', 0, 4);
    v.type('\\');
    v.type('enum');
    accept(v, '\\enumerate');
    expect(v.state.doc.toString()).toBe('\\begin{enumerate}\n  \\item a\n  b\n\\end{enumerate}\n');
    expect(v.state.selection.main.head).toBe('\\begin{enumerate}\n  \\item a\n  b'.length);
  });
});

describe('\\begin from the command list (Update010)', () => {
  it('inserts \\begin{ and leaves completion to the environment name', () => {
    const v = view('\\beg', 4);
    accept(v, '\\begin');
    expect(v.state.doc.toString()).toBe('\\begin{');
  });
  it('the next completion inserts the matching \\end', () => {
    const v = view('\\begin{ali', 10);
    accept(v, 'align');
    expect(v.state.doc.toString()).toBe('\\begin{align}\n  \n\\end{align}');
  });
});

describe('palette insertion with a selection (Update010)', () => {
  it('wraps instead of replacing', () => {
    let state = EditorState.create({
      doc: 'x\n  one\n  two\n',
      selection: { anchor: 2, head: 14 },
    });
    insertTemplate(
      { state, dispatch: (tr) => (state = tr.state) },
      '\\begin{center}\n  |\n\\end{center}',
    );
    expect(state.doc.toString()).toBe('x\n  \\begin{center}\n    one\n    two\n  \\end{center}\n');
  });
});
