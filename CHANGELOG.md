# Changelog

All notable changes to this project are documented here. The format loosely follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.1] — 2026-12-27

### Fixed

- Dock site captions now use a short site brand (Overleaf, GitHub, NASA ADS, ...), instead of a raw page title such as `Log in to Overleaf - Overleaf, Online LaTeX Editor`. Labels use a fixed-width single-line slot with ellipsis; existing site records are normalized on read and saved.
- `og:site_name` / `application-name` is now preferred when deriving a site name; common research hosts map to their brand even when the page title is noisy.

### Added

- Adding research software now first lists applications automatically discovered from the Desktop, Public Desktop and Start Menu shortcuts instead of only opening a single-extension file dialog. The picker labels the source and includes a "browse other programs / shortcuts" option.
- `.lnk` shortcuts are accepted directly. Advertised (MSI) shortcuts such as Adobe Illustrator are resolved through the Shell link object when WScript.Shell has an empty target. Arguments-carrying shortcuts are explicitly reported as unsupported instead of being silently dropped.
- `discover-apps.ps1`, `GET /software/candidates`; shortcut working directories are preserved for launching.

### Known limitations

- Shortcuts that require launch arguments are not adopted yet; the picker explains this and asks for the application's main `.exe` instead.

## 0.2.0 — 2026-12-26

### Added

- **AI-personalized project artwork**: each new project starts without any decorative chart. The empty cover area on the overview (and each project card) offers an `ai个性化` button that asks the configured DSH text model for a fresh 960×320 concept illustration based on the project title.
- **Repeatable generation**: every click uses a new variation seed and can replace the project's current cover with a different composition and palette. The `project.art` metadata records revision, timestamp and SVG path; real image files live under `projects/art/`.
- **Safe output pipeline**: generated SVG is validated against a tag allowlist and rejects scripts, external links/resources and event handlers. Failed or invalid generations leave the previous cover untouched.
- **Project-art activity events** (`project-art`) feed the local activity statistics.

### Changed

- **Code and data libraries are truly format-agnostic**: their native file picker now shows only `All files (*.*)` (no per-library extension presets). Host import still has no extension whitelist; known formats only add metadata hints such as language names or row/column estimates.
- UI copy for the code/data import bars now explicitly says both libraries accept any file extension.
- All pre-built design-template artwork for projects (spectrum chart, fit card, mini orbit decorations) is removed from the rendered project cards; only user-generated covers appear.

## [0.1.0] — 2026-12-26

First public release of **gμν 科研工作台 / gμν Research Workbench**, a Windows local-first research workbench plugin for DeepSeek Harness desktop.

### Highlights

- **Clean onboarding**: no bundled workspace, project, literature, code, data, site or event data. The first screen helps the user create a workspace from an empty local folder.
- **Multi-workspace management**: create, switch, rename, and remove registrations without deleting any local folder; removing the last workspace returns to onboarding.
- **Project workbench**: project cards with filtering and scrolling; per-project literature, code and data libraries plus personal union libraries; attach or detach resources without copying.
- **Broad resource import**: no fixed extension whitelist. Literature accepts PDF/Markdown/Word/LaTeX and other files; code accepts Python, Mathematica (`nb/wl/wls/m`), MATLAB, Jupyter, R, Julia, C/C++, JavaScript/TypeScript and more; data accepts CSV, TSV, TXT/DAT, Excel, JSON, SQLite, Parquet and more. Common filters plus `All files (*.*)`.
- **Useful metadata**: Markdown/TXT title and note hints; LaTeX title extraction; automatic code-language labels (Mathematica vs MATLAB for `.m`); row/column estimates for CSV/TSV and text tables. Lists grow beyond the original template row count.
- **Floating AI companion**: opening a resource file, folder, website or research application minimizes the workbench and shows a topmost gμν logo. Single-click toggles a topmost WPF chat panel; drag the logo and the panel follows; drag any edge or corner to resize (default 424×580 DIP, minimum 340×380 DIP); double-click restores the workbench. The panel reads, sends to, and stops the current DSH session through Host `sessionController` APIs.
- **Sites and software**: user-added site tiles with fetched favicon/title; `.exe` shortcuts written to the workspace with extracted icon; no default sites.
- **Local activity insights**: daily/7-day/30-day overviews, hourly distribution, category usage, usage ranking and recent activity from `metrics/events.jsonl`; home date and greeting follow the local clock.
- **Quality of life**: Ctrl+K search, inline literature note editing, real right-side DSH chat, collapsible sidebar/dock/chat, responsive layout, in-app dialogs instead of browser prompts.

### Verified environment

- Windows 11 Home x64, build 10.0.26300
- DeepSeek Harness desktop 0.3.0-rc.5
- Windows PowerShell 5.1.26100
- Microsoft Edge 145 for external sites

### Known limitations at 0.1.0

- Windows and DSH desktop only; DSH host APIs may change in later releases.
- No OCR or full-text search inside PDF/Office files; binary table formats are imported but their internal structure is not parsed.
- AI text is read from a bounded recent session window; tool calls and reasoning blocks are not rendered in the panel.
- Site icon fetching requires network access to the target site.

[0.1.0]: https://github.com/sixanye/gmu-workbench/releases/tag/v0.1.0
[0.2.1]: https://github.com/sixanye/gmu-workbench/releases/tag/v0.2.1
