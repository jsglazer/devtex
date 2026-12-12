//! Explicit macOS application menu (tauri::menu). NSMenu sees accelerators
//! before the webview, so every editor shortcut that is also a menu item is
//! defined here and forwarded to the frontend as a command id
//! (`devtex://menu`); system shortcuts (Cmd+Q/C/V/X/Z/A/H/M, and ⇧⌘W for
//! Close Window) are only ever attached to the system items, never to app
//! commands. Update012: ⌘W is Close File (the current tab), not Close Window.
//!
//! The menu is described by a pure [`menu_spec`] so its accelerators are
//! unit-tested for collisions and reserved keys.

use std::collections::BTreeSet;

pub const MENU_EVENT: &str = "devtex://menu";

/// Menu id of File ▸ Close Window (⇧⌘W), handled in Rust rather than forwarded.
pub const CLOSE_WINDOW_ID: &str = "window.close";

#[derive(Debug, Clone, PartialEq)]
pub enum Item {
    /// App command forwarded to the frontend.
    Command {
        id: &'static str,
        label: &'static str,
        accel: Option<&'static str>,
    },
    /// App command shown with a check mark when it is the active choice of its
    /// group (View ▸ Style Profile); the frontend sets which one via
    /// [`set_checked_choice`], or replaces the whole group via
    /// [`set_style_profile_items`].
    Choice {
        id: &'static str,
        label: &'static str,
    },
    /// Predefined system item (undo, copy, quit …) with its standard shortcut.
    System(SystemItem),
    Separator,
    /// Nested submenu (e.g. View ▸ Style Profile).
    Nested(Submenu),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum SystemItem {
    About,
    Hide,
    HideOthers,
    ShowAll,
    Quit,
    CloseWindow,
    Undo,
    Redo,
    Cut,
    Copy,
    Paste,
    SelectAll,
    Minimize,
    Zoom,
    Fullscreen,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Submenu {
    pub title: &'static str,
    pub items: Vec<Item>,
}

/// Accelerators owned by the system items; app commands must never use them.
pub const SYSTEM_ACCELERATORS: [&str; 12] = [
    "CmdOrCtrl+Q",
    "CmdOrCtrl+Shift+W",
    "CmdOrCtrl+C",
    "CmdOrCtrl+V",
    "CmdOrCtrl+X",
    "CmdOrCtrl+Z",
    "CmdOrCtrl+Shift+Z",
    "CmdOrCtrl+A",
    "CmdOrCtrl+H",
    "CmdOrCtrl+M",
    "CmdOrCtrl+Tab",
    "CmdOrCtrl+Space",
];

fn cmd(id: &'static str, label: &'static str, accel: Option<&'static str>) -> Item {
    Item::Command { id, label, accel }
}

fn choice(id: &'static str, label: &'static str) -> Item {
    Item::Choice { id, label }
}

/// Prefix shared by the View ▸ Style Profile choices; the rest of the id is a
/// DevStyle profile id (e.g. `view.styleProfile.paper-dark`).
pub const STYLE_PROFILE_PREFIX: &str = "view.styleProfile.";

/// Title (and menu id) of the View ▸ Style Profile submenu, whose items the
/// frontend replaces with every available profile.
pub const STYLE_PROFILE_TITLE: &str = "Style Profile";
pub const STYLE_PROFILE_MENU_ID: &str = "view.styleProfileMenu";

/// A Style Profile menu entry: `view.styleProfile.` + a DevStyle profile id
/// (lowercase letters, digits and `-`, as DevStyle file ids are).
pub fn is_style_profile_choice(id: &str) -> bool {
    id.strip_prefix(STYLE_PROFILE_PREFIX).is_some_and(|rest| {
        !rest.is_empty()
            && rest
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    })
}

pub fn menu_spec() -> Vec<Submenu> {
    use SystemItem::*;
    vec![
        Submenu {
            title: "DevTex",
            items: vec![
                Item::System(About),
                Item::Separator,
                cmd("app.settings", "Settings…", Some("CmdOrCtrl+,")),
                Item::Separator,
                Item::System(Hide),
                Item::System(HideOthers),
                Item::System(ShowAll),
                Item::Separator,
                Item::System(Quit),
            ],
        },
        Submenu {
            title: "File",
            items: vec![
                cmd("file.new", "New File…", Some("CmdOrCtrl+N")),
                // Open File… takes files and folders (pick_open_paths)
                cmd("file.openFile", "Open File…", Some("CmdOrCtrl+O")),
                cmd(
                    "file.openRecent",
                    "Open Recent File…",
                    Some("CmdOrCtrl+Shift+O"),
                ),
                cmd("file.quickOpen", "Go to File…", Some("CmdOrCtrl+Alt+O")),
                cmd("file.save", "Save", Some("CmdOrCtrl+S")),
                Item::Separator,
                // Print… prints what is showing; the others name it (Update013)
                cmd("file.print", "Print…", Some("CmdOrCtrl+P")),
                cmd("file.printPdf", "Print PDF…", None),
                cmd("file.printPreview", "Print Live Preview…", None),
                cmd("file.printSource", "Print Source…", None),
                Item::Separator,
                // ⌘W closes the current tab; the last one leaves an empty
                // window and the app open (Update012)
                cmd("file.closeFile", "Close File", Some("CmdOrCtrl+W")),
                Item::System(CloseWindow),
            ],
        },
        Submenu {
            title: "Edit",
            items: vec![
                Item::System(Undo),
                Item::System(Redo),
                Item::Separator,
                Item::System(Cut),
                Item::System(Copy),
                Item::System(Paste),
                Item::System(SelectAll),
                Item::Separator,
                cmd("search.find", "Find…", Some("CmdOrCtrl+F")),
                cmd(
                    "search.replace",
                    "Find and Replace…",
                    Some("CmdOrCtrl+Alt+F"),
                ),
                cmd("search.next", "Find Next", Some("CmdOrCtrl+G")),
                cmd(
                    "search.previous",
                    "Find Previous",
                    Some("CmdOrCtrl+Shift+G"),
                ),
                Item::Separator,
                cmd("edit.toggleComment", "Toggle Comment", Some("CmdOrCtrl+/")),
                cmd(
                    "edit.selectNextOccurrence",
                    "Select Next Occurrence",
                    Some("CmdOrCtrl+D"),
                ),
                Item::Separator,
                // no accelerator: the shortcut (default Ctrl+Opt+↑/↓) lives in
                // keymap.json so the user can remap it
                cmd("edit.moveLineUp", "Move Line Up", None),
                cmd("edit.moveLineDown", "Move Line Down", None),
                Item::Separator,
                cmd(
                    "bookmark.toggle",
                    "Toggle Bookmark",
                    Some("CmdOrCtrl+Alt+B"),
                ),
                cmd(
                    "bookmark.next",
                    "Next Bookmark",
                    Some("CmdOrCtrl+Ctrl+Down"),
                ),
                cmd(
                    "bookmark.previous",
                    "Previous Bookmark",
                    Some("CmdOrCtrl+Ctrl+Up"),
                ),
            ],
        },
        Submenu {
            title: "Format",
            items: vec![
                cmd("format.bold", "Bold", Some("CmdOrCtrl+B")),
                cmd("format.italic", "Italic", Some("CmdOrCtrl+I")),
                cmd("format.emph", "Emphasis", None),
                cmd("format.texttt", "Monospace", Some("CmdOrCtrl+Shift+T")),
                Item::Separator,
                cmd(
                    "palette.sectioning",
                    "Sectioning…",
                    Some("CmdOrCtrl+Shift+S"),
                ),
                cmd(
                    "palette.environments",
                    "Environments…",
                    Some("CmdOrCtrl+Shift+E"),
                ),
                cmd("palette.size", "Text Size…", Some("CmdOrCtrl+Shift+K")),
                cmd("palette.alignment", "Alignment…", Some("CmdOrCtrl+Shift+L")),
                Item::Separator,
                cmd(
                    "insert.snippet",
                    "Insert Snippet…",
                    Some("CmdOrCtrl+Shift+N"),
                ),
                cmd("snippets.openFolder", "Open Snippets Folder", None),
                cmd("snippets.reload", "Reload Snippets", None),
                Item::Separator,
                cmd(
                    "palette.open",
                    "Command Palette…",
                    Some("CmdOrCtrl+Shift+P"),
                ),
            ],
        },
        Submenu {
            title: "LaTeX",
            items: vec![
                cmd("compile.pdf", "Compile PDF", Some("CmdOrCtrl+R")),
                cmd("compile.stop", "Stop Compile", Some("CmdOrCtrl+Shift+R")),
                Item::Separator,
                cmd(
                    "sync.sourceToPreview",
                    "Show in Preview",
                    Some("CmdOrCtrl+J"),
                ),
                cmd("sync.sourceToPdf", "Show in PDF", Some("CmdOrCtrl+Shift+J")),
                Item::Separator,
                cmd(
                    "git.pushReview",
                    "Push for Review…",
                    Some("CmdOrCtrl+Shift+U"),
                ),
                cmd("git.submit", "Submit Version…", Some("CmdOrCtrl+Alt+U")),
                cmd("git.setToken", "Set GitHub Token…", None),
            ],
        },
        Submenu {
            title: "View",
            items: vec![
                cmd("pane.focusEditor", "Focus Editor", Some("CmdOrCtrl+1")),
                cmd(
                    "pane.togglePreview",
                    "Toggle Live Preview",
                    Some("CmdOrCtrl+2"),
                ),
                cmd("pane.togglePdf", "Toggle PDF", Some("CmdOrCtrl+3")),
                cmd("pane.toggleOutline", "Toggle Outline", Some("CmdOrCtrl+4")),
                cmd("pane.toggleLog", "Toggle Log", Some("CmdOrCtrl+5")),
                cmd(
                    "view.toggleToolbars",
                    "Show/Hide Toolbars",
                    Some("CmdOrCtrl+Alt+T"),
                ),
                cmd(
                    "view.togglePreamble",
                    "Show/Hide Preamble",
                    Some("CmdOrCtrl+Alt+P"),
                ),
                cmd(
                    "view.toggleWordWrap",
                    "Toggle Word Wrap",
                    Some("CmdOrCtrl+Alt+W"),
                ),
                cmd("view.toggleScrollLock", "Toggle Scroll Lock", None),
                Item::Separator,
                Item::Nested(Submenu {
                    title: STYLE_PROFILE_TITLE,
                    // DevStyle's built-ins, light and dark in one list; the
                    // frontend replaces these with every available profile
                    // (custom ones from the shared folder too) at start-up
                    items: vec![
                        choice("view.styleProfile.default-dark", "Default Dark"),
                        choice("view.styleProfile.default-light", "Default Light"),
                        choice("view.styleProfile.high-contrast-dark", "High Contrast Dark"),
                        choice(
                            "view.styleProfile.high-contrast-light",
                            "High Contrast Light",
                        ),
                        choice("view.styleProfile.paper-dark", "Paper Dark"),
                        choice("view.styleProfile.paper-light", "Paper Light"),
                        choice("view.styleProfile.solarized-dark", "Solarized Dark"),
                        choice("view.styleProfile.solarized-light", "Solarized Light"),
                        Item::Separator,
                        cmd("view.selectStyleProfile", "Select Style Profile…", None),
                    ],
                }),
                Item::Separator,
                cmd("view.zoomIn", "Zoom In", Some("CmdOrCtrl+=")),
                cmd("view.zoomOut", "Zoom Out", Some("CmdOrCtrl+-")),
                cmd("view.zoomReset", "Actual Size", Some("CmdOrCtrl+0")),
                Item::Separator,
                cmd("pdf.zoomIn", "Zoom PDF In", None),
                cmd("pdf.zoomOut", "Zoom PDF Out", None),
                cmd("pdf.zoomFit", "Fit PDF to Width", None),
                Item::Separator,
                Item::System(Fullscreen),
            ],
        },
        Submenu {
            title: "Window",
            items: vec![
                Item::System(Minimize),
                Item::System(Zoom),
                Item::Separator,
                // ⇧⌘[ / ⇧⌘] (keymap.json): a macOS menu can't match a shifted
                // bracket, so those keys are handled in the webview
                cmd("tab.previous", "Show Previous Tab", None),
                cmd("tab.next", "Show Next Tab", None),
            ],
        },
    ]
}

/// Every item of the menu, nested submenus flattened.
pub fn all_items() -> Vec<Item> {
    fn walk(items: Vec<Item>, out: &mut Vec<Item>) {
        for i in items {
            match i {
                Item::Nested(sub) => walk(sub.items, out),
                other => out.push(other),
            }
        }
    }
    let mut out = Vec::new();
    for s in menu_spec() {
        walk(s.items, &mut out);
    }
    out
}

/// All app command ids in the menu.
pub fn command_ids() -> BTreeSet<&'static str> {
    all_items()
        .into_iter()
        .filter_map(|i| match i {
            Item::Command { id, .. } | Item::Choice { id, .. } => Some(id),
            _ => None,
        })
        .collect()
}

#[cfg(target_os = "macos")]
pub fn build<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::Menu;
    let menu = Menu::new(app)?;
    for sub in menu_spec() {
        menu.append(&build_submenu(app, sub)?)?;
    }
    Ok(menu)
}

