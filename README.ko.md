# KaTrain Studio

**현대적인 바둑 훈련 스튜디오: KataGo 분석, 인간 같은 AI 상대, 그리고 “왜”를 설명하는 AI 코치.**

![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f)
![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111)
![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![Platform: macOS](https://img.shields.io/badge/platform-macOS-000000?logo=apple&logoColor=white)

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.zh-TW.md">繁體中文</a> ·
  <a href="README.ja.md">日本語</a> ·
  <b>한국어</b>
</p>

<p align="center">
  <img src="screenshot/screenshot.png" alt="KaTrain Studio: 9줄 바둑판, 승률 그래프, 기보 트리, AI 코치 패널" width="900">
</p>

## 왜 KaTrain Studio인가

KaTrain Studio는 클래식 KaTrain의 바둑판, 분석, SGF 기능을 **Tauri 2 데스크톱 앱**으로 다시 만들고, 헤드리스 Python 코어로 구동합니다. 가장 큰 차이는 복기 루프입니다. 손해 본 한 수가 짧은 레슨, 재생할 수 있는 변화, 나중에 다시 만나는 문제로 바뀝니다.

- **점수가 아니라 코치.** LLM은 KataGo의 증거(손실 집, 승률, 집 상태, 전술) 위에서 작동하며 당신의 언어로 말합니다. 먼저 질문하거나, 조용히 표시만 하거나, 실시간으로 해설할 수 있습니다.
- **인간처럼 두는 상대.** 20급부터 3단까지 보정된 강도, 최대 강도 KataGo, Human SL 모델의 20급~9단과 네 가지 시대 스타일.
- **기본은 로컬 우선.** 기보, 복기, 코치 기억, 업적, 문제 진행은 `~/.katrain/`에 저장되어 컴퓨터를 떠나지 않습니다. AI 코치를 켰을 때만 설정한 LLM 엔드포인트로 요청합니다.
- **복기만이 아니라 연습.** 실수를 SM-2로 복습하는 문제로 만들고, 최선의 변화를 재생하고, 그 수를 다시 두고, 기력 프로필로 성장을 기록합니다.
- **진짜 데스크톱 앱.** 네이티브 창, 파일 대화상자, 오프라인 음성, 로컬 글꼴, 내장 KataGo와 신경망. 네트워크 없이도 사용할 수 있습니다.

## 기능

### 분석과 복기

- KataGo 전국면 분석: 승률, 집 차이, 집 상태, 후보 수, 최선 변화.
- 분기 기보 트리, 승률 그래프, 다음 실수나 최대 변동으로 원클릭 이동.
- 대국 리포트: 양측 일치율, 손실 집 분포, 최대 실수. 클릭하면 바둑판으로 이동.
- 죽은 돌과 집을 포함한 상세 점수 분석.
- 전체 재분석, 특정 국면 심층 분석, 지속 분석.

### 대국과 훈련

- 9×9, 13×13, 19×19 또는 사용자 지정 바둑판. 덤, 접바둑(0–9), 6가지 룰(일본, 중국, 한국, AGA, Tromp-Taylor, 뉴질랜드).
- 20급~3단 보정 강도와 최대 강도 KataGo. Human SL 모델은 20급~9단의 인간 같은 바둑과 1914 / 1950 / 1995 / 2023 네 시대 스타일을 제공합니다.
- **지도 모드**: 학습자 쪽 손실이 기준을 넘으면 자동으로 무르고 코치가 이유를 설명합니다.
- 실수 즉시 피드백과 다시 두기.
- 초읽기, 착수음과 카운트다운, 일시정지와 재개.
- 사활 문제 프레임 생성(F10)과 간격 반복 문제 은행.
- SGF 가져오기/내보내기, 자동 저장, 복기 이어하기.

### AI 코치

- **OpenAI 호환** 엔드포인트(DeepSeek, 로컬 게이트웨이, 자체 서버). 빠른 모델과 심층 모델, 스트리밍 응답, 연결 테스트, 모델 목록.
- **6가지 페르소나**: 인내심 강한 입문 코치, 엄격한 프로 기사, 엄한 감독, 독설 친구, 유머러스한 연습 상대, 선의 관기자.
- **4가지 모드**: 끄기, 표시만, 먼저 질문(소크라테스식), 실시간 해설.
- 민감도를 조절할 수 있고 설정 화면에 현재 기준이 실시간으로 표시됩니다.
- `Alt` + 클릭, 더블클릭/오른쪽 클릭, 호버에서 `?`, 후보 수의 “묻기” 버튼으로 어느 지점이든 질문할 수 있습니다.
- **소크라테스 루프**: 질문 → 수 예상 → 최대 2단계 힌트 → 최선수 공개 → 그 수 다시 두기.
- 상대가 둔 뒤 “무엇을 노리는가”를 알려 주는 의도 카드.
- **데모 모드**: 6수 변화를 바둑판에서 재생. 재생/일시정지/단계 이동, 끝난 뒤 원클릭으로 다시 두기.
- 자유 질문: 모델이 읽기 전용 도구로 변화를 확인할 수 있습니다.
- 음성 읽기: macOS 네이티브 음성 또는 Web Speech API.
- 코치 프로필: 사활/전투/대국관/끝내기 4축 레이더, 최근 추세, 실행 가능한 제안 3가지, 1080×1350 공유용 리포트 이미지.

### 진행과 데이터

- 대국 기록을 자동 저장하고, 복기 상태와 코치 세션을 대국마다 보관합니다.
- **업적 시스템**: 12개 성장 트랙(74티어), 10개 독립 마일스톤, 6가지 희귀도, 10단계 바둑 칭호, 그 수로 돌아갈 수 있는 명예의 전당.
- 원클릭 **zip 백업/복원**(기보, 코치 기억, 업적, 문제 진행).
- 모든 데이터는 `~/.katrain/`에 저장되어 백업과 삭제를 직접 관리할 수 있습니다.

### 인터페이스

- 4가지 바둑판 테마(신카야, 웜 월넛, 소프트 밤부, 미드나이트 슬레이트)와 색약 친화적 평가 색상.
- 명령 팔레트(`Ctrl/Cmd + K`), 선 모드(`F12` 또는 `` ` ``), `F2`–`F10` 리포트/재분석/설정/사활 단축키.
- 11개 UI 언어: English, 简体中文, 繁體中文, 日本語, 한국어, Deutsch, Español, Français, Русский, Türkçe, Українська.
- Tauri 2 네이티브 창, 파일 대화상자, 오프라인 리소스. 브라우저 탭이 필요 없습니다.

## 기술 스택

| 계층 | 사용 기술 |
| --- | --- |
| 데스크톱 셸 | Tauri 2(Rust), 네이티브 대화상자, Store, HTTP 범위 |
| UI | React 19, TypeScript 5.9, Vite 7, Tailwind CSS 4, Radix UI, Zustand 5 |
| 코어 | Python 3.11–3.13, asyncio WebSocket JSON-RPC, `pysgf` |
| 엔진 | 내장 KataGo(OpenCL/Metal), `b10c384h6nbttflrs` 및 `b18c384nbt-humanv0` |
| 패키징 | PyInstaller sidecar + Tauri bundler, `.app` 및 `.dmg` |

## 빠른 시작

### 요구 사항

- Python **3.11–3.13** 및 [uv](https://docs.astral.sh/uv/)
- Node.js 20+ 및 **pnpm 9.15.4** (`corepack enable`로 고정 버전 사용)
- Rust stable(Cargo 포함, 데스크톱 셸용)
- `.app` / `.dmg` 빌드에는 macOS가 필요합니다. Python 코어와 UI는 Windows/Linux에서도 실행됩니다

### 소스에서 실행

```bash
git clone https://github.com/jomonylw/katrain-studio.git
cd katrain-studio

uv sync
pnpm --dir frontend install
pnpm --dir frontend tauri:dev
```

### macOS 앱 빌드

```bash
bash scripts/build_package.sh
# 결과물: dist/KaTrain Studio.app 및 dist/KaTrain Studio_1.20.0_aarch64.dmg
```

PyInstaller로 Python sidecar를 만들고, React 프런트엔드를 빌드한 뒤 Tauri로 묶습니다.

## 설정

- **앱 안에서**: `F8` 엔진과 모델, `F7` AI 전략, `F6` 지도 기준, **AI 코치** 탭(엔드포인트, 키, 모델, 페르소나, 모드). 설정은 Tauri store 플러그인에 저장되어 재시작 후에도 유지됩니다.
- **모델 자격 증명**: `llm.config.example`을 `llm.config`(git 무시)로 복사하고 자신의 엔드포인트와 키를 입력하세요. 백엔드는 `KATRAIN_LLM_CONFIG`로 다른 경로도 지정할 수 있습니다.
- **로컬 데이터**: `~/.katrain/`에 대국 기록, 코치 기억, 업적, 문제, 설정 관련 상태가 저장됩니다.

## 프로젝트 구조

```text
katrain/              Python 코어와 헤드리스 서버
  core/               대국 로직, KataGo 브리지, 코치 규칙과 증거
  server/             WebSocket JSON-RPC 컨트롤러, 기록, 업적, 문제
  KataGo/             내장 엔진 바이너리와 분석 설정
  models/             내장 신경망(오프라인용)
frontend/             React 19 UI
  src/components/     바둑판, 코치, 사이드바, 모달, 레이아웃
  src/stores/         대국 상태, 설정, 코치 세션
  src/locales/        11개 UI 번역
src-tauri/            Tauri 2 호스트와 Rust 명령(음성, 대화상자)
spec/                 PyInstaller 빌드 정의
scripts/              패키징 진입점(build_package.sh)
```

저장소에는 빌드와 실행에 필요한 파일만 공개하고, 설계 노트·테스트·개발용 프로브는 로컬에 둡니다.

## 크레딧과 라이선스

KaTrain Studio는 **Sander Land**의 [KaTrain](https://github.com/sanderland/katrain)을 독립적으로 파생한 프로젝트이며, **David J. Wu**의 [KataGo](https://github.com/lightvector/KataGo)와 KataGo 분산 학습 커뮤니티 없이는 존재할 수 없습니다. 내장 글꼴은 Noto Sans CJK입니다. 업스트림 프로젝트와 모델은 각자의 라이선스를 따릅니다. 이 저장소의 추가 코드는 [MIT License](LICENSE)로 배포됩니다.

KaTrain Studio는 업스트림 KaTrain 프로젝트와 제휴하거나 보증받은 관계가 아닙니다.


