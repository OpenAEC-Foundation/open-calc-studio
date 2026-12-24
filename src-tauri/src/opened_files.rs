//! Files the user opens from outside the app, by a double-click. They wait here until the page fetches them, so none
//! is lost when the page is not ready yet.

use std::sync::Mutex;

#[derive(Default)]
pub struct OpenedFiles(Mutex<Vec<String>>);

impl OpenedFiles {
    /// The file the app was started with: `C:\path\to\file.ifcCalc` as the first argument.
    pub fn from_args(args: impl Iterator<Item = String>) -> Self {
        let file = args
            .skip(1)
            .take(1)
            .filter(|arg| !arg.starts_with('-') && std::path::Path::new(arg).exists());
        Self(Mutex::new(file.collect()))
    }

    #[cfg(any(target_os = "macos", test))]
    fn push(&self, files: impl Iterator<Item = String>) {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .extend(files);
    }

    fn take(&self) -> Vec<String> {
        std::mem::take(&mut *self.0.lock().unwrap_or_else(|e| e.into_inner()))
    }
}

/// The waiting files, each handed out once.
#[tauri::command]
pub fn take_opened_files(files: tauri::State<'_, OpenedFiles>) -> Vec<String> {
    files.take()
}

/// Keep files for the page and tell it. A page that does not listen yet fetches them when it is ready.
#[cfg(target_os = "macos")]
pub fn add(app: &tauri::AppHandle, paths: impl Iterator<Item = std::path::PathBuf>) {
    use tauri::{Emitter, Manager};
    app.state::<OpenedFiles>()
        .push(paths.map(|path| path.to_string_lossy().into_owned()));
    let _ = app.emit("file-association-open", ());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_opened_file_is_handed_out_once() {
        let file = std::env::temp_dir().join(format!("ocs-opened-{}.ifcCalc", std::process::id()));
        std::fs::write(&file, "{}").unwrap();
        let path = file.to_string_lossy().into_owned();
        let args = |arg: &str| ["app".to_string(), arg.to_string()].into_iter();

        let opened = OpenedFiles::from_args(args(&path));
        opened.push(["next.ifcCalc".to_string()].into_iter());
        assert_eq!(opened.take(), [path, "next.ifcCalc".to_string()]);
        assert!(opened.take().is_empty());

        assert!(OpenedFiles::from_args(args("--flag")).take().is_empty());
        assert!(OpenedFiles::from_args(args("no-such-file.ifcCalc"))
            .take()
            .is_empty());
        assert!(OpenedFiles::from_args(["app".to_string()].into_iter())
            .take()
            .is_empty());
        std::fs::remove_file(file).unwrap();
    }
}
