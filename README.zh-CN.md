# KaTrain Studio

**现代围棋训练室：KataGo 分析、人类棋风的 AI 对手，以及会讲“为什么”的 AI 教练。**

![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f)
![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111)
![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-000000?logo=apple&logoColor=white)

<p align="center">
  <a href="README.md">English</a> ·
  <b>简体中文</b> ·
  <a href="README.zh-TW.md">繁體中文</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <img src="screenshot/screenshot.png" alt="KaTrain Studio：9 路棋盘、胜率曲线、棋谱树与 AI 教练面板" width="900">
</p>

## 为什么是 KaTrain Studio

KaTrain Studio 把经典 KaTrain 的棋盘、分析与 SGF 能力，重做成一个 **Tauri 2 桌面应用**，核心是一个无头 Python 引擎。真正不同的是复盘闭环：每一手亏损都能变成一小段讲解、一段可播放的变化，或一道以后还会再遇到的习题。

- **教练，而不只是分数。** 大模型在 KataGo 的证据（亏损目数、胜率、领地、战术）之上工作，用你的语言说话；可以先提问、只打点不说话，或实时点评。
- **像人一样下棋的对手。** 20 级到 3 段的标定强度、满血 KataGo，以及 Human SL 模型的 20 级到 9 段和四种年代棋风。
- **默认本地优先。** 棋谱、复盘、教练记忆、成就、题库进度都在 `~/.katrain/`，不离开你的电脑；只有开启 AI 教练时才会请求你配置的模型端点。
- **练习，而不只是看棋。** 失误自动变成 SM-2 排期的习题，可演示最佳变化、重下这一手，并用棋力画像记录进步。
- **真正的桌面应用。** 原生窗口、文件对话框、离线语音、本地字体、内置 KataGo 与神经网络，断网也能用。

## 功能

### 分析与复盘

- 全盘 KataGo 分析：胜率、目差、领地归属、候选点与最佳变化。
- 分支棋谱树、胜率曲线，一键跳到下一处失误或最大胜率波动。
- 对局报告：双方吻合度、亏损分布、最大失误；点击直接跳到棋盘位置。
- 细化到死子与领地的得分拆解，而不是一个笼统数字。
- 整盘重分析、单点更深分析，或边探索边持续分析。

### 对弈与训练

- 9×9、13×13、19×19 或自定义棋盘；贴目、让子（0–9）与六种规则（日本、中国、韩国、AGA、Tromp-Taylor、新西兰）。
- 20 级–3 段标定强度与满血 KataGo；Human SL 模型提供 20 级–9 段的人类棋风，以及 1914 / 1950 / 1995 / 2023 四种年代风格。
- **教学模式**：学生一方亏损达到门槛时自动悔棋，并由教练讲清原因。
- 失误即时反馈 + 重下，让坏棋变成第二次尝试，而不是输掉一局。
- 读秒、落子与倒计时音效、暂停与继续。
- 死活题取景框（F10）与带间隔复习的题库。
- SGF 导入导出、每局自动保存，并可从中断处继续复盘。

### AI 教练

- 任意 **OpenAI 兼容**端点（DeepSeek、本地网关或自建服务）；快速/深度双模型、流式回复、连接测试与模型列表。
- **六种人格**：耐心启蒙老师、严谨职业棋手、严厉督学、毒舌损友、幽默陪练、禅意观棋。
- **四种模式**：关闭、只打点、先说一句（苏格拉底式）、实时点评。
- 敏感度可调，设置页实时显示当前门槛，清楚知道亏多少目才会打点或开口。
- `Alt` + 单击、双击/右键、悬停按 `?`，或候选点行末“问”按钮，随时追问任意一点。
- **苏格拉底闭环**：提问 → 猜点 → 最多两级提示 → 揭示最佳点 → 重下这一手。
- 对手落子后的“它在威胁什么”意图卡。
- **演示模式**：六步变化在棋盘上播放，支持播放/暂停/步进，结束后一键重下。
- 自由问答：模型可调用只读工具核对变化。
- 语音朗读：macOS 原生语音或 Web Speech API。
- 教练画像：死活 / 战斗 / 大局 / 官子四维雷达、近期趋势、三条可执行建议，以及 1080×1350 战报分享图。

### 进度与数据