#[cfg(target_os = "macos")]
fn build_submenu<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    sub: Submenu,
) -> tauri::Result<tauri::menu::Submenu<R>> {
    use tauri::menu::{CheckMenuItem, MenuItem, PredefinedMenuItem, Submenu as TSub};
    let s = if sub.title == STYLE_PROFILE_TITLE {
        TSub::with_id(app, STYLE_PROFILE_MENU_ID, sub.title, true)?
    } else {
        TSub::new(app, sub.title, true)?
    };
    {
        for item in sub.items {
            match item {
                Item::Command { id, label, accel } => {
                    s.append(&MenuItem::with_id(app, id, label, true, accel)?)?
                }
                Item::Choice { id, label } => s.append(&CheckMenuItem::with_id(
                    app,
                    id,
                    label,
                    true,
                    false,
                    None::<&str>,
                )?)?,
                Item::Separator => s.append(&PredefinedMenuItem::separator(app)?)?,
                Item::Nested(inner) => s.append(&build_submenu(app, inner)?)?,
                Item::System(sys) => {
                    let p = match sys {
                        SystemItem::About => {
                            PredefinedMenuItem::about(app, Some("About DevTex"), None)?
                        }
                        SystemItem::Hide => PredefinedMenuItem::hide(app, None)?,
                        SystemItem::HideOthers => PredefinedMenuItem::hide_others(app, None)?,
                        SystemItem::ShowAll => PredefinedMenuItem::show_all(app, None)?,
                        SystemItem::Quit => PredefinedMenuItem::quit(app, None)?,
                        // the predefined item is fixed to ⌘W, which is Close File
                        SystemItem::CloseWindow => {
                            s.append(&MenuItem::with_id(
                                app,
                                CLOSE_WINDOW_ID,
                                "Close Window",
                                true,
                                Some("CmdOrCtrl+Shift+W"),
                            )?)?;
                            continue;
                        }
                        SystemItem::Undo => PredefinedMenuItem::undo(app, None)?,
                        SystemItem::Redo => PredefinedMenuItem::redo(app, None)?,
                        SystemItem::Cut => PredefinedMenuItem::cut(app, None)?,
                        SystemItem::Copy => PredefinedMenuItem::copy(app, None)?,
                        SystemItem::Paste => PredefinedMenuItem::paste(app, None)?,
                        SystemItem::SelectAll => PredefinedMenuItem::select_all(app, None)?,
                        SystemItem::Minimize => PredefinedMenuItem::minimize(app, None)?,
                        SystemItem::Zoom => PredefinedMenuItem::maximize(app, None)?,
                        SystemItem::Fullscreen => PredefinedMenuItem::fullscreen(app, None)?,
                    };
                    s.append(&p)?
                }
            }
        }
    }
    Ok(s)
}

