# DevTex

[![GitHub release](https://img.shields.io/github/v/release/jsglazer/devtex?logo=github)](https://github.com/jsglazer/devtex/releases) [![License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/jsglazer/devtex/blob/main/LICENSE) [![Made with Claude](https://img.shields.io/badge/Made_with-Claude-D97756?logo=anthropic)](https://claude.ai) [![Gemini Flash Antigravity](https://img.shields.io/badge/Gemini%20Flash-Antigravity-4f86f7?logo=google-gemini&logoColor=white)](https://github.com/google-gemini) [![CI](https://github.com/jsglazer/devtex/actions/workflows/ci.yml/badge.svg)](https://github.com/jsglazer/devtex/actions/workflows/ci.yml) [![CodeQL](https://github.com/jsglazer/devtex/actions/workflows/codeql.yml/badge.svg)](https://github.com/jsglazer/devtex/actions/workflows/codeql.yml) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/jsglazer/devtex/badge)](https://securityscorecards.dev/viewer/?uri=github.com/jsglazer/devtex)

A personal LaTeX editor for macOS and iPad/iPhone, built around Obsidian, Zotero and GitHub review. Edit LaTeX on the left and see an instantly updating HTML preview ("Live") on the right, with click-to-sync in both directions. Compile a real PDF with your TeX Live when you need exact layout, and push a draft to your review repo as one commit. The same `.tex` files open in Obsidian through the companion plugin, with no export step.

Built with Tauri 2 (Rust + TypeScript), CodeMirror 6, unified-latex, MathJax 3 and pdf.js.

## Features

**Editor (macOS and iOS)**
- LaTeX syntax highlighting, bracket matching, `\begin`/`\end` pair highlighting, broken-code highlighting (mismatched environments, unbalanced braces, `\left`/`\right`, `\[ \]`), folding of environments and sections, multiple cursors, find/replace with regex, current-line highlight.
- Auto-`\item`: Enter inside `itemize`/`enumerate`/`description` starts a new item; Enter on an empty item ends the list.
- Auto-`\end`: typing the closing `}` of `\begin{enumerate}` (or stepping over the one the editor inserted) adds `\end{enumerate}` on the line below, unless the environment is already closed. Picking an environment from completion inserts the whole `\begin`…`\end` block.
- Completion for commands (including your own `\newcommand`s), environments, `\ref`/`\label` and `\cite` keys, plus grouped palettes for sectioning, environments (⇧⌘E), text size and alignment.
- Every way of completing an environment inserts both tags, `\begin{…}` and `\end{…}`: typing `\begin{enum` and picking `enumerate`, picking `\begin` from the command list (the list then moves on to environment names), or typing the environment's name after a backslash (`\enum` offers `\begin{enumerate}`).
- Wrap selected text: select it, type `\` and a command or environment name, then accept the completion. `\textb` → `\textbf{text}`, and `\enum` puts the selected lines inside `\begin{enumerate}`…`\end{enumerate}`. The cursor then goes back to where it was in the wrapped text: at its end if you selected forwards (`\textbf{text|}`), at its start if you selected backwards. The environment, sectioning, size and alignment palettes and Insert Snippet… also wrap a selection instead of replacing it.
- **Snippets:** a library of reusable text (Beamer slides, lists, figures, tables, …) inserted with Format ▸ Insert Snippet… (⇧⌘N, toolbar **Snippet**, or the Command Palette). Each snippet is a `.tex` file in `iCloud Drive/DevTex/Snippets/` (`~/Library/Mobile Documents/com~apple~CloudDocs/DevTex/Snippets`), so every Mac on the same iCloud account shares one library. The folder is created with starter snippets the first time. The file name is the snippet's name, sub-folders group snippets, an optional first line `% description: …` is shown in the picker, and `<cursor>` marks where the cursor (or the selected text) goes. Format ▸ Open Snippets Folder shows it in Finder; Reload Snippets picks up changes. Set `snippets.folder` in `settings.jsonc` to use another folder. iOS has the starter snippets only, because it cannot reach that iCloud Drive folder.
- Diagnostics for undefined `\ref`s, unknown citekeys, structural errors and an inline `$` (or `$$`) left open in its paragraph, plus latexmk warnings on macOS.
- Outline (sections, Beamer frames, figures, tables, labels) that updates as you type, file tabs, and a Log panel (compile errors and warnings, editor diagnostics and config problems). The outline highlights the section or frame the cursor is in and scrolls to keep it visible. Outline titles show the text branch of `\texorpdfstring{…}{…}`. Frames are listed under their section, titled from `{…}`, `\frametitle` or `\titlepage`.
- Renaming either end of an environment renames the other: change `\begin{enumerate}` to `\begin{itemize}` and the `\end` follows (and the other way round), in one undo step.
- Move Line Up/Down (Edit menu, default ⌃⌥↑/⌃⌥↓, remappable in `keymap.json`) moves the current line or selected lines.
- Word wrap on/off: View ▸ Toggle Word Wrap (⌥⌘W), saved to `settings.jsonc`.
- Show/Hide Preamble (toolbar **Preamble**, View ▸ Show/Hide Preamble, ⌥⌘P) folds everything before `\begin{document}` into one line. The preamble is hidden by default when a file opens (`editor.hidePreamble`). The **Preamble** button is a plain button and does not stay highlighted.
- Tabs show only the files you opened, each with a close button (×, File ▸ Close File, ⌘W). ⌘W closes only the current tab: closing the last one leaves an empty window and DevTex stays open. File ▸ Close Window is ⇧⌘W. ⇧⌘[ and ⇧⌘] (Window ▸ Show Previous/Next Tab) move through the tabs and wrap around at the ends. File ▸ Open File… (⌘O and the Open toolbar button, macOS) is one panel that takes files and folders, several at once, and starts in the current file's folder; a folder shows its main document. File ▸ Go to File… (⌥⌘O) opens any other `.tex`/`.bib` file of the open folders. Every project file is still loaded, so the preview, labels and citations see the whole project.
- **New file:** File ▸ New File… (⌘N) asks for a name and folder, creates an empty file and opens it in a tab. The name gets `.tex` unless you type `.bib`, `.sty` or `.cls`. If a file with that name already exists, DevTex opens it unchanged and never overwrites it. On iOS, use the Command Palette or ⌘N; the file is created inside the open folder.
- Files from several folders can be open at once. Their tabs share one tab bar (labelled `file · folder` when more than one folder is open), and the preview, outline, Log, PDF, Compile and Push follow the active tab's folder. A folder is closed when its last tab closes, unless it is the only one open.
- **Bookmarks:** right-click in the left gutter to place or remove a red flag, or press ⌥⌘B for the cursor's line. ⌃⌘↓ and ⌃⌘↑ (Edit ▸ Next/Previous Bookmark) jump between flags through all open tabs, wrapping around. Flags follow their line as you edit and are remembered per file on that device; nothing is written into the `.tex` file.
- **Printing (macOS and iOS):** File ▸ Print… (⌘P) prints the PDF whenever the PDF is showing. With the Live preview showing, it prints the preview if you used that last, otherwise the source file. File ▸ Print PDF…, Print Live Preview… and Print Source… print exactly that (Command Palette on iOS). The compiled PDF prints as a PDF, keeping its vector quality. On macOS its pages print at actual size with the PDF's own margins, shrinking only if they are larger than the paper, and the coloured boxes around links are left out. The Live preview prints in black on white, after all of its math has been typeset. The source file prints in a monospace layout headed by its path. Each opens the system print panel.
- The version (e.g. `v1.0.11`) shows at the right end of the status bar. The "Saved …" message on the left clears as soon as you edit again.

**Instant HTML preview (Live)**
- Renders prose, sectioning (math in headings too, including `\texorpdfstring` and `\boldmath`), lists, emphasis, ulem's underline and strike-out styles (`\uline`, `\uuline`, `\uwave`, `\sout`, `\xout`, `\dashuline`, `\dotuline`), citations/refs, `tabular`, inline and display math (`equation`, `align`, …), theorem-like environments and floats.
- Uses your macros: `\newcommand`, `\renewcommand`, `\DeclareMathOperator` and argument-free `\def` from the preamble and every included file.
- Beamer: frames render as slides with their title and subtitle (`\begin{frame}{…}{…}`, `\frametitle`, `\framesubtitle`, `\frame{…}`), plus `block`/`alertblock`/`exampleblock`, `columns`/`column` (and `\column{0.5\textwidth}`), `\alert`, and a real title page (`\titlepage` / `\maketitle` built from `\title`, `\subtitle`, `\author`, `\institute` and `\date`). Each slide is at least 16:10 and grows to fit its content, so nothing is hidden behind a scroll bar inside a slide. Overlay specs (`\item<2->`, `\only<…>`, `\pause`, …) are ignored, so every overlay's content shows at once.
- TikZ, unknown macros and unsupported environments show a labelled placeholder with the source line; they never break the preview.
- Incremental rendering in a Web Worker: only edited blocks are re-parsed and re-typeset. On a 2,725-line, 9-file test project a single-block edit renders well under the 250 ms target (enforced by a test).
- Two-way sync: moving the cursor highlights the matching element in whichever view is showing (Live or PDF), and clicking either view jumps to the source line.
- **Scroll Lock** (button on the Preview/PDF bar, or View ▸ Toggle Scroll Lock): the Live preview or PDF scrolls along with the editor, and scrolling the Live preview or PDF scrolls the editor. The centres of the two panes stay aligned line by line, including inside long blocks such as Beamer slides and lists. The panes also line up as soon as the preview first renders, after switching project and after a PDF loads. Turning it on or off keeps the view (Live or PDF) you are in.
- **− / % / +** on the right of the Preview/PDF bar zoom whichever view is showing (Live text size or PDF; **Fit** fits the PDF to the pane width).
- Drag the divider between the editor and the preview to resize the panes; double-click it to reset to 50/50. The split is remembered.

**Multi-file projects**
- Root detection from `% !TEX root = …`, otherwise from the `\input`/`\include` graph; engine from `% !TEX program = …` (pdflatex, xelatex, lualatex).

**PDF (macOS)**
- Compile PDF (LaTeX ▸ Compile PDF, ⌘R or ⇧⌘B) compiles with your installed `latexmk` (found on your login shell PATH) using `-synctex=1 -interaction=nonstopmode -file-line-error`. Aux files go to `~/Library/Caches/DevTex/<project>/`; only the final PDF is copied next to the root `.tex`, so nothing extra enters your Obsidian vault.
- pdf.js viewer with SyncTeX forward and inverse search, using a pure TypeScript SyncTeX parser (no `synctex` CLI). The highlight is clipped to the page. In Beamer, SyncTeX records a whole frame against its `\end{frame}` line, so forward search outlines the whole slide. A PDF already on disk when you open the project uses the SyncTeX data from its last DevTex compile, so sync works without recompiling.
- If another app rebuilds the PDF (for example `latexmk` in a terminal), the pane reloads it and keeps your scroll position; a half-written PDF is skipped until it is finished. Click-to-sync may be unavailable after that until you compile in DevTex. If the PDF is deleted on disk, the pane clears and prompts you to compile.
- Clickable compile errors and warnings in the **Log** panel (View ▸ Toggle Log, ⌘5). The Log opens when a compile fails or reports errors, and closes again after a clean compile.
- Errors point at the line where the problem *starts*, not only where TeX noticed it. A missing closing `$` is reported at the `$` that opened the math, instead of at the end of the paragraph. A missing `}` (runaway argument, "Paragraph ended before …") is reported at the unclosed `{`, and "`\begin{x}` ended by `\end{y}`" at the `\begin`. The entry also says where TeX stopped (e.g. "TeX noticed it at line 14") and quotes the source text near the error.
- latexmk runs with `-norc`, so a `latexmkrc`/`.latexmkrc` inside a project folder (which latexmk would execute as Perl) is never run. Your own `~/.latexmkrc` and `~/.config/latexmk/latexmkrc` are still read (passed with `-r`).
- Links in the Live preview are inert, MathJax's `html` extension (`\href`, `\style`, …) is off, and the app window refuses to navigate anywhere but the app itself.

**Obsidian-friendly files**
- Open a folder inside your vault; the `.tex` files on disk are the only copy.
- File ▸ Open Recent File… (⇧⌘O, macOS) lists the last 15 files you opened; each opens in its project folder. Opens are queued, so the same folder is never loaded twice.
- External changes (Obsidian, Obsidian Sync) are detected by file watching on macOS, and on iOS on foreground, every 5 s and before each save. New `.tex`, `.bib`, `.sty` and `.cls` files in an open folder are picked up the same way, and on macOS so are folders that are renamed, moved or deleted. A file without unsaved edits reloads silently, with the cursor staying on its text, even if the other app deleted it and wrote it again; with unsaved edits you get a prompt (keep mine / load disk / show diff). Compile and Push do not bring back a file that was deleted elsewhere unless you have edited it. Every save checks the file's mtime and SHA-256 first and never overwrites an external edit without asking.

**Citations**
- macOS: Better BibTeX JSON-RPC lookup from a running Zotero (300 ms timeout, cached, never blocks typing).
- Everywhere: your project's `.bib` files (the only source on iOS, and the fallback when Zotero is closed).

**GitHub review push** (same conventions as markup-reviewer)
- Pushes the root `.tex`, every `\input`/`\include` file and the PDF (if built) to `jsglazer/papers` on `main` as one commit, through the GitHub Git Data API (no local git).
- Repo folder from `% !DevTex git = <folder>/`; you're prompted for it the first time.
- Editable message `Review: <root file> <YYYYMMDD-HHMMSS>` with Approve/Cancel. After a successful push, `% !DevTex pushed = <stamp>` is written to the root file.
- Refuses and warns if a remote file changed since your last push.
- **Submit Version** uses `Submitted version {submitstamp}` from `% !DevTex submitstamp = …`. It aborts if that comment is missing, and its Proceed/Abort dialog defaults to Abort.
- The token is a fine-grained PAT stored in the Keychain as `github-papers-token`.

**Shortcuts and configuration**
- The macOS menu is defined explicitly in Rust, so system shortcuts (⌘Q/⇧W/C/V/X/Z/⇧Z/A/H/M, ⌘Tab, ⌘Space, …) are never taken by app commands.
- Config files (JSONC) live in `~/Library/Application Support/DevTex/` on macOS and in the app container on iOS:
  - `settings.jsonc`: word wrap, hidden preamble, preview debounce, timing HUD, latexmk path, bad-box reporting, snippets folder (`snippets.folder`), interface zoom and the style choice (`ui.followSharedStyle`, `ui.theme`, `ui.themeDark`).
  - `keymap.json`: your own keyboard shortcuts (see **Changing keyboard shortcuts** below).
  - `toolbars.json`: show/hide toolbars holding any command. Use `"|"` (or `"-"`, or `{ "separator": true }`) as an item for a divider.
  - `recent.json`: the recent projects list, written by the app.
  - `syntax/*.json`: custom highlighting rules for LaTeX or embedded code. A rule may leave out `color` and `fontStyle`; it then only gets the class `.cm-dt-syn-<name>-<token>`, which a style profile can style.
  - `themes/user.css`: your CSS on top of any style profile, in DevTex only (see **Style profiles** below).
- Invalid config never crashes the app: defaults are used and the problems appear in the Log panel.
- The Settings dialog has the **Follow shared style** switch (on the Style profile heading line) and picks the light and dark style profiles: the Light list shows only light profiles and the Dark list only dark ones. A profile you pick shows in the main window straight away; **Save** keeps it and **Cancel** puts the saved style back. It has quick controls for the editor font, font size and highlight colours. It shows the config folder's path (selectable) with an **Open Config Folder** button (macOS).
- Optional debug HUD (`preview.timingHud`) shows parse/render/typeset ms per edit.

**Changing keyboard shortcuts** (the same steps are in Settings under *Keyboard shortcuts: how to change them*)
1. Find the command's id: open the Command Palette (⇧⌘P). Each command shows its id on the right, e.g. `Command · format.bold`.
2. Open the config folder (Settings ▸ **Open Config Folder**) and open `keymap.json` in any text editor. Create it if it isn't there.
3. List only the shortcuts you want to change, as a JSON array:
   ```json
   [
     { "key": "Mod-Shift-m", "command": "pane.toggleLog" },
     { "key": "Mod-Shift-e", "command": "format.emph" },
     { "key": "Mod-Alt-e", "command": "palette.environments" },
     { "key": "Mod-r", "command": "" }
   ]
   ```
   Keys are modifiers `Mod` (⌘), `Ctrl`, `Alt` (⌥) and `Shift`, joined with `-` and ending in the key: `Mod-Shift-k`, `Alt-ArrowUp`, `Mod-=`. An entry replaces DevTex's default for that key, and `""` removes a default.
4. Save the file, then run **Reload Config Files** from the Command Palette (or restart DevTex).
- The macOS menu bar follows `keymap.json`: a remapped command shows its new key in its menu, and a key given to another command leaves its old menu item. A command can have several keys (Compile PDF has ⌘R and ⇧⌘B). Keys with ⇧ and a symbol, such as ⇧⌘[ / ⇧⌘] for the previous/next tab, work but aren't shown in the menu. System shortcuts (⌘Q, ⇧⌘W, ⌘C/V/X/Z, ⌘A, ⌘H, ⌘M, ⌘Space, ⌘Tab, ⌘,, Ctrl-Space, …) are reserved and refused. Bad entries are skipped and listed in the Log, never applied.
- The old command id `pane.toggleProblems` still works in `keymap.json` and `toolbars.json`; it now means `pane.toggleLog`.

**iOS / iPadOS**
- Pick your vault folder once. DevTex keeps a security-scoped bookmark and restores access on every launch before touching any file, and all reads and writes go through `NSFileCoordinator`.
- Editing, HTML preview with two-way sync, grouped completion, auto-`\item`, and a keyboard accessory bar for `\ { } $ _ ^ & [ ] % ~`.
- No PDF compile on iOS.

**Companion Obsidian plugin** (`packages/obsidian-devtex`)
- Registers only the `tex` extension, with a CodeMirror 6 editor view (highlighting, environment matching, folding, auto-`\item`, completion). It never touches `.md` handling, and `[[chapter.tex]]` links use Obsidian's own link resolution.

## Style profiles

DevTex's colours and fonts come from [DevStyle](https://github.com/jsglazer/devstyle), the shared style system for my apps. This covers the window, editor, syntax colours, Live preview and the area around the PDF. A DevStyle **profile** is a plain `.css` file that sets `--ds-*` tokens. Profiles come in light/dark pairs, and every DevStyle app reads them from one shared folder, so a style picked in any app applies to all of them.

- **Shared folder (macOS):** `~/Library/Group Containers/PWGXN26URQ.com.jsglazer.devstyle/DevStyle/`. It holds `devstyle.json`, which names the light and dark profile every app follows, and `profiles/<id>.css`. On first launch DevTex copies DevStyle's built-in profiles there: Default, Paper, High Contrast and Solarized, each Light and Dark. It never overwrites a file that is already there, so you can edit them. The folder's path is shown in Settings.
- **Follow shared style / Use my own:** with `ui.followSharedStyle` on (the default), DevTex shows the pair named in `devstyle.json`. Picking a profile in Settings, View ▸ Style Profile or **Select Style Profile…** then changes the style for every app that follows it, and the dialog says so. Turn the switch off to give DevTex its own pair (`ui.theme` / `ui.themeDark`, DevStyle profile ids such as `paper-light`) without touching other apps.
- **View ▸ Style Profile** lists every available profile, light and dark together in one list sorted by name (Default Dark, Default Light, … Solarized Light), plus any custom profiles in the shared folder, and puts a check mark next to the one showing. Picking one (here or in **Select Style Profile…**) shows that profile in both light and dark mode; to switch between two profiles with macOS appearance again, pick a light and a dark profile in Settings. The list updates when profiles are added to or removed from the shared folder.
- **Light and dark:** DevTex switches between the two profiles live when macOS changes appearance. Changes to `devstyle.json` or to the active profile, made by another app or by hand, apply within a moment. File ▸ Reload Config Files reloads them as well.
- **Window appearance:** the profile's header (`appearance=light|dark`) sets the native window appearance (title bar, scroll bars, form controls), for example when a dark profile is used in light mode.
- **Problems:** a missing or broken profile, or a bad `devstyle.json`, falls back to Default and is reported in the Log.
- **iOS:** there is no shared folder, so DevTex uses DevStyle's built-in profiles with its own `ui.theme` / `ui.themeDark`, and the follow switch is hidden.
- **`themes/user.css`** (in DevTex's config folder, optional) overrides any profile, in DevTex only. Set any `--dt-*` variable there, or add your own rules. The Settings dialog's font, size and highlight-colour controls write their values into a block that DevTex manages inside `user.css`, so profiles are never rewritten by the app. Anything outside that block is yours. Saving `user.css` reloads it automatically on macOS.
- **Stacking order:** cascade layers, `@layer cm, app-base, ds-profile, app-override, user`. CodeMirror's own theme is lowest. DevTex's layout-only stylesheet and its `--dt-*` → `--ds-*` aliases come next, then the DevStyle profile, then `user.css`. A profile rule always wins over the built-in look, whatever its specificity.
- **PDF pages** are drawn as images and can't follow a profile: only their surroundings do (`--ds-page-bg`, `--ds-page-shadow`). `--ds-page-filter` (`none` by default) lets a dark profile dim the pages, e.g. `brightness(0.85)`.
- **Upgrading from 1.0.5 or 1.0.6:** DevTex's own `themes/*.css` profiles move to DevStyle the first time 1.0.7 runs.
  - Untouched copies of the shipped profiles are deleted, and DevStyle's built-in with the same name takes over. `Default Light` becomes `default-light`, and so on.
  - A profile you edited or made yourself becomes a DevStyle profile in the shared folder, named `<name>-devtex` (e.g. `paper-dark-devtex`, shown as "Paper Dark (DevTex)"). Its `--dt-*` values are renamed to their `--ds-*` tokens, and anything it doesn't set is filled in from the matching built-in. DevTex keeps showing it ("Use my own"), and other apps are left unchanged. The old file is then removed from `themes/`.
  - The Log lists what moved.
- **Upgrading from 1.0.4 or earlier:** the old `colors` and `editor.fontFamily`/`fontSize`/`lineHeight` keys are removed from `settings.jsonc`. Values you had changed from their defaults go into `themes/user.css`.

**Making a profile:** add `profiles/<id>.css` to the shared folder. It needs the DevStyle header and sets any `--ds-*` tokens; the [devstyle README](https://github.com/jsglazer/devstyle) lists every token. Then pick it in Settings. Tokens it leaves out keep the built-in Default's value, and DevTex lists them in the Log as missing.

```css
/* devstyle: name="Ocean Dark" appearance=dark pair=default-light */
:root {
  color-scheme: dark;
  --ds-bg: #0f1d2b;
  --ds-panel: #142536;
  --ds-fg: #d8e6f3;
  --ds-accent: #4fb3ff;
  --ds-editor-bg: #0c1824;
  --ds-active-line: rgba(79, 179, 255, 0.1);
  --ds-syn-keyword: #7fd1ff;
  --ds-prose-font: 'Iowan Old Style', Georgia, serif;
}
/* other CSS works in DevTex's web views (other apps may ignore it) */
.cm-line { letter-spacing: 0.2px; }
```

**Variable reference.** These `--dt-*` names are the stable contract inside DevTex and keep working across versions; other selectors may change. Each one takes its value from the DevStyle token shown. Set the `--ds-*` token in a profile to change every app, or the `--dt-*` variable in `user.css` to change DevTex only. Where two variables share a token (e.g. `--dt-preview-bg` and `--dt-bg`), set the `--dt-*` one in `user.css` to tell them apart.

| Variable | Group | DevStyle token | Used for |
|---|---|---|---|
| `--dt-bg` | App | `--ds-bg` | Window and editor-tab background |
| `--dt-fg` | App | `--ds-fg` | Main text colour |
| `--dt-muted` | App | `--ds-muted` | Secondary text (status bar, labels) |
| `--dt-border` | App | `--ds-border` | Dividers and control borders |
| `--dt-panel` | App | `--ds-panel` | Toolbars, tab bars, Outline, Log and status bar |
| `--dt-accent` | App | `--ds-accent` | Accent colour (primary buttons, links, Beamer titles) |
| `--dt-accent-fg` | App | `--ds-fg-on-accent` | Text drawn on the accent colour |
| `--dt-error` | App | `--ds-error` | Errors, broken math, deleted diff lines, Beamer alerts |
| `--dt-warning` | App | `--ds-warning` | Warnings |
| `--dt-success` | App | `--ds-success` | Added diff lines, Beamer example blocks |
| `--dt-sync` | App | `--ds-sync` | Sync highlight (Preview block, PDF box, editor flash) |
| `--dt-shadow` | App | `--ds-overlay` | Shadow and backdrop colour for dialogs and slides |
| `--dt-dialog-shadow` | App | `--ds-shadow` | Dialog shadow (a box-shadow value) |
| `--dt-font` | App | `--ds-ui-font` | Interface font family |
| `--dt-font-size` | App | `--ds-ui-size` | Interface font size |
| `--dt-mono-font` | App | `--ds-mono-font` | Monospace font for file locations and code |
| `--dt-editor-font` | Editor | `--ds-mono-font` | Editor font family |
| `--dt-editor-size` | Editor | `--ds-mono-size` | Editor font size |
| `--dt-editor-line-height` | Editor | `--ds-mono-line-height` | Editor line height |
| `--dt-editor-bg` | Editor | `--ds-editor-bg` | Editor background |
| `--dt-editor-fg` | Editor | `--ds-editor-fg` | Editor text |
| `--dt-editor-gutter` | Editor | `--ds-gutter-bg` | Line-number gutter background |
| `--dt-editor-gutter-fg` | Editor | `--ds-gutter-fg` | Line numbers |
| `--dt-editor-cursor` | Editor | `--ds-cursor` | Cursor colour |
| `--dt-editor-selection` | Editor | `--ds-selection` | Selection background |
| `--dt-editor-active-line` | Editor | `--ds-active-line` | Current-line highlight |
| `--dt-editor-matching-bracket` | Editor | `--ds-matching-bracket` | Matching-bracket highlight |
| `--dt-editor-selection-match` | Editor | `--ds-selection-match` | Other occurrences of the selection |
| `--dt-editor-search-match` | Editor | `--ds-search-match` | Search matches |
| `--dt-editor-broken` | Editor | `--ds-broken` | Unbalanced \begin/\end and braces |
| `--dt-editor-env-pair` | Editor | `--ds-pair-highlight` | The \begin/\end pair around the cursor |
| `--dt-syntax-command` | Syntax | `--ds-syn-keyword` | LaTeX commands |
| `--dt-syntax-env` | Syntax | `--ds-syn-env` | Environment names |
| `--dt-syntax-atom` | Syntax | `--ds-syn-atom` | Atoms (e.g. & and special characters) |
| `--dt-syntax-comment` | Syntax | `--ds-syn-comment` | Comments |
| `--dt-syntax-math` | Syntax | `--ds-syn-math` | Math |
| `--dt-syntax-number` | Syntax | `--ds-syn-number` | Numbers and lengths |
| `--dt-syntax-bracket` | Syntax | `--ds-syn-bracket` | Brackets and braces |
| `--dt-syntax-meta` | Syntax | `--ds-syn-meta` | Meta tokens |
| `--dt-syntax-error` | Syntax | `--ds-syn-error` | Invalid tokens |
| `--dt-preview-font` | Preview | `--ds-prose-font` | Preview body font family |
| `--dt-preview-size` | Preview | `--ds-prose-size` | Preview body font size |
| `--dt-preview-line-height` | Preview | `--ds-prose-line-height` | Preview line height |
| `--dt-preview-heading-font` | Preview | `--ds-heading-font` | Preview heading font family |
| `--dt-preview-fg` | Preview | `--ds-fg` | Preview text |
| `--dt-preview-bg` | Preview | `--ds-bg` | Preview background |
| `--dt-preview-link` | Preview | `--ds-link` | Links, citations and references in the Preview |
| `--dt-preview-math` | Preview | none (DevTex only, default `currentColor`) | Typeset math colour |
| `--dt-pdf-bg` | PDF | `--ds-page-bg` | Area around the PDF pages |
| `--dt-pdf-shadow` | PDF | `--ds-page-shadow` | Page shadow (a box-shadow value) |
| `--dt-pdf-filter` | PDF | `--ds-page-filter` | CSS filter for the pages (a dark profile can dim them) |

## Repository layout

```
packages/core            Pure TypeScript: parsing, incremental HTML render, source maps, multi-file graph,
                         latexmk log + SyncTeX parsing, matching, auto-\item, completion, diagnostics,
                         BibTeX, Better BibTeX client, config/keymap loading, push planning.
                         No @tauri-apps, obsidian, DOM or I/O imports.
packages/cm-latex        CodeMirror 6 extensions shared by the app and the Obsidian plugin.
packages/obsidian-devtex Companion Obsidian plugin.
apps/devtex              Tauri frontend (editor, preview worker, pdf.js, dialogs).
apps/devtex/src-tauri    Rust core: guarded file I/O, project scope, file watching, latexmk, GitHub Git Data API,
                         Better BibTeX transport, Keychain, config store, macOS menu.
plugins/tauri-plugin-ios-bookmarks  Swift/Rust Tauri plugin: vault bookmark + NSFileCoordinator I/O.
```

## Building

Requirements: macOS 14+, Xcode, Node 22+, pnpm 12, Rust (pinned in `rust-toolchain.toml`), cargo-audit (`cargo install cargo-audit --locked`, for `lint:rust`), TeX Live (for PDF compile), CocoaPods (for iOS).

```sh
pnpm install
pnpm -r test                 # TypeScript tests (Vitest)
cargo test --workspace       # Rust tests
(cd plugins/tauri-plugin-ios-bookmarks/ios/BookmarkCore && swift test)   # Swift tests
pnpm lint && pnpm lint:rust  # ESLint + Prettier, rustfmt + clippy -D warnings + cargo audit

cd apps/devtex
pnpm tauri dev               # run the macOS app
pnpm tauri build             # DevTex.app + DMG
pnpm tauri ios build         # iOS (needs signing; add --no-sign for an unsigned build)

cd packages/obsidian-devtex
pnpm build                   # dist/main.js; copy it with manifest.json to <vault>/.obsidian/plugins/devtex/
```

`./MakeiOSDeploy.sh` builds the iOS app once and installs it on every reachable paired iPhone and iPad (`--build-only` builds without installing; `--no-build` reinstalls the last build). A `tauri ios build` rewrites `src-tauri/gen/apple` (the Info.plist version and document types, and the development team in `project.pbxproj`). Those files are checked in, so commit the regenerated copies after a version bump.

Xcode 27.2 / Swift 6.4 builds a plugin's Swift package with the `swiftbuild` backend, which hides internal symbols. A plugin's `@_cdecl("init_plugin_…")` entry point must therefore be declared `public`, or the iOS link fails with `Undefined symbols … _init_plugin_…`.

CI runs lint, typecheck, the TypeScript and Rust tests, the build and `cargo audit`. `.cargo/audit.toml` ignores three advisories that only affect Tauri's Linux/GTK dependencies, which don't ship on macOS or iOS, with a note why for each.

Debug builds also read `DEVTEX_OPEN=<folder>` (open a project at launch) and `DEVTEX_RUN=<command,…>` (run commands after opening) for manual QA. `DEVTEX_RUN` also accepts `goto:<line>` to move the cursor. Release builds ignore both.

## License

MIT. See [LICENSE](LICENSE). The SyncTeX and log parsers are ported from LaTeX Workshop (MIT).
