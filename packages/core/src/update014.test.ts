import { describe, expect, it } from 'vitest';
import { loadKeymap, menuAccelerators } from './config/keymap.js';

describe('new file shortcut (Update014)', () => {
  it('⌘N creates a file; ⇧⌘N still inserts a snippet', () => {
    const m = menuAccelerators(loadKeymap(null).value.bindings);
    expect(m['file.new']).toBe('CmdOrCtrl+N');
    expect(m['insert.snippet']).toBe('CmdOrCtrl+Shift+N');
  });
});
