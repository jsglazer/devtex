import { describe, expect, it } from 'vitest';
import { newFilePath, planOpen } from './finder-open.js';

describe('newFilePath', () => {
  it('adds .tex unless the name has an extension DevTex edits', () => {
    expect(newFilePath(' ch/two ')).toBe('ch/two.tex');
    expect(newFilePath('notes.v2')).toBe('notes.v2.tex');
    expect(newFilePath('refs.bib')).toBe('refs.bib');
  });
  it('refuses empty, hidden and outside names', () => {
    for (const t of ['', '  ', 'ch/', '../x', '.hidden']) expect(newFilePath(t)).toBeNull();
  });
});

describe('planOpen', () => {
  it('opens a folder as the project', () => {
    expect(planOpen({ path: '/u/paper', isDir: true, project: '/u/paper' }, ['/u/other'])).toEqual({
      project: '/u/paper',
      file: null,
    });
  });

  it('opens a file in the project folder the shell chose', () => {
    expect(
      planOpen({ path: '/u/paper/ch/one.tex', isDir: false, project: '/u/paper' }, []),
    ).toEqual({ project: '/u/paper', file: 'ch/one.tex' });
  });

  it('reuses an open project that already holds the file', () => {
    expect(
      planOpen({ path: '/u/big/ch/one.tex', isDir: false, project: '/u/big/ch' }, ['/u/big']),
    ).toEqual({ project: '/u/big', file: 'ch/one.tex' });
  });

  it('picks the deepest open project when projects nest', () => {
    expect(
      planOpen({ path: '/u/a/b/x.tex', isDir: false, project: '/u/a/b' }, ['/u/a', '/u/a/b']),
    ).toEqual({ project: '/u/a/b', file: 'x.tex' });
  });

  it('keeps files from other folders in their own project', () => {
    expect(
      planOpen({ path: '/u/two/main.tex', isDir: false, project: '/u/two' }, ['/u/one']),
    ).toEqual({ project: '/u/two', file: 'main.tex' });
  });

  it('does not treat a sibling folder with a shared prefix as inside the project', () => {
    expect(
      planOpen({ path: '/u/paper2/main.tex', isDir: false, project: '/u/paper2' }, ['/u/paper']),
    ).toEqual({ project: '/u/paper2', file: 'main.tex' });
  });
});
