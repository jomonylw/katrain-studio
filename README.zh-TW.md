# KaTrain Studio

**現代圍棋訓練室：KataGo 分析、人類棋風的 AI 對手，以及會講「為什麼」的 AI 教練。**

![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f)
![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111)
![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-000000?logo=apple&logoColor=white)

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <b>繁體中文</b> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <img src="screenshot/screenshot.png" alt="KaTrain Studio：9 路棋盤、勝率曲線、棋譜樹與 AI 教練面板" width="900">
</p>

## 為什麼是 KaTrain Studio

KaTrain Studio 把經典 KaTrain 的棋盤、分析與 SGF 能力，重做成一個 **Tauri 2 桌面應用程式**，核心是一個無頭 Python 引擎。真正不同的是覆盤循環：每一手虧損都能變成一小段講解、一段可播放的變化，或一道以後還會再遇到的習題。

- **教練，而不只是分數。** 大型語言模型在 KataGo 的證據（虧損目數、勝率、領地、戰術）之上工作，用你的語言說話；可以先提問、只打點不說話，或即時講評。
- **像人一樣下棋的對手。** 20 級到 3 段的標定強度、全強度 KataGo，以及 Human SL 模型的 20 級到 9 段和四種年代棋風。
- **預設本地優先。** 棋譜、覆盤、教練記憶、成就、題庫進度都在 `~/.katrain/`，不離開你的電腦；只有開啟 AI 教練時才會請求你設定的模型端點。
- **練習，而不只是看棋。** 失誤自動變成 SM-2 排程的習題，可示範最佳變化、重下這一手，並用棋力畫像記錄進步。
- **真正的桌面應用程式。** 原生視窗、檔案對話框、離線語音、本地字型、內建 KataGo 與神經網路，斷網也能用。

## 功能

### 分析與覆盤

- 全盤 KataGo 分析：勝率、目差、領地歸屬、候選點與最佳變化。
- 分支棋譜樹、勝率曲線，一鍵跳到下一處失誤或最大勝率波動。
- 對局報告：雙方吻合度、虧損分布、最大失誤；點擊直接跳到棋盤位置。
- 細化到死子與領地的得分拆解，而不是一個籠統數字。
- 整盤重新分析、單點更深分析，或邊探索邊持續分析。

### 對弈與訓練

- 9×9、13×13、19×19 或自訂棋盤；貼目、讓子（0–9）與六種規則（日本、中國、韓國、AGA、Tromp-Taylor、紐西蘭）。
- 20 級–3 段標定強度與全強度 KataGo；Human SL 模型提供 20 級–9 段的人類棋風，以及 1914 / 1950 / 1995 / 2023 四種年代風格。
- **教學模式**：學生一方虧損達到門檻時自動悔棋，並由教練講清原因。
- 失誤即時回饋 + 重下，讓壞棋變成第二次嘗試，而不是輸掉一局。
- 讀秒、落子與倒數音效、暫停與繼續。
- 死活題取景框（F10）與帶間隔複習的題庫。
- SGF 匯入匯出、每局自動儲存，並可從中斷處繼續覆盤。

### AI 教練

- 任意 **OpenAI 相容**端點（DeepSeek、本地閘道或自建服務）；快速/深度雙模型、串流回覆、連線測試與模型列表。
- **六種人格**：耐心啟蒙老師、嚴謹職業棋手、嚴厲督學、毒舌損友、幽默陪練、禪意觀棋。
- **四種模式**：關閉、只打點、先說一句（蘇格拉底式）、即時講評。
- 敏感度可調，設定頁即時顯示目前門檻，清楚知道虧多少目才會打點或開口。
- `Alt` + 單擊、雙擊/右鍵、懸停按 `?`，或候選點列末「問」按鈕，隨時追問任意一點。
- **蘇格拉底循環**：提問 → 猜點 → 最多兩級提示 → 揭示最佳點 → 重下這一手。
- 對手落子後的「它在威脅什麼」意圖卡。
- **示範模式**：六步變化在棋盤上播放，支援播放/暫停/步進，結束後一鍵重下。
- 自由問答：模型可呼叫唯讀工具核對變化。
- 語音朗讀：macOS 原生語音或 Web Speech API。
- 教練畫像：死活 / 戰鬥 / 大局 / 官子四維雷達、近期趨勢、三條可執行建議，以及 1080×1350 戰報分享圖。

### 進度與資料

