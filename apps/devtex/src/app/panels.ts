/** Outline, Log (problems), toolbars, file tabs, status bar and the iOS keyboard accessory bar. */
import {
  isSeparator,
  type Diagnostic,
  type LogEntry,
  type OutlineItem,
  type Toolbar,
} from '@devtex/core';
import type { RenderTimings } from '@devtex/core/render';
import type { CommandRegistry } from './commands.js';
import { el } from './ui.js';

export function renderOutline(
  container: HTMLElement,
  items: OutlineItem[],
  onPick: (file: string, line: number) => void,
): void {
  const list = el('ul', { class: 'dt-outline' });
  for (const it of items) {
    const label =
      it.kind === 'section'
        ? it.title
        : it.kind === 'frame'
          ? `▭ ${it.title}`
          : it.kind === 'label'
            ? `🏷 ${it.title}`
            : `${it.kind === 'figure' ? '🖼' : '▦'} ${it.title}`;
    const li = el(
      'li',
      {
        class: `dt-ol-${it.kind}`,
        style: `padding-left:${it.kind === 'section' || it.kind === 'frame' ? it.level * 10 : 70}px`,
        title: `${it.file}:${it.line}`,
        'data-kind': it.kind,
        'data-file': it.file,
        'data-line': String(it.line),
      },
      label,
    );
    li.addEventListener('click', () => onPick(it.file, it.line));
    list.append(li);
  }
  container.replaceChildren(el('div', { class: 'dt-pane-title' }, 'Outline'), list);
}

/**
 * Index of the outline entry the cursor is in: the last section or frame of
 * `file` that starts at or before `line`; -1 when the cursor is above the
 * file's first heading.
 */
export function activeOutlineIndex(
  items: readonly { kind: string; file: string; line: number }[],
  file: string,
  line: number,
): number {
  let best = -1;
  let bestLine = -1;
  items.forEach((it, i) => {
    if (it.kind !== 'section' && it.kind !== 'frame') return;
    if (it.file !== file || it.line > line || it.line < bestLine) return;
    best = i;
    bestLine = it.line;
  });
  return best;
}

/** Highlight (and scroll to) the outline entry the cursor is in. */
export function highlightOutline(container: HTMLElement, file: string, line: number): void {
  const lis = [...container.querySelectorAll<HTMLElement>('.dt-outline li')];
  const items = lis.map((li) => ({
    kind: li.dataset['kind'] ?? '',
    file: li.dataset['file'] ?? '',
    line: Number(li.dataset['line']),
  }));
  const active = activeOutlineIndex(items, file, line);
  lis.forEach((li, i) => li.classList.toggle('active', i === active));
  lis[active]?.scrollIntoView({ block: 'nearest' });
}

export interface Problem {
  severity: 'error' | 'warning' | 'info' | 'typesetting';
  file: string;
  line: number;
  message: string;
  source: string;
}

export function problemsFromLog(
  entries: LogEntry[],
  toRel: (abs: string) => string | null,
): Problem[] {
  // Info entries (package/font info) are noise in the Log list.
  return entries.flatMap((e) => {
    if (e.type === 'info') return [];
    const file = toRel(e.file) ?? e.file;
    let message = e.text.trim();
    // where TeX stopped reading: "l.12 \foo" → near "\foo"
    if (e.type === 'error' && e.errorPosText !== undefined && e.errorPosText.trim() !== '')
      message += ` — near “${e.errorPosText.trim()}”`;
    // the line was moved to where the problem starts (errorlocate.ts)
    if (e.reportedLine !== undefined)
      message += ` — starts here (${e.hint ?? 'opened here'}); TeX noticed it at line ${e.reportedLine}`;
    return [{ severity: e.type, file, line: e.line, message, source: 'latexmk' }];
  });
}

export function problemsFromDiagnostics(
  file: string,
  text: string,
  diags: Diagnostic[],
): Problem[] {
  return diags.map((d) => ({
    severity: d.severity,
    file,
    line: text.slice(0, d.from).split('\n').length,
    message: d.message,
    source: d.source,
  }));
}

