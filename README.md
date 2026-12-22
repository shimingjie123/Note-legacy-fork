# Note

Note 是面向 Windows 的本地优先桌面工作台，覆盖笔记、块页面、数据库视图、画板/流程图、思维导图与代码页面，使用 Tauri v2、Rust、React/TypeScript 与 SQLite WAL/FTS5 构建。它保持 Schema v7 存储格式兼容（旧的 macOS-only Swift 实现保留在 Git 历史 `v1.0.0` 标签中）。

> 自 2026-12-18 起，本项目只维护、构建、测试并发布 **Windows 桌面版**（`Note.exe` / NSIS 安装包 / WebView2）。macOS、Linux 的菜单、更新器、打包脚本与发布配置不再维护，也不作为验收范围。

> **项目总纲（最高优先级）**：本项目的界面、功能与综合使用体验以 **飞书文档** 和 **WPS 365** 为长期标杆，详见 [`AGENTS.md`](./AGENTS.md)。顶部工具栏图标须配中文说明，流程图与思维导图采用 WPS 风格功能区与图形库面板。

## Downloads

Prebuilt Windows installers are published on [GitHub Releases](https://github.com/shimingjie123/Note/releases):

- **Windows (`x64`)**: [Note-windows-x64-setup.exe](https://github.com/shimingjie123/Note/releases/latest/download/Note-windows-x64-setup.exe)

The installer bundles the offline Draw.io Pad engine and the matching `note-cli.exe` CLI binary next to `Note.exe`. Older macOS `Note-macos-arm64.dmg` assets on the Releases page are historical and no longer maintained.

## Architecture

| Package / directory | Responsibility |
| --- | --- |
| `crates/note-core` | SQLite repositories, Schema v7 compatibility, documents, encrypted notes, versions, search, tags, folders, pages and relational databases |
| `crates/note-canvas` | NoteCanvasDSL, Draw.io XML preservation and projections, SVG, graph layout and topology codecs |
| `crates/note-native-text` | macOS Vision/PDFKit and Windows OCR/PDFium extraction shared by CLI and desktop |
| `crates/note-cli` | `note-cli` command adapters and persistent JSON-lines RPC using the same core |
| `src-tauri/src` | Thin IPC routing, native lifecycle/menu/window integration, offline Draw.io protocol and native platform services |
| `src/api`, `src/types`, `src/store`, `src/styles` | Shared typed contracts, durable-save barrier, navigation state and Light Paper / Dark Aqua theme tokens |
| `src/components` | Notes editor and Inspector; Pad; Map; block Pages and Table/Board/Timeline/List/Calendar/Gallery database views |
| `Resources/drawio-webapp`, `Resources/drawio-bridge` | Bundled offline Draw.io distribution and bridge overlay |
| `scripts/cross` | Isolated real-backend, CLI contract, native and 2x screenshot acceptance tools |

## Data paths

The default database lives at `<local_data_dir>/Notes/notes.sqlite`:

- **macOS**: `~/Library/Application Support/Notes/notes.sqlite`
- **Windows**: `%LOCALAPPDATA%\Notes\notes.sqlite`

Use `--db PATH` / `NOTE_DB_PATH` and `--attachments PATH` / `NOTE_ATTACHMENTS_DIR` to target an explicit database. The Schema v7 layout, externally tagged document/property JSON, and AES-256-GCM note locking format remain compatible with `v1.0.0`.

## Development

Prerequisites: Rust 1.95+, Node.js 24, npm, Python 3, MSVC C++ Build Tools + WebView2 (Windows), and draw.io Desktop `app.asar` (set `DRAWIO_ASAR_PATH` if installed outside its default path).

```sh
npm ci
python scripts/extract-drawio-webapp.py
npm run typecheck
npm run build
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
```

Run `npm run tauri -- dev` for interactive desktop development.

## Packaging

- **Windows** (PowerShell on Windows):
  ```powershell
  ./scripts/build-windows.ps1 -Target x86_64-pc-windows-msvc
  ```
  Also supports `-Target aarch64-pc-windows-msvc`. Packages the NSIS `.exe` installer together with the verified PDFium binary and `note-cli.exe`.
- **Historical macOS scripts**: `scripts/build-app.sh` / `scripts/build-dmg.sh` and the macOS job in `.github/workflows/release.yml` are retained for reference only and are no longer maintained.

## CLI

```sh
note-cli status --json
note-cli doctor --json
note-cli --db /absolute/path/to/test.sqlite note list --json
note help
```

Supports `note`, `pages` / `workspace`, `folder`, `tag`, `smart-folder`, `attachment`, `trash`, `template`, `settings`, `search`, `canvas`, `topology`, `link`, `backup`, `database`, `gui`, `rpc`, and `rpc-stdio`.
