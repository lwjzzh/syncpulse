# 云脉同步 — Windows 本地桌面端打包指南（Tauri 2 + 局域网 Syncthing 内核）

本项目已为您准备好 **方案一（Tauri 2 + 现有 React 前端 + 局域网 Syncthing Sidecar）** 的桌面端基础脚手架（位于 `src-tauri/`）。

## 1. Windows 本地环境准备（一次性安装）
1. 安装 [Node.js 20+](https://nodejs.org/)
2. 安装 [Rust (rustup)](https://rustup.rs/)（安装时勾选 Visual Studio C++ Build Tools）
3. Windows 10 / 11 系统默认已内置 WebView2，无需额外安装浏览器内核。

## 2. 放入纯局域网 Syncthing 内核（Sidecar）
1. 从官方开源仓库下载 Windows 版 `syncthing.exe`（64 位）。
2. 重命名为 `syncthing-x86_64-pc-windows-msvc.exe`，放入 `src-tauri/binaries/` 目录。
3. 在 Syncthing 配置中关闭「全球发现」与「中继」，仅保留「本地局域网发现」，即可获得千兆/2.5G 纯局域网满速体验。

## 3. 本地运行与打包 `.exe / .msi`
```bash
# 安装依赖与 Tauri CLI
npm install
npm install -D @tauri-apps/cli

# 本地启动桌面端开发模式
npx tauri dev

# 打包为 Windows 安装包（约 10~15 MB，输出在 src-tauri/target/release/bundle/）
npx tauri build
```