- 对局历史自动保存，复盘状态与教练会话跟着棋局走。
- **成就系统**：12 条成长线（74 个等级）、10 个独立里程碑、6 种稀有度、10 级围棋头衔，以及可跳回那一手的名人堂。
- 一键 **zip 备份/恢复**：棋谱、教练记忆、成就、题库进度全覆盖。
- 所有数据都在 `~/.katrain/`，备份与删除始终由你掌握。

### 界面与体验

- 四套棋盘主题（新榧、暖胡桃、软竹、午夜石板）与色盲友好的评估配色。
- 命令面板（`Ctrl/Cmd + K`）、禅模式（`F12` 或 `` ` ``），以及 `F2`–`F10` 的战报、重分析、设置、死活题快捷键。
- 11 种界面语言：English、简体中文、繁體中文、日本語、한국어、Deutsch、Español、Français、Русский、Türkçe、Українська。
- Tauri 2 原生窗口、文件对话框与离线资源，不需要浏览器标签页。

## 技术栈

| 层次 | 使用的东西 |
| --- | --- |
| 桌面外壳 | Tauri 2（Rust）、原生对话框、Store、HTTP 作用域 |
| 界面 | React 19、TypeScript 5.9、Vite 7、Tailwind CSS 4、Radix UI、Zustand 5 |
| 核心 | Python 3.11–3.13、asyncio WebSocket JSON-RPC、`pysgf` |
| 引擎 | 内置 KataGo（OpenCL / Metal 版本）、`b10c384h6nbttflrs` 与 `b18c384nbt-humanv0` 网络 |
| 打包 | PyInstaller sidecar + Tauri bundler，产出 `.app` 与 `.dmg` |

## 快速开始

### 环境要求

- Python **3.11–3.13** 与 [uv](https://docs.astral.sh/uv/)
- Node.js 20+ 与 **pnpm 9.15.4**（`corepack enable` 会自动使用锁定版本）
- Rust stable（含 Cargo，用于桌面外壳）
- 打包 `.app` / `.dmg` 需要 macOS；Python 核心与界面也可在 Windows、Linux 上运行

### 从源码运行

```bash
git clone https://github.com/jomonylw/katrain-studio.git
cd katrain-studio

uv sync
pnpm --dir frontend install
pnpm --dir frontend tauri:dev
```

### 构建 macOS 应用

```bash
bash scripts/build_package.sh
# 产物：dist/KaTrain Studio.app 与 dist/KaTrain Studio_1.20.0_aarch64.dmg
```

脚本会先用 PyInstaller 构建 Python sidecar，再构建 React 前端，最后由 Tauri 打包。

## 配置

- **应用内**：`F8` 引擎与模型、`F7` AI 策略、`F6` 教学门槛，以及 **AI 教练** 标签页（端点、Key、模型、人格、模式）。设置由 Tauri store 插件保存，重启后保留。
- **模型凭据**：复制 `llm.config.example` 为 `llm.config`（已被 git 忽略）并填入自己的端点与 Key；后端也支持用 `KATRAIN_LLM_CONFIG` 指定其他路径。
- **本地数据**：`~/.katrain/` 保存棋谱历史、教练记忆、成就、题库及设置相关状态。

## 目录结构

```text
katrain/              Python 核心与无头服务
  core/               棋局逻辑、KataGo 桥接、教练规则与证据
  server/             WebSocket JSON-RPC 控制器、历史、成就、题库
  KataGo/             内置引擎二进制与分析配置
  models/             内置神经网络（离线可用）
frontend/             React 19 界面
  src/components/     棋盘、教练、侧栏、弹窗、布局
  src/stores/         棋局状态、设置、教练会话
  src/locales/        11 种界面翻译
src-tauri/            Tauri 2 宿主与 Rust 命令（语音、对话框）
spec/                 PyInstaller 构建定义
scripts/              打包入口（build_package.sh）
```

仓库只发布构建与运行应用所需的文件；设计文档、测试与开发探针保留在本地。

## 致谢与许可

KaTrain Studio 是 [KaTrain](https://github.com/sanderland/katrain)（作者 **Sander Land**）的独立衍生项目，也离不开 **David J. Wu** 的 [KataGo](https://github.com/lightvector/KataGo) 与 KataGo 分布式训练社区。内置字体为 Noto Sans CJK。上游项目与模型各自保留其许可；本仓库新增代码以 [MIT License](LICENSE) 发布。

KaTrain Studio 与上游 KaTrain 项目没有隶属或背书关系。


