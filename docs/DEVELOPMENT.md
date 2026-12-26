# Development guide

## Repository layout

```text
.
├─ README.md                  Project introduction (Chinese + English)
├─ CHANGELOG.md               Release notes
├─ LICENSE                    MIT
├─ assets/                    README images and banner (not required at runtime)
├─ docs/                      Developer and security documentation
├─ gmu-workbench/             Installable DSH plugin package
│  ├─ package.json            DSH manifest, engine range, exports
│  ├─ cordis.patch.yml        Inserts plugin row `gmu-workbench`
│  ├─ index.js                Host half: local HTTP bridge, workspaces, file I/O, floating widget state
│  ├─ client.js               Self-contained browser half (built artifact — do not hand edit)
│  ├─ float-helper.ps1        Windows WPF floating logo + AI panel
│  ├─ window-action.ps1       Minimize / restore the DSH desktop window
│  ├─ pick-folder.ps1, pick-exe.ps1, create-shortcut.ps1
│  ├─ float-logo.png, icon.svg, locale/*.json
│  └─ README.md               Package-level quick guide
└─ src/                       Editable client source and build inputs
   ├─ runtime-client.js        Client UI, routes, state, dialogs, floating-mode glue
   ├─ extras.css               Extended CSS appended to the design bundle CSS
   ├─ bundle-data.json         Base templates / icon sprite / design CSS data
   ├─ defaults.json            Legacy design data used as build input
   └─ build_client.py          Injects sources and writes ../gmu-workbench/client.js
```

`gmu-workbench/client.js` is generated. Edit `src/runtime-client.js` or `src/extras.css`, then rebuild:

```powershell
python .\src\build_client.py
```

The build only uses the Python standard library. It reads `bundle-data.json`, cuts the old overlay CSS at the marker `/* ---------- g_μν DSH overlay additions`, appends `extras.css`, injects `runtime-client.js`, and writes the completed `gmu-workbench/client.js`.

## Host architecture

`gmu-workbench/index.js` is an ESM module exporting `inject = ['webServer']` and `apply(ctx)`.

- Registers a same-origin route `/gmu-workbench-api` on DSH's web server.
- Runs a loopback HTTP server on `127.0.0.1:47653` as fallback for local requests.
- Workspace files: `workspace.json`, `projects/`, `literature/`, `code/`, `data/`, `software/`, `metrics/events.jsonl`, `backups/`.
- Workspace registry: `%APPDATA%\gmu-workbench\workspaces.json`. If absent or empty, there is **no active workspace** and `/state` returns `needsWorkspace: true` with empty arrays.
- `open-folder`, `open-file`, `external` (URL or app), and `launch-app` show the floating helper after launching the external target.
- `getSessionController()` reads `ctx.get('sessionController')` from the DSH host context.

### Floating assistant data flow

```text
client UI (DSH)
  │  before opening an external target: POST /float/context {sessionId,title}
  ▼
Host  ── open file/site/app ──► external application + minimize DSH
  │
  │ spawn: powershell.exe float-helper.ps1 -LogoPath ... -Port 47653 -LogPath ...
  ▼
WPF helper (separate process, always-on-top)
  │  GET /float/widget   every ~520 ms while the panel is open
  │  POST /float/prompt  on Send / Enter
  │  POST /float/cancel  on Stop
  │  POST /float/panel   on panel open / close
  │  POST /float/restored on double-click
  ▼
Host / DSH sessionController
  ├─ events({address:{kind:'session', sessionId}, maxMessages:600}) → text user/assistant messages
  ├─ state({sessionId}) → running, queue
  ├─ prompt({requestId, sessionId, mode:'queue', content:[{type:'text', text}]})
  └─ cancel({sessionId})
```

The client enters floating mode after a successful open call and polls `/float/status` every 650 ms. When the helper calls `/float/restored`, the host restores DSH, clears `floatActive` and increments `restoreSeq`; the client exits floating mode.

### WPF helper notes

- `float-helper.ps1` contains two transparent topmost WPF windows:
  - logo: 62×62 window, centered 44×44 gμν tile;
  - panel: floating AI dialog, default about 424×580, min 340×380.
- Logo `MouseLeftButtonDown` both starts dragging via `DragMove()` and measures movement. A click without movement is delayed by the system double-click interval before toggling the panel. `ClickCount >= 2` cancels that timer and restores the workbench.
- `LocationChanged` on the logo window applies each movement delta to the panel, so the panel follows live while dragging.
- Eight transparent `Thumb` controls (edges + corners, `Opacity="0"` but still hit-testable) resize the panel. `DragDelta` changes Width/Height and compensates Left/Top when dragging top or left edges. The XAML `MinWidth`/`MinHeight` and the handler caps keep the size at least 340×380.
- `DispatcherTimer` polls `/float/widget`, rebuilds message bubbles only when the message signature changes, and updates status, title, running, Stop visibility and send-button enabled state.
- **Save this file as UTF-8 with BOM.** Windows PowerShell 5.1 treats BOM-less non-ASCII scripts as the system ANSI codepage; Chinese UI text would be garbled and could break parsing.

