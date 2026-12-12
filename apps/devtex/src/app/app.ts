/**
 * DevTex app controller: wires the shell, project session, editor, preview
 * worker, PDF pane, commands and config together.
 */
import { startCompletion } from '@codemirror/autocomplete';
import { EditorSelection } from '@codemirror/state';
import { insertTemplate, wrapCommand, type ProjectKnowledge } from '@devtex/cm-latex';
import {
  addRecent,
  BetterBibTexClient,
  bibLabel,
  clampZoom,
  formatZoom,
  stepZoom,
  diagnose,
  dirname,
  engineOf,
  eventKey,
  loadKeymap,
  menuAccelerators,
  loadRecent,
  loadSettings,
  loadSyntaxFile,
  loadSnippets,
  loadToolbars,
  PALETTE,
  parseLatexLog,
  refineLogEntries,
  SAMPLE_SNIPPETS,
  SNIPPET_CURSOR,
  parseMagicComments,
  pdfPathFor,
  removeRecent,
  serializeRecent,
  serializeSettings,
  type Appearance,
  type BbtItem,
  type CitationInfo,
  type KeyBinding,
  type LogEntry,
  type PaletteGroup,
  type ProjectFileSystem,
  type Settings,
  type Snippet,
  type SyntaxDefinition,
  type Toolbar,
} from '@devtex/core';
import type { FolderHost } from '@devstyle/web';
import type {
  DevStyleFolder,
  OpenRequest,
  PlatformInfo,
  ProjectInfo,
  Shell,
} from '../shell/types.js';
import { newFilePath, planOpen } from './finder-open.js';
import { ProjectRegistry } from './registry.js';
import { isCompletePdf } from './reload.js';
import { errorText } from '../shell/types.js';
import { CommandRegistry } from './commands.js';
import { CM_COMMANDS, SourceEditor } from './editor.js';
import { BUILTIN_MENU_PROFILES, styleProfileFromCommand } from '../themes/index.js';
import { OpenFiles } from './open-files.js';
import { ProfileManager } from './profiles.js';
import { domStyleSink } from './style-sink.js';
import {
  formatHud,
  highlightOutline,
  problemsFromDiagnostics,
  problemsFromLog,
  renderAccessory,
  renderOutline,
  renderProblems,
  renderTabs,
  renderToolbars,
  updatePressed,
  type Problem,
} from './panels.js';
import { BookmarkStore, neighbourFlag } from './bookmarks.js';
import { PdfPane } from './pdf.js';
import { printTarget, type PrintTarget } from './print-target.js';
import { PreviewPane } from './preview.js';
import { pushReview, submitVersion, type PushDeps } from './push-flow.js';
import { ProjectSession } from './session.js';
import { settingsDialog } from './settings-ui.js';
import { ScrollLockLink } from './scroll.js';
import { initSplitter } from './split.js';
import {
  conflictDialog,
  confirmDialog,
  messageApproval,
  notice,
  pickDialog,
  proceedOrAbort,
  promptDialog,
} from './ui.js';

const $ = (id: string): HTMLElement => {
  const e = document.getElementById(id);
  if (e === null) throw new Error(`#${id} missing from index.html`);
  return e;
};

const NO_PDF = 'No PDF. Compile (⌘R) to build one.';

/** iOS: external-change poll interval while active (decision: every 5 s). */
export const IOS_POLL_MS = 5000;

/** While DevTex forces the window appearance, how often to re-read the system setting. */
const APPEARANCE_POLL_MS = 5000;

/** The Preview and PDF tabs only: Scroll Lock and zoom share their bar but must not switch view. */
const RIGHT_TABS = '#right-tabs button[data-right]';

/** After one side of a Scroll Lock pair scrolls the other, ignore the echo for this long. */
const SCROLL_ECHO_MS = 150;

/** One open project folder. Several can be open at once; tabs from all of them share the tab bar. */
interface OpenProject {
  info: ProjectInfo;
  fs: ProjectFileSystem;
  session: ProjectSession;
  /** latexmk log entries from this project's last compile. */
  logEntries: LogEntry[];
}

/** Tab and editor key of a project file: its absolute path. */
function keyOf(root: string, rel: string): string {
  return `${root}/${rel}`;
}

function baseName(path: string): string {
  return (
    path
      .split('/')
      .filter((x) => x !== '')
      .pop() ?? path
  );
}

/** Stands in while no project is open: no files. */
const EMPTY_FS: ProjectFileSystem = {
  list: () => Promise.resolve([]),
  read: (path) => Promise.reject(new Error(`No project is open (${path}).`)),
  readBytes: (path) => Promise.reject(new Error(`No project is open (${path}).`)),
  stat: () => Promise.resolve(null),
  saveGuarded: (path) => Promise.reject(new Error(`No project is open (${path}).`)),
};

/** The version shown at the right end of the status bar (from package.json, via Vite). */
const APP_VERSION = typeof __DEVTEX_VERSION__ === 'string' ? __DEVTEX_VERSION__ : '';

export class App {
  private platform: PlatformInfo = {
    os: 'other',
    canCompile: false,
    canWatch: false,
    hasZotero: false,
  };
  /** Every open project folder, keyed by its root (ProjectInfo.root). */
  private readonly projects: ProjectRegistry<OpenProject>;
  /** The active tab's project (null before anything is open). */
  private active: OpenProject | null = null;
  /** Session used while no project is open (no files). */
  private readonly noSession: ProjectSession;
  private editor!: SourceEditor;
  private preview!: PreviewPane;
  private pdf!: PdfPane;
  private readonly commands = new CommandRegistry();
  private settings: Settings = loadSettings(null).value;
  private bindings: KeyBinding[] = [];
  /** Editor or preview, whichever was last clicked, typed in or switched to (File ▸ Print…). */
  private lastPane: 'editor' | 'preview' = 'editor';
  private readonly bookmarks = new BookmarkStore(localStorage.getItem('devtex.bookmarks'), (json) =>
    localStorage.setItem('devtex.bookmarks', json),
  );
  private toolbars: Toolbar[] = [];
  private syntax: SyntaxDefinition[] = [];
  private configErrors: string[] = [];
  /** Snippet library (snippets.folder; built-in samples on iOS); null until first loaded. */
  private snippets: Snippet[] | null = null;
  private snippetsLocation = '';
  private toolbarsHidden = false;
  private root = '';
  private bbt: BetterBibTexClient;
  private bbtReady = false;
  private readonly bbtSeen = new Map<string, BbtItem>();
  private bbtTimer: ReturnType<typeof setTimeout> | null = null;
  private problemsTimer: ReturnType<typeof setTimeout> | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private outlineTimer: ReturnType<typeof setTimeout> | null = null;
  private compiling = false;
  /** The PDF in the pane (absolute path and content hash), to notice when it changes on disk. */
  private shownPdf = '';
  /** Recently opened files, newest first (recent.json, macOS only; older entries may be folders). */
  private recent: string[] = [];
  /** Serializes Finder open requests so overlapping events don't race openProject. */
  private finderQueue: Promise<void> = Promise.resolve();
  /** Scroll Lock: the Preview/PDF follows the editor's scroll position. */
  private readonly lock = new ScrollLockLink(
    {
      now: () => performance.now(),
      frame: (fn) => requestAnimationFrame(fn),
      echoMs: SCROLL_ECHO_MS,
      editorToRight: () => this.syncScroll(),
      rightToEditor: () => this.followRight(),
    },
    localStorage.getItem('devtex.scrollLock') === '1',
  );
  /** Tabs, as absolute paths (every project file is still loaded for the preview). */
  private readonly tabs = new OpenFiles();
  private profiles!: ProfileManager;
  /** DevStyle's shared folder (null without one, e.g. on iOS). */
  private devstyle: DevStyleFolder | null = null;
  /** Native appearance DevTex forced on the window (null = following the system). */
  private forcedAppearance: Appearance | null = null;
  private lastSystemDark: boolean | null = null;
  private profileSeq = 0;
  /** The View ▸ Style Profile list last sent to the menu (JSON), to rebuild it only on change. */
  private styleMenuKey = '';
  /** Live preview text zoom (1 = 100%), persisted in localStorage. */
  private previewZoom = clampZoom(
    Number(localStorage.getItem('devtex.previewZoom') ?? '1'),
    0.5,
    3,
  );

  constructor(private readonly shell: Shell) {
    this.projects = new ProjectRegistry<OpenProject>({
      open: (path) => shell.openProject(path),
      close: (root) => shell.closeProject(root),
      make: (info) => this.makeProject(info),
    });
    this.noSession = new ProjectSession(
      EMPTY_FS,
      { conflict: () => Promise.resolve('keepMine'), notice: (t) => notice(t) },
      { reloaded: () => undefined, changed: () => undefined },
    );
    this.bbt = new BetterBibTexClient(shell.bbtTransport, {
      now: () => performance.now(),
      schedule: (fn, ms) => setTimeout(fn, ms),
      cancel: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    });
  }

  private get project(): ProjectInfo | null {
    return this.active?.info ?? null;
  }

  /** The active project's session (an empty one while nothing is open). */
  private get session(): ProjectSession {
    return this.active?.session ?? this.noSession;
  }

