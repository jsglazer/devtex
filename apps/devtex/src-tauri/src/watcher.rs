//! macOS file watching: `notify` with a 200 ms debounce. Emits the changed
//! project-relative paths to the frontend, which re-stamps them and applies
//! the core conflict policy (clean -> silent reload, dirty -> prompt). The
//! save path re-checks independently, so a missed event can never cause an
//! overwrite.

use std::path::{Path, PathBuf};

use crate::fsguard::FileStore;

fn posix(rel: &Path) -> String {
    rel.components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

/// Keep only project files that matter to the editor, deduplicated and sorted.
pub fn relevant_changes(root: &Path, paths: &[PathBuf]) -> Vec<String> {
    let mut out: Vec<String> = paths
        .iter()
        .filter(|p| {
            crate::fsguard::is_project_file(p)
                || p.extension().and_then(|e| e.to_str()) == Some("pdf")
        })
        .filter(|p| {
            !p.file_name()
                .map(|n| n.to_string_lossy().starts_with('.'))
                .unwrap_or(true)
        })
        .filter_map(|p| p.strip_prefix(root).ok())
        .map(posix)
        .collect();
    out.sort();
    out.dedup();
    out
}

/// Project files affected by whole folders that were added, renamed or
/// removed: macOS reports only the folder. Files in an existing folder are
/// listed; a path that is gone is sent as `<path>/`, and the frontend matches
/// it against the files it has open. Skips what `FileStore::list` skips.
pub fn folder_changes(root: &Path, paths: &[PathBuf], store: &dyn FileStore) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for p in paths {
        let Some(rel) = p.strip_prefix(root).ok().map(posix) else {
            continue;
        };
        if rel.is_empty()
            || crate::fsguard::is_project_file(p)
            || rel
                .split('/')
                .any(|c| c.starts_with('.') || c == "node_modules")
        {
            continue;
        }
        if p.is_dir() {
            let files = store.list(p).unwrap_or_default();
            out.extend(
                files
                    .iter()
                    .filter_map(|f| f.strip_prefix(root).ok())
                    .map(posix),
            );
        } else if !p.exists() {
            out.push(format!("{rel}/"));
        }
    }
    out.sort();
    out.dedup();
    out
}

/// Changed style-profile files under `themes_dir`, as `themes/<name>.css`
/// config names (what the frontend reads back), deduplicated and sorted.
pub fn theme_changes(themes_dir: &Path, paths: &[PathBuf]) -> Vec<String> {
    let config = themes_dir.parent().unwrap_or(themes_dir);
    let mut out: Vec<String> = paths
        .iter()
        .filter(|p| p.parent() == Some(themes_dir))
        .filter_map(|p| p.file_name())
        .map(|n| format!("themes/{}", n.to_string_lossy()))
        .filter(|n| crate::store::config_path(config, n).is_ok())
        .collect();
    out.sort();
    out.dedup();
    out
}

#[cfg(target_os = "macos")]
pub mod mac {
    use std::path::Path;
    use std::time::Duration;

    use notify_debouncer_mini::notify::RecursiveMode;
    use notify_debouncer_mini::{
        new_debouncer, DebounceEventResult, DebouncedEventBatch, Debouncer,
    };
    use tauri::{AppHandle, Emitter};

    use crate::error::{AppError, AppResult};

    pub type ProjectWatcher = Debouncer<notify_debouncer_mini::notify::RecommendedWatcher>;

    pub const EVENT: &str = "devtex://fs-changed";
    /// Sent instead of paths when the watcher lost events.
    pub const RESCAN: &str = "*";
    pub const DEBOUNCE: Duration = Duration::from_millis(200);

    /// `devtex://fs-changed` payload: which open project changed, and its changed paths.
    #[derive(Clone, serde::Serialize)]
    pub struct FsChange {
        pub project: String,
        pub paths: Vec<String>,
    }

    /// Watch one project folder; events carry `project` (its `ProjectInfo.root`).
    pub fn watch(app: AppHandle, root: &Path, project: String) -> AppResult<ProjectWatcher> {
        let canon = root.canonicalize()?;
        let root_for_cb = canon.clone();
        let mut debouncer = new_debouncer(DEBOUNCE, move |res: DebounceEventResult| {
            match res {
                Ok(DebouncedEventBatch::Events(events)) => {
                    let paths: Vec<_> = events.into_iter().map(|e| e.path).collect();
                    let mut changed = super::relevant_changes(&root_for_cb, &paths);
                    changed.extend(super::folder_changes(
                        &root_for_cb,
                        &paths,
                        &crate::fsguard::StdFileStore,
                    ));
                    if !changed.is_empty() {
                        let _ = app.emit(
                            EVENT,
                            FsChange {
                                project: project.clone(),
                                paths: changed,
                            },
                        );
                    }
                }
                // events were missed: ask the frontend to re-stamp every open file
                Ok(_) => {
                    let _ = app.emit(
                        EVENT,
                        FsChange {
                            project: project.clone(),
                            paths: vec![RESCAN.to_string()],
                        },
                    );
                }
                Err(_) => {}
            }
        })
        .map_err(|e| AppError::Io {
            message: e.to_string(),
        })?;
        debouncer
            .watcher()
            .watch(&canon, RecursiveMode::Recursive)
            .map_err(|e| AppError::Io {
                message: e.to_string(),
            })?;
        Ok(debouncer)
    }

