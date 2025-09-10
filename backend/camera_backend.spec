# -*- mode: python ; coding: utf-8 -*-

import sys
from PyInstaller.utils.hooks import collect_all

# 收集 OpenCV / numpy 相关资源与隐式导入
cv2_datas, cv2_bins, cv2_hidden = collect_all('cv2')
numpy_datas, numpy_bins, numpy_hidden = collect_all('numpy')

block_cipher = None

a = Analysis(
    ['camera_backend.py'],
    pathex=[],
    binaries=cv2_bins + numpy_bins,
    datas=cv2_datas + numpy_datas,
    hiddenimports=cv2_hidden + numpy_hidden,
    hookspath=[],
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

# 生成可执行文件；exclude_binaries=True 以便后续由 COLLECT 收集所有二进制
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='camera_backend',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
)

# 一目录分发（与 electron-builder 的 extraResources 对接）
coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='camera_backend',
)
