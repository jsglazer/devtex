import { describe, expect, it } from 'vitest';
import { eventKey, loadKeymap, menuAccelerators } from './config/keymap.js';

describe('bookmark shortcuts (Update013)', () => {
  const { bindings } = loadKeymap(null).value;
  it('⌃⌘↓ / ⌃⌘↑ jump between flags and ⌥⌘B toggles one', () => {
    const ev = { key: 'ArrowDown', code: 'ArrowDown', metaKey: true, ctrlKey: true };
    const key = eventKey({ ...ev, altKey: false, shiftKey: false });
    expect(bindings.find((b) => b.key === key)?.command).toBe('bookmark.next');
    const m = menuAccelerators(bindings);
    expect(m['bookmark.next']).toBe('CmdOrCtrl+Ctrl+Down');
    expect(m['bookmark.previous']).toBe('CmdOrCtrl+Ctrl+Up');
    expect(m['bookmark.toggle']).toBe('CmdOrCtrl+Alt+B');
  });
});
