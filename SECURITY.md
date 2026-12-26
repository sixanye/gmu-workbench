# Security policy

## Supported versions

Security fixes are provided for the latest released version of gμν 科研工作台 (currently 0.1.x).

## Reporting a vulnerability

Please **do not open a public issue with exploit details**. Use GitHub's private vulnerability reporting for this repository:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability** (GitHub Security Advisories).
3. Describe the affected version, reproduction steps and impact.

If private reporting is unavailable, open a short issue asking the maintainer for a private contact channel without disclosing sensitive details.

## Security model and boundaries

- The plugin is a local desktop integration. Its Host HTTP bridge listens only for local use (same-origin DSH route plus loopback `127.0.0.1:47653`) and can launch local files, websites and applications by design.
- Research files, metadata and activity events stay in the user-selected workspace folder. There is no cloud sync or telemetry built into the workbench.
- When you use AI chat, message content is handled by the model provider configured in your current DSH session, under DSH's own settings and policies.
- Adding a website fetches its page/favicon over the network. Only add URLs you trust.
- The floating panel sends messages to the **currently selected DSH session**. Review the active session title shown in the panel before sending sensitive information.
- Never share your `%APPDATA%\gmu-workbench\workspaces.json`, workspace files, events logs, API keys or DSH session data in a public issue.

## Out of scope

- Vulnerabilities in DeepSeek Harness itself or in third-party apps used to open files should be reported to their respective maintainers.
- Denial-of-service purely from a user opening an intentionally huge or malicious local file is not considered a security boundary; the plugin copies files the user explicitly chose.

Thank you for helping keep users safe.
