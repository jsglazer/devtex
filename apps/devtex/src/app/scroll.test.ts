import { describe, expect, it } from 'vitest';
import { ScrollLockLink } from './scroll.js';

function setup(on = true) {
  let t = 0;
  const frames: (() => void)[] = [];
  const calls: string[] = [];
  const link = new ScrollLockLink(
    {
      now: () => t,
      frame: (fn) => frames.push(fn),
      echoMs: 150,
      editorToRight: () => calls.push('right'),
      rightToEditor: () => calls.push('editor'),
    },
    on,
  );
  const flush = () => {
    for (const f of frames.splice(0)) f();
  };
  return { link, calls, flush, advance: (ms: number) => (t += ms) };
}

describe('ScrollLockLink (Update007)', () => {
  it('re-aligns the right pane when its content changes (first render, project switch)', () => {
    const { link, calls } = setup(true);
    link.rightChanged();
    expect(calls).toEqual(['right']);
  });

  it('does nothing while Scroll Lock is off', () => {
    const { link, calls, flush } = setup(false);
    link.rightChanged();
    link.editorScrolled();
    link.rightScrolled();
    flush();
    expect(calls).toEqual([]);
  });

  it('aligns once when switched on', () => {
    const { link, calls } = setup(false);
    link.set(true);
    expect(calls).toEqual(['right']);
    link.set(false);
    expect(calls).toEqual(['right']);
  });

  it('coalesces editor scrolls into one follow per frame', () => {
    const { link, calls, flush } = setup();
    link.editorScrolled();
    link.editorScrolled();
    link.editorScrolled();
    flush();
    expect(calls).toEqual(['right']);
  });

  it('ignores the echo of its own follow scroll, then follows again', () => {
    const { link, calls, flush, advance } = setup();
    link.editorScrolled();
    flush(); // editor -> right; the right pane's scroll event is an echo
    link.rightScrolled();
    flush();
    expect(calls).toEqual(['right']);
    advance(200);
    link.rightScrolled(); // a real scroll of the right pane
    flush();
    expect(calls).toEqual(['right', 'editor']);
    link.editorScrolled(); // echo of the editor follow
    flush();
    expect(calls).toEqual(['right', 'editor']);
  });
});
