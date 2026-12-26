# Contributing

Thanks for considering a contribution to **gμν 科研工作台**!

## Great ways to help

- Try the plugin on your own Windows + DeepSeek Harness setup and report what worked or broke.
- Suggest new import formats and share small, non-confidential sample files if parsing metadata is involved.
- Improve the Chinese/English documentation, screenshots or onboarding copy.
- Fix bugs or propose small focused features.

## Before opening a PR

1. Read [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and keep your change scoped.
2. Do not commit personal data: workspace files, `workspaces.json`, screenshots with private paths/papers, API keys or session logs.
3. For client UI changes, edit `src/` and rebuild `gmu-workbench/client.js` with `python src/build_client.py`.
4. For PowerShell helpers, keep Windows PowerShell 5.1 compatibility. `float-helper.ps1` must stay UTF-8 **with BOM**.
5. Describe what you manually verified: Windows version, DSH version and user flow. A UI change should include before/after screenshots when helpful.

## Reporting bugs

Use the issue template. Include DSH version, Windows version, minimal reproduction steps and sanitized logs. For security issues see [SECURITY.md](SECURITY.md).

By contributing, you agree that your contributions are licensed under the MIT License.
