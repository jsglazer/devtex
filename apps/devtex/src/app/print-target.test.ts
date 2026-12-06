import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { printTarget } from './print-target.js';

describe('File ▸ Print… target (Update013)', () => {
  it('prints the PDF whenever it is showing, even while typing in the editor', () => {
    expect(printTarget('pdf', 'editor')).toBe('pdf');
    expect(printTarget('pdf', 'preview')).toBe('pdf');
  });
  it('prints the preview only when it was used last, otherwise the source', () => {
    expect(printTarget('preview', 'preview')).toBe('preview');
    expect(printTarget('preview', 'editor')).toBe('source');
    expect(printTarget(null, 'preview')).toBe('source');
  });
});

describe('Preview/PDF tab bar (Update013)', () => {
  it('only the Preview and PDF tabs switch view, not Scroll Lock or zoom', () => {
    const app = readFileSync(new URL('./app.ts', import.meta.url), 'utf8');
    expect(app).not.toContain("'#right-tabs button'");
    const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html.match(/data-right="\w+"/g)).toEqual(['data-right="preview"', 'data-right="pdf"']);
  });
});
