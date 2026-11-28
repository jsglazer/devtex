import { describe, expect, it } from 'vitest';
import type { ProjectInfo } from '../shell/types.js';
import { MemoryFs } from './fakes.test-util.js';
import { ProjectRegistry } from './registry.js';
import { ProjectSession } from './session.js';

interface P {
  info: ProjectInfo;
  fs: MemoryFs;
  session: ProjectSession;
}

const DOC = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}`;

/** A fake shell: folders on "disk", optional aliases (symlinks), a log of open/close calls. */
function setup(disk: Record<string, Record<string, string>>, aliases: Record<string, string> = {}) {
  const calls: string[] = [];
  const fss = new Map<string, MemoryFs>();
  let release: (() => void) | null = null;
  let hold = false;
  const reg = new ProjectRegistry<P>({
    open: async (path) => {
      calls.push(`open ${path}`);
      if (hold) await new Promise<void>((r) => (release = r));
      const root = aliases[path] ?? path;
      if (disk[root] === undefined) throw new Error(`not a folder: ${path}`);
      return {
        root,
        name: root.split('/').pop() ?? root,
        vaultRoot: null,
        vaultRelative: '',
      };
    },
    close: (root) => {
      calls.push(`close ${root}`);
      return Promise.resolve();
    },
    make: (info) => {
      const fs = new MemoryFs(disk[info.root]);
      fss.set(info.root, fs);
      const session = new ProjectSession(
        fs,
        { conflict: () => Promise.resolve('keepMine'), notice: () => undefined },
        { reloaded: () => undefined, changed: () => undefined },
      );
      return { info, fs, session };
    },
  });
  return {
    reg,
    calls,
    fss,
    holdOpens: () => (hold = true),
    releaseOpen: () => {
      hold = false;
      release?.();
    },
  };
}

const TWO = {
  '/p/projA': { 'main.tex': DOC('Alpha'), 'ch.tex': '\\section{A}' },
  '/p/projB': { 'main.tex': DOC('Beta') },
};

describe('ProjectRegistry: multi-project routing (Update007)', () => {
  it('routes tabs of two open folders to their own project', async () => {
    const { reg } = setup(TWO);
    const a = await reg.open('/p/projA');
    const b = await reg.open('/p/projB');
    expect(reg.roots()).toEqual(['/p/projA', '/p/projB']);
    expect(reg.locate('/p/projA/main.tex')).toEqual({ project: a, rel: 'main.tex' });
    expect(reg.locate('/p/projA/ch.tex')?.project).toBe(a);
    expect(reg.locate('/p/projB/main.tex')).toEqual({ project: b, rel: 'main.tex' });
    expect(reg.locate('/p/projB/ch.tex')).toBeNull(); // not a file of projB
    expect(reg.locate('/p/projC/main.tex')).toBeNull();
  });

  it('edits and saves land in the folder that owns the tab', async () => {
    const { reg, fss } = setup(TWO);
    await reg.open('/p/projA');
    await reg.open('/p/projB');
    const loc = reg.locate('/p/projB/main.tex');
    expect(loc).not.toBeNull();
    if (loc === null) return;
    loc.project.session.setText(loc.rel, DOC('Beta edited'));
    expect(await loc.project.session.save(loc.rel)).not.toBe('cancelled');
    expect(fss.get('/p/projB')?.writes).toEqual(['main.tex']);
    expect(fss.get('/p/projB')?.files.get('main.tex')).toBe(DOC('Beta edited'));
    expect(fss.get('/p/projA')?.writes).toEqual([]);
    expect(fss.get('/p/projA')?.files.get('main.tex')).toBe(DOC('Alpha'));
  });

  it('prefers the deepest folder when open folders nest', async () => {
    const { reg } = setup({
      '/v': { 'notes/paper/main.tex': DOC('outer copy') },
      '/v/notes/paper': { 'main.tex': DOC('inner') },
    });
    await reg.open('/v');
    const inner = await reg.open('/v/notes/paper');
    expect(reg.locate('/v/notes/paper/main.tex')).toEqual({ project: inner, rel: 'main.tex' });
  });

  it('closes a folder whose last tab closed, but never the only one', async () => {
    const { reg, calls } = setup(TWO);
    const a = await reg.open('/p/projA');
    const b = await reg.open('/p/projB');
    const tabs = ['/p/projA/main.tex', '/p/projB/main.tex'];
    expect(await reg.closeIfUnused(b, tabs)).toBe(false); // still has a tab
    expect(await reg.closeIfUnused(b, ['/p/projA/main.tex'])).toBe(true);
    expect(reg.roots()).toEqual(['/p/projA']);
    expect(calls).toContain('close /p/projB');
    expect(reg.locate('/p/projB/main.tex')).toBeNull();
    expect(await reg.closeIfUnused(a, [])).toBe(false); // the only project stays open
    expect(reg.first()).toBe(a);
  });

  it('returns the open project when it is opened again', async () => {
    const { reg, calls } = setup(TWO);
    const a = await reg.open('/p/projA');
    a.session.setText('main.tex', DOC('unsaved'));
    expect(await reg.open('/p/projA')).toBe(a);
    expect(a.session.buffers.get('main.tex')?.text).toBe(DOC('unsaved'));
    expect(calls.filter((c) => c.startsWith('open'))).toEqual(['open /p/projA']);
  });

  it('shares one load between overlapping opens of a folder (Open Recent vs Finder)', async () => {
    const { reg, calls, holdOpens, releaseOpen } = setup(TWO);
    holdOpens();
    const finder = reg.open('/p/projA');
    const recent = reg.open('/p/projA');
    releaseOpen();
    const [x, y] = await Promise.all([finder, recent]);
    expect(x).toBe(y);
    expect(reg.size).toBe(1);
    expect(calls.filter((c) => c.startsWith('open'))).toEqual(['open /p/projA']);
  });

  it('shares the load when the same folder is reached through an alias', async () => {
    const { reg } = setup(TWO, { '/link/projA': '/p/projA' });
    const viaLink = reg.open('/link/projA');
    const direct = reg.open('/p/projA');
    const [x, y] = await Promise.all([viaLink, direct]);
    expect(x).toBe(y);
    expect(reg.roots()).toEqual(['/p/projA']);
    expect(await reg.open('/link/projA')).toBe(x);
  });

  it('rejects a folder the shell refuses and can open it again later', async () => {
    const { reg } = setup(TWO);
    await expect(reg.open('/nope')).rejects.toThrow('not a folder');
    expect(reg.size).toBe(0);
    await expect(reg.open('/nope')).rejects.toThrow('not a folder'); // not cached as pending
  });
});
