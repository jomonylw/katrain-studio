//! Native macOS sound-effect playback via `/usr/bin/afplay`.
//!
//! macOS WKWebView's GPU audio process frequently drops its CoreAudio output stream after the
//! app sits in the background, enters App Nap, sleeps, or switches Bluetooth audio devices —
//! leaving WebAudio (`AudioContext`) and `<audio>` permanently silent until the app restarts.
//! Playing short bundled `.wav` effects directly through `/usr/bin/afplay` bypasses WKWebView
//! audio completely and stays 100% reliable across sleep/background cycles.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

fn sound_filename(key: &str) -> Option<&'static str> {
    match key {
        "stone1" => Some("stone1.wav"),
        "stone2" => Some("stone2.wav"),
        "stone3" => Some("stone3.wav"),
        "stone4" => Some("stone4.wav"),
        "stone5" => Some("stone5.wav"),
        "capture" => Some("capturing.wav"),
        "countdown" => Some("countdownbeep.wav"),
        "min_time" => Some("boing.wav"),
        "feedback_best" => Some("feedback_best.wav"),
        "feedback_brilliant" => Some("feedback_brilliant.wav"),
        "feedback_divine" => Some("feedback_divine.wav"),
        "feedback_combo" => Some("feedback_combo.wav"),
        "feedback_combo_1" => Some("feedback_combo_1.wav"),
        "feedback_combo_2" => Some("feedback_combo_2.wav"),
        "feedback_combo_3" => Some("feedback_combo_3.wav"),
        "feedback_combo_4" => Some("feedback_combo_4.wav"),
        "feedback_combo_5" => Some("feedback_combo_5.wav"),
        "feedback_blunder" => Some("feedback_blunder.wav"),
        _ => None,
    }
}

fn resolve_sound_path(resource_dir: Option<&Path>, filename: &str) -> Option<PathBuf> {
    if let Some(dir) = resource_dir {
        let bundled = dir.join("sounds").join(filename);
        if bundled.is_file() {
            return Some(bundled);
        }
    }
    // Dev mode fallback relative to CARGO_MANIFEST_DIR (`src-tauri`) or CWD.
    let manifest_candidate = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../frontend/public/sounds")
        .join(filename);
    if manifest_candidate.is_file() {
        return Some(manifest_candidate);
    }
    let cwd_candidate = PathBuf::from("frontend/public/sounds").join(filename);
    if cwd_candidate.is_file() {
        return Some(cwd_candidate);
    }
    None
}

pub fn play_native(key: &str, volume: f32, resource_dir: Option<&Path>) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Err("unsupported-platform".into());
    }
    let filename = sound_filename(key).ok_or_else(|| format!("unknown-sound: {key}"))?;
    let path = resolve_sound_path(resource_dir, filename)
        .ok_or_else(|| format!("sound-file-not-found: {filename}"))?;
    let vol = if volume.is_finite() {
        volume.clamp(0.0, 1.0)
    } else {
        0.8
    };
    let vol_str = format!("{vol:.2}");

    // Spawn and reap on a lightweight background thread so concurrent stone sounds overlap
    // cleanly without blocking Tauri IPC or leaving zombie `afplay` processes.
    std::thread::spawn(move || {
        let _ = Command::new("/usr/bin/afplay")
            .arg("-v")
            .arg(&vol_str)
            .arg(&path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_known_sound_keys_and_rejects_unknown() {
        assert_eq!(sound_filename("stone1"), Some("stone1.wav"));
        assert_eq!(sound_filename("capture"), Some("capturing.wav"));
        assert_eq!(sound_filename("countdown"), Some("countdownbeep.wav"));
        assert_eq!(sound_filename("min_time"), Some("boing.wav"));
        assert_eq!(sound_filename("../etc/passwd"), None);
    }

    #[test]
    fn resolves_dev_sound_files() {
        assert!(resolve_sound_path(None, "stone1.wav").is_some());
        assert!(resolve_sound_path(None, "capturing.wav").is_some());
    }
}
