/**
 * The Tauri shell: implements @devtex/core ports over Rust commands. This is
 * the only module that imports @tauri-apps/*; everything else receives a
 * `Shell` object, so app logic is testable with in-memory fakes.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ask, message, open } from '@tauri-apps/plugin-dialog';
import type {
  FileStamp,
  JsonRpcTransport,
  ProjectFileSystem,
  ReadResult,
  SaveResult,
} from '@devtex/core';
import type {
  Shell,
  OpenRequest,
  PlatformInfo,
  ProjectInfo,
  CompileOutcome,
  PushOutcome,
  PushRequestEntry,
  ShellError,
} from './types.js';

/** Error carrying the serialized Rust AppError fields (kind, message, paths …). */
export class ShellException extends Error implements ShellError {
  kind: string;
  path?: string;
  paths?: string[];
  disk?: FileStamp | null;
  status?: number;
  constructor(data: ShellError) {
    super(data.message ?? data.kind);
    this.kind = data.kind;
    Object.assign(this, data);
  }
}

function asShellError(e: unknown): ShellException {
  if (e instanceof ShellException) return e;
  if (typeof e === 'object' && e !== null && 'kind' in e)
    return new ShellException(e as ShellError);
  return new ShellException({ kind: 'io', message: String(e) });
}

/** Base64 of `bytes`, in chunks (a spread of a large array overflows the stack). */
function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw asShellError(e);
  }
}

let platformPromise: Promise<PlatformInfo> | null = null;
function platformInfo(): Promise<PlatformInfo> {
  platformPromise ??= call<PlatformInfo>('platform');
  return platformPromise;
}

/** File access scoped to one open project; Rust resolves every path inside its root. */
function fsFor(project: string): ProjectFileSystem {
  return {
    list: () => call<string[]>('list_files', { project }),
    read: (path) => call<ReadResult>('read_file', { project, path }),
    readBytes: async (path) =>
      new Uint8Array(await call<ArrayBuffer>('read_bytes', { project, path })),
    stat: (path) => call<FileStamp | null>('stat_file', { project, path }),
    saveGuarded: (path, text, expected) => saveGuarded(project, path, text, expected),
  };
}

async function saveGuarded(
  project: string,
  path: string,
  text: string,
  expected: FileStamp | null,
): Promise<SaveResult> {
  try {
    const stamp = await call<FileStamp>('save_file', { project, path, text, expected });
    return { ok: true, stamp };
  } catch (e) {
    const err = asShellError(e);
    if (err.kind === 'conflict') return { ok: false, conflict: true, disk: err.disk ?? null };
    throw err;
  }
}

const bbtTransport: JsonRpcTransport = {
  post: (body) => call<string>('bbt_rpc', { body }),
};