    /// DevStyle's shared folder changed (no payload: the frontend re-reads it).
    pub const DEVSTYLE_EVENT: &str = "devtex://devstyle-changed";

    /// Watch DevStyle's shared folder (created if missing) for devstyle.json and profile changes.
    pub fn watch_devstyle(app: AppHandle, root: &Path) -> AppResult<ProjectWatcher> {
        std::fs::create_dir_all(root.join(crate::devstyle::PROFILES_DIR))?;
        let canon = root.canonicalize()?;
        let root_for_cb = canon.clone();
        let mut debouncer = new_debouncer(DEBOUNCE, move |res: DebounceEventResult| {
            match res {
                Ok(DebouncedEventBatch::Events(events)) => {
                    if events
                        .iter()
                        .any(|e| crate::devstyle::is_relevant_change(&root_for_cb, &e.path))
                    {
                        let _ = app.emit(DEVSTYLE_EVENT, ());
                    }
                }
                // events were missed: re-read to be safe
                Ok(_) => {
                    let _ = app.emit(DEVSTYLE_EVENT, ());
                }
                Err(_) => {}
            }
        })
        .map_err(|e| AppError::Io {
            message: e.to_string(),
        })?;
        debouncer
            .watcher()
            .watch(&canon, RecursiveMode::Recursive)
            .map_err(|e| AppError::Io {
                message: e.to_string(),
            })?;
        Ok(debouncer)
    }

    /// Event carrying the changed `themes/<name>.css` names (user.css hot reload).
    pub const THEME_EVENT: &str = "devtex://theme-changed";

    /// Watch `<config>/themes` (created if missing) for saved style profiles.
    pub fn watch_themes(app: AppHandle, themes_dir: &Path) -> AppResult<ProjectWatcher> {
        std::fs::create_dir_all(themes_dir)?;
        let canon = themes_dir.canonicalize()?;
        let dir_for_cb = canon.clone();
        let mut debouncer = new_debouncer(DEBOUNCE, move |res: DebounceEventResult| {
            if let Ok(DebouncedEventBatch::Events(events)) = res {
                let paths: Vec<_> = events.into_iter().map(|e| e.path).collect();
                let changed = super::theme_changes(&dir_for_cb, &paths);
                if !changed.is_empty() {
                    let _ = app.emit(THEME_EVENT, changed);
                }
            }
        })
        .map_err(|e| AppError::Io {
            message: e.to_string(),
        })?;
        debouncer
            .watcher()
            .watch(&canon, RecursiveMode::NonRecursive)
            .map_err(|e| AppError::Io {
                message: e.to_string(),
            })?;
        Ok(debouncer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_and_relativizes_changes() {
        let root = Path::new("/v/paper");
        let paths = vec![
            PathBuf::from("/v/paper/main.tex"),
            PathBuf::from("/v/paper/ch/one.tex"),
            PathBuf::from("/v/paper/ch/one.tex"),
            PathBuf::from("/v/paper/.main.tex.devtex-tmp"),
            PathBuf::from("/v/paper/notes.md"),
            PathBuf::from("/v/paper/main.pdf"),
            PathBuf::from("/elsewhere/x.tex"),
        ];
        assert_eq!(
            relevant_changes(root, &paths),
            vec!["ch/one.tex", "main.pdf", "main.tex"]
        );
    }

    #[test]
    fn folder_changes_list_new_folders_and_mark_missing_ones() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        std::fs::create_dir_all(root.join("new/sub")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        for f in ["new/a.tex", "new/sub/b.bib", "new/notes.md", ".git/x.tex"] {
            std::fs::write(root.join(f), "x").unwrap();
        }
        let paths: Vec<_> = [
            "",
            "new",
            "old",
            ".git",
            "node_modules",
            "main.tex",
            "new/notes.md",
        ]
        .iter()
        .map(|p| root.join(p))
        .collect();
        assert_eq!(
            folder_changes(&root, &paths, &crate::fsguard::StdFileStore),
            vec!["new/a.tex", "new/sub/b.bib", "old/"]
        );
    }

    #[test]
    fn theme_changes_keep_only_profile_files() {
        let dir = Path::new("/c/DevTex/themes");
        let paths = vec![
            PathBuf::from("/c/DevTex/themes/Paper Light.css"),
            PathBuf::from("/c/DevTex/themes/Paper Light.css"),
            PathBuf::from("/c/DevTex/themes/user.css"),
            PathBuf::from("/c/DevTex/themes/.Paper Light.css.devtex-tmp"),
            PathBuf::from("/c/DevTex/themes/notes.txt"),
            PathBuf::from("/c/DevTex/settings.jsonc"),
            PathBuf::from("/c/DevTex/themes/sub/x.css"),
        ];
        assert_eq!(
            theme_changes(dir, &paths),
            vec!["themes/Paper Light.css", "themes/user.css"]
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn debounce_is_200ms() {
        assert_eq!(mac::DEBOUNCE.as_millis(), 200);
    }
}
