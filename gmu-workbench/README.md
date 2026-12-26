# gμν 科研工作台 · DSH 插件

本地优先的 Windows 科研工作台，为 DeepSeek Harness（DSH）桌面版打造。

**仓库主页 / 完整功能与截图：** <https://github.com/sixanye/gmu-workbench>  
**下载：** <https://github.com/sixanye/gmu-workbench/releases/latest>

## 适用环境

- Windows 10 / 11 x64（实测 Windows 11 10.0.26300）
- DeepSeek Harness 桌面版 **0.3.0-rc.5**（`engines.dsh: ^0.3.0-rc.5`）
- Windows PowerShell 5.1 与 WPF（Windows 自带）；日常使用不需要额外 Python / Node
- 打开 PDF、Word、Mathematica、MATLAB、代码等文件时，使用系统已有的文件关联应用

## 安装

1. 下载 Release 中的 `gmu-workbench-v0.1.0.zip` 并解压，得到包含此 `package.json` 的 `gmu-workbench` 文件夹。
2. 在 DSH 桌面版的插件管理界面选择添加本地插件 / Add plugin，把目录指向该文件夹并启用。
3. 在左侧导航打开 **g_μν 个人科研工作台**，点击「新建工作区」，选择你自己的空文件夹，从零开始。

也可以直接使用仓库中 `gmu-workbench/` 文件夹安装；`client.js` 已包含构建产物。

## 一分钟上手

- **新建工作区**：一个工作区就是你选择的普通本地文件夹；所有研究文件、`workspace.json` 和统计都保存在那里。默认没有任何项目、文献、代码、数据、站点或事件。
- **项目与三库**：左侧可建科研项目；文献库 / 代码库 / 数据库支持多种真实文件格式导入，个人总库是所有项目的并集。
- **导入不限格式**：文献可导入 PDF、Markdown、Word、LaTeX 等；代码可导入 Python、Mathematica、MATLAB、Jupyter、R、Julia、C/C++ 等；数据可导入 CSV、TXT、TSV、Excel、JSON、SQLite 等。文件选择器始终有 `All files (*.*)`。
- **悬浮 AI 助手**：打开文件、文件夹、网站或科研软件后，gμν Logo 悬浮在其它窗口上方。**单击**开关 AI 对话，**拖动 Logo** 时面板同步移动，**拖动边界**缩放面板，**双击 Logo** 返回工作台。对话直接读写当前 DSH 会话。
- **工作统计**：所有工作台操作记录在 `metrics/events.jsonl`，首页与统计页从真实事件计算。
- **多工作区**：左上角可新建、切换、重命名、从列表移除。移除只改登记表，不删除电脑上的文件或文件夹。

## 隐私

研究文件、活动事件与备份全部只保存在工作区本地文件夹，不内置云同步或遥测。AI 对话由当前 DSH 会话配置的模型提供方处理；添加网站时的 favicon 获取会访问该网址。个人总库移除资源把文件暂存到 `backups/removed/`。

## 许可

MIT License。作者：六安爷 [@sixanye](https://github.com/sixanye)。
