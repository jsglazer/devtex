/**
 * Source <-> HTML preview mapping. The preview emits data-source-file /
 * data-source-line / data-source-end-line on every block and data-source-line
 * on inner elements (headings, list items, table rows, display math). These
 * pure helpers choose the best target; the UI only reads attributes and
 * scrolls/highlights.
 */

export interface BlockSpan {
  id: string;
  file: string;
  startLine: number;
  endLine: number;
}

/**
 * Block that contains (file, line); else the nearest block in the same file
 * (following block preferred, e.g. for a blank line between paragraphs).
 */
export function findBlockForLine<T extends BlockSpan>(
  blocks: readonly T[],
  file: string,
  line: number,
): T | undefined {
  let before: T | undefined;
  let after: T | undefined;
  for (const b of blocks) {
    if (b.file !== file) continue;
    if (line >= b.startLine && line <= b.endLine) return b;
    if (b.endLine < line && (before === undefined || b.endLine > before.endLine)) before = b;
    if (b.startLine > line && (after === undefined || b.startLine < after.startLine)) after = b;
  }
  return after ?? before;
}

/** Inner element line to highlight: the greatest candidate <= line. */
export function bestInnerLine(candidates: readonly number[], line: number): number | undefined {
  let best: number | undefined;
  for (const c of candidates) if (c <= line && (best === undefined || c > best)) best = c;
  return best;
}

/** Source target for a click inside the preview (innermost attributes first). */
export function sourceTargetFromAttributes(
  chain: readonly { file?: string | null; line?: string | null }[],
): { file: string; line: number } | undefined {
  let line: number | undefined;
  for (const el of chain) {
    if (line === undefined && el.line !== undefined && el.line !== null) {
      const n = Number.parseInt(el.line, 10);
      if (Number.isFinite(n)) line = n;
    }
    if (el.file !== undefined && el.file !== null && line !== undefined)
      return { file: el.file, line };
  }
  return undefined;
}

/** A source line and the vertical position (px, pane content coordinates) where it starts. */
export interface ScrollAnchor {
  line: number;
  y: number;
}

/**
 * Anchors usable for piecewise-linear interpolation: sorted by line, with
 * entries dropped whose position runs backwards (side-by-side columns, floats)
 * or repeats a line, so both line and y are non-decreasing.
 */
export function monotonicAnchors(anchors: readonly ScrollAnchor[]): ScrollAnchor[] {
  const sorted = anchors
    .filter((a) => Number.isFinite(a.line) && Number.isFinite(a.y))
    .sort((a, b) => a.line - b.line || a.y - b.y);
  const out: ScrollAnchor[] = [];
  for (const a of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && (a.y < last.y || a.line === last.line)) continue;
    out.push(a);
  }
  return out;
}

/**
 * Scroll Lock: vertical position of fractional source `line` (12.5 = half way
 * through line 12), interpolated between the anchors around it and clamped to
 * the first/last anchor. Null without anchors.
 */
export function lineToY(anchors: readonly ScrollAnchor[], line: number): number | null {
  const a = monotonicAnchors(anchors);
  const first = a[0];
  if (first === undefined) return null;
  if (line <= first.line) return first.y;
  for (let i = 1; i < a.length; i++) {
    const lo = a[i - 1];
    const hi = a[i];
    if (lo === undefined || hi === undefined) continue;
    if (line <= hi.line) return lo.y + ((hi.y - lo.y) * (line - lo.line)) / (hi.line - lo.line);
  }
  return a[a.length - 1]?.y ?? null;
}

/** The inverse of lineToY: the fractional source line at vertical position `y`. */
export function yToLine(anchors: readonly ScrollAnchor[], y: number): number | null {
  const a = monotonicAnchors(anchors);
  const first = a[0];
  if (first === undefined) return null;
  if (y <= first.y) return first.line;
  for (let i = 1; i < a.length; i++) {
    const lo = a[i - 1];
    const hi = a[i];
    if (lo === undefined || hi === undefined) continue;
    if (y < hi.y) return lo.line + ((hi.line - lo.line) * (y - lo.y)) / (hi.y - lo.y);
  }
  return a[a.length - 1]?.line ?? null;
}