  private get logEntries(): LogEntry[] {
    return this.active?.logEntries ?? [];
  }

  /** Project-relative path of the file in the editor ('' when none). */
  private get cur(): string {
    return this.locate(this.editor.path)?.rel ?? '';
  }

  /** The open project holding tab `key` (the deepest one when projects nest), with its relative path. */
  private locate(key: string): { project: OpenProject; rel: string } | null {
    return this.projects.locate(key);
  }

  private makeProject(info: ProjectInfo): OpenProject {
    const fs = this.shell.fsFor(info.root);
    const session = new ProjectSession(
      fs,
      {
        conflict: (path, diff) => conflictDialog(path, diff),
        notice: (t) => notice(t),
      },
      {
        reloaded: (path, text) => this.editor.replaceText(keyOf(info.root, path), text),
        changed: () => {
          if (this.active?.info.root === info.root) this.projectChanged();
          else this.renderTabsSoon(); // dirty markers of its tabs
        },
      },
    );
    return { info, fs, session, logEntries: [] };
  }

  private readonly knowledge: ProjectKnowledge = {
    labels: () => (this.root === '' ? [] : this.session.labels(this.root)),
    citations: (): CitationInfo[] => {
      const out = new Map<string, CitationInfo>();
      for (const e of this.session.bibEntries()) out.set(e.key, { key: e.key, label: bibLabel(e) });
      for (const it of this.bbtSeen.values())
        if (!out.has(it.citekey))
          out.set(it.citekey, {
            key: it.citekey,
            label: `${it.author} (${it.year}) ${it.title} — Zotero`,
          });
      return [...out.values()];
    },
    // With Zotero online the library cannot be enumerated, so unknown-key checks are skipped.
    citekeys: () => {
      if (this.bbtReady) return null;
      const bib = this.session.bibEntries();
      return bib.length === 0 ? null : new Set(bib.map((e) => e.key));
    },
    macros: () => (this.root === '' ? new Map() : this.session.macros(this.root)),
    external: () => this.externalDiagnostics(),
  };