export const tauriShell: Shell = {
  fsFor,
  bbtTransport,
  platform: () => platformInfo(),
  pickFolder: async () => {
    if ((await platformInfo()).os === 'ios') {
      const r = await call<{ path: string | null }>('plugin:ios-bookmarks|pick_folder');
      return r.path;
    }
    const r = await open({
      directory: true,
      multiple: false,
      title: 'Open a project folder (inside your Obsidian vault)',
    });
    return typeof r === 'string' ? r : null;
  },
  restoreVault: async () => {
    if ((await platformInfo()).os !== 'ios') return null;
    const r = await call<{ path: string | null }>('plugin:ios-bookmarks|restore_vault');
    return r.path;
  },
  openProject: (path) => call<ProjectInfo>('open_project', { path }),
  closeProject: (project) => call<void>('close_project', { project }),
  compile: (project, root, engine, latexmkPath) =>
    call<CompileOutcome>('compile', {
      project,
      root,
      engine,
      latexmkPath: latexmkPath === '' ? null : latexmkPath,
    }),
  cancelCompile: () => call<void>('cancel_compile'),
  readSynctex: async (path) => new Uint8Array(await call<ArrayBuffer>('read_synctex', { path })),
  cachedSynctex: async (project, root) =>
    (await platformInfo()).os === 'macos'
      ? call<string | null>('cached_synctex', { project, root })
      : null,
  push: (project: string, entries: PushRequestEntry[], msg: string, allowUntracked: boolean) =>
    call<PushOutcome>('push_review', { project, entries, message: msg, allowUntracked }),
  hasToken: () => call<boolean>('has_token'),
  setToken: (token) => call<void>('set_token', { token }),
  readConfig: (name) => call<string | null>('read_config', { name }),
  writeConfig: (name, content) => call<void>('write_config', { name, content }),
  listSyntaxFiles: () => call<string[]>('list_syntax_files'),
  listThemeFiles: () => call<string[]>('list_theme_files'),
  deleteThemeFile: (name) => call<void>('delete_theme_file', { name }),
  devstyleFolder: async () =>
    (await platformInfo()).os !== 'macos'
      ? null
      : {
          read: (path) => call<string | null>('devstyle_read', { path }),
          write: (path, text) => call<void>('devstyle_write', { path, text }),
          list: (dir) => call<string[]>('devstyle_list', { dir }),
          location: () => call<string>('devstyle_location'),
          onChanged: (cb) => listen('devtex://devstyle-changed', () => cb()),
        },
  configLocation: () => call<string>('config_location'),
  openConfigFolder: () => call<void>('open_config_folder'),
  listSnippets: (folder) =>
    call<{ location: string; files: { path: string; text: string }[] | null }>('snippets_list', {
      folder,
    }),
  seedSnippets: (files) => call<void>('snippets_seed', { files }),
  openSnippetsFolder: (folder) => call<void>('snippets_open', { folder }),
  systemAppearance: async () => {
    const a = await call<string | null>('system_appearance').catch(() => null);
    return a === 'dark' || a === 'light' ? a : null;
  },
  setWindowAppearance: async (appearance) => {
    try {
      await getCurrentWindow().setTheme(appearance);
    } catch {
      // platform without a native window theme (iOS): CSS color-scheme still applies
    }
  },
  onThemeChanged: (cb) => listen<string[]>('devtex://theme-changed', (e) => cb(e.payload)),
  setStyleProfileCheck: async (id) => {
    if ((await platformInfo()).os === 'macos') await call<void>('set_style_profile_check', { id });
  },
  setStyleProfileMenu: async (items, checked) => {
    if ((await platformInfo()).os === 'macos')
      await call<void>('set_style_profile_menu', { items, checked });
  },
  setMenuAccelerators: async (accels) =>
    (await platformInfo()).os === 'macos'
      ? call<string[]>('set_menu_accelerators', { accels })
      : [],
  printPage: () => call<void>('print_page'),
  printPdf: (bytes, name) => call<void>('print_pdf', { data: toBase64(bytes), name }),
  newFile: (dir) =>
    call<{ path: string; created: boolean } | null>('new_file', { dir: dir ?? null }),
  pickFiles: async (dir) => {
    if ((await platformInfo()).os !== 'macos') return null;
    // one native panel for files and folders (the dialog plugin offers one or the other)
    return call<string[]>('pick_open_paths', { dir: dir ?? null });
  },
  resolveOpenPaths: (paths) => call<OpenRequest[]>('resolve_open_paths', { paths }),
  onFsChanged: (cb) =>
    listen<{ project: string; paths: string[] }>('devtex://fs-changed', (e) =>
      cb(e.payload.project, e.payload.paths),
    ),
  onMenu: (cb) => listen<string>('devtex://menu', (e) => cb(e.payload)),
  onOpenFiles: (cb) => listen('devtex://open-files', () => cb()),
  takeOpenedPaths: async () =>
    (await platformInfo()).os === 'macos' ? call<OpenRequest[]>('take_opened_paths') : [],
  confirm: (text, opts) =>
    ask(text, {
      title: opts?.title ?? 'DevTex',
      kind: opts?.kind ?? 'info',
      okLabel: opts?.okLabel ?? 'OK',
      cancelLabel: opts?.cancelLabel ?? 'Cancel',
    }),
  alert: async (text, title) => {
    await message(text, { title: title ?? 'DevTex' });
  },
  setZoom: async (factor) => {
    try {
      await getCurrentWebview().setZoom(factor);
    } catch {
      // platform without native webview zoom: fall back to CSS zoom
      document.documentElement.style.setProperty('zoom', String(factor));
    }
  },
  now: () => performance.now(),
  localTime: () => {
    const d = new Date();
    return {
      year: d.getFullYear(),
      month: d.getMonth() + 1,
      day: d.getDate(),
      hour: d.getHours(),
      minute: d.getMinutes(),
      second: d.getSeconds(),
    };
  },
};

export type { UnlistenFn };
