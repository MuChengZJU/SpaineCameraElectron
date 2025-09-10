# SpAine Camera (Electron版) - Windows 独立打包指南

本文档提供将应用打包成一个**独立的 Windows 安装程序**的完整步骤。打包后的程序将**内置 Python 后端**，用户无需预装任何 Python 环境即可运行。

## 1. 环境准备 (仅需一次)

-   **Node.js**: v18 或更高版本。
-   **Python**: v3.8 - v3.11 (推荐)。安装时请勾选 `Add python.exe to PATH`。
-   **Git** (推荐)。

## 2. 打包流程 (一键完成)

在 **Windows PowerShell** 中，进入 `tools/spaine-camera-electron` 目录，然后执行以下步骤：

**a. 安装所有依赖**
这将同时安装 Node.js 和 Python 的相关依赖包。
```powershell
# (首次运行或依赖更新时执行)
npm install
pip install -r backend/requirements.txt
pip install pyinstaller
```

**b. 执行打包命令**
这个命令会先调用 PyInstaller 将 Python 后端打包成 `.exe`，然后调用 electron-builder 将前端和后端 `.exe` 一起打包成一个最终的安装程序。
```powershell
npm run dist
```

**c. 查找产物**
打包成功后，您将在 `tools/spaine-camera-electron/dist/` 目录下找到安装包：
-   `SpAineCamera Setup <version>.exe`

这个文件就是您可以分发给最终用户的**独立安装程序**。

## 3. 如何应对杀毒软件

任何未签名的 `.exe` 文件都有被杀毒软件（特别是 Windows Defender）拦截的风险。以下是应对策略，按推荐度排序：

**a. (最佳) 代码签名**
这是最专业、最有效的方法。您需要购买一个代码签名证书，并在打包后对安装包进行签名。
```powershell
# 此命令需要 Windows SDK 和证书
signtool sign /fd SHA256 /tr http://timestamp.digicert.com /a "dist\SpAineCamera Setup <version>.exe"
```
签名后的应用在安装时会显示已验证的发布者，能极大提升信任度，降低误报率。

**b. (推荐) IT部门加白名单**
对于内部使用的软件，最直接的方式是联系医院的IT部门，将您的程序哈希或签名信息加入到安全软件的白名单中。

**c. (基本操作) 指导用户“信任”应用**
如果无法签名，您需要指导用户在看到 Windows Defender 的“Windows 已保护你的电脑”提示时，点击“**更多信息**” -> “**仍要运行**”。

## 4. 开发与生产环境切换

-   **开发模式**: `npm run start:dev` 或 `npm start`
    -   此模式下，Electron 会直接运行 `.py` 脚本，方便您修改 Python 代码后能立即看到效果。
-   **生产模式 (模拟)**: `npm run start:prod`
    -   此模式会运行打包好的 Python `.exe` 后端。您可以用它来验证 PyInstaller 打包是否成功，然后再执行完整的 `npm run dist`。
