use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

#[derive(Clone, Serialize)]
pub struct BackendConnection {
    pub host: String,
    pub port: u16,
    pub token: String,
}

pub struct SidecarState {
    pub child: Mutex<Option<Child>>,
    pub connection: Mutex<Option<BackendConnection>>,
}

impl SidecarState {
    pub fn new() -> Self {
        Self {
            child: Mutex::new(None),
            connection: Mutex::new(None),
        }
    }

    pub fn spawn_python_backend(&self) -> Result<BackendConnection, String> {
        let mut conn_guard = self.connection.lock().map_err(|e| e.to_string())?;
        if let Some(existing) = conn_guard.as_ref() {
            return Ok(existing.clone());
        }

        let mut cmd = if let Some(sidecar_path) = Self::find_bundled_sidecar() {
            Command::new(sidecar_path)
        } else {
            let python_bin = std::env::var("KATRAIN_PYTHON").unwrap_or_else(|_| "python3".to_string());
            let mut c = Command::new(&python_bin);
            c.args(["-m", "katrain.server.app"]);
            if let Ok(cwd) = std::env::current_dir() {
                if cwd.ends_with("src-tauri") {
                    if let Some(parent) = cwd.parent() {
                        c.current_dir(parent);
                    }
                }
            }
            c
        };

        cmd.arg("--watch-stdin")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());

        let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn KaTrain backend: {e}"))?;
        let stdout = child.stdout.take().ok_or("Missing stdout on Python backend")?;
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        reader
            .read_line(&mut line)
            .map_err(|e| format!("Failed to read backend handshake: {e}"))?;

        let parsed: serde_json::Value =
            serde_json::from_str(line.trim()).map_err(|e| format!("Invalid handshake JSON '{line}': {e}"))?;

        let conn = BackendConnection {
            host: parsed["host"].as_str().unwrap_or("127.0.0.1").to_string(),
            port: parsed["port"].as_u64().ok_or("Missing port in handshake")? as u16,
            token: parsed["token"].as_str().unwrap_or("").to_string(),
        };

        *self.child.lock().map_err(|e| e.to_string())? = Some(child);
        *conn_guard = Some(conn.clone());
        Ok(conn)
    }

    fn find_bundled_sidecar() -> Option<std::path::PathBuf> {
        if std::env::var("KATRAIN_USE_PYTHON_DEV").is_ok() {
            return None;
        }
        let exe = std::env::current_exe().ok()?;
        let dir = exe.parent()?;
        #[cfg(target_os = "windows")]
        let candidate = dir.join("katrain-server.exe");
        #[cfg(not(target_os = "windows"))]
        let candidate = dir.join("katrain-server");
        if candidate.is_file() {
            Some(candidate)
        } else {
            None
        }
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}