  async start(): Promise<void> {
    this.platform = await this.shell.platform();
    document.body.dataset['platform'] = this.platform.os;
    this.devstyle = await this.shell.devstyleFolder().catch(() => null);
    const folder = this.devstyle;
    const host: FolderHost | null =
      folder === null
        ? null
        : {
            read: (p) => folder.read(p),
            write: (p, t) => folder.write(p, t),
            list: (d) => folder.list(d),
          };
    this.profiles = new ProfileManager(
      this.shell,
      host,
      domStyleSink((a) => {
        this.forcedAppearance = a;
        return this.shell.setWindowAppearance(a);
      }),
    );
    await this.profiles.install();
    await this.loadConfig();
    this.watchAppearance();
    this.editor = new SourceEditor(
      $('editor'),
      {
        knowledge: this.knowledge,
        bookmarks: this.bookmarks,
        onChange: (path, text) => this.onEdit(path, text),
        onCursor: (path, line) => this.onCursor(path, line),
        runCommand: (id) => this.commands.run(id),
      },
      this.settings,
      this.bindings,
      this.syntax,
    );
    this.preview = new PreviewPane({
      container: $('preview'),
      debounceMs: this.settings.preview.debounceMs,
      onSourceClick: (file, line) => this.jumpTo(file, line),
      onTimings: (t, stats) => {
        $('status-hud').textContent = this.settings.preview.timingHud ? formatHud(t, stats) : '';
      },
      // first render after opening/switching project, typeset math: re-align Scroll Lock
      onRendered: () => {
        if (this.rightView() === 'preview') this.lock.rightChanged();
      },
    });
    this.pdf = new PdfPane(
      $('pdf'),
      (file, line) => this.jumpTo(file, line),
      () => this.updateZoomLabel(),
    );
    this.preview.setZoom(this.previewZoom);
    // + / − / Fit on the right of the Preview/PDF tab bar act on the view that is showing
    for (const b of document.querySelectorAll<HTMLElement>('#view-controls [data-zoom]')) {
      const z = b.dataset['zoom'];
      b.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep editor focus
      b.addEventListener('click', () => {
        const pdf = this.rightView() === 'pdf';
        if (z === 'fit') this.commands.run('pdf.zoomFit');
        else if (z === 'in') this.commands.run(pdf ? 'pdf.zoomIn' : 'preview.zoomIn');
        else if (z === 'out') this.commands.run(pdf ? 'pdf.zoomOut' : 'preview.zoomOut');
      });
    }
    const lock = $('scroll-lock');
    lock.addEventListener('mousedown', (ev) => ev.preventDefault());
    lock.addEventListener('click', () => this.commands.run('view.toggleScrollLock'));
    this.renderScrollLock();
    this.editor.view.scrollDOM.addEventListener('scroll', () => this.lock.editorScrolled(), {
      passive: true,
    });
    for (const id of ['preview', 'pdf'] as const)
      $(id).addEventListener('scroll', () => this.lock.rightScrolled(), { passive: true });
    initSplitter($('splitter'), $('editor-pane'), $('right-pane'));
    this.updateZoomLabel();
    // keymap.json keys outside the editor (the editor's own keymap handles them
    // there), and keys a macOS menu can't show (⇧⌘[ / ⇧⌘]); menu keys never get here
    document.addEventListener('keydown', (ev) => {
      if (ev.defaultPrevented || ev.isComposing) return;
      const key = eventKey(ev);
      if (key === null) return;
      const command = this.bindings.find((b) => b.key === key)?.command;
      if (command === undefined) return;
      const modified = ev.metaKey || ev.ctrlKey || ev.altKey;
      const t = ev.target;
      if (
        !modified &&
        t instanceof HTMLElement &&
        (t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)
      )
        return;
      ev.preventDefault();
      const local = CM_COMMANDS[command];
      if (local) local(this.editor.view);
      else this.commands.run(command);
    });
    // for File ▸ Print…. Not focus: clicking the preview or PDF jumps to the
    // source and focuses the editor, which would always print the source
    $('preview').addEventListener('pointerdown', () => (this.lastPane = 'preview'), true);
    for (const type of ['pointerdown', 'input'])
      $('editor-pane').addEventListener(type, () => (this.lastPane = 'editor'), true);
    // ⌘+ (⇧⌘=) / ⌘− / ⌘0 when the macOS menu didn't take them (e.g. ⇧⌘=, iPad keyboards)
    document.addEventListener('keydown', (ev) => {
      if (ev.defaultPrevented || !(ev.metaKey || ev.ctrlKey) || ev.altKey) return;
      const id =
        ev.key === '+' || ev.key === '='
          ? 'view.zoomIn'
          : ev.key === '-'
            ? 'view.zoomOut'
            : ev.key === '0'
              ? 'view.zoomReset'
              : null;
      if (id !== null) {
        ev.preventDefault();
        this.commands.run(id);
      }
    });
    await this.applyZoom(this.settings.ui.zoom, false);
    this.registerCommands();
    this.renderToolbars();
    this.wireRightTabs();
    await this.shell.onMenu((id) => {
      const local = CM_COMMANDS[id];
      if (local) {
        local(this.editor.view);
        return;
      }
      if (this.commands.run(id)) return;
      // a custom profile in View ▸ Style Profile (not a registered command)
      const profile = styleProfileFromCommand(id);
      if (profile !== null) void this.pickProfile(profile);
    });
    await this.shell.onFsChanged((project, paths) => {
      const p = this.projects.get(project);
      if (p === undefined) return;
      void p.session.checkExternal(paths);
      if (p === this.active) void this.checkPdf(paths);
    });
    // foreground check (both platforms) and iOS polling
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.checkAllExternal();
    });
    if (this.platform.os === 'ios') {
      setInterval(() => {
        if (document.visibilityState === 'visible') this.checkAllExternal();
      }, IOS_POLL_MS);
      const acc = $('accessory');
      acc.hidden = false;
      renderAccessory(acc, (s) => this.insertText(s), [
        { label: '⇥', run: () => this.insertText('  ') },
        { label: 'Sect', run: () => this.commands.run('palette.sectioning') },
        { label: 'Env', run: () => this.commands.run('palette.environments') },
      ]);
    }
    if (this.platform.hasZotero && this.settings.citations.betterBibTex) {
      const r = await this.bbt.ready();
      this.bbtReady = r.ok && r.value;
    }
    this.setStatus(
      this.platform.os === 'ios'
        ? 'Open your vault folder to begin.'
        : 'Open a file or a project folder (File ▸ Open File…, ⌘O).',
    );
    $('status-version').textContent = APP_VERSION === '' ? '' : `v${APP_VERSION}`;
    this.renderProblems();
    if (this.platform.os === 'ios') {
      // the plugin already restored and started access in load(); open that vault folder
      const vault = await this.shell.restoreVault().catch(() => null);
      if (vault !== null) await this.openProject(vault);
    }
    if (typeof this.platform.initialProject === 'string')
      await this.openProject(this.platform.initialProject);
    // Finder double-click / Open With / Dock drop: requests that arrived during
    // startup are queued on the Rust side; later ones announce themselves.
    await this.shell.onOpenFiles(() => this.drainFinderOpens());
    this.drainFinderOpens();
    await this.finderQueue;
    if (typeof this.platform.initialCommands === 'string') {
      // debug-only QA hook: command ids, or `goto:<line>` to move the editor cursor
      for (const id of this.platform.initialCommands.split(',')) {
        const local = CM_COMMANDS[id];
        const go = /^goto:(\d+)$/.exec(id.trim());
        if (go?.[1] !== undefined) this.editor.goTo(Number(go[1]), false);
        else if (local) local(this.editor.view);
        else this.commands.run(id.trim());
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }

  // ---------- config ----------

  private async loadConfig(): Promise<void> {
    const errors: string[] = [];
    const s = loadSettings(await this.shell.readConfig('settings.jsonc'));
    errors.push(...s.errors);
    this.settings = s.value;
    if (s.legacy !== null) {
      // 1.0.5: colours and editor fonts left settings.jsonc (now: changed values go to user.css)
      try {
        await this.profiles.migrate(s.legacy);
        await this.shell.writeConfig('settings.jsonc', serializeSettings(this.settings));
      } catch (e) {
        errors.push(
          `settings.jsonc: could not move the old colour/font settings (${errorText(e)})`,
        );
      }
    }
    // 1.0.7: DevTex's own profiles (themes/*.css) moved to DevStyle
    try {
      const moved = await this.profiles.migrateThemes(this.settings.ui);
      if (moved !== null) {
        Object.assign(this.settings.ui, moved);
        await this.shell.writeConfig('settings.jsonc', serializeSettings(this.settings));
      }
    } catch (e) {
      errors.push(`themes/: could not move the style profiles to DevStyle (${errorText(e)})`);
    }
    const k = loadKeymap(await this.shell.readConfig('keymap.json'));
    errors.push(...k.errors);
    this.bindings = k.value.bindings;
    errors.push(...(await this.syncMenuKeys()));
    const t = loadToolbars(await this.shell.readConfig('toolbars.json'));
    errors.push(...t.errors);
    this.toolbars = t.value;
    this.syntax = [];
    for (const name of await this.shell.listSyntaxFiles()) {
      const text = await this.shell.readConfig(name);
      if (text === null) continue;
      const def = loadSyntaxFile(name, text);
      errors.push(...def.errors);
      if (def.value !== null) this.syntax.push(def.value);
    }
    this.configErrors = errors;
    this.recent = loadRecent(await this.shell.readConfig('recent.json'));
    await this.applyProfile();
    errors.push(...this.profiles.problems);
    this.configErrors = errors;
    if (errors.length > 0)
      notice(`Config problems: ${errors.length} (see Log). Defaults are used for invalid values.`);
  }

  /** Show keymap.json's keys in the menu bar (macOS); returns problems for the Log. */
  private async syncMenuKeys(): Promise<string[]> {
    try {
      const problems = await this.shell.setMenuAccelerators(menuAccelerators(this.bindings));
      return problems.map((p) => `keymap.json: ${p}`);
    } catch (e) {
      return [`keymap.json: could not update the menu shortcuts (${errorText(e)})`];
    }
  }

  private async reloadConfig(): Promise<void> {
    await this.loadConfig();
    // unknown commands in keymap/toolbars can only be checked once commands exist
    const k = loadKeymap(await this.shell.readConfig('keymap.json'), this.commandIdsWithEditor());
    this.bindings = k.value.bindings;
    const menu = await this.syncMenuKeys();
    this.configErrors = [...new Set([...this.configErrors, ...k.errors, ...menu])];
    this.editor.reconfigure(this.settings, this.bindings, this.syntax);
    this.preview.setDebounce(this.settings.preview.debounceMs);
    await this.applyZoom(this.settings.ui.zoom, false);
    this.renderToolbars();
    this.renderProblems();
    this.snippets = null; // snippets.folder may have changed; re-read on next use
  }

  // ---------- style profiles ----------

  /** The real system appearance, even while DevTex forces its window's. */
  private async systemDark(): Promise<boolean> {
    if (this.forcedAppearance !== null) {
      const a = await this.shell.systemAppearance();
      if (a !== null) return a === 'dark';
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  /** Show the profile for the current appearance (later calls win over slower earlier ones). */
  private async applyProfile(): Promise<void> {
    const seq = ++this.profileSeq;
    const dark = await this.systemDark();
    if (seq !== this.profileSeq) return;
    this.lastSystemDark = dark;
    const active = await this.profiles.apply(this.settings.ui, dark);
    if (seq !== this.profileSeq) return;
    void this.refreshStyleMenu(active.id);
  }

  /**
   * View ▸ Style Profile: every available profile (light and dark in one list,
   * custom ones from the shared folder too), the one showing checked. The menu
   * is only rebuilt when the list changes; otherwise just the check moves.
   */
  private async refreshStyleMenu(activeId: string): Promise<void> {
    try {
      const items = (await this.profiles.available()).map((p) => ({ id: p.id, label: p.name }));
      const key = JSON.stringify(items);
      if (key !== this.styleMenuKey) {
        await this.shell.setStyleProfileMenu(items, activeId);
        this.styleMenuKey = key;
      } else await this.shell.setStyleProfileCheck(activeId);
    } catch {
      // the menu is cosmetic: the profile itself is already applied
    }
  }

  /** Pick one profile from the combined list: it shows in both light and dark mode. */
  private async pickProfile(id: string): Promise<void> {
    await this.setProfiles(id, id);
  }

  /** Show a light/dark pair without saving it (Settings live preview). */
  private async previewProfile(light: string, dark: string): Promise<void> {
    const seq = ++this.profileSeq;
    const systemDark = await this.systemDark();
    if (seq !== this.profileSeq) return;
    await this.profiles.apply(
      { followSharedStyle: false, theme: light, themeDark: dark },
      systemDark,
    );
  }

  /** Live light/dark switching, hot reload of profiles (DevStyle folder and user.css), and the forced-appearance poll. */
  private watchAppearance(): void {
    const reapply = async (): Promise<void> => {
      const dark = await this.systemDark();
      if (dark !== this.lastSystemDark) await this.reapplyProfile();
    };
    window
      .matchMedia('(prefers-color-scheme: dark)')
      .addEventListener('change', () => void reapply());
    // a forced window no longer reports system changes to the webview
    setInterval(() => {
      if (this.forcedAppearance !== null) void reapply();
    }, APPEARANCE_POLL_MS);
    void this.shell.onThemeChanged((names) => {
      if (this.profiles.affects(names)) void this.reapplyProfile();
    });
    // another app (or an edit by hand) changed the shared choice or a profile
    void this.devstyle?.onChanged(() => void this.reapplyProfile());
  }

  /** Re-apply the profile and refresh its problems in the Log pane. */
  private async reapplyProfile(): Promise<void> {
    const before = new Set(this.profiles.problems);
    await this.applyProfile();
    this.configErrors = [
      ...this.configErrors.filter((m) => !before.has(m)),
      ...this.profiles.problems,
    ];
    this.renderProblems();
  }

  /**
   * Switch to a light/dark pair. While following the shared style this changes
   * it for every app (devstyle.json); otherwise it sets DevTex's own
   * ui.theme / ui.themeDark.
   */
  private async setProfiles(light: string, dark: string): Promise<void> {
    if (this.settings.ui.followSharedStyle && this.profiles.canShare) {
      try {
        await this.profiles.setShared(light, dark);
      } catch (e) {
        notice(`Could not change the shared style: ${errorText(e)}`);
      }
    } else {
      this.settings.ui.theme = light;
      this.settings.ui.themeDark = dark;
      try {
        await this.shell.writeConfig('settings.jsonc', serializeSettings(this.settings));
      } catch (e) {
        notice(`Could not save settings: ${errorText(e)}`);
      }
    }
    await this.reapplyProfile();
    const p = this.profiles.current;
    if (p !== null) this.setStatus(`Style profile: ${p.name}`);
  }

  /** Select Style Profile: pick any profile from one list; it shows in both light and dark mode. */
  private async selectStyleProfile(): Promise<void> {
    const profiles = await this.profiles.available();
    const current = this.profiles.current?.id;
    const pick = await pickDialog(
      'Select Style Profile',
      profiles.map((p) => ({
        label: p.name,
        detail: p.id === current ? `${p.appearance} (current)` : p.appearance,
        value: p.id,
      })),
    );
    if (pick === null || !profiles.some((p) => p.id === pick)) return;
    await this.pickProfile(pick);
  }

  private commandIdsWithEditor(): Set<string> {
    const ids = this.commands.ids();
    for (const id of Object.keys(CM_COMMANDS)) ids.add(id);
    return ids;
  }

  // ---------- project ----------

  /**
   * Open a project folder, or switch to it when it is already open (its
   * unsaved edits are kept), and show `file` (project-relative), else its
   * main document. Returns the project, or null when it could not be opened.
   */
  async openProject(path?: string, file?: string): Promise<OpenProject | null> {
    const chosen = path ?? (await this.shell.pickFolder());
    if (chosen === null) return null;
    let p: OpenProject;
    try {
      // de-duplicated per folder while in flight (Open Recent File… vs a Finder open)
      p = await this.projects.open(chosen);
    } catch (e) {
      notice(errorText(e));
      return null;
    }
    const s = p.session;
    // a file made since the folder was loaded (New File…), before the watcher reports it
    if (file !== undefined && !s.buffers.has(file)) await s.checkExternal([file]);
    const tex = s.texPaths();
    const main = tex.find((f) => s.rootFor(f).source === 'self') ?? tex[0];
    const first = file !== undefined && s.buffers.has(file) ? file : main;
    if (first === undefined) {
      notice(`No .tex files in ${p.info.name}.`);
      if (this.active === null) {
        this.active = p; // keep it for Go to File… (e.g. the iOS vault folder)
        this.setStatus(this.projectStatus(p.info));
      } else await this.maybeCloseProject(p);
      this.renderTabs();
      return p;
    }
    this.openFile(keyOf(p.info.root, first));
    return p;
  }

  private projectStatus(info: ProjectInfo): string {
    return `${info.name}${info.vaultRoot === null ? '' : ` — vault: ${info.vaultRelative === '' ? '/' : info.vaultRelative}`}`;
  }

  /** Re-stamp every open project's files (app foreground, iOS poll). */
  private checkAllExternal(): void {
    for (const p of this.projects.values()) void p.session.checkExternal();
    if (this.active !== null) void this.checkPdf();
  }

  /**
   * Forget a project whose last tab closed, unless it is the only project
   * open (Go to File… keeps working on it).
   */
  private async maybeCloseProject(p: OpenProject): Promise<void> {
    if (!(await this.projects.closeIfUnused(p, this.tabs.list))) return;
    if (this.active === p) this.active = this.projects.first();
  }

  private drainFinderOpens(): void {
    this.finderQueue = this.finderQueue
      .then(async () => {
        for (const req of await this.shell.takeOpenedPaths()) await this.openFromFinder(req);
      })
      .catch((e: unknown) => notice(errorText(e)));
  }

  /** Open a file or folder (Finder, Open File…, Open Recent File…) in its project. */
  private async openFromFinder(req: OpenRequest): Promise<void> {
    const plan = planOpen(req, this.projects.roots());
    const p = await this.openProject(plan.project, plan.file ?? undefined);
    if (p === null || plan.file === null) return;
    if (!p.session.buffers.has(plan.file)) notice(`DevTex can't open ${plan.file} here.`);
  }

  /** Show tab `key` (an absolute path in an open project), switching project if needed. */
  openFile(key: string): void {
    const loc = this.locate(key);
    if (loc === null) return;
    const b = loc.project.session.buffers.get(loc.rel);
    if (!b) return;
    const switched = this.active !== loc.project;
    this.active = loc.project;
    if (!this.tabs.has(key)) {
      this.tabs.add(key);
      this.rememberRecent(key);
    }
    this.editor.open(key, b.text);
    this.root = this.session.rootFor(loc.rel).root;
    if (switched) {
      this.preview.reset();
      void this.loadExistingPdf(); // never block opening on PDF rendering
      this.setStatus(this.projectStatus(loc.project.info));
    }
    this.refreshPreview(true);
    this.renderTabs();
    this.renderOutline();
    this.renderProblems();
    this.updateToggles();
  }

  /** ⇧⌘] / ⇧⌘[: show the next or previous tab, wrapping around. */
  private cycleTab(dir: 1 | -1): void {
    const next = this.tabs.neighbour(this.editor.path, dir);
    if (next === null || next === this.editor.path) return;
    this.openFile(next);
    this.editor.view.focus();
  }

  /** ⌃⌘↓ / ⌃⌘↑: the next or previous bookmark flag, through all open tabs. */
  private jumpToFlag(dir: 1 | -1): void {
    const flag = neighbourFlag(
      this.tabs.list,
      (p) => this.bookmarks.get(p),
      this.editor.path,
      this.editor.cursorLine(),
      dir,
    );
    if (flag === null) {
      this.setStatus('No bookmarks: right-click in the left gutter to place one.');
      return;
    }
    if (flag.path !== this.editor.path) this.openFile(flag.path);
    this.editor.goTo(flag.line);
  }

  /** File ▸ Print… (what `printTarget` picks), or Print PDF… / Live Preview… / Source…. */
  private async print(
    what: PrintTarget = printTarget(this.rightView(), this.lastPane),
  ): Promise<void> {
    try {
      if (what === 'pdf') {
        const bytes = await this.pdf.bytes();
        if (bytes === null) {
          notice('No PDF to print yet: compile it first, or use File ▸ Print Source….');
          return;
        }
        await this.shell.printPdf(bytes, baseName(pdfPathFor(this.root)));
        return;
      }
      if (this.cur === '') {
        notice('Nothing to print: open a file first.');
        return;
      }
      let out = document.getElementById('print-root');
      if (out === null) {
        out = document.createElement('div');
        out.id = 'print-root';
        document.body.append(out);
      }
      const title = document.createElement('div');
      title.className = 'dt-print-title';
      const body = document.createElement(what === 'source' ? 'pre' : 'div');
      if (what === 'preview') {
        this.setStatus('Preparing the preview for printing…');
        if (!(await this.preview.renderAllMath()))
          notice('Some math was still typesetting and may print as source.');
        title.textContent = this.root;
        body.className = 'dt-print-body';
        for (const n of this.preview.content.children) body.append(n.cloneNode(true));
      } else {
        title.textContent = this.cur;
        body.textContent = this.editor.view.state.doc.toString();
      }
      out.className = what === 'source' ? 'dt-print-source' : 'dt-print-preview';
      out.replaceChildren(title, body);
      // only affects print media, so it can stay on until the next print
      document.body.classList.add('dt-printing');
      await this.shell.printPage();
      this.setStatus(`Printing ${what === 'source' ? this.cur : 'the preview'}…`);
    } catch (e) {
      notice(`Print failed: ${errorText(e)}`);
    }
  }

  /** Close a tab (asks to save unsaved changes first). */
  private async closeFile(key: string): Promise<void> {
    if (key === '' || !this.tabs.has(key)) return;
    const loc = this.locate(key);
    if (loc !== null && loc.project.session.isDirty(loc.rel)) {
      const save = await confirmDialog(
        'Unsaved changes',
        `Save changes to ${loc.rel} before closing it?`,
        'Save',
        'Cancel',
      );
      if (!save) return;
      if ((await loc.project.session.save(loc.rel)) === 'cancelled') return;
    }
    const before = this.active;
    const next = this.tabs.close(key, this.editor.path);
    this.editor.forget(key);
    if (loc !== null) await this.maybeCloseProject(loc.project);
    if (next === this.editor.path) {
      this.renderTabs();
      return;
    }
    if (next === '') {
      this.editor.clear();
      if (this.active !== before) {
        this.preview.reset();
        this.root = '';
        if (this.active !== null) this.setStatus(this.projectStatus(this.active.info));
      }
      this.renderTabs();
      this.renderProblems();
      this.updateToggles();
    } else this.openFile(next);
  }

  /** Open projects, the active one first. */
  private projectsActiveFirst(): OpenProject[] {
    const all = this.projects.values();
    return this.active === null ? all : [this.active, ...all.filter((p) => p !== this.active)];
  }

  /** Go to File…: any .tex/.bib file of the open projects. */
  private async quickOpen(): Promise<void> {
    const multi = this.projects.size > 1;
    const items = this.projectsActiveFirst().flatMap((p) =>
      p.session.paths().map((f) => ({
        label: baseName(f),
        detail: multi ? `${p.info.name}/${f}` : f,
        value: keyOf(p.info.root, f),
      })),
    );
    if (items.length === 0) {
      notice('Open a file or a project folder first.');
      return;
    }
    const pick = await pickDialog('Go to File', items);
    if (pick !== null) this.openFile(pick);
  }

  /** The current file's folder, where the open and new-file panels start. */
  private currentFolder(): string | undefined {
    const loc = this.editor.path === '' ? null : this.locate(this.editor.path);
    if (loc === null) return undefined;
    const root = loc.project.info.root;
    return dirname(loc.rel) === '.' ? root : `${root}/${dirname(loc.rel)}`;
  }

  /** File ▸ New File…: create an empty file and open it. Never replaces a file. */
  private async newFile(): Promise<void> {
    try {
      if (this.platform.os === 'ios') {
        await this.newFileInProject();
        return;
      }
      const made = await this.shell.newFile(this.currentFolder());
      if (made === null) return;
      if (!made.created) notice(`${baseName(made.path)} already exists: opened it unchanged.`);
      await this.enqueueOpens(await this.shell.resolveOpenPaths([made.path]));
      this.editor.view.focus();
    } catch (e) {
      notice(`Could not create the file: ${errorText(e)}`);
    }
  }

  /** New File… on iOS, which has no save panel: a name inside the open folder. */
  private async newFileInProject(): Promise<void> {
    const p = this.active ?? (await this.openProject());
    if (p === null) return;
    const dir = this.cur === '' ? '.' : dirname(this.cur);
    const typed = await promptDialog(
      'New File',
      `Name, in ${p.info.name}`,
      dir === '.' ? 'Untitled.tex' : `${dir}/Untitled.tex`,
      { okLabel: 'Create' },
    );
    if (typed === null) return;
    const rel = newFilePath(typed);
    if (rel === null) {
      notice('That is not a file name inside this folder.');
      return;
    }
    const r = await p.fs.saveGuarded(rel, '', null);
    if (!r.ok) notice(`${rel} already exists: opened it unchanged.`);
    await this.openProject(p.info.root, rel);
    this.editor.view.focus();
  }

  /** File ▸ Open File…: files and/or folders from disk (macOS), each in its project. */
  private async openFilesFromDisk(): Promise<void> {
    const picked = await this.shell.pickFiles(this.currentFolder());
    if (picked === null) {
      // iOS: files come from the open vault folder, so pick that first
      await (this.active === null ? this.openProject() : this.quickOpen());
      return;
    }
    if (picked.length === 0) return;
    const reqs = await this.shell.resolveOpenPaths(picked);
    if (reqs.length === 0) {
      notice('DevTex opens folders and .tex, .bib, .sty and .cls files.');
      return;
    }
    await this.enqueueOpens(reqs);
  }

  /** Open requests one after another on the shared queue (Finder, Open File…, Open Recent File…). */
  private enqueueOpens(reqs: readonly OpenRequest[]): Promise<void> {
    this.finderQueue = this.finderQueue
      .then(async () => {
        for (const req of reqs) await this.openFromFinder(req);
      })
      .catch((e: unknown) => notice(errorText(e)));
    return this.finderQueue;
  }

  /** Highlight toggle buttons (e.g. Preamble) to match the current state. */
  private updateToggles(): void {
    updatePressed($('toolbars'), this.commands);
  }

  /** Go to `line` of `file` (relative to the active project). */
  private jumpTo(file: string, line: number): void {
    const p = this.active;
    if (p === null || !p.session.buffers.has(file)) return;
    const key = keyOf(p.info.root, file);
    if (this.editor.path !== key) this.openFile(key);
    this.editor.goTo(line);
  }

  private rememberRecent(key: string): void {
    if (this.platform.os === 'ios') return;
    void this.saveRecent(addRecent(this.recent, key));
  }

  private async saveRecent(list: string[]): Promise<void> {
    this.recent = list;
    try {
      await this.shell.writeConfig('recent.json', serializeRecent(list));
    } catch (e) {
      notice(`Could not save the recent files list: ${errorText(e)}`);
    }
  }

  /** File ▸ Open Recent File…: the last files opened (older lists may hold folders). */
  private async openRecent(): Promise<void> {
    if (this.recent.length === 0) {
      notice('No recent files yet.');
      return;
    }
    const items = this.recent.map((p) => ({ label: baseName(p), detail: p, value: p }));
    items.push({ label: 'Clear Recent Files', detail: '', value: '\u0000clear' });
    const pick = await pickDialog('Open Recent File', items);
    if (pick === null) return;
    if (pick === '\u0000clear') {
      await this.saveRecent([]);
      return;
    }
    const req = (await this.shell.resolveOpenPaths([pick]).catch(() => []))[0];
    if (req === undefined) {
      notice(`${pick} no longer exists.`);
      await this.saveRecent(removeRecent(this.recent, pick));
      return;
    }
    await this.enqueueOpens([req]);
  }

  private projectChanged(): void {
    if (!this.project) return;
    this.refreshPreview(false);
    this.renderOutline();
    this.renderTabs();
    this.scheduleProblems();
  }

  private onEdit(key: string, text: string): void {
    const loc = this.locate(key);
    if (loc === null) return;
    // "Saved …" is stale once the file changes again
    if ($('status-left').textContent?.startsWith('Saved ') === true) this.setStatus('');
    loc.project.session.setText(loc.rel, text);
    this.refreshPreview(false);
    this.renderTabsSoon();
    this.scheduleOutline();
    this.scheduleProblems();
    this.maybeQueryZotero();
  }

  /**
   * Editor -> right pane: follow the cursor in whichever view (Live or PDF) is
   * showing. With Scroll Lock on, the view position follows the editor's
   * scrolling instead, so the cursor only moves the highlight.
   */
  private onCursor(key: string, line: number): void {
    if (this.syncTimer !== null) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      const path = this.locate(key)?.rel;
      if (path === undefined) return;
      this.highlightOutline();
      const scroll = !this.lock.on;
      if (this.rightView() === 'pdf') this.pdf.reveal(path, line, { quiet: true, scroll });
      else this.preview.reveal(path, line, scroll);
    }, 150);
  }

  /** Scroll Lock: put the centre of the Preview/PDF on the editor's centre line. */
  private syncScroll(): void {
    const path = this.cur;
    if (path === '') return;
    const line = this.editor.centerLine();
    const view = this.rightView();
    if (view === 'pdf') this.pdf.centerOnSource(path, line);
    else if (view === 'preview') this.preview.centerOnLine(path, line);
  }

  /** Scroll Lock, the other direction: scrolling the Preview/PDF moves the editor. */
  private followRight(): void {
    const view = this.rightView();
    const src =
      view === 'pdf'
        ? this.pdf.centerSource()
        : view === 'preview'
          ? this.preview.centerSource()
          : null;
    const p = this.active;
    if (src === null || p === null || !p.session.buffers.has(src.file)) return;
    const key = keyOf(p.info.root, src.file);
    if (key !== this.editor.path) this.openFile(key);
    this.editor.scrollLineToCenter(src.line);
  }

  private renderScrollLock(): void {
    const b = $('scroll-lock');
    b.setAttribute('aria-pressed', String(this.lock.on));
    b.textContent = this.lock.on ? '🔒 Scroll Lock' : 'Scroll Lock';
  }

  private updateZoomLabel(): void {
    const z = this.rightView() === 'pdf' ? this.pdf.getZoom() : this.previewZoom;
    $('view-zoom').textContent = formatZoom(z);
  }

  /** The right-hand view currently showing, or null when the pane is closed. */
  private rightView(): 'preview' | 'pdf' | null {
    if ($('right-pane').hidden) return null;
    return $('pdf').hidden ? 'preview' : 'pdf';
  }

  private refreshPreview(immediate: boolean): void {
    if (this.root === '') return;
    const files = new Map<string, string>();
    for (const f of this.session.projectFiles(this.root))
      files.set(f, this.session.buffers.get(f)?.text ?? '');
    this.preview.update(this.root, files, immediate);
  }

  private tabsTimer: ReturnType<typeof setTimeout> | null = null;
  private renderTabsSoon(): void {
    if (this.tabsTimer !== null) return;
    this.tabsTimer = setTimeout(() => {
      this.tabsTimer = null;
      this.renderTabs();
    }, 300);
  }

  private renderTabs(): void {
    this.tabs.retain((k) => this.locate(k) !== null);
    const multi = this.projects.size > 1;
    renderTabs(
      $('tabs'),
      this.tabs.list,
      this.editor.path,
      (k) => {
        const loc = this.locate(k);
        return loc !== null && loc.project.session.isDirty(loc.rel);
      },
      (k) => this.openFile(k),
      (k) => void this.closeFile(k),
      // with several folders open, say which one each tab is from
      (k) => {
        const loc = this.locate(k);
        return multi && loc !== null ? `${baseName(k)} · ${loc.project.info.name}` : baseName(k);
      },
    );
  }

  private scheduleOutline(): void {
    if (this.outlineTimer !== null) clearTimeout(this.outlineTimer);
    this.outlineTimer = setTimeout(() => {
      this.outlineTimer = null;
      this.renderOutline();
    }, 400);
  }

  private renderOutline(): void {
    const pane = $('outline');
    if (pane.hidden || this.root === '') return;
    renderOutline(pane, this.session.outline(this.root), (f, l) => this.jumpTo(f, l));
    this.highlightOutline();
  }

  /** Mark the outline entry (section or frame) the cursor is in. */
  private highlightOutline(): void {
    const pane = $('outline');
    if (pane.hidden || this.cur === '') return;
    highlightOutline(pane, this.cur, this.editor.cursorLine());
  }

  private scheduleProblems(): void {
    if (this.problemsTimer !== null) clearTimeout(this.problemsTimer);
    this.problemsTimer = setTimeout(() => this.renderProblems(), 500);
  }

  private renderProblems(): void {
    const pane = $('problems');
    const groups: { title: string; problems: Problem[] }[] = [];
    const path = this.cur;
    if (path !== '' && this.root !== '') {
      const text = this.session.buffers.get(path)?.text ?? '';
      const diags = diagnose(text, {
        labels: new Set(this.session.labels(this.root)),
        citekeys: this.knowledge.citekeys(),
      });
      groups.push({
        title: `Editor — ${path}`,
        problems: problemsFromDiagnostics(path, text, diags),
      });
    }
    groups.push({
      title: 'latexmk',
      problems: problemsFromLog(this.logEntries, (abs) => this.toRel(abs)),
    });
    groups.push({
      title: 'Config',
      problems: [
        ...this.configErrors.map((m) => ({
          severity: 'warning' as const,
          file: 'config',
          line: 0,
          message: m,
          source: 'config',
        })),
        ...[...this.profiles.notes, ...this.profiles.profileNotes].map((m) => ({
          severity: 'info' as const,
          file: 'config',
          line: 0,
          message: m,
          source: 'config',
        })),
      ],
    });
    const errors = groups.flatMap((g) => g.problems).filter((p) => p.severity === 'error').length;
    $('status-right').textContent = errors > 0 ? `${errors} error(s)` : '';
    if (!pane.hidden) renderProblems(pane, groups, (f, l) => this.jumpTo(f, l));
  }

  private toRel(abs: string): string | null {
    const root = this.project?.root;
    if (root === undefined) return null;
    return abs.startsWith(`${root}/`) ? abs.slice(root.length + 1) : null;
  }

  /** latexmk entries for the current file, as editor diagnostics. */
  private externalDiagnostics(): {
    from: number;
    to: number;
    severity: 'error' | 'warning' | 'info';
    message: string;
  }[] {
    const path = this.cur;
    const doc = this.editor.view.state.doc;
    return this.logEntries
      .filter((e) => this.toRel(e.file) === path && e.line >= 1 && e.line <= doc.lines)
      .map((e) => {
        const l = doc.line(e.line);
        return {
          from: l.from,
          to: Math.max(l.to, l.from + 1),
          severity: e.type === 'error' ? 'error' : e.type === 'info' ? 'info' : 'warning',
          message: `latexmk: ${e.text.trim()}${
            e.reportedLine !== undefined
              ? `\n(starts here: ${e.hint ?? ''}; TeX noticed it at line ${e.reportedLine})`
              : ''
          }`,
        };
      });
  }

  private maybeQueryZotero(): void {
    if (!this.platform.hasZotero || !this.settings.citations.betterBibTex) return;
    const st = this.editor.view.state;
    const head = st.selection.main.head;
    const line = st.doc.lineAt(head);
    const m = /\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\]){0,2}\{([^}]*)$/.exec(
      line.text.slice(0, head - line.from),
    );
    if (!m || m[1] === undefined) return;
    const word = m[1].slice(m[1].lastIndexOf(',') + 1).trim();
    if (word.length < 2 || this.bbt.cached(word) !== undefined) return;
    if (this.bbtTimer !== null) clearTimeout(this.bbtTimer);
    this.bbtTimer = setTimeout(() => {
      void this.bbt.search(word).then((r) => {
        if (!r.ok) return;
        this.bbtReady = true;
        for (const it of r.value) this.bbtSeen.set(it.citekey, it);
        if (r.value.length > 0) startCompletion(this.editor.view);
      });
    }, 150);
  }

  // ---------- compile / pdf ----------

  private async compile(): Promise<void> {
    if (!this.platform.canCompile) {
      notice('PDF compile is available on macOS only.');
      return;
    }
    const p = this.active;
    const root = this.root;
    if (p === null || root === '' || this.compiling) return;
    await p.session.saveAll();
    this.compiling = true;
    this.setStatus('Compiling…');
    try {
      const magic = parseMagicComments(p.session.buffers.get(root)?.text ?? '');
      const out = await this.shell.compile(
        p.info.root,
        root,
        engineOf(magic),
        this.settings.compile.latexmkPath,
      );
      // point each error at the line where it starts (an unclosed $ or {), not where TeX noticed it
      p.logEntries = refineLogEntries(
        parseLatexLog(out.log, `${p.info.root}/${root}`, {
          badBoxes: this.settings.compile.badBoxes,
        }),
        (abs) =>
          abs.startsWith(`${p.info.root}/`)
            ? p.session.buffers.get(abs.slice(p.info.root.length + 1))?.text
            : undefined,
      );
      const errs = p.logEntries.filter((e) => e.type === 'error').length;
      this.setStatus(
        out.ok
          ? `PDF built${errs > 0 ? ` with ${errs} error(s)` : ''}.`
          : `Compile failed (${errs} error(s)).`,
      );
      // the user may have switched to another folder's tab while it compiled
      if (out.pdf !== null && this.active === p && this.root === root)
        await this.loadPdf(out.synctex);
      // the Log opens when the compile fails (or reports errors) and closes once it succeeds cleanly
      if (this.active === p) this.showPane('problems', !out.ok || errs > 0);
    } catch (e) {
      notice(errorText(e));
      this.setStatus('Compile failed.');
    } finally {
      this.compiling = false;
      this.renderProblems();
    }
  }

  /** Show the root's PDF if one exists (with cached SyncTeX data); otherwise clear the pane. */
  private async loadExistingPdf(changed = false): Promise<void> {
    const p = this.active;
    const root = this.root;
    if (p === null || root === '') return;
    if ((await p.fs.stat(pdfPathFor(root)).catch(() => null)) === null) {
      if (this.active === p && this.pdf.hasDocument()) await this.pdf.clear(NO_PDF);
      return;
    }
    const syn = await this.shell.cachedSynctex(p.info.root, root).catch(() => null);
    if (this.active === p) await this.loadPdf(syn, false, changed);
  }

  /**
   * React to the root's PDF changing on disk: drop it from the pane when it was
   * deleted, show it when one appears or its content changed (compiled by another
   * app). Skipped while compiling (compile loads it).
   */
  private async checkPdf(paths?: readonly string[]): Promise<void> {
    const p = this.active;
    if (p === null || this.root === '' || this.compiling) return;
    const pdfPath = pdfPathFor(this.root);
    if (paths !== undefined && !paths.includes('*') && !paths.includes(pdfPath)) return;
    const stamp = await p.fs.stat(pdfPath).catch(() => null);
    if (this.active !== p || this.compiling || pdfPath !== pdfPathFor(this.root)) return;
    const exists = stamp !== null;
    if (!exists && this.pdf.hasDocument()) {
      await this.pdf.clear(NO_PDF);
      this.setStatus(`${pdfPath} was deleted.`);
    } else if (
      exists &&
      (!this.pdf.hasDocument() || this.shownPdf !== `${p.info.root}/${pdfPath} ${stamp.hash}`)
    ) {
      await this.loadExistingPdf(true);
    }
  }

  /** `changed`: another app wrote the PDF, which may still be incomplete; its last write triggers another check. */
  private async loadPdf(synctexPath: string | null, select = true, changed = false): Promise<void> {
    const p = this.active;
    if (p === null) return;
    const root = this.root;
    try {
      // stamped before reading, so a write in between still counts as a change
      const stamp = await p.fs.stat(pdfPathFor(root));
      const bytes = await p.fs.readBytes(pdfPathFor(root));
      if (changed && !isCompletePdf(bytes)) return;
      const syn =
        synctexPath === null ? null : await this.shell.readSynctex(synctexPath).catch(() => null);
      if (this.active !== p || this.root !== root) return; // switched to another tab meanwhile
      this.shownPdf = `${p.info.root}/${pdfPathFor(root)} ${stamp?.hash ?? ''}`;
      const dir = dirname(root);
      const base = dir === '.' ? p.info.root : `${p.info.root}/${dir}`;
      await this.pdf.load(bytes, syn, base, p.info.root);
      if (select && synctexPath !== null) this.selectRight('pdf');
      else if (this.rightView() === 'pdf') this.lock.rightChanged();
    } catch (e) {
      this.shownPdf = ''; // try again on the next change
      if (!changed) notice(`Could not show the PDF: ${errorText(e)}`);
    }
  }

  // ---------- push ----------

  private pushDeps(): PushDeps {
    const fs = this.active?.fs ?? EMPTY_FS;
    const project = this.active?.info.root ?? '';
    return {
      session: this.session,
      dialogs: {
        repoFolder: (s) =>
          promptDialog(
            'Repo folder',
            'Folder in the papers repo for this paper (saved as % !DevTex git = …):',
            s,
          ),
        token: () =>
          promptDialog(
            'GitHub token',
            'Fine-grained personal access token for the papers repo (stored in the Keychain as github-papers-token):',
            '',
            { secret: true, okLabel: 'Save' },
          ),
        approveMessage: (m, files) => messageApproval(m, files),
        proceedOrAbort: (t) => proceedOrAbort('Submit version', t),
        confirm: (t) => confirmDialog('Confirm', t, 'Overwrite', 'Cancel'),
        notice: (t) => notice(t, 8000),
      },
      stat: (p) => fs.stat(p),
      hasToken: () => this.shell.hasToken(),
      setToken: (t) => this.shell.setToken(t),
      push: (e, m, a) => this.shell.push(project, e, m, a),
      localTime: () => this.shell.localTime(),
      vaultRelative: this.project?.vaultRelative ?? null,
    };
  }

  // ---------- commands ----------

  private insertText(s: string): void {
    const v = this.editor.view;
    v.dispatch(v.state.replaceSelection(s));
    v.focus();
  }

  private async palette(group?: PaletteGroup['id']): Promise<void> {
    const groups = group === undefined ? PALETTE : PALETTE.filter((g) => g.id === group);
    const items = groups.flatMap((g) =>
      g.items.map((it, i) => ({
        label: it.label,
        detail: `${g.title}${it.detail !== undefined ? ` · ${it.detail}` : ''}`,
        value: `${g.id}:${i}`,
      })),
    );
    if (group === undefined) {
      // the id is what keymap.json and toolbars.json use
      for (const c of this.commands.list())
        items.push({ label: c.title, detail: `Command · ${c.id}`, value: `cmd:${c.id}` });
      (await this.loadSnippetLibrary()).forEach((sn, i) =>
        items.push({
          label: sn.name,
          detail: `Snippet${sn.description !== '' ? ` · ${sn.description}` : ''}`,
          value: `snip:${i}`,
        }),
      );
    }
    const pick = await pickDialog(
      group === undefined ? 'Command palette' : (groups[0]?.title ?? ''),
      items,
    );
    if (pick === null) return;
    if (pick.startsWith('cmd:')) {
      this.commands.run(pick.slice(4));
      return;
    }
    if (pick.startsWith('snip:')) {
      const sn = this.snippets?.[Number(pick.slice(5))];
      if (sn !== undefined) this.insertSnippet(sn);
      return;
    }
    const [gid, idx] = pick.split(':');
    const item = PALETTE.find((g) => g.id === gid)?.items[Number(idx)];
    if (item) {
      insertTemplate(this.editor.view, item.insert);
      this.editor.view.focus();
    }
  }

  /**
   * The snippet library: `.tex` files in snippets.folder (default iCloud
   * Drive/DevTex/Snippets, created with starter files the first time). iOS
   * cannot reach that folder and gets the starter snippets.
   */
  private async loadSnippetLibrary(): Promise<Snippet[]> {
    if (this.snippets !== null) return this.snippets;
    if (this.platform.os === 'ios') {
      this.snippetsLocation = 'built-in';
      this.snippets = loadSnippets(SAMPLE_SNIPPETS);
      return this.snippets;
    }
    const folder = this.settings.snippets.folder;
    try {
      let listing = await this.shell.listSnippets(folder);
      if (listing.files === null && folder.trim() === '') {
        await this.shell.seedSnippets(SAMPLE_SNIPPETS);
        listing = await this.shell.listSnippets(folder);
      }
      this.snippetsLocation = listing.location;
      if (listing.files === null) notice(`Snippets folder not found: ${listing.location}`);
      this.snippets = loadSnippets(listing.files ?? []);
    } catch (e) {
      notice(`Could not read the snippets folder: ${errorText(e)}`);
      this.snippets = [];
    }
    return this.snippets;
  }

  /** Insert Snippet…: pick one; selected text goes where the snippet's <cursor> is. */
  private async pickSnippet(): Promise<void> {
    const list = await this.loadSnippetLibrary();
    if (list.length === 0) {
      notice(
        `No snippets yet. Add .tex files to ${this.snippetsLocation || 'the snippets folder'} (Format ▸ Open Snippets Folder).`,
        8000,
      );
      return;
    }
    const pick = await pickDialog(
      'Insert Snippet',
      list.map((sn, i) => ({ label: sn.name, detail: sn.description, value: String(i) })),
    );
    const sn = pick === null ? undefined : list[Number(pick)];
    if (sn !== undefined) this.insertSnippet(sn);
  }

  private insertSnippet(sn: Snippet): void {
    insertTemplate(this.editor.view, sn.body, SNIPPET_CURSOR);
    this.editor.view.focus();
  }

  private showPane(id: 'outline' | 'problems', force?: boolean): void {
    const pane = $(id);
    pane.hidden = force === undefined ? !pane.hidden : !force;
    if (!pane.hidden) {
      if (id === 'outline') this.renderOutline();
      else this.renderProblems();
    }
  }

  private selectRight(which: 'preview' | 'pdf'): void {
    $('preview').hidden = which !== 'preview';
    $('pdf').hidden = which !== 'pdf';
    for (const b of document.querySelectorAll<HTMLElement>(RIGHT_TABS))
      b.classList.toggle('active', b.dataset['right'] === which);
    $('right-pane').hidden = false;
    if (which === 'preview') this.lastPane = 'preview';
    $('pdf-fit').hidden = which !== 'pdf';
    this.updateZoomLabel();
    this.lock.rightChanged();
  }

  private zoomPreview(dir: 1 | -1 | 0): void {
    this.previewZoom = dir === 0 ? 1 : stepZoom(this.previewZoom, dir, 0.5, 3);
    this.preview.setZoom(this.previewZoom);
    localStorage.setItem('devtex.previewZoom', String(this.previewZoom));
    this.selectRight('preview');
  }

  // ---------- zoom ----------

  private zoomSaveTimer: ReturnType<typeof setTimeout> | null = null;

  /** Interface zoom; persisted to settings.jsonc (ui.zoom) after a short pause. */
  private async applyZoom(z: number, persist: boolean): Promise<void> {
    const next = clampZoom(z, 0.5, 3);
    this.settings.ui.zoom = next;
    await this.shell.setZoom(next);
    if (!persist) return;
    this.setStatus(`Zoom ${formatZoom(next)}`);
    if (this.zoomSaveTimer !== null) clearTimeout(this.zoomSaveTimer);
    this.zoomSaveTimer = setTimeout(() => {
      this.zoomSaveTimer = null;
      void this.shell.writeConfig('settings.jsonc', serializeSettings(this.settings));
    }, 800);
  }

  private zoomPdf(dir: 1 | -1 | 0): void {
    if (!this.pdf.hasDocument()) {
      notice('No PDF loaded yet.');
      return;
    }
    this.selectRight('pdf');
    void this.pdf.setZoom(dir === 0 ? 1 : stepZoom(this.pdf.getZoom(), dir, 0.25, 4));
  }

  private wireRightTabs(): void {
    for (const b of document.querySelectorAll<HTMLElement>(RIGHT_TABS)) {
      b.addEventListener('click', () =>
        this.selectRight(b.dataset['right'] === 'pdf' ? 'pdf' : 'preview'),
      );
    }
  }

  private renderToolbars(): void {
    renderToolbars($('toolbars'), this.toolbars, this.commands, this.toolbarsHidden);
  }

  private async openSettings(): Promise<void> {
    const shared = await this.profiles.sharedChoice();
    const res = await settingsDialog({
      follow: this.settings.ui.followSharedStyle,
      canShare: this.profiles.canShare,
      shared: { light: shared.light, dark: shared.dark },
      theme: this.settings.ui.theme,
      themeDark: this.settings.ui.themeDark,
      profiles: await this.profiles.available(),
      sharedLocation:
        this.devstyle === null ? null : await this.devstyle.location().catch(() => null),
      overrides: await this.profiles.overrides(),
      current: (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim(),
      configDir: await this.shell.configLocation(),
      openConfigFolder:
        this.platform.os === 'macos'
          ? () =>
              void this.shell
                .openConfigFolder()
                .catch((e: unknown) => notice(`Could not open the folder: ${errorText(e)}`))
          : null,
      preview: (light, dark) =>
        void this.previewProfile(light, dark).catch((e: unknown) => notice(errorText(e))),
    });
    if (res === null) {
      await this.reapplyProfile(); // undo any live preview
      return;
    }
    try {
      await this.profiles.saveOverrides(res.overrides);
    } catch (e) {
      notice(`Could not save themes/user.css: ${errorText(e)}`);
    }
    this.settings.ui.followSharedStyle = res.follow;
    if (res.follow && this.profiles.canShare) {
      try {
        if (res.theme !== shared.light || res.themeDark !== shared.dark)
          await this.profiles.setShared(res.theme, res.themeDark);
      } catch (e) {
        notice(`Could not change the shared style: ${errorText(e)}`);
      }
    } else {
      this.settings.ui.theme = res.theme;
      this.settings.ui.themeDark = res.themeDark;
    }
    await this.shell.writeConfig('settings.jsonc', serializeSettings(this.settings));
    await this.reloadConfig();
  }

  private setStatus(t: string): void {
    $('status-left').textContent = t;
  }

  private registerCommands(): void {
    const c = this.commands;
    const ed = (): SourceEditor => this.editor;
    const hasRoot = (): boolean => this.root !== '';
    c.register({
      id: 'file.openRecent',
      title: 'Open Recent File…',
      run: () => this.openRecent(),
      available: () => this.platform.os !== 'ios',
    });
    c.register({
      id: 'view.togglePreamble',
      title: 'Show/Hide Preamble',
      run: () => {
        if (!ed().togglePreamble())
          notice('This file has no preamble (no \\begin{document} after line 2).');
      },
    });
    c.register({ id: 'file.new', title: 'New File…', run: () => this.newFile() });
    c.register({ id: 'file.openFile', title: 'Open File…', run: () => this.openFilesFromDisk() });
    c.register({ id: 'file.quickOpen', title: 'Go to File…', run: () => this.quickOpen() });
    c.register({ id: 'file.print', title: 'Print…', run: () => this.print() });
    c.register({ id: 'file.printPdf', title: 'Print PDF…', run: () => this.print('pdf') });
    c.register({
      id: 'file.printPreview',
      title: 'Print Live Preview…',
      run: () => this.print('preview'),
    });
    c.register({ id: 'file.printSource', title: 'Print Source…', run: () => this.print('source') });
    c.register({
      id: 'bookmark.toggle',
      title: 'Toggle Bookmark',
      run: () => ed().toggleBookmark(),
    });
    c.register({ id: 'bookmark.next', title: 'Next Bookmark', run: () => this.jumpToFlag(1) });
    c.register({
      id: 'bookmark.previous',
      title: 'Previous Bookmark',
      run: () => this.jumpToFlag(-1),
    });
    c.register({ id: 'tab.next', title: 'Show Next Tab', run: () => this.cycleTab(1) });
    c.register({ id: 'tab.previous', title: 'Show Previous Tab', run: () => this.cycleTab(-1) });
    c.register({
      id: 'file.closeFile',
      title: 'Close File',
      run: () => this.closeFile(ed().path),
    });
    c.register({
      id: 'view.selectStyleProfile',
      title: 'Select Style Profile…',
      run: () => this.selectStyleProfile(),
    });
    for (const p of BUILTIN_MENU_PROFILES)
      c.register({
        id: `view.styleProfile.${p.id}`,
        title: `Style Profile: ${p.name}`,
        run: () => this.pickProfile(p.id),
      });
    c.register({
      id: 'file.save',
      title: 'Save',
      run: async () => {
        const p = this.cur;
        if (p === '') return;
        const r = await this.session.save(p);
        if (r === 'saved') this.setStatus(`Saved ${p}`);
        this.renderTabs();
      },
    });
    c.register({
      id: 'format.bold',
      title: 'Bold',
      run: () => void wrapCommand('textbf')(ed().view),
    });
    c.register({
      id: 'format.italic',
      title: 'Italic',
      run: () => void wrapCommand('textit')(ed().view),
    });
    c.register({
      id: 'format.emph',
      title: 'Emphasis',
      run: () => void wrapCommand('emph')(ed().view),
    });
    c.register({
      id: 'format.texttt',
      title: 'Monospace',
      run: () => void wrapCommand('texttt')(ed().view),
    });
    c.register({
      id: 'compile.pdf',
      title: 'Compile PDF',
      run: () => this.compile(),
      available: () => this.platform.canCompile,
    });
    c.register({
      id: 'compile.stop',
      title: 'Stop Compile',
      run: () => this.shell.cancelCompile(),
      available: () => this.platform.canCompile,
    });
    c.register({
      id: 'sync.sourceToPreview',
      title: 'Show in Preview',
      run: () => {
        this.selectRight('preview');
        this.preview.reveal(this.cur, ed().cursorLine());
      },
    });
    c.register({
      id: 'sync.sourceToPdf',
      title: 'Show in PDF',
      run: () => {
        this.selectRight('pdf');
        if (!this.pdf.reveal(this.cur, ed().cursorLine()))
          notice('No SyncTeX data yet: compile the PDF first.');
      },
    });
    c.register({ id: 'pane.focusEditor', title: 'Focus Editor', run: () => ed().view.focus() });
    c.register({
      id: 'pane.togglePreview',
      title: 'Toggle Live Preview',
      run: () => {
        const showing = !$('preview').hidden && !$('right-pane').hidden;
        if (showing) $('right-pane').hidden = true;
        else this.selectRight('preview');
      },
    });
    c.register({
      id: 'pane.togglePdf',
      title: 'Toggle PDF',
      run: () => {
        const showing = !$('pdf').hidden && !$('right-pane').hidden;
        if (showing) $('right-pane').hidden = true;
        else this.selectRight('pdf');
      },
    });
    c.register({
      id: 'pane.toggleOutline',
      title: 'Toggle Outline',
      run: () => this.showPane('outline'),
    });
    c.register({
      id: 'pane.toggleLog',
      title: 'Toggle Log',
      run: () => this.showPane('problems'),
    });
    c.register({
      id: 'insert.snippet',
      title: 'Insert Snippet…',
      run: () => this.pickSnippet(),
    });
    c.register({
      id: 'snippets.openFolder',
      title: 'Open Snippets Folder',
      run: () =>
        void this.shell
          .openSnippetsFolder(this.settings.snippets.folder)
          .then(() => (this.snippets = null))
          .catch((e: unknown) => notice(errorText(e))),
      available: () => this.platform.os !== 'ios',
    });
    c.register({
      id: 'snippets.reload',
      title: 'Reload Snippets',
      run: () => {
        this.snippets = null;
        void this.loadSnippetLibrary().then((list) =>
          notice(`${list.length} snippet(s) from ${this.snippetsLocation}`),
        );
      },
      available: () => this.platform.os !== 'ios',
    });
    c.register({
      id: 'view.toggleToolbars',
      title: 'Show/Hide Toolbars',
      run: () => {
        this.toolbarsHidden = !this.toolbarsHidden;
        this.renderToolbars();
      },
    });
    c.register({
      id: 'view.zoomIn',
      title: 'Zoom In',
      run: () => this.applyZoom(stepZoom(this.settings.ui.zoom, 1, 0.5, 3), true),
    });
    c.register({
      id: 'view.zoomOut',
      title: 'Zoom Out',
      run: () => this.applyZoom(stepZoom(this.settings.ui.zoom, -1, 0.5, 3), true),
    });
    c.register({ id: 'view.zoomReset', title: 'Actual Size', run: () => this.applyZoom(1, true) });
    c.register({
      id: 'view.toggleWordWrap',
      title: 'Toggle Word Wrap',
      run: () => {
        const on = !this.settings.editor.lineWrapping;
        ed().setLineWrapping(on);
        this.settings.editor.lineWrapping = on;
        this.setStatus(`Word wrap ${on ? 'on' : 'off'}`);
        void this.shell
          .writeConfig('settings.jsonc', serializeSettings(this.settings))
          .catch((e: unknown) => notice(`Could not save settings: ${errorText(e)}`));
      },
    });
    c.register({
      id: 'view.toggleScrollLock',
      title: 'Toggle Scroll Lock',
      run: () => {
        this.lock.set(!this.lock.on);
        localStorage.setItem('devtex.scrollLock', this.lock.on ? '1' : '0');
        this.renderScrollLock();
        this.updateToggles();
      },
      pressed: () => this.lock.on,
    });
    c.register({ id: 'preview.zoomIn', title: 'Zoom Preview In', run: () => this.zoomPreview(1) });
    c.register({
      id: 'preview.zoomOut',
      title: 'Zoom Preview Out',
      run: () => this.zoomPreview(-1),
    });
    c.register({
      id: 'preview.zoomReset',
      title: 'Preview Actual Size',
      run: () => this.zoomPreview(0),
    });
    c.register({ id: 'pdf.zoomIn', title: 'Zoom PDF In', run: () => this.zoomPdf(1) });
    c.register({ id: 'pdf.zoomOut', title: 'Zoom PDF Out', run: () => this.zoomPdf(-1) });
    c.register({ id: 'pdf.zoomFit', title: 'Fit PDF to Width', run: () => this.zoomPdf(0) });
    c.register({ id: 'palette.open', title: 'Command Palette', run: () => this.palette() });
    c.register({
      id: 'palette.sectioning',
      title: 'Sectioning…',
      run: () => this.palette('sectioning'),
    });
    c.register({
      id: 'palette.environments',
      title: 'Environments…',
      run: () => this.palette('environments'),
    });
    c.register({ id: 'palette.size', title: 'Text Size…', run: () => this.palette('size') });
    c.register({
      id: 'palette.alignment',
      title: 'Alignment…',
      run: () => this.palette('alignment'),
    });
    c.register({
      id: 'git.pushReview',
      title: 'Push for Review…',
      run: async () => void (hasRoot() ? await pushReview(this.pushDeps(), this.root) : undefined),
    });
    c.register({
      id: 'git.submit',
      title: 'Submit Version…',
      run: async () =>
        void (hasRoot() ? await submitVersion(this.pushDeps(), this.root) : undefined),
    });
    c.register({
      id: 'git.setToken',
      title: 'Set GitHub Token…',
      run: async () => {
        const t = await promptDialog(
          'GitHub token',
          'Fine-grained personal access token (stored in the Keychain as github-papers-token):',
          '',
          { secret: true, okLabel: 'Save' },
        );
        if (t !== null && t.trim() !== '') {
          await this.shell.setToken(t);
          notice('Token saved to the Keychain.');
        }
      },
    });
    c.register({
      id: 'app.settings',
      title: 'Settings…',
      run: () => this.openSettings(),
    });
    c.register({
      id: 'app.reloadConfig',
      title: 'Reload Config Files',
      run: () => this.reloadConfig(),
    });
    c.register({
      id: 'edit.selectAllOccurrences',
      title: 'Select All Occurrences',
      run: () => {
        const v = ed().view;
        const sel = v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to);
        if (sel === '') return;
        const text = v.state.doc.toString();
        const ranges = [];
        for (let i = text.indexOf(sel); i !== -1; i = text.indexOf(sel, i + sel.length))
          ranges.push(EditorSelection.range(i, i + sel.length));
        if (ranges.length > 0) v.dispatch({ selection: EditorSelection.create(ranges) });
      },
    });
    for (const [id, fn] of Object.entries(CM_COMMANDS)) {
      if (!c.has(id)) c.register({ id, title: id, run: () => void fn(ed().view) });
    }
  }
}
