const SOUND_FILES: Record<string, string> = {
  stone1: "/sounds/stone1.wav",
  stone2: "/sounds/stone2.wav",
  stone3: "/sounds/stone3.wav",
  stone4: "/sounds/stone4.wav",
  stone5: "/sounds/stone5.wav",
  capture: "/sounds/capturing.wav",
  countdown: "/sounds/countdownbeep.wav",
  min_time: "/sounds/boing.wav",
  feedback_best: "/sounds/feedback_best.wav",
  feedback_brilliant: "/sounds/feedback_brilliant.wav",
  feedback_divine: "/sounds/feedback_divine.wav",
  feedback_combo: "/sounds/feedback_combo.wav",
  feedback_combo_1: "/sounds/feedback_combo_1.wav",
  feedback_combo_2: "/sounds/feedback_combo_2.wav",
  feedback_combo_3: "/sounds/feedback_combo_3.wav",
  feedback_combo_4: "/sounds/feedback_combo_4.wav",
  feedback_combo_5: "/sounds/feedback_combo_5.wav",
  feedback_blunder: "/sounds/feedback_blunder.wav",
};

export type SoundName =
  | "stone"
  | "capture"
  | "countdown"
  | "min_time"
  | "feedback_best"
  | "feedback_brilliant"
  | "feedback_divine"
  | "feedback_combo"
  | "feedback_combo_1"
  | "feedback_combo_2"
  | "feedback_combo_3"
  | "feedback_combo_4"
  | "feedback_combo_5"
  | "feedback_blunder";

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const tid = setTimeout(() => resolve(null), ms);
    promise
      .then((val) => {
        clearTimeout(tid);
        resolve(val);
      })
      .catch(() => {
        clearTimeout(tid);
        resolve(null);
      });
  });
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private rawBytes = new Map<string, ArrayBuffer>();
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private unlockBound = false;
  private needsReset = false;
  private lastKnownTime = 0;
  private lastPlayStamp = 0;
  private stallStrikes = 0;

  constructor() {
    this.bindUnlockListeners();
  }

  private bindUnlockListeners() {
    if (this.unlockBound || typeof window === "undefined") return;
    this.unlockBound = true;

    const onUserGesture = () => {
      // Recreate wedged/stalled AudioContext strictly inside a user gesture so WKWebView allows it to run.
      if (this.needsReset || !this.ctx || (this.ctx.state as string) === "closed") {
        this.needsReset = false;
        this.stallStrikes = 0;
        this.resetContext();
      }
      const ctx = this.ctx;
      if (!ctx) return;
      const st = ctx.state as string;
      if (st === "suspended" || st === "interrupted") {
        void ctx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer on first unlock / recovery to wake WKWebView's CoreAudio graph.
      try {
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        /* ignore */
      }
    };

    window.addEventListener("pointerdown", onUserGesture, { passive: true, capture: true });
    window.addEventListener("keydown", onUserGesture, { passive: true, capture: true });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && this.ctx) {
        const st = this.ctx.state as string;
        if (st === "suspended" || st === "interrupted") {
          void this.ctx.resume().catch(() => {});
        }
      }
    });
  }

  private createContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.buffers.clear();
      this.loading.clear();
      this.lastKnownTime = ctx.currentTime;
      this.lastPlayStamp = 0;
      this.stallStrikes = 0;
      ctx.onstatechange = () => {
        const st = ctx.state as string;
        if (st === "interrupted") {
          void ctx.resume().catch(() => {});
        }
      };
      return ctx;
    } catch {
      return null;
    }
  }

  private resetContext(): AudioContext | null {
    if (this.ctx) {
      try {
        this.ctx.onstatechange = null;
        if ((this.ctx.state as string) !== "closed") {
          void this.ctx.close().catch(() => {});
        }
      } catch {
        /* ignore */
      }
      this.ctx = null;
    }
    this.buffers.clear();
    this.loading.clear();
    return this.createContext();
  }

  /** Detect macOS WKWebView's "running but frozen currentTime" bug (e.g. after Bluetooth/AirPods switch or sleep). */
  private checkForStall(ctx: AudioContext): boolean {
    const now = performance.now();
    if (this.lastPlayStamp > 0 && now - this.lastPlayStamp > 200) {
      if (ctx.currentTime <= this.lastKnownTime + 1e-4) {
        this.stallStrikes += 1;
        if (this.stallStrikes >= 2) {
          this.needsReset = true;
          return true;
        }
      } else {
        this.stallStrikes = 0;
      }
    }
    this.lastKnownTime = ctx.currentTime;
    this.lastPlayStamp = now;
    return false;
  }

  /** Ensure AudioContext is alive and running (handles macOS WKWebView suspended/interrupted/device-switch). */
  private async ensureRunningContext(): Promise<AudioContext | null> {
    this.bindUnlockListeners();
    let ctx = this.ctx;
    if (!ctx || (ctx.state as string) === "closed") {
      ctx = this.createContext();
    }
    if (!ctx) return null;

    if ((ctx.state as string) !== "running") {
      await withTimeout(ctx.resume(), 350);
    }

    if ((ctx.state as string) === "running" && this.checkForStall(ctx)) {
      // Context is reporting "running" but its clock is frozen; reset immediately and also
      // keep `needsReset` armed if WKWebView requires the next user gesture to unlock.
      ctx = this.resetContext();
      if (!ctx) return null;
      await withTimeout(ctx.resume(), 350);
      if ((ctx.state as string) !== "running") {
        this.needsReset = true;
      }
    }

    if ((ctx.state as string) !== "running") {
      // Mark for gesture-based reset on next click/keydown; avoid repeatedly recreating outside gesture.
      this.needsReset = true;
    }
    return ctx;
  }

  private async fetchBytes(key: string): Promise<ArrayBuffer | null> {
    const cached = this.rawBytes.get(key);
    if (cached) return cached;
    const url = SOUND_FILES[key];
    if (!url) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      this.rawBytes.set(key, arr);
      return arr;
    } catch {
      return null;
    }
  }

  private async load(key: string, ctx: AudioContext): Promise<AudioBuffer | null> {
    if (this.buffers.has(key)) return this.buffers.get(key)!;
    if (this.loading.has(key)) return this.loading.get(key)!;

    const p = (async () => {
      const bytes = await this.fetchBytes(key);
      if (!bytes) return null;
      try {
        // decodeAudioData detaches its ArrayBuffer in WebKit, so always pass a copy
        const buf = await ctx.decodeAudioData(bytes.slice(0));
        if (this.ctx === ctx) {
          this.buffers.set(key, buf);
        }
        return buf;
      } catch {
        return null;
      } finally {
        this.loading.delete(key);
      }
    })();

    this.loading.set(key, p);
    return p;
  }

  private playHtmlFallback(key: string, volume: number) {
    const url = SOUND_FILES[key];
    if (!url || typeof Audio === "undefined") return;
    try {
      const el = new Audio(url);
      el.volume = Math.max(0, Math.min(1, volume));
      void el.play().catch(() => {});
    } catch {
      /* ignore */
    }
  }

  private nativeSupported: boolean | null = null;

  private async tryPlayNative(key: string, volume: number): Promise<boolean> {
    if (this.nativeSupported === false) return false;
    const isTauri = Boolean((globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
    if (!isTauri) {
      this.nativeSupported = false;
      return false;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("play_sound_effect", { key, volume });
      this.nativeSupported = true;
      return true;
    } catch {
      this.nativeSupported = false;
      return false;
    }
  }

  async play(name: SoundName, volume = 0.8) {
    const key = name === "stone" ? `stone${Math.floor(Math.random() * 5) + 1}` : name;
    const clampedVol = Math.max(0, Math.min(1, volume));
    if (await this.tryPlayNative(key, clampedVol)) {
      return;
    }
    const ctx = await this.ensureRunningContext();
    if (!ctx || (ctx.state as string) !== "running") {
      this.playHtmlFallback(key, clampedVol);
      return;
    }
    const buf = await this.load(key, ctx);
    if (!buf) {
      this.playHtmlFallback(key, clampedVol);
      return;
    }
    try {
      const source = ctx.createBufferSource();
      source.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = clampedVol;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0);
    } catch {
      this.playHtmlFallback(key, clampedVol);
    }
  }
}

export const soundEngine = new SoundEngine();
