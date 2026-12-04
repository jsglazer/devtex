import { describe, expect, it } from 'vitest';
import { splitBlocks } from './blocks.js';
import { complete } from './completion.js';
import {
  DEFAULT_KEYMAP,
  eventKey,
  isReserved,
  loadKeymap,
  menuAccelerators,
  normalizeKey,
  toMenuAccelerator,
} from './config/keymap.js';
import { collectMacros } from './macros.js';
import { makeParser, renderBlockTemplate } from './render/html.js';

function render(src: string): string {
  const macros = collectMacros([]);
  const [block] = splitBlocks('a.tex', src);
  if (!block) throw new Error('no block');
  return renderBlockTemplate(block, macros, makeParser(macros)).html;
}

const key = (k: Partial<Parameters<typeof eventKey>[0]> & { key: string; code: string }) =>
  eventKey({ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...k });

describe('default shortcuts (Update011)', () => {
  const bound = (k: string) =>
    loadKeymap(null).value.bindings.find((b) => b.key === normalizeKey(k))?.command;
  it('⌘⇧[ and ⌘⇧] move through the tabs', () => {
    expect(bound('Mod-Shift-[')).toBe('tab.previous');
    expect(bound('Mod-Shift-]')).toBe('tab.next');
  });
  it('⌘⇧B builds (⌘R still does too)', () => {
    expect(bound('Mod-Shift-b')).toBe('compile.pdf');
    expect(bound('Mod-r')).toBe('compile.pdf');
  });
  it('⌘⇧E opens the environment palette; Emphasis has no default key', () => {
    expect(bound('Mod-Shift-e')).toBe('palette.environments');
    expect(DEFAULT_KEYMAP.some((b) => b.command === 'format.emph')).toBe(false);
  });
  it('none of the new defaults is reserved', () => {
    for (const k of ['Mod-Shift-[', 'Mod-Shift-]', 'Mod-Shift-b', 'Mod-Shift-e'])
      expect(isReserved(k), k).toBe(false);
  });
});

describe('keymap.json drives the menu (Update011)', () => {
  it('converts keys to menu accelerators', () => {
    expect(toMenuAccelerator('Cmd-Shift-b')).toBe('CmdOrCtrl+Shift+B');
    expect(toMenuAccelerator('Alt-Cmd-f')).toBe('CmdOrCtrl+Alt+F');
    expect(toMenuAccelerator('Cmd--')).toBe('CmdOrCtrl+-');
    expect(toMenuAccelerator('Cmd-=')).toBe('CmdOrCtrl+=');
    expect(toMenuAccelerator('Ctrl-Alt-ArrowUp')).toBe('Ctrl+Alt+Up');
    expect(toMenuAccelerator('Cmd-1')).toBe('CmdOrCtrl+1');
  });
  it('leaves shifted punctuation and Fn keys to the webview', () => {
    expect(toMenuAccelerator('Shift-Cmd-[')).toBeNull();
    expect(toMenuAccelerator('Fn-e')).toBeNull();
  });
  it('gives each command its first menu-showable key, and null when unbound', () => {
    const m = menuAccelerators(loadKeymap(null).value.bindings);
    expect(m['compile.pdf']).toBe('CmdOrCtrl+R');
    expect(m['palette.environments']).toBe('CmdOrCtrl+Shift+E');
    expect(m['tab.next']).toBeNull();
    expect(m['format.emph']).toBeUndefined(); // not keymap-managed by default
  });
  it('follows a remap and frees a key taken from another command', () => {
    const text = JSON.stringify([
      { key: 'Mod-Shift-e', command: 'format.emph' },
      { key: 'Mod-r', command: '' },
    ]);
    const m = menuAccelerators(loadKeymap(text).value.bindings);
    expect(m['format.emph']).toBe('CmdOrCtrl+Shift+E');
    expect(m['palette.environments']).toBeNull();
    expect(m['compile.pdf']).toBe('CmdOrCtrl+Shift+B');
  });
});

describe('key events to bindings (Update011)', () => {
  it('reads ⌘⇧[ by its physical key, not the shifted {', () => {
    expect(key({ key: '{', code: 'BracketLeft', metaKey: true, shiftKey: true })).toBe(
      normalizeKey('Mod-Shift-['),
    );
    expect(key({ key: '}', code: 'BracketRight', metaKey: true, shiftKey: true })).toBe(
      normalizeKey('Mod-Shift-]'),
    );
  });
  it('reads letters and digits regardless of Shift/Option', () => {
    expect(key({ key: 'B', code: 'KeyB', metaKey: true, shiftKey: true })).toBe(
      normalizeKey('Mod-Shift-b'),
    );
    expect(key({ key: '¡', code: 'Digit1', metaKey: true, altKey: true })).toBe('Alt-Cmd-1');
  });
  it('ignores a bare modifier', () => {
    expect(key({ key: 'Shift', code: 'ShiftLeft', shiftKey: true })).toBeNull();
  });
});

describe('ulem in the live preview (Update011)', () => {
  it('renders \\sout as struck-through text and \\uline as underlined', () => {
    const html = render('a \\sout{gone} and \\uline{under} b');
    expect(html).toContain('<s>gone</s>');
    expect(html).toContain('<u>under</u>');
    expect(html).not.toContain('\\sout');
  });
  it('renders the other ulem styles with their classes', () => {
    const html = render('\\uuline{a} \\uwave{b} \\xout{c} \\dashuline{d} \\dotuline{e}');
    for (const c of ['dt-uuline', 'dt-uwave', 'dt-xout', 'dt-dashuline', 'dt-dotuline'])
      expect(html).toContain(c);
  });
  it('offers the ulem commands in completion', () => {
    const r = complete({
      text: '\\sou',
      pos: 4,
      labels: [],
      citations: [],
      macros: collectMacros([]),
    });
    expect(r?.options.some((o) => o.label === '\\sout')).toBe(true);
  });
});