## AI project artwork

Each project stores an optional `art` record in `workspace.json`:

```json
{
  "file": "projects/art/proj-1.svg",
  "generatedAt": "2026-12-26T15:40:19.710Z",
  "revision": 2
}
```

`buildState()` reads the SVG from the workspace and attaches a transient `artData` data URL for the client. `artData` is not written back into `workspace.json`.

`POST /project-art/generate` with `{ "id": "proj-1" }`:

1. Reads the project and takes the project title as the only creative brief (plus a random seed and a direction hint for variation).
2. Resolves the configured DSH text model through `modelController` (fallback `agentDefaultModel`). Reasoning effort is lowered to `off`/`low` when the model advertises it, because SVG layout is a latency-sensitive task.
3. Streams from the Host `llm` service (`llm.stream`) with no tools. Only text blocks become SVG — reasoning content is discarded. The request times out defensively after 90 seconds.
4. Extracts the `<svg>...</svg>` document, checks a tag allowlist, rejects event attributes, external `href`/URLs and dangerous elements. A failed check leaves the previous artwork untouched.
5. Writes `projects/art/<project id>.svg`, updates `project.art.revision`, writes the workspace (with its usual `workspace.json` backup), appends a `project-art` activity event, and returns fresh state.

Concurrency is limited per workspace+project (`projectArtInflight`). If the active workspace changed while generation was in flight, the result is not saved. The client keeps `ui.artBusy` on the project id so every `ai个性化` button is disabled while a request is active; after completion it renders the new image and keeps the button available for another click.

The project list/card markup now intentionally contains **no default chart, fit card or decorative pseudo-artwork**. A project without `art` shows a blank cover area with the `ai个性化` action. On the home view the first project uses a large 3:1 cover zone; mini cards and the project index show the same artwork smaller. Remove test artwork together with the test workspace — never add generated fixtures to a user's working data.

## Testing checklist (manual / local)

Since DSH runs a real local Host and a desktop window, verify on Windows:

1. Syntax-check with Node (`ELECTRON_RUN_AS_NODE=1 DSH_NODE_EXECUTABLE --check client.js/index.js`) and PowerShell parser.
2. Install/reload plugin. With no registry, open plugin: onboarding must show; zero resources, zero sites, zero events.
3. Create workspace from a non-existent path or empty folder; confirm all arrays are empty and `workspace.json` exists with only the schema, timestamp, workspace name, empty arrays.
4. Import representative formats: PDF or Markdown literature; `.py/.ipynb/.nb/.wl/.wls/.m` code; `.csv/.txt/.tsv/.json` data; unknown `.foo`. Confirm titles/language/row-column metadata and list growth beyond template placeholder rows.
5. Open a resource file: DSH minimizes, gμν logo is topmost. Single-click toggles panel; double-click restores DSH. Resize from all four edges/corners; move the logo while the panel is open.
6. Send a message in the panel to a **disposable** DSH session and confirm it arrives in the same session; Stop cancels while running. Do not send test prompts into a real active user conversation.
7. Remove last workspace: confirm onboarding returns without deleting the folder. Remove a non-last workspace: current workspace stays. Never remove user data during tests.
8. Check `%APPDATA%\gmu-workbench\workspaces.json` and workspace folder hashes afterwards if you tested with temporary registrations.
9. Create a project and confirm the artwork area is blank (no chart/fit card). Click `ai个性化` twice and verify two different SVG covers, revisions 1→2, `project-art` events, and that both render. Reload the plugin and confirm the latest cover persists. Delete the temp workspace and restore the user's registry afterwards.
10. For code/data import, confirm their pickers show only `All files (*.*)` and that arbitrary extensions import successfully; known formats should only enrich metadata, never gate import.

For isolated UI testing without a real DSH session, it is useful to serve a tiny local mock of `/float/widget`, `/float/prompt`, `/float/cancel`, `/float/panel` and `/float/restored` and run a copy of the helper against that port, rendering screenshots with WPF `RenderTargetBitmap`. This verifies layout and event logic without touching user data.

## Contributing

- Keep changes focused and describe the Windows/DSH version you tested.
- Do not commit user workspace data, `workspaces.json`, logs from private sessions, API keys or personal paths.
- Follow the existing style: self-contained vanilla JS/CSS in the client, Node standard library only in Host, PowerShell 5.1-compatible helpers.

Questions and ideas are welcome in GitHub Issues.
