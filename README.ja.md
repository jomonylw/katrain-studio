# KaTrain Studio

**モダンな囲碁トレーニングスタジオ：KataGo の分析、人間らしい AI 対局相手、そして「なぜ」を説明する AI コーチ。**

![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f)
![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111)
![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-000000?logo=apple&logoColor=white)

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.zh-TW.md">繁體中文</a> ·
  <b>日本語</b> ·
  <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <img src="screenshot/screenshot.png" alt="KaTrain Studio：9路盤、勝率グラフ、棋譜ツリー、AI コーチパネル" width="900">
</p>

## なぜ KaTrain Studio なのか

KaTrain Studio は、定番の KaTrain が持つ盤面・分析・SGF 機能を **Tauri 2 デスクトップアプリ**として作り直し、ヘッドレスの Python コアで動かしています。大きく違うのは復習のループです。損をした一手が、短いレッスン、再生できる変化、あとでもう一度出会う問題へと変わります。

- **スコアではなくコーチ。** LLM は KataGo の証拠（損目、勝率、地合い、戦術）の上で動き、あなたの言語で話します。先に質問する、盤面に印だけ付ける、リアルタイムで講評する、を選べます。
- **人間らしい対局相手。** 20級から3段までの調整済み強さ、全力の KataGo、さらに Human SL モデルで20級〜9段と4つの年代スタイル。
- **デフォルトでローカル優先。** 棋譜、復習、コーチの記憶、実績、問題の進捗は `~/.katrain/` に保存され、PC の外に出ません。AI コーチを有効にしたときだけ、設定した LLM エンドポイントへリクエストします。
- **復習だけでなく練習。** 悪手を SM-2 で復習する問題に変え、最善の変化を再生し、その一手を打ち直し、棋力プロフィールで成長を記録できます。
- **本物のデスクトップアプリ。** ネイティブウィンドウ、ファイルダイアログ、オフライン音声、ローカルフォント、同梱の KataGo とニューラルネット。ネットワークなしでも使えます。

## 機能

### 分析と復習

- KataGo による全局分析：勝率、目差、地合い、候補手、最善変化。
- 分岐する棋譜ツリー、勝率グラフ、次のミスや最大の変動へワンクリックで移動。
- 対局レポート：双方の一致率、損目の分布、最大のミス。クリックで盤面へ。
- 死石や地を含む詳細な得点内訳。
- 全局の再分析、任意の局面の深い分析、継続分析。

### 対局とトレーニング

- 9×9、13×13、19×19、またはカスタム盤。コミ、置石（0–9）、6種類のルール（日本、中国、韓国、AGA、Tromp-Taylor、ニュージーランド）。
- 20級〜3段の調整済み強さと全力 KataGo。Human SL モデルは20級〜9段の人間らしい打ち方と、1914 / 1950 / 1995 / 2023 の4つの年代スタイル。
- **指導モード**：学習側の損がしきい値を超えると自動で待ったし、コーチが理由を説明。
- ミスへの即時フィードバックと打ち直し。
- 秒読み、着手音・カウントダウン音、一時停止と再開。
- 詰碁フレーム生成（F10）と間隔反復の問題バンク。
- SGF の読み込み・書き出し、自動保存、復習の再開。

### AI コーチ

- **OpenAI 互換**の任意のエンドポイント（DeepSeek、ローカルゲートウェイ、自前サーバー）。高速モデルと深掘りモデル、ストリーミング、接続テスト、モデル一覧。
- **6つのペルソナ**：忍耐強い入門コーチ、厳格なプロ棋士、厳しい監督、毒舌な友人、ユーモアのある練習相手、禅の観棋者。
- **4つのモード**：オフ、印だけ、まず質問（ソクラテス式）、リアルタイム講評。
- 感度を調整でき、設定画面に現在のしきい値が即時表示されます。
- `Alt` + クリック、ダブルクリック／右クリック、ホバーで `?`、候補手の「聞く」ボタンから、どの点でも質問できます。
- **ソクラテス式ループ**：質問 → 一手を予想 → 最大2段階のヒント → 最善手を開示 → その一手を打ち直し。
- 相手の着手後に「何を狙っているか」を示す意図カード。
- **デモモード**：6手の変化を盤上で再生。再生／一時停止／ステップ、終了後はワンクリックで打ち直し。
- 自由質問：モデルが読み取り専用ツールで変化を確認できます。
- 音声読み上げ：macOS ネイティブ音声または Web Speech API。
- コーチプロフィール：死活／戦い／大局観／ヨセの4軸レーダー、直近の傾向、3つの改善提案、1080×1350 の共有用レポート画像。

### 進捗とデータ

