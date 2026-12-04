//! Text-to-speech via the OS voice engine.
//!
//! macOS has `/usr/bin/say`, which is instant, offline and exposes every installed voice
//! (176 on this machine, 19 of them Chinese). Other platforms get `Err("unsupported-platform")`
//! and the frontend falls back to the Web Speech API.
//!
//! Arguments are always passed through `Command::arg`, never interpolated into a shell string.

use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

fn is_locale_token(token: &str) -> bool {
    let bytes = token.as_bytes();
    if bytes.len() < 5 || bytes.get(2) != Some(&b'_') {
        return false;
    }
    token
        .split('_')
        .all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric()))
}

/// Parse one line of `say -v ?` into `(full voice name, locale, sample)`.
///
/// `say` prints names with spaces and parentheses, e.g.
/// `Eddy (中文（中国大陆）)   zh_CN   # 你好！我叫Eddy。`. Older code took only the first word,
/// so every Chinese voice whose name contained a locale annotation was passed to `-v` as its
/// English homonym (Eddy -> en_US Eddy) and read Chinese badly. The name is everything before
/// the trailing locale token, not just the first word.
fn parse_voice_line(line: &str) -> Option<(String, String, String)> {
    let (head, sample) = line.split_once('#')?;
    let head = head.trim();
    let locale = head
        .split_whitespace()
        .find(|token| is_locale_token(token))
        .unwrap_or("en_US");
    let name = head
        .rsplit_once(locale)
        .map(|(left, _)| left.trim())
        .filter(|value| !value.is_empty())
        .unwrap_or(head);
    Some((name.to_string(), locale.to_string(), sample.trim().to_string()))
}

/// Hard cap so a runaway reply can never feed an unbounded string to the OS voice.
const MAX_TEXT_LEN: usize = 600;
const DEFAULT_RATE: f32 = 180.0;
const MIN_RATE: f32 = 90.0;
const MAX_RATE: f32 = 320.0;

#[derive(Clone, Default)]
pub struct SpeechState {
    child: Arc<Mutex<Option<Child>>>,
}

/// Emoji ranges that read badly (or not at all) in OS voices. Variation selectors
/// and ZWJ are removed first so multi-codepoint emoji collapse cleanly.
fn is_emoji(c: char) -> bool {
    matches!(c as u32,
        0x1F000..=0x1FAFF
        | 0x2600..=0x27BF
        | 0x2B00..=0x2BFF
    )
}