- 對局歷史自動儲存，覆盤狀態與教練工作階段跟著棋局走。
- **成就系統**：12 條成長線（74 個等級）、10 個獨立里程碑、6 種稀有度、10 級圍棋頭銜，以及可跳回那一手的名人堂。
- 一鍵 **zip 備份/還原**：棋譜、教練記憶、成就、題庫進度全覆蓋。
- 所有資料都在 `~/.katrain/`，備份與刪除始終由你掌握。

### 介面與體驗

- 四套棋盤主題（新榧、暖胡桃、軟竹、午夜石板）與色盲友善的評估配色。
- 命令面板（`Ctrl/Cmd + K`）、禪模式（`F12` 或 `` ` ``），以及 `F2`–`F10` 的戰報、重新分析、設定、死活題快捷鍵。
- 11 種介面語言：English、简体中文、繁體中文、日本語、한국어、Deutsch、Español、Français、Русский、Türkçe、Українська。
- Tauri 2 原生視窗、檔案對話框與離線資源，不需要瀏覽器分頁。

## 技術堆疊

| 層次 | 使用的技術 |
| --- | --- |
| 桌面外殼 | Tauri 2（Rust）、原生對話框、Store、HTTP 作用域 |
| 介面 | React 19、TypeScript 5.9、Vite 7、Tailwind CSS 4、Radix UI、Zustand 5 |
| 核心 | Python 3.11–3.13、asyncio WebSocket JSON-RPC、`pysgf` |
| 引擎 | 內建 KataGo（OpenCL / Metal 版本）、`b10c384h6nbttflrs` 與 `b18c384nbt-humanv0` 網路 |
| 打包 | PyInstaller sidecar + Tauri bundler，產出 `.app` 與 `.dmg` |

## 快速開始

### 環境需求

- Python **3.11–3.13** 與 [uv](https://docs.astral.sh/uv/)
- Node.js 20+ 與 **pnpm 9.15.4**（`corepack enable` 會自動使用鎖定版本）
- Rust stable（含 Cargo，用於桌面外殼）
- 打包 `.app` / `.dmg` 需要 macOS；Python 核心與介面也可在 Windows、Linux 上執行

### 從原始碼執行

```bash
git clone https://github.com/jomonylw/katrain-studio.git
cd katrain-studio

uv sync
pnpm --dir frontend install
pnpm --dir frontend tauri:dev
```

### 建置 macOS 應用程式

```bash
bash scripts/build_package.sh
# 產物：dist/KaTrain Studio.app 與 dist/KaTrain Studio_1.20.0_aarch64.dmg
```

指令碼會先用 PyInstaller 建置 Python sidecar，再建置 React 前端，最後由 Tauri 打包。

## 設定

- **應用程式內**：`F8` 引擎與模型、`F7` AI 策略、`F6` 教學門檻，以及 **AI 教練** 分頁（端點、Key、模型、人格、模式）。設定由 Tauri store 外掛儲存，重新啟動後保留。
- **模型憑證**：複製 `llm.config.example` 為 `llm.config`（已被 git 忽略）並填入自己的端點與 Key；後端也支援用 `KATRAIN_LLM_CONFIG` 指定其他路徑。
- **本地資料**：`~/.katrain/` 儲存棋譜歷史、教練記憶、成就、題庫及設定相關狀態。

## 目錄結構

```text
katrain/              Python 核心與無頭服務
  core/               棋局邏輯、KataGo 橋接、教練規則與證據
  server/             WebSocket JSON-RPC 控制器、歷史、成就、題庫
  KataGo/             內建引擎二進位檔與分析設定
  models/             內建神經網路（離線可用）
frontend/             React 19 介面
  src/components/     棋盤、教練、側欄、彈窗、版面
  src/stores/         棋局狀態、設定、教練工作階段
  src/locales/        11 種介面翻譯
src-tauri/            Tauri 2 宿主與 Rust 指令（語音、對話框）
spec/                 PyInstaller 建置定義
scripts/              打包入口（build_package.sh）
```

儲存庫只發布建置與執行應用程式所需的檔案；設計文件、測試與開發探針保留在本機。

## 致謝與授權

KaTrain Studio 是 [KaTrain](https://github.com/sanderland/katrain)（作者 **Sander Land**）的獨立衍生專案，也離不開 **David J. Wu** 的 [KataGo](https://github.com/lightvector/KataGo) 與 KataGo 分散式訓練社群。內建字型為 Noto Sans CJK。上游專案與模型各自保留其授權；本儲存庫新增程式碼以 [MIT License](LICENSE) 發布。

KaTrain Studio 與上游 KaTrain 專案沒有隸屬或背書關係。


