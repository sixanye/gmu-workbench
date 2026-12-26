# Client source

The contents of this directory are the editable sources for the browser half of the plugin.

- `runtime-client.js` — UI logic, routing, dialogs, chat binding, floating-mode glue.
- `extras.css` — CSS additions appended to `bundle-data.json`'s design CSS.
- `bundle-data.json` — page templates, icon sprite, design CSS.
- `defaults.json` — legacy template data (build input only).
- `build_client.py` — builds `../gmu-workbench/client.js`.

Run `python src/build_client.py` from the repository root or from anywhere; paths resolve relative to the script. Only Python's standard library is required.

Host code lives in `../gmu-workbench/index.js`, and the Windows floating helper is `../gmu-workbench/float-helper.ps1`.

See [../docs/DEVELOPMENT.md](../docs/DEVELOPMENT.md) for architecture, floating-assistant data flow and a testing checklist.

> `float-helper.ps1` must remain UTF-8 with BOM for Windows PowerShell 5.1 to read its Chinese strings correctly.
