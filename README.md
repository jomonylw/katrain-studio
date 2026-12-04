# KaTrain Studio

**A modern Go training studio: KataGo analysis, human-like opponents, and an AI coach that explains the move instead of just scoring it.**

![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f)
![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111)
![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-000000?logo=apple&logoColor=white)

<p align="center">
  <b>English</b> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.zh-TW.md">繁體中文</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <img src="screenshot/screenshot.png" alt="KaTrain Studio: a 9x9 game with the analysis board, win-rate chart, move tree and the AI coach panel" width="900">
</p>

## Why KaTrain Studio

KaTrain Studio rebuilds the classic KaTrain experience as a **Tauri 2 desktop app** around a headless Python core. The board, the analysis and the SGF tooling are still there — what changes is the review loop: every costly move can become a short lesson, a variation you can watch, or a puzzle you meet again later.

- **A coach, not a scoreboard.** An LLM works on top of KataGo's evidence (points lost, win rate, ownership, tactics) and speaks in your language. It can ask first, mark the board silently, or comment live.
- **Opponents that feel human.** Play calibrated ranks from 20 kyu to 3 dan, jump to full-strength KataGo, or switch on the Human SL model with 20 kyu–9 dan and four historical pro-era styles.
- **Local-first by default.** Games, reviews, coach memory, achievements and puzzle progress live in `~/.katrain/` and never leave your machine. Only the AI coach talks to the LLM endpoint you configure — turn it off and no request is made.
- **Practice, not just review.** Turn blunders into puzzles scheduled with SM-2, replay the best line, retry the move, and keep a career profile that tracks how you improve.
- **A real desktop app.** Native window, file dialogs, offline speech, local fonts, bundled KataGo and bundled neural networks — the app is usable without a network connection.

## Features

### Analysis and review

- Full-game KataGo analysis with win rate, score lead, ownership, candidate moves and principal variations.
- A branching move tree, evaluation graph, and one-click navigation to the next mistake or the biggest swing.
- Game report with per-player accuracy, point-loss distribution and the biggest mistakes — click any mistake to jump straight to the board position.
- Detailed score breakdown, including dead stones and territory, instead of a single opaque number.
- Re-analyze a whole game, request deeper analysis on one position, or keep continuous analysis running while you explore.

### Play and training

- 9×9, 13×13, 19×19 or a custom board size; komi, handicap (0–9) and six rulesets (Japanese, Chinese, Korean, AGA, Tromp-Taylor, New Zealand).
- Calibrated AI strength from 20 kyu to 3 dan plus full-strength KataGo; the Human SL model adds human-like play from 20 kyu to 9 dan and **four pro-era styles** (1914, 1950, 1995, 2023).
- **Teaching mode:** when the student side loses enough points, the move is undone automatically and the coach explains why.
- Instant feedback on mistakes with a retry option, so a bad move becomes a second attempt instead of a lost game.
- Timers with byo-yomi, stone and countdown sounds, pause and resume.
- Tsumego frame generation (F10) and a puzzle bank with spaced repetition.
- Import and export SGF, auto-save every game, and resume a review exactly where you left it.

### AI coach

- Any **OpenAI-compatible** endpoint: DeepSeek, a local gateway, or your own server. Separate quick and deep models, streaming replies, connection test and model list.
- **Six personas:** patient mentor, rigorous pro, strict coach, roast buddy, humorous sparring partner and zen observer.
- **Four modes:** off, mark only (board marks, no words), brief first (Socratic), and instant comment.
- Sensitivity control with live thresholds: the settings page shows the real point loss needed to mark or speak at your current sensitivity.
- Ask about any point with `Alt` + click, double-click or right-click, `?` on hover, or the “ask” button on a candidate move.
- **Socratic loop:** question → guess the point → up to two hints → reveal the best move → replay the move.
- “What is it threatening?” intent cards after the opponent moves.
- **Demo mode:** play out a six-move variation on the board with play/pause/step controls, then undo and try again.
- Free-form chat where the model can call read-only tools to check variations.
- Voice output through native macOS speech or the Web Speech API.
- Coach profile: life-and-death / fighting / global judgment / endgame radar, recent trend, three actionable suggestions, and a 1080×1350 shareable game report image.

### Progress and data

