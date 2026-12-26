# Changelog

All notable changes to this project are documented here. The format loosely follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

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