/// Check the choice `id` of its group and uncheck the others in that group
/// (the group is every [`Item::Choice`] sharing `prefix`). An `id` that is
/// not in the menu (e.g. a custom profile) leaves every choice unchecked.
#[cfg(target_os = "macos")]
pub fn set_checked_choice<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    prefix: &str,
    id: &str,
) -> tauri::Result<()> {
    use tauri::menu::MenuItemKind;
    fn walk<R: tauri::Runtime>(
        items: Vec<MenuItemKind<R>>,
        prefix: &str,
        id: &str,
    ) -> tauri::Result<()> {
        for item in items {
            match item {
                MenuItemKind::Submenu(s) => walk(s.items()?, prefix, id)?,
                MenuItemKind::Check(c) if c.id().as_ref().starts_with(prefix) => {
                    c.set_checked(c.id().as_ref() == id)?
                }
                _ => {}
            }
        }
        Ok(())
    }
    match app.menu() {
        Some(menu) => walk(menu.items()?, prefix, id),
        None => Ok(()),
    }
}

/// Is `accel` one of the system items' accelerators (never given to an app command)?
pub fn is_system_accelerator(accel: &str) -> bool {
    SYSTEM_ACCELERATORS
        .iter()
        .any(|s| s.eq_ignore_ascii_case(accel))
}

