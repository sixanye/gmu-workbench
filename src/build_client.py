from pathlib import Path
import json

root = Path(__file__).resolve().parent.parent
scratch = Path(__file__).resolve().parent
bundle_dir = root / "gmu-workbench"

bundle = json.loads((scratch / "bundle-data.json").read_text(encoding="utf-8"))
defaults = json.loads((scratch / "defaults.json").read_text(encoding="utf-8"))
extras = (scratch / "extras.css").read_text(encoding="utf-8")

old_css = bundle["css"]
cut = old_css.find("/* ---------- g_μν DSH overlay additions")
if cut < 0:
    raise SystemExit("overlay css marker not found")
bundle["css"] = old_css[:cut] + extras

runtime = (scratch / "runtime-client.js").read_text(encoding="utf-8").strip("\n")

js = []
js.append("window.__ModuleLoader__.load({")
js.append("  id: '@local/gmu-workbench',")
js.append("  factory(require) {")
js.append("    const React = require('react');")
js.append("    const h = React.createElement;")
js.append("    const BUNDLE = " + json.dumps(bundle, ensure_ascii=False) + ";")
js.append("    const DEFAULTS = " + json.dumps(defaults, ensure_ascii=False) + ";")
js.append(runtime)
js.append("  },")
js.append("});")
js.append("")

out = bundle_dir / "client.js"
out.write_text("\n".join(js), encoding="utf-8")
print("wrote", out, out.stat().st_size)
