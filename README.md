<div align="center">

<img src="assets/banner.svg" alt="gμν 科研工作台 — 本地优先的科研工作台插件" width="100%">

# gμν 科研工作台

**把项目、文献、代码、数据、科研软件与常用网站收进一个本地工作台；当你离开工作台去看文件、网页或软件时，AI 对话跟着你。**

[![Latest release](https://img.shields.io/github/v/release/sixanye/gmu-workbench?display_name=tag&sort=semver&color=355BE0)](https://github.com/sixanye/gmu-workbench/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011%20x64-2B6CB0?logo=windows)](https://github.com/sixanye/gmu-workbench#使用环境)
[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.5-6B5CE7)](https://github.com/deepseek-ai/deepseek-harness)
[![License](https://img.shields.io/badge/license-MIT-2f9e44)](LICENSE)

[下载最新版](https://github.com/sixanye/gmu-workbench/releases/latest) · [功能一览](#功能一览) · [安装](#安装) · [使用环境](#使用环境) · [English](#english)

</div>

> **你的文件只存在你的电脑里。** 工作台本身不预置任何项目、文献、代码、数据、站点或演示记录——第一次打开时，它是一张空白的工作台，等你从「新建工作区」开始。

`gμν 科研工作台`是一个面向个人科研工作的 **DeepSeek Harness（DSH）桌面插件**。它为 Windows 桌面带来一个本地优先的研究空间：不用再在资源管理器、文献阅读器、IDE、数据软件、浏览器和 AI 对话之间反复找上下文。一个工作区就是一个你选择的普通本地文件夹；换工作区只改登记，不会复制或吞掉你的文件。

## 它解决什么

- **研究材料散落各处** → 项目、文献、代码、数据、软件快捷方式、常用站点各有归档位置，又能在同一个工作区里互相关联。
- **看文件时 AI 不在手边** → 打开本地文件、文件夹、网站或科研软件后，DSH 最小化，gμν Logo 悬浮在其它窗口上方；单击即可展开 AI 对话，**不用切回工作台**。
- **工具喜欢“预置数据”** → 默认零实例。所有内容、目录名和统计都由使用者从零建立。
- **资料被锁进 SaaS** → 研究文件按原样存放在本机工作区中，可直接打开、用自己的软件编辑；工作台只维护一个轻量的 `workspace.json` 索引。

## 功能一览

### 01 · 科研项目与资源库

| 模块 | 能力 |
| --- | --- |
| **科研项目** | 卡片式项目目录、按名称/类别/简介筛选、可滚动；新建、删除项目。项目与文献/代码/数据可建立归属关系。 |
| **个人文献库** | 项目文献总表；导入 PDF、Markdown、Word、LaTeX、TXT、PPT、EPUB 等任意文献文件；标题、注释可编辑。Markdown/TXT 识别 `# 标题` 与 `> 注释：…`，LaTeX 识别 `\title{…}`，其余用文件名作标题。 |
| **个人代码库** | **不限格式**。Python、Mathematica（`.nb/.wl/.wls/.m`）、MATLAB、Jupyter、R、Julia、C/C++、JS/TS、Shell 只是示例；源码、笔记本、配置、二进制或任何相关资料都能收录。已知后缀自动识别语言，未知后缀显示「代码文件」。 |
| **个人数据库** | **不限格式**。CSV、TSV、TXT/DAT、Excel、JSON、SQLite、Parquet 等只是示例；表格、文本、二进制、图像或任何数据相关文件都能收录。CSV/TSV 精算行列，TXT/DAT 估算，其余显示类型/大小/时间。`data/` 下是真实文件。 |
| **不按库限制格式** | **代码库和数据库的原生文件选择器只保留 `All files (*.*)`**，Host 不检查扩展名、不做类型白名单——任何本地文件都能导入这两个库。文献库保留常用类型快捷筛选，同时也有 `All files (*.*)`。 |
| **项目子库** | 进入项目可看该项目的文献库 / 代码库 / 数据库；个人总库是所有项目的并集。可把个人资源移入/移出项目而不复制文件。 |

### 02 · AI 个性化项目配图

**新项目配图默认留白**：不再套用同一张「偏振光谱 + 拟合」示例图或静态小装饰——那些只是设计模板内容，不是你的项目成果。每个项目只在用户主动生成后才有自己的封面。

- 每张项目卡上都有 **`ai个性化`** 按钮。点击后，Host 读取**项目标题**作为创作主题，调用当前 DSH 配置的文本模型，生成一张 960×320、横向 3:1 的原创概念插画（SVG）。
- **可重复点击**：每点一次都是一次全新生成——更换随机种子、视觉母题、构图与配色，并更新 `revision`；新图覆盖该项目的上一张配图，但不会改动项目其它数据或资源文件。生成期间按钮禁用并显示「生成中」，结束后自动恢复。
- **持久化**：每张图保存为 `projects/art/<project-id>.svg`，`workspace.json` 的 `project.art` 记录文件、生成时间与版本号；重新打开工作台、重载插件后仍然显示。
- **不伪造科研数据**：提示词明确要求这是概念封面，不绘制数据点、坐标轴或虚构公式。含危险标签/外链/事件处理器的 SVG 会被拒绝；生成失败会保留原有配图并提示原因。
- 生成使用你 DSH 当前默认的模型账号/额度；需要 DSH 有可用文本模型。本机实测一次生成约 5 秒。

<table>
<tr>
<td width="50%"><img src="assets/project-art-v1.svg" alt="光晶格钟探测引力波 · AI 生成封面第一版"></td>
<td width="50%"><img src="assets/project-art-v2.svg" alt="光晶格钟探测引力波 · AI 生成封面第二版"></td>
</tr>
</table>

<p align="center"><sub>同一个项目「光晶格钟探测引力波」连续点两次 ai个性化 的实际生成结果：不同构图与配色（960×320 SVG）。</sub></p>

### 03 · 科研软件与常用站点

- **科研软件**：点「添加科研软件」会先列出从**桌面与开始菜单自动发现**的软件（MATLAB、Illustrator、Mathematica、Origin 等 `.lnk` 快捷方式也在内，自动解析真实 `.exe`）。也可选择「浏览其他程序 / 快捷方式…」手动挑任意 `.exe` 或 `.lnk`；确认名称后在 `software/` 生成真实 Windows 快捷方式与图标。点击即用系统程序启动。移除只删快捷方式，不卸载原软件。
- **常用站点**：输入网址自动抓取站点**品牌名**与 favicon（优先 `og:site_name` / `application-name`，常见科研站点按域名识别）；底部 Dock 固定宽度单行省略，不会因长标题互相重叠。没有默认站点。

### 04 · 本地活动统计

所有操作（打开文件、访问网站、启动软件、导入/删除资源、编辑等）都记入工作区的 `metrics/events.jsonl`。工作台从真实事件计算：

- 今日 / 近 7 日 / 近 30 日的工作概览；
- 按小时的活跃分布、按类别的使用结构；
- 资源使用排行、最近活动记录；
- 首页问候语、日期与年内第 N 日随本机时钟自动更新。

> 它只统计**通过工作台发生的操作**，不观察你的桌面，也不采集外部应用使用时长。相邻事件间隔 ≤15 分钟仅用于估算“连续活跃时段”。

### 05 · 悬浮 AI 助手 —— 离开工作台，对话不中断

这是为“打开文件后页面就跳走了”的问题专门做的功能。

![悬浮 AI 对话面板](assets/floating-ai.png)

<p align="center"><sub>悬浮 AI 对话面板 · WPF 组件真实渲染（浅色聊天内容为自检模拟数据）</sub></p>

- 打开**资源库文件、文件夹、常用网站或科研软件**后，自动出现置顶 gμν 悬浮 Logo。
- **单击 Logo**：打开 / 关闭 AI 对话面板。为区分双击，会有约一个系统双击间隔的等待。
- **按住 Logo 拖动**：面板跟着 Logo 实时移动；可拖到屏幕任意位置。
- **拖动面板四边或四角**：放大、缩小；默认约 424×580，最小 340×380。
- **双击 Logo**：取消待定单击，一键恢复并前置 DSH 工作台。
- 面板始终置顶于当前应用之上。可直接读取当前 DSH 会话的最近消息（最多显示 20 条文本气泡），按 `Enter` 发送、`Shift+Enter` 换行；运行中显示「正在回复…」并提供「停止」。
- 所有消息仍属于**同一个 DSH 会话**：在悬浮面板发的消息会进入主对话，主对话的回复也会显示在面板；不是在插件里另起一套孤立聊天记录。

![发送后：回复中](assets/floating-ai-replying.png)

<p align="center"><sub>点击发送后的悬浮面板：回复中状态、用户气泡、正在回复与停止按钮（自检模拟数据）</sub></p>

技术实现上，Host 通过 DSH 的 `sessionController` 直接读取当前会话事件、`state`、`prompt` 与 `cancel`，不依赖浏览器窗口在最小化时继续发消息。WPF 悬浮窗支持高 DPI、透明圆角、混合方向缩放和实时跟随。

### 06 · 工作区：本地优先，从一个空文件夹开始

- **新建工作区**：指向一个空文件夹或不存在的绝对路径，填写名称；自动生成 `workspace.json` 和目录结构并切换过去。不覆盖已有文件夹。
- **多工作区**：先新建，再在左上角「当前工作区」中切换；每个工作区独立保存自己的资源、站点与统计。
- **重命名 / 从列表移除**：可单独重命名；移除仅改 `%APPDATA%\gmu-workbench\workspaces.json` 登记，不删除文件夹或文件。也允许移除最后一个工作区并回到首次引导页。
- **默认全新**：新工作区所有数组为空（包含常用站点），不预置示例内容。
- 目录结构：

```text
<你的工作区>/
├─ projects/      项目简介与状态
├─ literature/    文献文件
├─ code/          代码与笔记本
├─ data/          数据文件
├─ software/      本机软件快捷方式与图标
├─ metrics/events.jsonl
├─ backups/       workspace.json 的历史备份、移除资源的暂存
└─ workspace.json
```

### 07 · 顺手的小工具

- `Ctrl+K` 搜索文献、代码、数据、项目、软件；
- 右侧真实 DSH 对话窗，可在工作台内直接继续当前 DSH 会话（最近 16 条文本）；
- 侧栏 / 底部 Dock / 右侧对话可收起，宽屏响应式布局；
- 文献标题/注释、代码/数据标题行内编辑；
- 本地 Host API + loopback fallback；无外部数据服务依赖；域名站点图标抓取仅访问你添加的网址。

## 界面预览

![从第一个工作区开始](assets/onboarding.png)

<p align="center"><sub>首次启动：工作台不含实例数据，只显示「从第一个工作区开始」的引导页。</sub></p>

<img src="assets/formats-code.png" alt="多格式代码库" width="100%">

<p align="center"><sub>多格式代码库：Mathematica Notebook、Mathematica、MATLAB、Jupyter Notebook、Wolfram Language 与未知格式文件同屏显示（开发自检截图）。</sub></p>

## 安装

### 使用环境

| 项目 | 要求 / 已验证环境 |
| --- | --- |
| 操作系统 | **Windows 10 / 11 x64**；实测 Windows 11 Home 10.0.26300 |
| DSH | **DeepSeek Harness 桌面版 0.3.0-rc.5**（`package.json` 声明 `^0.3.0-rc.5`） |
| 运行库 | Windows PowerShell **5.1** 与内置 WPF/.NET Framework（Windows 自带）；无需单独安装 Python 或 Node 供日常使用 |
| 浏览器 | 系统默认浏览器即可（验证环境 Edge 145）；仅打开站点/抓 favicon 时使用 |
| 外部软件 | 打开 PDF/Word/Mathematica/代码等依赖系统已有文件关联；建议安装对应的默认应用 |
| 存储 | 你选择的工作区本地文件夹需要可写；插件登记位于 `%APPDATA%\gmu-workbench\workspaces.json` |
| 网络 | 工作台不要求联网；AI 对话使用 DSH 当前配置的模型服务，添加网站时可能访问该站点网页与 favicon |
| 权限 | 普通桌面会话即可；悬浮窗需要允许置顶窗口显示。无需管理员权限（除非你的工作区本身需要） |

> 仅 Windows。悬浮助手的桌面最小化/恢复与 WPF 窗口是 Windows 专有实现。其他操作系统的支持尚未验证。

### 从 Release 安装（推荐）

1. 打开 [最新 Release](https://github.com/sixanye/gmu-workbench/releases/latest)，下载 `gmu-workbench-v0.2.1.zip`。
2. 解压，得到包含 `package.json`、`client.js`、`index.js` 的 `gmu-workbench` 文件夹。
3. 在已安装的 **DSH 桌面版**中打开插件管理界面，选择「添加本地插件 / Add plugin / Install local bundle」，把目录指向解压后的 `gmu-workbench` 文件夹，然后启用它。
   - 如果你的 DSH 会话可以使用插件管理工具，也可以对 `gmu-workbench` 目录的绝对路径执行 `install_bundle`。
4. 在左侧导航点击 **g_μν 个人科研工作台**；第一次你会看到「从第一个工作区开始」。
5. 新建一个空文件夹作为工作区 → 命名 → 开始添加你的项目、文献、代码、数据。

> `@local/gmu-workbench` 是本地插件包，不发布到 npm。请只从本仓库的 Releases 下载打包文件；若你希望可审计地从源码构建，见下方「从源码构建」。

### 从源码构建

仓库已经包含运行所需的构建产物 `gmu-workbench/client.js`。修改界面源码后重新构建只需 Python 3 标准库：

```powershell
python .\src\build_client.py      # 生成 gmu-workbench/client.js
```

`src/runtime-client.js` + `src/extras.css` 是客户端逻辑与额外样式，`src/bundle-data.json` 是设计模板数据，`src/build_client.py` 将 bundle 注入并落入插件的 `client.js`。Host 是 `gmu-workbench/index.js`；Windows 助手脚本是 `gmu-workbench/*.ps1`。更多细节见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

## 第一次使用（60 秒）

1. **新建项目**：左侧「科研项目」→ 新建项目，填写名称/类别/简介/进度。
2. **导入文献**：个人文献库 →「导入文献」→ 选一个 PDF 或 Markdown 文件。它会复制到你的工作区 `literature/`。
3. **打开文献**：点资源右侧的打开箭头。文件交给系统默认应用，DSH 自动最小化，悬浮 Logo 出现。
4. **单击悬浮 Logo**：展开 AI 面板，直接问当前 DSH 会话，例如「帮我总结刚才那篇文献的要点」。按 `Enter` 发送，可拖动面板边界改变大小。
5. **双击悬浮 Logo**：返回工作台。你的文件、项目与对话上下文都还在原处。

> 不想测试文件？也可以点击底部 Dock 的常用站点或科研软件：同样会出现悬浮助手。

## 数据与隐私

- 研究文件、`workspace.json`、`metrics/events.jsonl` 与备份全部写入**你选择的工作区**；工作台不含云端同步、后台账号或遥测。
- 插件提供本地 Host HTTP 服务（DSH 内部前缀与 `127.0.0.1:47653` fallback），仅用于本机 UI 与本机文件桥接。
- **AI 对话**会把消息交给当前 DSH 会话的模型提供方处理；那部分遵循你 DSH 的模型配置与隐私规则，不属于「纯本地」。
- 网站图标抓取会向你添加的 URL 发起网络请求。
- 移除资源时，个人总库的文件会移到 `backups/removed/` 而不是直接擦除；从列表移除工作区绝不删工作区文件夹。

## 当前版本、已知限制与验证

**v0.2.1 — 站点短标签 + 科研软件自动发现与 .lnk 添加（2026-12-27）**

- 站点标签取站点品牌名（`Log in to Overleaf - Overleaf, Online LaTeX Editor` → `Overleaf`）；Dock 固定槽位和单行省略，防止重叠；已有站点名在读取/保存时规范化。
- 添加科研软件：`GET /software/candidates` 自动发现桌面/公共桌面/开始菜单里的 101 个本机软件（实测约 1.7 秒）；下拉选择或手动浏览 `.exe` / `.lnk`。支持 MSI advertised shortcut（Illustrator）与普通快捷方式（MATLAB、Mathematica、Origin）；带启动参数的快捷方式会明确提示暂不支持。


**v0.2.0 — AI 个性化项目配图 + 代码/数据不限格式（2026-12-26）**

已验证的关键路径：

- v0.2.0：新建项目在未生成前**没有旧示例光谱图/拟合卡/小装饰**，主配图区域为空态「配图留白」+ `ai个性化` 按钮；首页首个项目、其它项目小卡与「科研项目」列表均有 `ai个性化` 入口；
- v0.2.0：真实调用 DSH 默认文本模型，根据标题「光晶格钟探测引力波」先后生成两张不同的 960×320 SVG；`revision` 从 1 到 2、事件记录 `project-art`、文件持久化至 `projects/art/proj-1.svg`；再次点击后内容不同且旧版不残留于 `workspace.json`（只存元数据，不放 base64）。另一个标题「星际尘埃的偏振指纹」也成功生成并显示；
- v0.2.0：代码库 / 数据库的原生选择器只保留 `All files (*.*)`；Host 的 `/pick-resource-file` 不再按库给出扩展名列表，`/import-resource` 本身没有白名单；
- Windows 11 + DSH 0.3.0-rc.5 下实际安装、重载、多工作区切换与重命名、从零创建空工作区；
- 从当前 DSH 会话读取文本消息；通过临时 DSH 会话测试悬浮端发送并收到回复（测试后已归档）；
- WPF 面板真实渲染自检：打开/收起、回复中状态、发送/停止按钮、右下与左上边界缩放、最小尺寸限制、Logo 拖动时面板同步跟随（-37.06 → -37.06）、双击恢复回调；
- 多格式资源导入（PDF、Mathematica `.nb/.wl/.m`、MATLAB `.m`、`.ipynb`、TXT、JSON、未知 `.foo` 等）；代码列表超过模板占位行数时自动追加。

限制（请按需评估）：

- 仅支持 **Windows + DSH 桌面版**，并且依赖 DSH 0.3.0-rc.5 的 Host 接口；DSH 更新后可能需要适配。
- 工作台不解析 PDF/Word/Excel 内部结构：文献标题对这类文件使用文件名，数据行列仅对文本表格估算。不提供全文搜索或 OCR。
- 导入是**复制**到工作区，不与源文件自动同步；删除个人总库资源会暂存到 `backups/removed/`。
- AI 个性化配图需要当前 DSH 有可用的文本模型与额度；它是根据标题创作的 **SVG 概念封面**（不是照片/位图模型，也不是严谨数据图），本机一次约 5 秒。生成失败不会覆盖原配图，并会提示原因。
- AI 悬浮对话要求当前 DSH 已有会话；消息只显示文本，不渲染工具调用、图片或思考过程。悬浮面板关闭/恢复后不保留额外聊天副本，消息仍在当前 DSH 会话。
- 面板尺寸最小 340×380；缩放与拖动事件通过 WPF 自检和接口验证，未在所有 DPI/多显示器排列上穷举。

## 参与与反馈

- 发现 bug、想加新格式或新能力：欢迎开 **Issue**；使用过程、你的 DSH 版本、复现步骤和截图会大有帮助。
- Pull Request 也欢迎：请保持改动聚焦，先读 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)，并说明你验证过的场景。
- 安全问题请不要公开贴出利用细节；请按 [SECURITY.md](SECURITY.md) 私下联系。

## English

**gμν Research Workbench** is a local-first **DeepSeek Harness (DSH)** desktop plugin for Windows 10/11.

It gives a solo researcher one place for projects, literature, code, data, app shortcuts and frequently used websites — all built from an empty workspace of your choice. Every workspace is an ordinary local folder with a tiny `workspace.json` index; there is no bundled sample content, no cloud account and no telemetry.

Highlights:

- **Projects & three libraries**: per-project literature/code/data collections plus personal union views; add, detach, delete and edit metadata.
- **AI-personalized project covers**: new projects start with no artwork (no legacy sample chart). An `ai个性化` button generates a 960×320 title-inspired concept cover with the configured DSH model; click again for a new composition. Images are stored as real SVG files under `projects/art/`.
- **Import almost anything**: PDF/Markdown/Word/LaTeX/other literature; any file for the code and data libraries — the pickers for those two libraries only offer *All files (*.*)* and Host never checks an extension. Python, Mathematica `.nb/.wl/.wls/.m`, MATLAB, Jupyter, R, Julia, C/C++, CSV/TSV/TXT/Excel/JSON/SQLite and more are recognized when known. CSV/TSV row & column counts, automatic code-language labels.
- **Floating AI companion**: after opening a file, folder, website or application, a topmost gμν logo remains above other windows. Single-click toggles the AI chat panel, drag the logo to move it together with the panel, drag any edge/corner to resize, double-click to restore the workbench. The panel reads and writes the *current DSH session* directly.
- **Local activity stats** from the workspace's own event log: daily/7-day/30-day overview, hourly distribution, usage by category, recent activity.
- **Workspaces**: create from an empty folder, switch, rename, remove registration without deleting files; first run is a clean onboarding screen.

**Requirements:** Windows 10/11 x64 · DeepSeek Harness desktop 0.3.0-rc.5 (tested, `dsh ^0.3.0-rc.5`) · Windows PowerShell 5.1 + WPF (built into Windows) · system-associated apps for opening documents. The floating helper is Windows-only.

**Install:** download `gmu-workbench-v0.2.1.zip` from [Releases](https://github.com/sixanye/gmu-workbench/releases/latest), unzip, then add the extracted `gmu-workbench` folder (the one directly containing `package.json`) as a local plugin bundle in DSH and enable it. Open **g_μν personal research workbench** in the left sidebar and create your first workspace.

**Privacy:** research files and activity logs stay in your chosen local folder. AI messages and project-title art generation go through your current DSH model provider (prompts contain the project title only; art output is stored in the workspace); website favicon discovery contacts the URLs you add.

Released under the [MIT License](LICENSE). Author: 六安爷 · [@sixanye](https://github.com/sixanye).