/// Set the accelerators of app command items from keymap.json (Update011):
/// `accels` maps a command id to its accelerator, or None for none. Ids that
/// are not app commands in the menu are ignored, and system accelerators are
/// refused. Returns one message per accelerator that was not applied.
#[cfg(target_os = "macos")]
pub fn set_accelerators<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    accels: &std::collections::BTreeMap<String, Option<String>>,
) -> Vec<String> {
    use tauri::menu::MenuItemKind;
    fn walk<R: tauri::Runtime>(
        items: Vec<MenuItemKind<R>>,
        accels: &std::collections::BTreeMap<String, Option<String>>,
        errors: &mut Vec<String>,
    ) {
        for item in items {
            match item {
                MenuItemKind::Submenu(s) => match s.items() {
                    Ok(inner) => walk(inner, accels, errors),
                    Err(e) => errors.push(format!("menu: {e}")),
                },
                MenuItemKind::MenuItem(m) => {
                    let id = m.id().as_ref().to_string();
                    let Some(accel) = accels.get(&id) else {
                        continue;
                    };
                    if !command_ids().contains(id.as_str()) {
                        continue;
                    }
                    if let Some(a) = accel {
                        if is_system_accelerator(a) {
                            errors.push(format!("{id}: {a} belongs to a system menu item"));
                            continue;
                        }
                    }
                    if let Err(e) = m.set_accelerator(accel.as_deref()) {
                        errors.push(format!(
                            "{id}: {} not shown in the menu ({e})",
                            accel.as_deref().unwrap_or("none")
                        ));
                    }
                }
                _ => {}
            }
        }
    }
    let mut errors = Vec::new();
    if let Some(menu) = app.menu() {
        match menu.items() {
            Ok(items) => walk(items, accels, &mut errors),
            Err(e) => errors.push(format!("menu: {e}")),
        }
    }
    errors
}

