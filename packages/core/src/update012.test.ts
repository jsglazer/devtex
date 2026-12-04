import { describe, expect, it } from 'vitest';
import { isReserved, loadKeymap, menuAccelerators, normalizeKey } from './config/keymap.js';

describe('default shortcuts (Update012)', () => {
  const { bindings } = loadKeymap(null).value;
  const bound = (k: string) => bindings.find((b) => b.key === normalizeKey(k))?.command;
  it('⌘W closes the current tab, not the window', () => {
    expect(bound('Mod-w')).toBe('file.closeFile');
    expect(isReserved('Mod-w')).toBe(false);
    // Close Window took ⇧⌘W, so keymap.json can't take it
    expect(isReserved('Mod-Shift-w')).toBe(true);
  });
  it('⌘P prints; Go to File… moved to ⌥⌘O', () => {
    expect(bound('Mod-p')).toBe('file.print');
    expect(bound('Mod-Alt-o')).toBe('file.quickOpen');
  });
  it('⇧⌘N inserts a snippet (⇧⌘I is free)', () => {
    expect(bound('Mod-Shift-n')).toBe('insert.snippet');
    expect(bound('Mod-Shift-i')).toBeUndefined();
  });
  it('the menu shows the new keys', () => {
    const m = menuAccelerators(bindings);
    expect(m['file.closeFile']).toBe('CmdOrCtrl+W');
    expect(m['file.print']).toBe('CmdOrCtrl+P');
    expect(m['file.quickOpen']).toBe('CmdOrCtrl+Alt+O');
    expect(m['insert.snippet']).toBe('CmdOrCtrl+Shift+N');
  });
});