export function renderProblems(
  container: HTMLElement,
  groups: { title: string; problems: Problem[] }[],
  onPick: (file: string, line: number) => void,
): void {
  const children: Node[] = [el('div', { class: 'dt-pane-title' }, 'Log')];
  for (const g of groups) {
    if (g.problems.length === 0) continue;
    children.push(el('div', { class: 'dt-problem-group' }, `${g.title} (${g.problems.length})`));
    const ul = el('ul', { class: 'dt-problems' });
    for (const p of g.problems) {
      const li = el(
        'li',
        { class: `sev-${p.severity}` },
        el('span', { class: 'dt-loc' }, `${p.file}:${p.line}`),
        ` ${p.message}`,
      );
      li.addEventListener('click', () => onPick(p.file, p.line));
      ul.append(li);
    }
    children.push(ul);
  }
  if (children.length === 1)
    children.push(el('div', { class: 'dt-muted' }, 'No errors or warnings.'));
  container.replaceChildren(...children);
}

export function renderToolbars(
  container: HTMLElement,
  bars: Toolbar[],
  commands: CommandRegistry,
  allHidden: boolean,
): void {
  container.replaceChildren();
  container.hidden = allHidden;
  for (const bar of bars) {
    if (!bar.visible) continue;
    const div = el('div', { class: 'dt-toolbar', 'data-toolbar': bar.id, title: bar.title });
    let pendingSep = false;
    for (const item of bar.items) {
      if (isSeparator(item)) {
        // collapse leading, trailing and repeated dividers (e.g. around unavailable commands)
        pendingSep = div.childElementCount > 0;
        continue;
      }
      if (!commands.isAvailable(item.command)) continue;
      if (pendingSep) div.append(el('span', { class: 'dt-tb-sep', 'aria-hidden': 'true' }));
      pendingSep = false;
      const b = el(
        'button',
        { title: commands.title(item.command), 'data-command': item.command },
        item.label ?? commands.title(item.command),
      );
      const pressed = commands.isPressed(item.command);
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
      b.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep editor focus
      b.addEventListener('click', () => commands.run(item.command));
      div.append(b);
    }
    container.append(div);
  }
}

/** Refresh toggle buttons (aria-pressed) without rebuilding the toolbars. */
export function updatePressed(container: HTMLElement, commands: CommandRegistry): void {
  for (const b of container.querySelectorAll<HTMLElement>('button[data-command]')) {
    const pressed = commands.isPressed(b.dataset['command'] ?? '');
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
  }
}

/** Open-file tabs, each with a close button. */
export function renderTabs(
  container: HTMLElement,
  files: readonly string[],
  current: string,
  dirty: (f: string) => boolean,
  onPick: (f: string) => void,
  onClose: (f: string) => void,
  /** Tab text (default: the file name). */
  label: (f: string) => string = (f) => f.split('/').pop() ?? f,
): void {
  container.replaceChildren(
    ...files.map((f) => {
      const name = el(
        'button',
        { class: 'dt-tab-name', title: f },
        `${label(f)}${dirty(f) ? ' ●' : ''}`,
      );
      name.addEventListener('click', () => onPick(f));
      const close = el(
        'button',
        { class: 'dt-tab-close', title: `Close ${f}`, 'aria-label': `Close ${f}` },
        '×',
      );
      close.addEventListener('mousedown', (ev) => ev.preventDefault());
      close.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onClose(f);
      });
      return el('span', { class: `dt-tab${f === current ? ' active' : ''}` }, name, close);
    }),
  );
}

export function formatHud(
  t: RenderTimings,
  stats: { rerendered: number; typeset: number },
): string {
  return `parse ${t.parseMs.toFixed(1)} ms · render ${t.renderMs.toFixed(1)} ms · typeset ${t.typesetMs.toFixed(1)} ms · ${stats.rerendered} block(s)`;
}

/** iOS keyboard accessory bar: \ { } $ _ ^ & plus Tab. */
export const ACCESSORY_KEYS = ['\\', '{', '}', '$', '_', '^', '&', '[', ']', '%', '~'];

export function renderAccessory(
  container: HTMLElement,
  insert: (s: string) => void,
  extra: { label: string; run: () => void }[],
): void {
  container.replaceChildren(
    ...ACCESSORY_KEYS.map((k) => {
      const b = el('button', {}, k);
      b.addEventListener('mousedown', (ev) => ev.preventDefault());
      b.addEventListener('touchstart', (ev) => ev.preventDefault(), { passive: false });
      const fire = (): void => insert(k);
      b.addEventListener('click', fire);
      b.addEventListener('touchend', fire);
      return b;
    }),
    ...extra.map((x) => {
      const b = el('button', { class: 'wide' }, x.label);
      b.addEventListener('mousedown', (ev) => ev.preventDefault());
      b.addEventListener('click', x.run);
      return b;
    }),
  );
}
