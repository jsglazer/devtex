export type PrintTarget = 'pdf' | 'preview' | 'source';

/**
 * What File ▸ Print… prints (Update013): the PDF whenever it is showing, the
 * live preview when it is showing and was used last, otherwise the source.
 */
export function printTarget(
  showing: 'preview' | 'pdf' | null,
  last: 'editor' | 'preview',
): PrintTarget {
  if (showing === 'pdf') return 'pdf';
  return showing === 'preview' && last === 'preview' ? 'preview' : 'source';
}