/// Replace the View ▸ Style Profile entries with `items` (profile id, label),
/// checking `checked` (a profile id; one not in `items` checks none), followed
/// by a separator and Select Style Profile….
#[cfg(target_os = "macos")]
pub fn set_style_profile_items<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    items: &[(String, String)],
    checked: &str,
) -> tauri::Result<()> {
    use tauri::menu::{CheckMenuItem, MenuItem, MenuItemKind, PredefinedMenuItem};
    let Some(menu) = app.menu() else {
        return Ok(());
    };
    let Some(view) = menu.items()?.into_iter().find_map(|i| match i {
        MenuItemKind::Submenu(s) if s.text().ok().as_deref() == Some("View") => Some(s),
        _ => None,
    }) else {
        return Ok(());
    };
    let Some(MenuItemKind::Submenu(sub)) = view.get(STYLE_PROFILE_MENU_ID) else {
        return Ok(());
    };
    for old in sub.items()? {
        sub.remove(&old)?;
    }
    for (id, label) in items {
        let menu_id = format!("{STYLE_PROFILE_PREFIX}{id}");
        if !is_style_profile_choice(&menu_id) {
            continue;
        }
        sub.append(&CheckMenuItem::with_id(
            app,
            menu_id,
            label,
            true,
            id == checked,
            None::<&str>,
        )?)?;
    }
    sub.append(&PredefinedMenuItem::separator(app)?)?;
    sub.append(&MenuItem::with_id(
        app,
        "view.selectStyleProfile",
        "Select Style Profile…",
        true,
        None::<&str>,
    )?)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn accels() -> Vec<&'static str> {
        all_items()
            .into_iter()
            .filter_map(|i| match i {
                Item::Command { accel, .. } => accel,
                _ => None,
            })
            .collect()
    }

    #[test]
    fn app_accelerators_are_unique() {
        let a = accels();
        let set: BTreeSet<_> = a.iter().map(|s| s.to_ascii_lowercase()).collect();
        assert_eq!(set.len(), a.len(), "duplicate accelerator in {a:?}");
    }

    #[test]
    fn app_commands_never_take_system_or_reserved_accelerators() {
        let reserved: Vec<String> = SYSTEM_ACCELERATORS
            .iter()
            .map(|s| s.to_ascii_lowercase())
            .chain(
                [
                    "cmdorctrl+ctrl+f",
                    "cmdorctrl+ctrl+q",
                    "cmdorctrl+shift+3",
                    "cmdorctrl+shift+4",
                    "cmdorctrl+shift+5",
                ]
                .map(String::from),
            )
            .collect();
        for a in accels() {
            assert!(
                !reserved.contains(&a.to_ascii_lowercase()),
                "{a} is reserved"
            );
        }
    }

    #[test]
    fn system_items_are_present_once() {
        let systems: Vec<SystemItem> = all_items()
            .into_iter()
            .filter_map(|i| match i {
                Item::System(s) => Some(s),
                _ => None,
            })
            .collect();
        for s in [
            SystemItem::Quit,
            SystemItem::CloseWindow,
            SystemItem::Undo,
            SystemItem::Copy,
            SystemItem::Paste,
            SystemItem::Minimize,
            SystemItem::Hide,
        ] {
            assert_eq!(systems.iter().filter(|x| **x == s).count(), 1, "{s:?}");
        }
    }

    #[test]
    fn style_profile_builtins_are_check_choices() {
        let choices: Vec<&str> = all_items()
            .into_iter()
            .filter_map(|i| match i {
                Item::Choice { id, .. } => Some(id),
                _ => None,
            })
            .collect();
        assert_eq!(choices.len(), 8);
        assert!(choices.iter().all(|c| is_style_profile_choice(c)));
    }

    #[test]
    fn style_profile_choice_ids_are_profile_ids() {
        assert!(is_style_profile_choice("view.styleProfile.paper-dark"));
        assert!(is_style_profile_choice(
            "view.styleProfile.paper-dark-devtex"
        ));
        assert!(!is_style_profile_choice("view.styleProfile."));
        assert!(!is_style_profile_choice("view.styleProfile.Paper"));
        assert!(!is_style_profile_choice("view.styleProfile.../x"));
        assert!(!is_style_profile_choice("view.selectStyleProfile"));
    }

    #[test]
    fn update011_menu_items_and_keys() {
        let ids = command_ids();
        for id in ["file.print", "tab.previous", "tab.next"] {
            assert!(ids.contains(id), "{id}");
        }
        let accel_of = |want: &str| {
            all_items().into_iter().find_map(|i| match i {
                Item::Command { id, accel, .. } if id == want => Some(accel),
                _ => None,
            })
        };
        assert_eq!(
            accel_of("palette.environments"),
            Some(Some("CmdOrCtrl+Shift+E"))
        );
        assert_eq!(accel_of("format.emph"), Some(None));
        assert!(is_system_accelerator("cmdorctrl+q"));
        assert!(!is_system_accelerator("CmdOrCtrl+Shift+B"));
    }

    #[test]
    fn update014_new_file_heads_the_file_menu() {
        let menu = menu_spec();
        let file = menu.iter().find(|m| m.title == "File").unwrap();
        assert_eq!(
            file.items[0],
            cmd("file.new", "New File…", Some("CmdOrCtrl+N"))
        );
    }

    #[test]
    fn update012_tab_print_and_snippet_keys() {
        let accel_of = |want: &str| {
            all_items().into_iter().find_map(|i| match i {
                Item::Command { id, accel, .. } if id == want => Some(accel),
                _ => None,
            })
        };
        assert_eq!(accel_of("file.closeFile"), Some(Some("CmdOrCtrl+W")));
        assert_eq!(accel_of("file.print"), Some(Some("CmdOrCtrl+P")));
        assert_eq!(accel_of("file.quickOpen"), Some(Some("CmdOrCtrl+Alt+O")));
        assert_eq!(accel_of("insert.snippet"), Some(Some("CmdOrCtrl+Shift+N")));
        // ⌘W is an app key now; Close Window owns ⇧⌘W and is not forwarded
        assert!(!is_system_accelerator("CmdOrCtrl+W"));
        assert!(is_system_accelerator("CmdOrCtrl+Shift+W"));
        assert!(!command_ids().contains(CLOSE_WINDOW_ID));
    }

    #[test]
    fn command_ids_are_namespaced() {
        for id in command_ids() {
            assert!(id.contains('.'), "{id}");
        }
        assert!(command_ids().contains("compile.pdf"));
        assert!(command_ids().contains("file.openRecent"));
        assert!(command_ids().contains("file.openFile"));
        assert!(command_ids().contains("file.quickOpen"));
        assert!(command_ids().contains("file.closeFile"));
        assert!(command_ids().contains("view.togglePreamble"));
        assert!(command_ids().contains("view.toggleWordWrap"));
        assert!(command_ids().contains("view.toggleScrollLock"));
        assert!(command_ids().contains("edit.moveLineUp"));
        assert!(command_ids().contains("edit.moveLineDown"));
        for id in [
            "view.selectStyleProfile",
            "view.styleProfile.default-light",
            "view.styleProfile.default-dark",
            "view.styleProfile.paper-light",
            "view.styleProfile.paper-dark",
            "view.styleProfile.high-contrast-light",
            "view.styleProfile.high-contrast-dark",
            "view.styleProfile.solarized-light",
            "view.styleProfile.solarized-dark",
            "view.zoomIn",
            "view.zoomOut",
            "view.zoomReset",
            "pdf.zoomIn",
            "pdf.zoomOut",
            "pdf.zoomFit",
        ] {
            assert!(command_ids().contains(id), "{id}");
        }
    }
}
