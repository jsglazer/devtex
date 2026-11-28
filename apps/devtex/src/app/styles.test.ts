import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const at = css.search(new RegExp(`(^|\\n)\\s*${selector.replace('.', '\\.')}\\s*\\{`));
  expect(at).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', at);
  return css.slice(open + 1, css.indexOf('}', open));
}

describe('Beamer slide preview (Update007)', () => {
  it('keeps the 16:10 slide shape as a minimum height from the pane width', () => {
    expect(rule('.dt-frame')).toMatch(/min-height:\s*calc\(100cqw \* 10 \/ 16\)/);
    expect(rule('#preview')).toMatch(/container-type:\s*inline-size/);
  });
  it('lets a slide grow to fit its content instead of scrolling inside it', () => {
    // a scroll container (overflow auto/scroll/hidden) pins the box to the ratio and hides content
    const r = rule('.dt-frame');
    expect(r).not.toMatch(/overflow(-y)?:\s*(auto|scroll|hidden)/);
    expect(r).not.toMatch(/(^|[^-])height:/);
    // aspect-ratio pins a WebKit flex column to the ratio, so the content spills over
    expect(r).not.toMatch(/aspect-ratio/);
  });
});