fn sanitize(text: &str) -> String {
    // Strip quotes/brackets (macOS Chinese `say` often swallows quoted words or parses `[[...]]`
    // as embedded speech commands) and characters that read badly aloud, keeping the inner words.
    let cleaned: String = text
        .chars()
        .filter(|c| {
            !matches!(
                *c,
                '\u{FE0F}'
                    | '\u{200D}'
                    | '“'
                    | '”'
                    | '‘'
                    | '’'
                    | '"'
                    | '「'
                    | '」'
                    | '『'
                    | '』'
                    | '【'
                    | '】'
                    | '['
                    | ']'
                    | '《'
                    | '》'
            )
        })
        .map(|c| match c {
            '*' | '#' | '`' | '|' | '_' | '~' | '>' | '<' => ' ',
            '\n' | '\r' | '\t' => ' ',
            other if is_emoji(other) => ' ',
            other => other,
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(MAX_TEXT_LEN).collect()
}

fn clamp_rate(rate: Option<f32>) -> f32 {
    match rate {
        Some(value) if value.is_finite() => value.clamp(MIN_RATE, MAX_RATE),
        _ => DEFAULT_RATE,
    }
}

/// Installed voices as `(name, locale, sample)`; only the ones usable for speech.
pub fn list_voices() -> Result<Vec<(String, String, String)>, String> {
    if !cfg!(target_os = "macos") {
        return Err("unsupported-platform".into());
    }
    let output = Command::new("/usr/bin/say")
        .arg("-v")
        .arg("?")
        .output()
        .map_err(|err| format!("failed to list voices: {err}"))?;
    if !output.status.success() {
        return Err("failed to list voices".into());
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut voices = Vec::new();
    for line in text.lines() {
        if let Some((name, locale, sample)) = parse_voice_line(line) {
            voices.push((name, locale, sample));
        }
    }
    voices.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
    Ok(voices)
}

impl SpeechState {
    pub fn new() -> Self {
        Self::default()
    }

    fn stop_locked(&self) {
        let mut child_opt = {
            let mut guard = self.child.lock().unwrap_or_else(|e| e.into_inner());
            guard.take()
        };
        if let Some(ref mut child) = child_opt {
            // A POSIX `kill` only stops `say` from producing more audio; any buffer already
            // handed to CoreAudio keeps playing, which is why "停止" could leave the voice
            // running to the end of the utterance. SIGINT makes `say` tear down its audio
            // output as well. Wait briefly and reap the process so CoreAudio is cleanly
            // released and no zombie `/usr/bin/say` processes accumulate.
            let pid = i32::try_from(child.id()).unwrap_or(i32::MAX);
            let _ = unsafe { libc::kill(pid, libc::SIGINT) };
            let mut exited = false;
            for _ in 0..10 {
                if matches!(child.try_wait(), Ok(Some(_))) {
                    exited = true;
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(15));
            }
            if !exited {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }

    /// Speak `text`, interrupting whatever is currently being spoken.
    ///
    /// Unlike the old fire-and-forget version this waits for `say` to exit and reports a
    /// non-zero status. An invalid voice name used to look like success to the frontend while
    /// producing no audio at all, which made "automatic speech is broken" impossible to
    /// diagnose.
    pub fn speak(&self, text: String, voice: Option<String>, rate: Option<f32>) -> Result<(), String> {
        if !cfg!(target_os = "macos") {
            return Err("unsupported-platform".into());
        }
        let cleaned = sanitize(&text);
        if cleaned.trim().is_empty() {
            return Err("empty-text".into());
        }

        let mut cmd = Command::new("/usr/bin/say");
        cmd.arg("-r").arg(clamp_rate(rate).round().to_string());
        let selected_voice = voice.filter(|v| !v.trim().is_empty());
        if let Some(name) = &selected_voice {
            cmd.arg("-v").arg(name);
        }
        cmd.arg("--").arg(&cleaned);
        cmd.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        self.stop_locked();

        // Wait for completion so the caller knows when the speech actually ended and whether
        // `say` accepted the voice. Only the child handle needs the mutex (for `stop`).
        let child = cmd
            .spawn()
            .map_err(|err| format!("failed to start speech: {err}"))?;
        let child_id = child.id();
        {
            let mut guard = self.child.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(child);
        }
        // `spawn_blocking` keeps the UI thread free. Wait for the child through a scoped lock so
        // `stop()` can reach the same handle and signal it while this worker is waiting.
        let status = loop {
            let mut guard = self.child.lock().unwrap_or_else(|e| e.into_inner());
            if guard.as_ref().map(|c| c.id()) != Some(child_id) {
                // stop() took the handle; treat the utterance as interrupted.
                return Err("speech-interrupted".to_string());
            }
            let outcome = guard.as_mut().and_then(|child| child.try_wait().ok());
            match outcome {
                Some(Some(status)) => break status,
                Some(None) => {
                    drop(guard);
                    std::thread::sleep(std::time::Duration::from_millis(20));
                }
                None => return Err("speech-interrupted".to_string()),
            }
        };
        {
            let mut guard = self.child.lock().unwrap_or_else(|e| e.into_inner());
            if guard.as_ref().map(|c| c.id()) == Some(child_id) {
                *guard = None;
            }
        }
        if !status.success() {
            return Err(match selected_voice {
                Some(name) => format!("say-failed: {name}"),
                None => "say-failed: system voice".to_string(),
            });
        }
        Ok(())
    }

    pub fn stop(&self) {
        self.stop_locked();
    }

    pub fn is_supported() -> bool {
        cfg!(target_os = "macos")
    }
}

/// Read the whole stdout of a child command (kept for future diagnostics).
#[allow(dead_code)]
fn read_lines(child: &mut Child) -> Vec<String> {
    let Some(stdout) = child.stdout.take() else {
        return Vec::new();
    };
    BufReader::new(stdout)
        .lines()
        .map_while(Result::ok)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_full_voice_names_with_locale_annotation() {
        let (name, locale, sample) = parse_voice_line(
            "Eddy (中文（中国大陆）)     zh_CN    # 你好！我叫Eddy。",
        )
        .expect("voice line should parse");
        assert_eq!(name, "Eddy (中文（中国大陆）)");
        assert_eq!(locale, "zh_CN");
        assert_eq!(sample, "你好！我叫Eddy。");
    }

    #[test]
    fn parse_plain_voice_names() {
        let (name, locale, _) =
            parse_voice_line("Tingting            zh_CN    # 你好！我叫婷婷。").unwrap();
        assert_eq!(name, "Tingting");
        assert_eq!(locale, "zh_CN");
    }

    #[test]
    fn list_voices_keeps_chinese_names_unique() {
        if !SpeechState::is_supported() {
            return;
        }
        let voices = list_voices().expect("voices should be readable on macOS");
        let chinese: Vec<&String> = voices
            .iter()
            .filter(|(_, locale, _)| locale.starts_with("zh"))
            .map(|(name, _, _)| name)
            .collect();
        assert!(chinese.len() >= 10, "expected the installed Chinese voices");
        let unique: std::collections::HashSet<&String> = chinese.iter().copied().collect();
        assert_eq!(unique.len(), chinese.len(), "Chinese voice names must be unique");
        assert!(
            chinese.iter().any(|name| name.contains('(')),
            "locale-annotated names must be preserved"
        );
    }

    #[test]
    fn sanitize_strips_markdown_and_symbols() {
        assert_eq!(sanitize("**这手**亏 `9.4` 目"), "这手 亏 9.4 目");
    }

    #[test]
    fn sanitize_collapses_whitespace() {
        assert_eq!(sanitize("第一行\n第二行\t 第三"), "第一行 第二行 第三");
    }

    #[test]
    fn sanitize_strips_emoji() {
        assert_eq!(sanitize("好手 👍🎉 继续"), "好手 继续");
        assert_eq!(sanitize("黑棋❤️不错"), "黑棋 不错");
    }

    #[test]
    fn sanitize_clamps_length() {
        let long = "目".repeat(MAX_TEXT_LEN + 400);
        assert_eq!(sanitize(&long).chars().count(), MAX_TEXT_LEN);
    }

    #[test]
    fn sanitize_keeps_blank_blank() {
        assert_eq!(sanitize("   \n\t "), "");
    }

    #[test]
    fn rate_is_clamped() {
        assert_eq!(clamp_rate(Some(10.0)), MIN_RATE);
        assert_eq!(clamp_rate(Some(9999.0)), MAX_RATE);
        assert_eq!(clamp_rate(Some(200.0)), 200.0);
    }

    #[test]
    fn rate_defaults_when_missing_or_invalid() {
        assert_eq!(clamp_rate(None), DEFAULT_RATE);
        assert_eq!(clamp_rate(Some(f32::NAN)), DEFAULT_RATE);
    }

    #[test]
    fn empty_text_is_rejected_before_spawning() {
        let state = SpeechState::new();
        assert_eq!(state.speak("   ".into(), None, None), Err("empty-text".to_string()));
    }

    #[test]
    fn list_voices_reports_chinese_entries() {
        if !SpeechState::is_supported() {
            return;
        }
        let voices = list_voices().expect("voices should be readable on macOS");
        assert!(!voices.is_empty());
        assert!(voices.iter().any(|(_, locale, _)| locale.starts_with("zh")));
    }
}