- Game history with autosave, review state and coach session attached to each game.
- **Achievements:** 12 progressive tracks (74 tiers), 10 standalone milestones, 6 rarity tiers, 10 career titles driven by achievement points, and a hall of fame that jumps back to the move.
- One-click **zip backup and restore** covering history, coach memory, achievements and puzzle progress.
- Everything is stored locally under `~/.katrain/`, so backups and removal are always in your hands.

### Interface

- Four hand-tuned board themes (Shin-Kaya, Warm Walnut, Soft Bamboo, Midnight Slate) plus a colour-blind-friendly evaluation palette.
- Command palette (`Ctrl/Cmd + K`), Zen mode (`F12` or `` ` ``), and shortcuts from `F2` to `F10` for report, re-analysis, settings and tsumego.
- Eleven UI languages: English, 简体中文, 繁體中文, 日本語, 한국어, Deutsch, Español, Français, Русский, Türkçe, Українська.
- Native window, file dialogs and offline resources via Tauri 2 — no browser tab required.

## Tech stack

| Layer | What it uses |
| --- | --- |
| Desktop shell | Tauri 2 (Rust), native dialogs, store, HTTP scope |
| UI | React 19, TypeScript 5.9, Vite 7, Tailwind CSS 4, Radix UI primitives, Zustand 5 |
| Core | Python 3.11–3.13, asyncio WebSocket JSON-RPC, `pysgf` |
| Engine | KataGo (OpenCL / Metal builds bundled), `b10c384h6nbttflrs` and `b18c384nbt-humanv0` networks |
| Packaging | PyInstaller sidecar + Tauri bundler, `.app` and `.dmg` |

## Quick start

### Requirements

- Python **3.11–3.13** and [uv](https://docs.astral.sh/uv/)
- Node.js 20+ and **pnpm 9.15.4** (`corepack enable` picks up the pinned version)
- Rust stable with Cargo (for the desktop shell)
- macOS for the packaged `.app` / `.dmg`; the Python core and UI also run on Windows and Linux

### Run from source

```bash
git clone https://github.com/jomonylw/katrain-studio.git
cd katrain-studio

uv sync
pnpm --dir frontend install
pnpm --dir frontend tauri:dev
```

### Build the macOS app

```bash
bash scripts/build_package.sh
# artefacts: dist/KaTrain Studio.app and dist/KaTrain Studio_1.20.0_aarch64.dmg
```

The script builds the Python sidecar with PyInstaller, builds the React frontend, then bundles both with Tauri.

## Configuration

- **In the app:** `F8` engine and models, `F7` AI strategies, `F6` teaching thresholds, and the **AI Coach** tab for endpoint, key, models, persona and mode. Settings are stored by the Tauri store plugin and survive restarts.
- **LLM credentials:** copy `llm.config.example` to `llm.config` (git-ignored) and fill in your endpoint and key. The backend also accepts `KATRAIN_LLM_CONFIG` to point at another file.
- **Local data:** `~/.katrain/` contains history, coach memory, achievements, puzzles and settings-adjacent state.

## Project layout

```text
katrain/              Python core and headless server
  core/               game logic, KataGo bridge, coach rules and evidence
  server/             WebSocket JSON-RPC controller, history, achievements, puzzles
  KataGo/             bundled engine binaries and analysis configs
  models/             bundled neural networks (offline play)
frontend/             React 19 UI
  src/components/     board, coach, sidebar, modals, layout
  src/stores/         game state, settings, coach session
  src/locales/        11 UI translations
src-tauri/            Tauri 2 host, Rust commands (speech, dialogs)
spec/                 PyInstaller build definition
scripts/              packaging entry point (build_package.sh)
```

Only the files needed to build and run the app are published; design notes, tests and developer probes stay local.

## Credits and license

KaTrain Studio is an independent derivative of [KaTrain](https://github.com/sanderland/katrain) by **Sander Land**, and it would not exist without [KataGo](https://github.com/lightvector/KataGo) by **David J. Wu** and the KataGo distributed-training community. Bundled fonts are Noto Sans CJK. Upstream projects and models keep their own licenses; this repository's original code is released under the [MIT License](LICENSE).

KaTrain Studio is not affiliated with or endorsed by the upstream KaTrain project.


