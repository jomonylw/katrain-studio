/**
 * Coach speech output.
 *
 * macOS uses the native `/usr/bin/say` engine through a Tauri command (instant, offline, and it
 * exposes every installed voice). Everywhere else — and in a plain browser — we fall back to the
 * Web Speech API, whose voices depend on the OS.
 */

export interface SpeechVoiceInfo {
  name: string;
  locale: string;
  sample?: string;
}

export type SpeechBackend = "native" | "web" | "none";

function isTauri(): boolean {
  return Boolean((globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
}

let backendCache: SpeechBackend | null = null;

export async function detectSpeechBackend(): Promise<SpeechBackend> {
  if (backendCache) return backendCache;
  if (isTauri()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const kind = await invoke<string>("speech_backend");
      backendCache = kind === "native" ? "native" : "web";
      return backendCache;
    } catch {
      /* fall through to web */
    }
  }
  const synth = (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  backendCache = synth ? "web" : "none";
  return backendCache;
}

export async function listSpeechVoices(): Promise<SpeechVoiceInfo[]> {
  const backend = await detectSpeechBackend();
  if (backend === "native") {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const voices = await invoke<SpeechVoiceInfo[]>("list_speech_voices");
      return voices.filter((voice) => /^(zh|en|ja|ko)\b/i.test(voice.locale || ""));
    } catch {
      return [];
    }
  }
  if (backend === "web") {
    return await webVoices();
  }
  return [];
}

function webVoices(): SpeechVoiceInfo[] {
  const synth = (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  if (!synth) return [];
  return synth
    .getVoices()
    .filter((voice) => /^(zh|en|ja|ko)\b/i.test(voice.lang || ""))
    .map((voice) => ({ name: voice.name, locale: voice.lang, sample: voice.default ? "default" : undefined }));
}

/** Wait for the Web Speech voice list to populate (it is async in Chromium). */
async function waitForWebVoices(timeoutMs = 1500): Promise<SpeechVoiceInfo[]> {
  const synth = (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  if (!synth) return [];
  const immediate = webVoices();
  if (immediate.length) return immediate;
  return new Promise((resolve) => {
    const done = () => {
      synth.onvoiceschanged = null;
      clearTimeout(timer);
      resolve(webVoices());
    };
    const timer = setTimeout(done, timeoutMs);
    synth.onvoiceschanged = done;
  });
}

/** Remove emoji/pictographs and variation selectors before a string reaches TTS. */
function stripEmoji(text: string): string {
  return text
    .replace(/[\uFE0F\u200D]/g, "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Strip markup, quotes/brackets (macOS Chinese `say` often skips quoted words), emoji, and separate Go coordinates so Chinese TTS never reads E2/A1 as Pinyin. */
export function prepareSpeechText(text: string, limit = 600): string {
  const cleaned = text
    // macOS `/usr/bin/say` Chinese voices frequently drop/swallow text inside quotation marks
    // or interpret `[[...]]` as embedded speech commands. Strip the delimiters while keeping the words.
    .replace(/[“”‘’"「」『』【】\[\]《》]/g, "")
    .replace(/[*#`|_~<>]/g, " ")
    // macOS Chinese TTS interprets adjacent vowel+tone digits (e.g. "E2" -> é "鹅", "A1" -> ā "啊")
    // as numbered Pinyin. Separating Go coordinates into "E 2" / "Q 16" forces letter-then-number reading.
    .replace(/(?<![A-Za-z0-9])([A-HJ-T])(1[0-9]|[1-9])(?![A-Za-z0-9])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  return stripEmoji(cleaned).slice(0, limit);
}

export interface SpeakOptions {
  voice?: string;
  rate?: number;
  lang?: string;
  /** Resolve callback after the native backend actually finishes speaking (testability hook). */
  onStarted?: () => void;
}

let activeUtterance: SpeechSynthesisUtterance | null = null;

export async function speak(text: string, options: SpeakOptions = {}): Promise<boolean> {
  const prepared = prepareSpeechText(text);
  if (!prepared) return false;
  const backend = await detectSpeechBackend();

  if (backend === "native") {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      options.onStarted?.();
      await invoke("speak_text", { text: prepared, voice: options.voice ?? null, rate: options.rate ?? null });
      return true;
    } catch {
      return false;
    }
  }

  if (backend === "web") {
    const synth = (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
    if (!synth) return false;
    const voices = await waitForWebVoices();
    const utterance = new SpeechSynthesisUtterance(prepared);
    const match =
      (options.voice ? voices.find((voice) => voice.name === options.voice) : undefined) ??
      voices.find((voice) => voice.locale?.startsWith(options.lang ?? "zh"));
    if (match) {
      const all = synth.getVoices();
      const found = all.find((voice) => voice.name === match.name);
      if (found) utterance.voice = found;
      utterance.lang = match.locale;
    } else if (options.lang) {
      utterance.lang = options.lang;
    }
    if (options.rate) utterance.rate = Math.max(0.5, Math.min(2, options.rate / 180));
    synth.cancel();
    activeUtterance = utterance;
    synth.speak(utterance);
    return true;
  }

  return false;
}

export async function stopSpeaking(): Promise<void> {
  const backend = await detectSpeechBackend();
  if (backend === "native") {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("stop_speaking");
    } catch {
      /* ignore */
    }
    return;
  }
  const synth = (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  if (synth) {
    synth.cancel();
    activeUtterance = null;
  }
}

export function isSpeaking(): boolean {
  const synth = (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  return Boolean(synth?.speaking) || activeUtterance !== null;
}