- 対局履歴を自動保存し、復習状態とコーチセッションを対局ごとに保持。
- **実績システム**：12の成長トラック（74ティア）、10の独立マイルストーン、6つのレアリティ、10段階の囲碁称号、その一手へ戻れる殿堂。
- ワンクリックの **zip バックアップ／復元**（棋譜、コーチ記憶、実績、問題進捗）。
- データはすべて `~/.katrain/` に保存され、バックアップも削除も自分の手元にあります。

### インターフェース

- 4つの盤テーマ（新榧、ウォームウォルナット、ソフトバンブー、ミッドナイトスレート）と色覚に優しい評価配色。
- コマンドパレット（`Ctrl/Cmd + K`）、禅モード（`F12` または `` ` ``）、`F2`–`F10` のレポート／再分析／設定／詰碁ショートカット。
- 11言語の UI：English、简体中文、繁體中文、日本語、한국어、Deutsch、Español、Français、Русский、Türkçe、Українська。
- Tauri 2 のネイティブウィンドウ、ファイルダイアログ、オフラインリソース。ブラウザタブは不要です。

## 技術スタック

| レイヤー | 使用技術 |
| --- | --- |
| デスクトップ | Tauri 2（Rust）、ネイティブダイアログ、Store、HTTP スコープ |
| UI | React 19、TypeScript 5.9、Vite 7、Tailwind CSS 4、Radix UI、Zustand 5 |
| コア | Python 3.11–3.13、asyncio WebSocket JSON-RPC、`pysgf` |
| エンジン | 同梱 KataGo（OpenCL / Metal 版）、`b10c384h6nbttflrs` と `b18c384nbt-humanv0` |
| パッケージング | PyInstaller sidecar + Tauri bundler、`.app` と `.dmg` |

## クイックスタート

### 必要なもの

- Python **3.11–3.13** と [uv](https://docs.astral.sh/uv/)
- Node.js 20+ と **pnpm 9.15.4**（`corepack enable` で固定バージョンを使用）
- Rust stable（Cargo を含む。デスクトップシェル用）
- `.app` / `.dmg` のビルドには macOS。Python コアと UI は Windows / Linux でも動作します

### ソースから実行

```bash
git clone https://github.com/jomonylw/katrain-studio.git
cd katrain-studio

uv sync
pnpm --dir frontend install
pnpm --dir frontend tauri:dev
```

### macOS アプリをビルド

```bash
bash scripts/build_package.sh
# 成果物：dist/KaTrain Studio.app と dist/KaTrain Studio_1.20.0_aarch64.dmg
```

PyInstaller で Python sidecar を、続いて React フロントエンドをビルドし、最後に Tauri でまとめます。

## 設定

- **アプリ内**：`F8` エンジンとモデル、`F7` AI 戦略、`F6` 指導しきい値、**AI コーチ**タブ（エンドポイント、キー、モデル、ペルソナ、モード）。設定は Tauri の store プラグインに保存され、再起動後も残ります。
- **モデルの認証情報**：`llm.config.example` を `llm.config`（git 管理外）にコピーし、自分のエンドポイントとキーを記入します。バックエンドは `KATRAIN_LLM_CONFIG` で別のパスも指定できます。
- **ローカルデータ**：`~/.katrain/` に対局履歴、コーチ記憶、実績、問題、設定関連の状態が保存されます。

## プロジェクト構成

```text
katrain/              Python コアとヘッドレスサーバー
  core/               対局ロジック、KataGo ブリッジ、コーチ規則と証拠
  server/             WebSocket JSON-RPC コントローラー、履歴、実績、問題
  KataGo/             同梱エンジンバイナリと分析設定
  models/             同梱ニューラルネットワーク（オフライン用）
frontend/             React 19 UI
  src/components/     盤、コーチ、サイドバー、モーダル、レイアウト
  src/stores/         対局状態、設定、コーチセッション
  src/locales/        11言語の UI 翻訳
src-tauri/            Tauri 2 ホストと Rust コマンド（音声、ダイアログ）
spec/                 PyInstaller のビルド定義
scripts/              パッケージング入口（build_package.sh）
```

リポジトリにはビルドと実行に必要なファイルだけを公開し、設計メモ・テスト・開発用プローブはローカルに残します。

## クレジットとライセンス

KaTrain Studio は **Sander Land** による [KaTrain](https://github.com/sanderland/katrain) の独立した派生プロジェクトであり、**David J. Wu** による [KataGo](https://github.com/lightvector/KataGo) と KataGo 分散学習コミュニティなしには存在しません。同梱フォントは Noto Sans CJK です。上流プロジェクトとモデルはそれぞれのライセンスに従います。このリポジトリの追加コードは [MIT License](LICENSE) で公開されています。

KaTrain Studio は上流の KaTrain プロジェクトと提携・推奨関係にはありません。


