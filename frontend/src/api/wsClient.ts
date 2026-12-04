type EventHandler = (event: string, payload: unknown) => void;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

interface BackendConnection {
  host: string;
  port: number;
  token: string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

class KaTrainWSClient {
  private ws: WebSocket | null = null;
  private reqId = 1;
  private pending = new Map<number, PendingRequest>();
  private eventHandlers = new Set<EventHandler>();
  private statusHandlers = new Set<(connected: boolean) => void>();
  private reconnectTimer: number | null = null;
  private stopped = false;

  onEvent(handler: EventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  onStatus(handler: (connected: boolean) => void): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  private notifyStatus(connected: boolean) {
    for (const h of this.statusHandlers) h(connected);
  }

  private async resolveEndpoint(): Promise<string> {
    if (isTauriRuntime()) {
      const { invoke } = await import("@tauri-apps/api/core");
      const conn = await invoke<BackendConnection>("get_backend_connection");
      return `ws://${conn.host}:${conn.port}/?token=${encodeURIComponent(conn.token)}`;
    }
    const params = new URLSearchParams(window.location.search);
    const wsParam = params.get("ws");
    const tokenParam = params.get("token") || localStorage.getItem("katrain_ws_token") || "dev";
    if (wsParam) {
      return `${wsParam}?token=${encodeURIComponent(tokenParam)}`;
    }
    const port = params.get("port") || "8765";
    return `ws://127.0.0.1:${port}/?token=${encodeURIComponent(tokenParam)}`;
  }

  async connect() {
    this.stopped = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const url = await this.resolveEndpoint();
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.notifyStatus(true);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.id !== undefined && msg.id !== null) {
            const pending = this.pending.get(msg.id);
            if (pending) {
              this.pending.delete(msg.id);
              if (msg.error) pending.reject(new Error(msg.error));
              else pending.resolve(msg.result);
            }
          } else if (msg.event) {
            for (const handler of this.eventHandlers) {
              handler(msg.event, msg.payload);
            }
          }
        } catch (err) {
          console.error("Failed to parse WS message:", err);
        }
      };

      ws.onclose = () => {
        this.notifyStatus(false);
        for (const [, p] of this.pending) {
          p.reject(new Error("WebSocket disconnected"));
        }
        this.pending.clear();
        if (!this.stopped) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 1500);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch (err) {
      console.error("WS connection setup failed:", err);
      this.notifyStatus(false);
      if (!this.stopped) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 2000);
      }
    }
  }

  disconnect() {
    this.stopped = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error("Backend not connected"));
        return;
      }
      const id = this.reqId++;
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

export const wsClient = new KaTrainWSClient();
