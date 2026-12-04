mod sfx;
mod sidecar;
mod speech;

use std::sync::Arc;

use sidecar::{BackendConnection, SidecarState};
use speech::SpeechState;
use tauri::{Manager, RunEvent};

#[derive(serde::Serialize)]
struct SpeechVoice {
    name: String,
    locale: String,
    sample: String,
}

#[tauri::command]
fn get_backend_connection(state: tauri::State<'_, SidecarState>) -> Result<BackendConnection, String> {
    state.spawn_python_backend()
}

/// Which TTS backend this build should use ("native" on macOS, "web" elsewhere).
#[tauri::command]
fn speech_backend() -> &'static str {
    if SpeechState::is_supported() {
        "native"
    } else {
        "web"
    }
}

#[tauri::command]
fn list_speech_voices() -> Result<Vec<SpeechVoice>, String> {
    speech::list_voices().map(|voices| {
        voices
            .into_iter()
            .map(|(name, locale, sample)| SpeechVoice { name, locale, sample })
            .collect()
    })
}

#[tauri::command]
async fn speak_text(
    text: String,
    voice: Option<String>,
    rate: Option<f32>,
    state: tauri::State<'_, Arc<SpeechState>>,
) -> Result<(), String> {
    let state: Arc<SpeechState> = state.inner().clone();
    // Run the blocking `say` process on a worker thread. A synchronous Tauri command holds the
    // main thread, so waiting here for a 30-second utterance froze the whole window: the user
    // got the macOS spinning wait cursor and could not click anything until speech ended.
    tauri::async_runtime::spawn_blocking(move || state.speak(text, voice, rate))
        .await
        .map_err(|err| format!("speech task failed: {err}"))?
}

#[tauri::command]
fn stop_speaking(state: tauri::State<'_, Arc<SpeechState>>) {
    state.stop();
}

#[tauri::command]
fn play_sound_effect(app: tauri::AppHandle, key: String, volume: Option<f32>) -> Result<(), String> {
    let res_dir = app.path().resource_dir().ok();
    sfx::play_native(&key, volume.unwrap_or(0.8), res_dir.as_deref())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let sidecar_state = SidecarState::new();
    if let Err(err) = sidecar_state.spawn_python_backend() {
        eprintln!("Warning: initial Python backend spawn failed: {err}");
    }

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .manage(sidecar_state)
        .manage(Arc::new(SpeechState::new()))
        .invoke_handler(tauri::generate_handler![
            get_backend_connection,
            speech_backend,
            list_speech_voices,
            speak_text,
            stop_speaking,
            play_sound_effect
        ])
        .build(tauri::generate_context!())
        .expect("error while building KaTrain Studio");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<SidecarState>() {
                state.shutdown();
            }
            if let Some(state) = app_handle.try_state::<Arc<SpeechState>>() {
                state.stop();
            }
        }
    });
}
