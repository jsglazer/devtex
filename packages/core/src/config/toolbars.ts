/**
 * toolbars.json: customizable show/hide menu bars, each holding any command.
 */
import { canonicalCommand } from './keymap.js';
import { parseJsoncText, type Loaded } from './settings.js';

export interface ToolbarItem {
  /** Command id, or TOOLBAR_SEPARATOR for a vertical divider. */
  command: string;
  /** Button label; defaults to the command id. */
  label?: string;
}

/** Item command that renders as a divider. toolbars.json accepts "|", "-" or {"separator": true}. */
export const TOOLBAR_SEPARATOR = '|';

const SEP: ToolbarItem = { command: TOOLBAR_SEPARATOR };

export function isSeparator(item: ToolbarItem): boolean {
  return item.command === TOOLBAR_SEPARATOR;
}

export interface Toolbar {
  id: string;
  title: string;
  visible: boolean;
  items: ToolbarItem[];
}

export const DEFAULT_TOOLBARS: Toolbar[] = [
  {
    id: 'main',
    title: 'Main',
    visible: true,
    items: [
      { command: 'file.openFile', label: 'Open' },
      { command: 'file.save', label: 'Save' },
      { command: 'compile.pdf', label: 'Compile' },
      SEP,
      { command: 'pane.togglePreview', label: 'Live' },
      { command: 'pane.togglePdf', label: 'PDF view' },
      SEP,
      { command: 'pane.toggleOutline', label: 'Outline' },
      { command: 'pane.toggleLog', label: 'Log' },
      { command: 'view.togglePreamble', label: 'Preamble' },
      { command: 'git.pushReview', label: 'Push' },
    ],
  },
  {
    id: 'format',
    title: 'Format',
    visible: true,
    items: [
      { command: 'format.bold', label: 'B' },
      { command: 'format.italic', label: 'I' },
      { command: 'format.emph', label: 'Emph' },
      { command: 'format.texttt', label: 'TT' },
      { command: 'palette.sectioning', label: 'Section' },
      { command: 'palette.environments', label: 'Env' },
      { command: 'palette.size', label: 'Size' },
      { command: 'palette.alignment', label: 'Align' },
      { command: 'insert.snippet', label: 'Snippet' },
    ],
  },
];

export function loadToolbars(
  text: string | null,
  knownCommands?: ReadonlySet<string>,
): Loaded<Toolbar[]> {
  const errors: string[] = [];
  if (text === null) return { value: DEFAULT_TOOLBARS, errors };
  const raw = parseJsoncText(text, 'toolbars.json', errors);
  if (raw === undefined) return { value: DEFAULT_TOOLBARS, errors };
  if (!Array.isArray(raw)) {
    errors.push('toolbars.json: expected an array of toolbars (using defaults)');
    return { value: DEFAULT_TOOLBARS, errors };
  }
  const out: Toolbar[] = [];
  const ids = new Set<string>();
  raw.forEach((t: unknown, i) => {
    if (typeof t !== 'object' || t === null) {
      errors.push(`toolbars.json[${i}]: expected an object`);
      return;
    }
    const r = t as Record<string, unknown>;
    const id = typeof r['id'] === 'string' ? r['id'] : `toolbar${i}`;
    if (ids.has(id)) {
      errors.push(`toolbars.json[${i}]: duplicate id ${id}`);
      return;
    }
    ids.add(id);
    const items: ToolbarItem[] = [];
    const rawItems = Array.isArray(r['items']) ? (r['items'] as unknown[]) : [];
    rawItems.forEach((it, k) => {
      if (
        it === '|' ||
        it === '-' ||
        (typeof it === 'object' &&
          it !== null &&
          (it as Record<string, unknown>)['separator'] === true)
      ) {
        items.push(SEP);
        return;
      }
      const rawCmd =
        typeof it === 'string'
          ? it
          : typeof it === 'object' && it !== null
            ? (it as Record<string, unknown>)['command']
            : undefined;
      const cmd = typeof rawCmd === 'string' ? canonicalCommand(rawCmd) : rawCmd;
      if (typeof cmd !== 'string') {
        errors.push(`toolbars.json[${i}].items[${k}]: missing command`);
        return;
      }
      if (knownCommands !== undefined && !knownCommands.has(cmd)) {
        errors.push(`toolbars.json[${i}].items[${k}]: unknown command ${cmd}`);
        return;
      }
      const label =
        typeof it === 'object' && it !== null
          ? (it as Record<string, unknown>)['label']
          : undefined;
      items.push(typeof label === 'string' ? { command: cmd, label } : { command: cmd });
    });
    out.push({
      id,
      title: typeof r['title'] === 'string' ? r['title'] : id,
      visible: typeof r['visible'] === 'boolean' ? r['visible'] : true,
      items,
    });
  });
  return { value: out, errors };
}
