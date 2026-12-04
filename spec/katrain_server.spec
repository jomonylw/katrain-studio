# -*- mode: python ; coding: utf-8 -*-
import os
import platform
import sys

block_cipher = None

repo_root = os.path.abspath(os.path.join(SPECPATH, ".."))
base_path = os.path.join(repo_root, "katrain")

datas = [
    (os.path.join(base_path, "config.json"), "katrain"),
    (os.path.join(base_path, "models"), "katrain/models"),
    (os.path.join(base_path, "i18n"), "katrain/i18n"),
    (os.path.join(base_path, "data", "puzzles"), "katrain/data/puzzles"),
    (os.path.join(base_path, "KataGo", "analysis_config.cfg"), "katrain/KataGo"),
    (os.path.join(base_path, "KataGo", "contribute_config.cfg"), "katrain/KataGo"),
    (os.path.join(base_path, "KataGo", "cacert.pem"), "katrain/KataGo"),
]

binaries = []
if sys.platform == "darwin":
    katago_osx = os.path.join(base_path, "KataGo", "katago-osx")
    if os.path.isfile(katago_osx):
        binaries.append((katago_osx, "katrain/KataGo"))
    osx_libs_dir = os.path.join(base_path, "KataGo", "osx_libs")
    if os.path.isdir(osx_libs_dir):
        for fn in os.listdir(osx_libs_dir):
            if fn.endswith(".dylib") and not fn.startswith("._"):
                binaries.append((os.path.join(osx_libs_dir, fn), "katrain/KataGo/osx_libs"))
elif sys.platform.startswith("win"):
    katago_exe = os.path.join(base_path, "KataGo", "katago.exe")
    if os.path.isfile(katago_exe):
        binaries.append((katago_exe, "katrain/KataGo"))
    for fn in os.listdir(os.path.join(base_path, "KataGo")):
        if fn.lower().endswith(".dll") and not fn.startswith("._"):
            binaries.append((os.path.join(base_path, "KataGo", fn), "katrain/KataGo"))
elif sys.platform.startswith("linux"):
    katago_lin = os.path.join(base_path, "KataGo", "katago")
    if os.path.isfile(katago_lin):
        binaries.append((katago_lin, "katrain/KataGo"))

excludes = [
    "kivy",
    "kivymd",
    "pygame",
    "ffpyplayer",
    "docutils",
    "tkinter",
    "matplotlib",
    "numpy",
    "scipy",
    "pandas",
]

a = Analysis(
    [os.path.join(base_path, "server", "app.py")],
    pathex=[repo_root],
    binaries=binaries,
    datas=datas,
    hiddenimports=["websockets", "pysgf", "certifi", "urllib3", "websocket"],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=excludes,
    noarchive=False,
)

# Strip macOS AppleDouble metadata files (._*) and pycache
a.datas = [
    (dest, src, kind)
    for dest, src, kind in a.datas
    if "/._" not in dest.replace("\\", "/")
    and not os.path.basename(dest).startswith("._")
    and "__pycache__" not in dest
]

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

machine = platform.machine().lower()
if sys.platform == "darwin":
    triple = "aarch64-apple-darwin" if machine in ("arm64", "aarch64") else "x86_64-apple-darwin"
elif sys.platform.startswith("win"):
    triple = "x86_64-pc-windows-msvc"
else:
    triple = "aarch64-unknown-linux-gnu" if machine in ("arm64", "aarch64") else "x86_64-unknown-linux-gnu"

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name=f"katrain-server-{triple}",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
    disable_windowed_traceback=False,
)
