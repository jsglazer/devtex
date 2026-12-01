//! Snippet library folder: one `.tex` file per snippet, by default in iCloud
//! Drive (`~/Library/Mobile Documents/com~apple~CloudDocs/DevTex/Snippets`) so
//! every Mac on the same iCloud account shares it. Read-only except for the
//! starter files written once when the folder does not exist yet.
//!
//! Only `.tex` files are read (and `.tex`/`.txt` written when seeding), with
//! paths relative to the folder made of plain names — no `..`, no absolute
//! paths, no hidden files (iCloud's `.name.icloud` placeholders are skipped).

use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

/// Sub-folder depth searched below the snippets folder.
const MAX_DEPTH: usize = 3;
const MAX_FILES: usize = 1000;
/// Snippets are small text files; anything bigger is skipped.
const MAX_BYTES: u64 = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SnippetFile {
    /// Path relative to the snippets folder, `/`-separated.
    pub path: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SnippetListing {
    /// Absolute folder path, for display.
    pub location: String,
    /// `None` when the folder does not exist.
    pub files: Option<Vec<SnippetFile>>,
}

/// The folder named by the `snippets.folder` setting: "" = the iCloud Drive
/// default, `~/…` = under the home folder, otherwise an absolute path.
pub fn resolve_folder(setting: &str, home: &Path) -> AppResult<PathBuf> {
    let s = setting.trim();
    if s.is_empty() {
        return Ok(home
            .join("Library")
            .join("Mobile Documents")
            .join("com~apple~CloudDocs")
            .join("DevTex")
            .join("Snippets"));
    }
    if s == "~" {
        return Ok(home.to_path_buf());
    }
    if let Some(rest) = s.strip_prefix("~/") {
        return Ok(home.join(rest));
    }
    let p = PathBuf::from(s);
    if p.is_absolute() {
        Ok(p)
    } else {
        Err(AppError::ConfigName {
            name: format!("snippets.folder must be absolute or start with ~/: {s}"),
        })
    }
}

fn walk(dir: &Path, rel: &str, depth: usize, out: &mut Vec<SnippetFile>) -> AppResult<()> {
    let mut entries: Vec<_> = fs::read_dir(dir)?.filter_map(Result::ok).collect();
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        if out.len() >= MAX_FILES {
            return Ok(());
        }
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let path = e.path();
        let child = if rel.is_empty() {
            name.clone()
        } else {
            format!("{rel}/{name}")
        };
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if meta.is_dir() {
            if depth < MAX_DEPTH {
                walk(&path, &child, depth + 1, out)?;
            }
        } else if name.to_ascii_lowercase().ends_with(".tex") && meta.len() <= MAX_BYTES {
            if let Ok(text) = fs::read_to_string(&path) {
                out.push(SnippetFile { path: child, text });
            }
        }
    }
    Ok(())
}

/// Every `.tex` file in `folder` (and up to [`MAX_DEPTH`] sub-folders).
pub fn list(folder: &Path) -> AppResult<Option<Vec<SnippetFile>>> {
    if !folder.is_dir() {
        return Ok(None);
    }
    let mut out = Vec::new();
    walk(folder, "", 0, &mut out)?;
    Ok(Some(out))
}

/// A seed path: relative, plain names only, ending in `.tex` or `.txt`.
fn seed_path(folder: &Path, rel: &str) -> AppResult<PathBuf> {
    let p = Path::new(rel);
    let plain = !rel.is_empty()
        && p.components().all(|c| match c {
            Component::Normal(s) => !s.to_string_lossy().starts_with('.'),
            _ => false,
        });
    let ext_ok = rel.ends_with(".tex") || rel.ends_with(".txt");
    if !plain || !ext_ok {
        return Err(AppError::ConfigName {
            name: format!("snippet file: {rel}"),
        });
    }
    Ok(folder.join(p))
}

/// Create `folder` with the starter files. Never overwrites an existing file.
pub fn seed(folder: &Path, files: &[SnippetFile]) -> AppResult<()> {
    fs::create_dir_all(folder)?;
    for f in files {
        let path = seed_path(folder, &f.path)?;
        if path.exists() {
            continue;
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&path, f.text.as_bytes())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_default_home_and_absolute_folders() {
        let home = Path::new("/Users/u");
        assert_eq!(
            resolve_folder("", home).unwrap(),
            PathBuf::from("/Users/u/Library/Mobile Documents/com~apple~CloudDocs/DevTex/Snippets")
        );
        assert_eq!(
            resolve_folder("~/Snips", home).unwrap(),
            PathBuf::from("/Users/u/Snips")
        );
        assert_eq!(
            resolve_folder("/tmp/s", home).unwrap(),
            PathBuf::from("/tmp/s")
        );
        assert!(resolve_folder("relative/s", home).is_err());
    }

    #[test]
    fn seeds_then_lists_tex_files_only() {
        let dir = std::env::temp_dir().join(format!("devtex-snippets-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(list(&dir).unwrap(), None);
        let files = vec![
            SnippetFile {
                path: "README.txt".into(),
                text: "hi".into(),
            },
            SnippetFile {
                path: "Beamer/frame.tex".into(),
                text: "\\begin{frame}".into(),
            },
        ];
        seed(&dir, &files).unwrap();
        fs::write(dir.join(".hidden.tex"), "x").unwrap();
        // seeding again never overwrites the user's edits
        fs::write(dir.join("Beamer/frame.tex"), "edited").unwrap();
        seed(&dir, &files).unwrap();
        let listed = list(&dir).unwrap().unwrap();
        assert_eq!(
            listed,
            vec![SnippetFile {
                path: "Beamer/frame.tex".into(),
                text: "edited".into()
            }]
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn refuses_unsafe_seed_paths() {
        let dir = Path::new("/tmp/x");
        for bad in [
            "../a.tex",
            "/etc/a.tex",
            "a.sh",
            ".a.tex",
            "a/../../b.tex",
            "",
        ] {
            assert!(seed_path(dir, bad).is_err(), "{bad}");
        }
        assert!(seed_path(dir, "Lists/itemize.tex").is_ok());
    }
}
