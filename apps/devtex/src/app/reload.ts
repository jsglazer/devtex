/** Pure helpers for showing a file again after it changed on disk. */
import type { EditorState, TransactionSpec } from '@codemirror/state';
import { minimalChange } from './bookmarks.js';

/**
 * Replace the document with `text` as one small edit. A cursor outside the
 * edit moves with its text; one inside it keeps its line and column. Line
 * endings are normalised first, because the editor stores \n only and offsets
 * into CRLF text would not fit its document.
 */
export function reloadSpec(state: EditorState, text: string): TransactionSpec {
  const next = state.toText(text);
  const c = minimalChange(state.doc.toString(), next.toString());
  const head = state.selection.main.head;
  const changes = { from: c.from, to: c.to, insert: c.insert };
  if (head <= c.from) return { changes, selection: { anchor: head } };
  if (head >= c.to)
    return { changes, selection: { anchor: head + c.insert.length - (c.to - c.from) } };
  const at = state.doc.lineAt(head);
  const line = next.line(Math.min(at.number, next.lines));
  return { changes, selection: { anchor: Math.min(line.from + head - at.from, line.to) } };
}

/** True when `bytes` ends like a finished PDF; false while a compiler is still writing it. */
export function isCompletePdf(bytes: Uint8Array): boolean {
  return new TextDecoder('latin1').decode(bytes.subarray(-1024)).includes('%%EOF');
}
