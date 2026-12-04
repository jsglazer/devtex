import { describe, expect, it } from 'vitest';
import { OpenFiles } from './open-files.js';

describe('tab switching with ⇧⌘[ / ⇧⌘] (Update011)', () => {
  const tabs = () => {
    const t = new OpenFiles();
    for (const f of ['/a.tex', '/b.tex', '/c.tex']) t.add(f);
    return t;
  };
  it('steps right and left', () => {
    expect(tabs().neighbour('/a.tex', 1)).toBe('/b.tex');
    expect(tabs().neighbour('/b.tex', -1)).toBe('/a.tex');
  });
  it('wraps around at either end', () => {
    expect(tabs().neighbour('/c.tex', 1)).toBe('/a.tex');
    expect(tabs().neighbour('/a.tex', -1)).toBe('/c.tex');
  });
  it('starts at an end when the current file has no tab, and is null with no tabs', () => {
    expect(tabs().neighbour('/x.tex', 1)).toBe('/a.tex');
    expect(tabs().neighbour('/x.tex', -1)).toBe('/c.tex');
    expect(new OpenFiles().neighbour('', 1)).toBeNull();
  });
});
