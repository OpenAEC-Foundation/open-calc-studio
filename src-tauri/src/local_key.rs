//! The key for programs on this computer that talk to the open app (#236).
//!
//! The REST API and the WebSocket bridge only listen on 127.0.0.1, but every program and every web page on this
//! computer can reach that. So a caller shows a key: `Authorization: Bearer <key>`. The key is new at every start.
//! It is written to the settings folder of the app, readable by its user only, in one file per port:
//! `%APPDATA%\OpenAEC\open-calc-studio\api-9742.key` (see `folder`). A client reads the file at every call, so its own
//! settings hold no key and the app may start and stop in between.
//!
//! `OCS_API_TOKEN` adds a fixed key of your own next to the new one, for a script that cannot read the file.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct LocalKey {
    folder: Option<PathBuf>,
    key: String,
    fixed: Option<String>,
    /// The files with this key; they go when the app closes.
    written: Mutex<Vec<PathBuf>>,
}

/// The folder with the settings that OpenAEC tools share with other programs: `%APPDATA%\OpenAEC\<app>`,
/// `~/Library/Application Support/OpenAEC/<app>` or `~/.config/openaec/<app>`, as the crate `openaec-command` has it.
/// `mcp-server/src/desktopKey.ts` and `packaging/docker/runtime/stream.py` look in the same place.
pub fn folder() -> Option<PathBuf> {
    let var = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from);
    let base = if cfg!(windows) {
        var("APPDATA").map(|d| d.join("OpenAEC"))
    } else if cfg!(target_os = "macos") {
        var("HOME").map(|h| h.join("Library/Application Support/OpenAEC"))
    } else {
        var("XDG_CONFIG_HOME").or_else(|| var("HOME").map(|h| h.join(".config"))).map(|d| d.join("openaec"))
    };
    base.map(|d| d.join("open-calc-studio"))
}

fn file(folder: &Path, port: u16) -> PathBuf {
    folder.join(format!("api-{port}.key"))
}

impl LocalKey {
    pub fn new() -> Self {
        Self::with(folder(), std::env::var("OCS_API_TOKEN").ok())
    }

    fn with(folder: Option<PathBuf>, fixed: Option<String>) -> Self {
        let key = rand::random::<[u8; 32]>().iter().map(|b| format!("{b:02x}")).collect();
        Self { folder, key, fixed: fixed.filter(|k| !k.is_empty()), written: Mutex::new(Vec::new()) }
    }

    /// Write the key where a client looks for it. Call this once the port is ours: a second app that cannot get the
    /// port must not replace the key of the first.
    pub fn publish(&self, port: u16) -> std::io::Result<()> {
        let folder = self.folder.as_deref().ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "there is no settings folder"))?;
        std::fs::create_dir_all(folder)?;
        let path = file(folder, port);
        let new = path.with_extension(format!("new-{}", std::process::id()));
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        // On Windows the settings folder itself is the user's own.
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options.open(&new)?.write_all(self.key.as_bytes())?;
        // A virus scanner may hold the old file for a moment.
        let mut moved = std::fs::rename(&new, &path);
        for _ in 0..5 {
            if moved.is_ok() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
            moved = std::fs::rename(&new, &path);
        }
        if moved.is_err() {
            let _ = std::fs::remove_file(&new);
        }
        moved?;
        self.written.lock().unwrap_or_else(|e| e.into_inner()).push(path);
        Ok(())
    }

    /// Whether the `Authorization` header of a request shows a key.
    pub fn accepts(&self, header: Option<&str>) -> bool {
        let Some(shown) = header.and_then(|h| h.strip_prefix("Bearer ")) else { return false };
        same(shown, &self.key) || self.fixed.as_deref().is_some_and(|fixed| same(shown, fixed))
    }

    #[cfg(test)]
    pub fn header(&self) -> String {
        format!("Bearer {}", self.key)
    }

    /// What a caller without the key reads.
    pub fn refusal(&self, port: u16) -> String {
        let place = self.folder.as_deref().map_or_else(|| "the settings folder".into(), |f| file(f, port).display().to_string());
        format!("Send the header `Authorization: Bearer <key>`. The key is new at every start of the app and is in {place}. An AI assistant that was connected before the app was updated: restart it. If that does not help, set OCS_API_KEY_DIR for its MCP server to the folder of that file.")
    }

    /// Take the key files away again. A file that another app wrote in the meantime stays.
    pub fn forget(&self) {
        for path in self.written.lock().unwrap_or_else(|e| e.into_inner()).drain(..) {
            if std::fs::read_to_string(&path).is_ok_and(|key| key == self.key) {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

/// Compare without telling by the time it takes how much was right.
fn same(shown: &str, key: &str) -> bool {
    shown.len() == key.len() && shown.bytes().zip(key.bytes()).fold(0, |wrong, (a, b)| wrong | (a ^ b)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ocs-key-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn only_the_key_in_the_file_opens_the_app() {
        let dir = dir("file");
        let app = LocalKey::with(Some(dir.clone()), None);
        app.publish(9742).unwrap();
        let key = std::fs::read_to_string(dir.join("api-9742.key")).unwrap();
        assert_eq!(key.len(), 64);
        assert!(app.accepts(Some(&format!("Bearer {key}"))));
        for wrong in [None, Some(""), Some("Bearer "), Some(key.as_str()), Some("Bearer 0"), Some(&format!("Bearer {key}0"))] {
            assert!(!app.accepts(wrong), "{wrong:?}");
        }
        assert!(app.refusal(9742).contains("api-9742.key") && !app.refusal(9742).contains(&key));
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&std::fs::metadata(dir.join("api-9742.key")).unwrap().permissions()) & 0o777, 0o600);

        // The next start has another key, and the old one no longer works.
        let next = LocalKey::with(Some(dir.clone()), None);
        next.publish(9742).unwrap();
        assert!(!next.accepts(Some(&format!("Bearer {key}"))));
        // The first app closes late: the key of the second stays.
        app.forget();
        assert!(dir.join("api-9742.key").is_file());
        next.forget();
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_key_of_your_own_works_next_to_the_new_one() {
        let dir = dir("fixed");
        let app = LocalKey::with(Some(dir.clone()), Some("mine".into()));
        app.publish(1).unwrap();
        let key = std::fs::read_to_string(dir.join("api-1.key")).unwrap();
        assert!(app.accepts(Some("Bearer mine")) && app.accepts(Some(&format!("Bearer {key}"))));
        assert!(!LocalKey::with(None, Some(String::new())).accepts(Some("Bearer ")));
        assert!(LocalKey::with(None, None).publish(1).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
