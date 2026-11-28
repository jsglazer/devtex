/**
 * Auto-\end: when typing closes the brace of `\begin{name}` (or steps over
 * the `}` that bracket-closing inserted), add `\end{name}` on the line below.
 * A transaction filter, so it sees both a typed `}` and closeBrackets'
 * step-over (a selection-only "input.type" transaction). The logic is
 * @devtex/core's autoEndOnClose.
 */
import { EditorState, type Extension, type TransactionSpec } from '@codemirror/state';
import { autoEndOnClose } from '@devtex/core';

export function autoEnd(): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.isUserEvent('input.type')) return tr;
    const sel = tr.newSelection;
    if (sel.ranges.length !== 1 || !sel.main.empty) return tr;
    const pos = sel.main.head;
    const doc = tr.newDoc;
    if (pos === 0 || doc.sliceString(pos - 1, pos) !== '}') return tr;
    // only when this transaction typed the `}` or stepped over it
    const typed = tr.docChanged
      ? (() => {
          let hit = false;
          tr.changes.iterChanges((_fa, _ta, fromB, toB, ins) => {
            if (toB === pos && fromB < toB && ins.toString().endsWith('}')) hit = true;
          });
          return hit;
        })()
      : tr.startState.selection.main.head === pos - 1;
    if (!typed) return tr;
    const edit = autoEndOnClose(doc.toString(), pos);
    if (edit === null) return tr;
    const extra: TransactionSpec = {
      changes: { from: edit.from, to: edit.to, insert: edit.insert },
      selection: { anchor: edit.cursor },
      sequential: true,
    };
    return [tr, extra];
  });
}
