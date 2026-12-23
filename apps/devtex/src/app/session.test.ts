import { describe, expect, it } from 'vitest';
import type { ConflictChoice } from '@devtex/core';
import { MemoryFs } from './fakes.test-util.js';
import { ProjectSession, type Prompter } from './session.js';

function setup(files: Record<string, string>, choices: ConflictChoice[] = []) {
  const fs = new MemoryFs(files);
  const notices: string[] = [];
  const conflicts: string[] = [];
  const reloaded: string[] = [];
  const prompter: Prompter = {
    conflict: (path) => {
      conflicts.push(path);
      return Promise.resolve(choices.shift() ?? 'loadDisk');
    },
    notice: (t) => notices.push(t),
  };
  const session = new ProjectSession(fs, prompter, {
    reloaded: (p) => reloaded.push(p),
    changed: () => undefined,
  });
  return { fs, session, notices, conflicts, reloaded };
}

const ROOT = '\\documentclass{article}\n\\begin{document}\n\\input{ch/one}\n\\end{document}';

describe('ProjectSession', () => {
  it('loads files and resolves the root from a chapter', async () => {
    const { session } = setup({
      'main.tex': ROOT,
      'ch/one.tex': '\\section{A}\\label{sec:a}',
      'refs.bib': '@article{k1, title={T}}',
    });
    await session.load();
    expect(session.paths()).toEqual(['ch/one.tex', 'main.tex', 'refs.bib']);
    expect(session.rootFor('ch/one.tex')).toEqual({ root: 'main.tex', source: 'graph' });
    expect(session.labels('main.tex')).toEqual(['sec:a']);
    expect(session.bibEntries().map((e) => e.key)).toEqual(['k1']);
  });

  it('saves through the guarded path and tracks dirtiness', async () => {
    const { session, fs } = setup({ 'main.tex': ROOT });
    await session.load();
    session.setText('main.tex', `${ROOT}\n% edit`);
    expect(session.dirtyPaths()).toEqual(['main.tex']);
    expect(await session.save('main.tex')).toBe('saved');
    expect(fs.files.get('main.tex')).toBe(`${ROOT}\n% edit`);
    expect(session.dirtyPaths()).toEqual([]);
    expect(await session.save('main.tex')).toBe('unchanged');
  });

  it('never overwrites an external edit: save prompts, "load disk" keeps the disk version', async () => {
    const { session, fs, conflicts, reloaded } = setup({ 'main.tex': ROOT }, ['loadDisk']);
    await session.load();
    session.setText('main.tex', 'mine');
    fs.put('main.tex', 'from obsidian');
    expect(await session.save('main.tex')).toBe('loaded-disk');
    expect(conflicts).toEqual(['main.tex']);
    expect(fs.files.get('main.tex')).toBe('from obsidian');
    expect(fs.writes).toEqual([]);
    expect(session.buffers.get('main.tex')?.text).toBe('from obsidian');
    expect(reloaded).toEqual(['main.tex']);
  });

  it('"keep mine" writes only after the explicit choice', async () => {
    const { session, fs } = setup({ 'main.tex': ROOT }, ['keepMine']);
    await session.load();
    session.setText('main.tex', 'mine');
    fs.put('main.tex', 'theirs');
    expect(await session.save('main.tex')).toBe('saved');
    expect(fs.files.get('main.tex')).toBe('mine');
  });

  it('external change with a clean buffer reloads silently', async () => {
    const { session, fs, conflicts, reloaded } = setup({ 'main.tex': ROOT });
    await session.load();
    fs.put('main.tex', 'updated by sync');
    await session.checkExternal(['main.tex']);
    expect(conflicts).toEqual([]);
    expect(reloaded).toEqual(['main.tex']);
    expect(session.buffers.get('main.tex')?.text).toBe('updated by sync');
  });

  it('external change with a dirty buffer prompts and does not write', async () => {
    const { session, fs, conflicts } = setup({ 'main.tex': ROOT }, ['keepMine']);
    await session.load();
    session.setText('main.tex', 'unsaved');
    fs.put('main.tex', 'external');
    await session.checkExternal();
    expect(conflicts).toEqual(['main.tex']);
    expect(fs.writes).toEqual([]);
    expect(session.buffers.get('main.tex')?.text).toBe('unsaved');
    // the next save is the explicit overwrite the user chose
    expect(await session.save('main.tex')).toBe('saved');
    expect(fs.files.get('main.tex')).toBe('unsaved');
  });

  it('same content touched externally is not a change', async () => {
    const { session, fs, reloaded, conflicts } = setup({ 'main.tex': ROOT });
    await session.load();
    session.setText('main.tex', 'dirty');
    fs.put('main.tex', ROOT); // new mtime, same content
    await session.checkExternal(['*']);
    expect(conflicts).toEqual([]);
    expect(reloaded).toEqual([]);
  });

  it('the watcher event for our own save does not prompt (Update009)', async () => {
    const { session, fs, conflicts } = setup({ 'main.tex': ROOT });
    await session.load();
    session.setText('main.tex', 'mine');
    // the watcher fires after the write lands but before saveGuarded resolves
    const inner = fs.saveGuarded.bind(fs);
    let check: Promise<void> | undefined;
    fs.saveGuarded = async (path, text, expected) => {
      const r = await inner(path, text, expected);
      check = session.checkExternal([path]);
      await check;
      return r;
    };
    expect(await session.save('main.tex')).toBe('saved');
    await check;
    expect(conflicts).toEqual([]);
    expect(session.dirtyPaths()).toEqual([]);
  });

  it('typing during a save keeps the newer text dirty (Update009)', async () => {
    const { session, fs } = setup({ 'main.tex': ROOT });
    await session.load();
    session.setText('main.tex', 'v1');
    const inner = fs.saveGuarded.bind(fs);
    fs.saveGuarded = async (path, text, expected) => {
      const r = await inner(path, text, expected);
      session.setText('main.tex', 'v2');
      return r;
    };
    expect(await session.save('main.tex')).toBe('saved');
    expect(fs.files.get('main.tex')).toBe('v1');
    expect(session.dirtyPaths()).toEqual(['main.tex']);
  });

  it('a disk change identical to the unsaved text is adopted without a prompt (Update009)', async () => {
    const { session, fs, conflicts, reloaded } = setup({ 'main.tex': ROOT });
    await session.load();
    session.setText('main.tex', 'same');
    fs.put('main.tex', 'same');
    await session.checkExternal(['*']);
    expect(conflicts).toEqual([]);
    expect(reloaded).toEqual([]);
    expect(session.dirtyPaths()).toEqual([]);
  });

  it('overlapping checks share one conflict prompt (Update009)', async () => {
    const fsFiles = { 'main.tex': ROOT };
    const fs = new MemoryFs(fsFiles);
    let prompts = 0;
    let answer: ((c: ConflictChoice) => void) | undefined;
    const session = new ProjectSession(
      fs,
      {
        conflict: () => {
          prompts++;
          return new Promise<ConflictChoice>((res) => (answer = res));
        },
        notice: () => undefined,
      },
      { reloaded: () => undefined, changed: () => undefined },
    );
    await session.load();
    session.setText('main.tex', 'mine');
    fs.put('main.tex', 'theirs');
    const a = session.checkExternal(['main.tex']); // watcher
    const b = session.checkExternal(); // app foreground
    await new Promise((r) => setTimeout(r, 0));
    expect(prompts).toBe(1);
    answer?.('keepMine');
    await Promise.all([a, b]);
    await session.checkExternal(); // a later check after "keep mine" stays quiet
    expect(prompts).toBe(1);
    expect(session.buffers.get('main.tex')?.text).toBe('mine');
  });

  it('reports deletions and picks up new files', async () => {
    const { session, fs, notices } = setup({ 'main.tex': ROOT, 'old.tex': 'x' });
    await session.load();
    fs.remove('old.tex');
    fs.put('new.tex', 'n');
    await session.checkExternal(['old.tex', 'new.tex']);
    expect(notices[0]).toContain('old.tex was deleted');
    expect(session.buffers.get('new.tex')?.text).toBe('n');
  });

  it('a clean file deleted and written again reloads without a prompt (Update015)', async () => {
    const { session, fs, conflicts, notices, reloaded } = setup({ 'main.tex': ROOT });
    await session.load();
    fs.remove('main.tex');
    await session.checkExternal(['main.tex']);
    await session.checkExternal(); // still gone: reported once only
    expect(notices).toHaveLength(1);
    expect(session.dirtyPaths()).toEqual(['main.tex']); // the text now exists only here
    fs.put('main.tex', 'rewritten');
    await session.checkExternal(['main.tex']);
    expect(conflicts).toEqual([]);
    expect(reloaded).toEqual(['main.tex']);
    expect(session.buffers.get('main.tex')?.text).toBe('rewritten');
    expect(session.dirtyPaths()).toEqual([]);
  });

  it('edits made before or after a deletion still prompt when the file returns (Update015)', async () => {
    for (const editFirst of [true, false]) {
      const { session, fs, conflicts } = setup({ 'main.tex': ROOT }, ['keepMine']);
      await session.load();
      if (editFirst) session.setText('main.tex', 'mine');
      fs.remove('main.tex');
      await session.checkExternal(['main.tex']);
      session.setText('main.tex', 'mine');
      fs.put('main.tex', 'theirs');
      await session.checkExternal(['main.tex']);
      expect(conflicts).toEqual(['main.tex']);
      expect(session.buffers.get('main.tex')?.text).toBe('mine');
    }
  });

  it('text typed while a changed file is being read is not lost (Update015)', async () => {
    const { session, fs, conflicts, reloaded } = setup({ 'main.tex': ROOT }, ['keepMine']);
    await session.load();
    fs.put('main.tex', 'theirs');
    const read = fs.read.bind(fs);
    fs.read = (p) => {
      session.setText('main.tex', 'typed');
      return read(p);
    };
    await session.checkExternal(['main.tex']);
    expect(conflicts).toEqual(['main.tex']);
    expect(reloaded).toEqual([]);
    expect(session.buffers.get('main.tex')?.text).toBe('typed');
  });

  it('save all does not bring back a deleted file unless it was edited (Update015)', async () => {
    const { session, fs } = setup({ 'main.tex': ROOT, 'ch/one.tex': '1' });
    await session.load();
    fs.remove('ch/one.tex');
    await session.checkExternal(['ch/']);
    await session.saveAll(); // Compile and Push do this
    expect(fs.files.has('ch/one.tex')).toBe(false);
    session.setText('ch/one.tex', 'edited');
    await session.saveAll();
    expect(fs.files.get('ch/one.tex')).toBe('edited');
  });

  it('a folder that went away reports the files in it (Update015)', async () => {
    const { session, fs, notices } = setup({ 'main.tex': ROOT, 'ch/one.tex': '1', 'ch2.tex': '2' });
    await session.load();
    fs.remove('ch/one.tex');
    await session.checkExternal(['ch/']);
    expect(notices).toEqual(['ch/one.tex was deleted or moved on disk.']);
  });

  it('one unreadable file does not stop the others, and is reported once (Update015)', async () => {
    const { session, fs, notices } = setup({ 'a.tex': 'a', 'b.tex': 'b' });
    await session.load();
    fs.put('a.tex', 'a2');
    fs.put('b.tex', 'b2');
    const read = fs.read.bind(fs);
    fs.read = (p) => (p === 'a.tex' ? Promise.reject(new Error('denied')) : read(p));
    await session.checkExternal();
    await session.checkExternal();
    expect(notices).toEqual(['Could not check a.tex for changes: denied']);
    expect(session.buffers.get('b.tex')?.text).toBe('b2');
    fs.read = read;
    await session.checkExternal();
    expect(session.buffers.get('a.tex')?.text).toBe('a2');
  });

  it('loads a file made after the folder was loaded, once, whatever its type (New File…)', async () => {
    const { session, fs } = setup({ 'main.tex': ROOT });
    await session.load();
    fs.put('ch/new.tex', '');
    fs.put('my.sty', '');
    // New File… and the folder watcher can both report it
    await Promise.all([
      session.checkExternal(['ch/new.tex', 'my.sty']),
      session.checkExternal(['ch/new.tex', 'my.sty']),
    ]);
    expect(session.paths()).toEqual(['ch/new.tex', 'main.tex', 'my.sty']);
    session.setText('ch/new.tex', 'typed');
    expect(await session.save('ch/new.tex')).toBe('saved');
    expect(fs.files.get('ch/new.tex')).toBe('typed');
  });
});
