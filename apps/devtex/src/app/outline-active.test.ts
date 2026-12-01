import { describe, expect, it } from 'vitest';
import { activeOutlineIndex } from './panels.js';

describe('outline highlight (Update010)', () => {
  const items = [
    { kind: 'section', file: 'main.tex', line: 5 },
    { kind: 'label', file: 'main.tex', line: 6 },
    { kind: 'section', file: 'ch1.tex', line: 1 },
    { kind: 'section', file: 'main.tex', line: 20 },
    { kind: 'frame', file: 'main.tex', line: 30 },
  ];
  it('picks the last section or frame at or above the cursor in the same file', () => {
    expect(activeOutlineIndex(items, 'main.tex', 25)).toBe(3);
    expect(activeOutlineIndex(items, 'main.tex', 30)).toBe(4);
    expect(activeOutlineIndex(items, 'main.tex', 6)).toBe(0); // labels are skipped
    expect(activeOutlineIndex(items, 'ch1.tex', 99)).toBe(2);
  });
  it('highlights nothing above the first heading', () => {
    expect(activeOutlineIndex(items, 'main.tex', 2)).toBe(-1);
    expect(activeOutlineIndex(items, 'other.tex', 50)).toBe(-1);
  });
});
