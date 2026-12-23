/**
 * Open requests (Finder double-click, Open With, Dock drop, File ▸ Open File…,
 * Open Recent File…). Pure planning: which project folder a file belongs to
 * and which file to select.
 */
import type { OpenRequest } from '../shell/types.js';

export interface OpenPlan {
  /** Folder to open as the project (an already-open one is reused). */
  project: string;
  /** Project-relative file to select, or null for the project's default file. */
  file: string | null;
}

export function relativeTo(root: string, path: string): string | null {
  const prefix = root.endsWith('/') ? root : `${root}/`;
  return path.startsWith(prefix) ? path.slice(prefix.length) : null;
}

/**
 * Project-relative path for a name typed in New File… (iOS): `.tex` is added
 * unless it has an extension DevTex edits. Null when empty or outside the project.
 */
export function newFilePath(typed: string): string | null {
  const parts = typed
    .trim()
    .split('/')
    .filter((p) => p !== '' && p !== '.');
  const name = parts.at(-1);
  if (name === undefined || typed.trim().endsWith('/') || parts.some((p) => p.startsWith('.')))
    return null;
  const path = parts.join('/');
  return /\.(tex|bib|sty|cls)$/.test(name) ? path : `${path}.tex`;
}

/**
 * A folder opens as a project. A file inside an open project (the deepest
 * one, when projects nest) opens in that project; any other file opens the
 * project folder the shell chose for it.
 */
export function planOpen(req: OpenRequest, openRoots: readonly string[]): OpenPlan {
  if (req.isDir) return { project: req.path, file: null };
  let best: OpenPlan | null = null;
  for (const root of openRoots) {
    const rel = relativeTo(root, req.path);
    if (rel !== null && (best === null || root.length > best.project.length))
      best = { project: root, file: rel };
  }
  return best ?? { project: req.project, file: relativeTo(req.project, req.path) };
}
