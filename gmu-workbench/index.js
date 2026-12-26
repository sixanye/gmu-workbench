/**
 * Host half of the g_μν workbench.
 *
 * Owns the local-file bridge. The browser half never receives filesystem access:
 * it calls these loopback endpoints to read actual workspace files, open them with
 * their registered Windows applications, edit metadata, and start the native
 * always-on-top floating logo after launching an external site or application.
 */
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { existsSync, readFileSync, statSync, createReadStream, readdirSync } from 'node:fs';
import { readFile, writeFile, copyFile, appendFile, mkdir, access, unlink, rename, open } from 'node:fs/promises';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

export const inject = ['webServer'];

const API_PREFIX = '/gmu-workbench-api';
const FALLBACK_PORT = 47653;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);

function readDesktop() {
  try {
    const out = execFileSync('powershell.exe', [
      '-NoProfile', '-Command',
      "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')",
    ], { encoding: 'utf8', timeout: 8000, windowsHide: true }).trim();
    if (out && existsSync(out)) return out;
  } catch (_) { /* fall through */ }
  const candidates = [path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'OneDrive', 'Desktop')];
  return candidates.find((p) => existsSync(p)) || path.join(os.homedir(), 'Desktop');
}

const DESKTOP = readDesktop();
const REGISTRY_DIR = path.join(process.env.APPDATA || os.homedir(), 'gmu-workbench');
const REGISTRY_FILE = path.join(REGISTRY_DIR, 'workspaces.json');
const AUTHOR_NAME = '六安爷';

function workspacePathKey(value) {
  return path.resolve(String(value || '')).replace(/[\\/]+$/, '').toLowerCase();
}

function workspaceNameFromDisk(rootPath) {
  try {
    const raw = JSON.parse(readFileSync(path.join(rootPath, 'workspace.json'), 'utf8'));
    return raw && raw.workspace && raw.workspace.name ? String(raw.workspace.name).trim() : '';
  } catch (_) { return ''; }
}

function loadWorkspaceRegistry() {
  let saved = null;
  try { saved = JSON.parse(readFileSync(REGISTRY_FILE, 'utf8')); } catch (_) { /* first run */ }
  const items = [];
  const seen = new Set();
  if (saved && Array.isArray(saved.items)) {
    for (const item of saved.items) {
      if (!item || typeof item.path !== 'string' || !item.path.trim()) continue;
      let resolved;
      try { resolved = path.resolve(item.path); } catch (_) { continue; }
      const key = workspacePathKey(resolved);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      items.push({ path: resolved, name: String(item.name || workspaceNameFromDisk(resolved) || path.basename(resolved) || '工作区').trim().slice(0, 60) });
    }
  }
  let active = saved && typeof saved.active === 'string' ? saved.active : '';
  if (!items.some((item) => workspacePathKey(item.path) === workspacePathKey(active))) {
    active = items.length ? items[0].path : '';
  }
  return { version: 1, active, items };
}

let workspaceRegistry = loadWorkspaceRegistry();
let WORKSPACE_ROOT = workspaceRegistry.active;

async function persistWorkspaceRegistry(next) {
  await mkdir(REGISTRY_DIR, { recursive: true });
  await writeFile(REGISTRY_FILE, JSON.stringify(next, null, 2), 'utf8');
  workspaceRegistry = next;
}

function workspaceSummaries() {
  return workspaceRegistry.items.map((item) => {
    let available = false;
    let counts = null;
    try {
      const raw = JSON.parse(readFileSync(path.join(item.path, 'workspace.json'), 'utf8'));
      if (raw && Array.isArray(raw.library) && Array.isArray(raw.projects)) {
        available = true;
        counts = {
          projects: raw.projects.length, library: raw.library.length,
          code: Array.isArray(raw.code) ? raw.code.length : 0,
          data: Array.isArray(raw.data) ? raw.data.length : 0,
        };
      }
    } catch (_) { /* unavailable path remains listed until the user removes it */ }
    return {
      path: item.path, name: item.name, available, counts,
      active: workspacePathKey(item.path) === workspacePathKey(WORKSPACE_ROOT),
    };
  });
}

let fallbackServer = null;
let floatActive = false;
let floatRestoreSeq = 0;
let floatProcess = null;
let activeFloatRequest = null;
let floatSessionId = '';
let floatSessionTitle = '';
let floatPanelOpen = false;
let hostPluginCtx = null;
const projectArtInflight = new Set();

function safePath(relative) {
  if (typeof relative !== 'string' || !relative) throw new Error('path required');
  const abs = path.resolve(WORKSPACE_ROOT, relative);
  if (abs !== WORKSPACE_ROOT && !abs.startsWith(WORKSPACE_ROOT + path.sep)) throw new Error('path outside workspace');
  return abs;
}

async function readWorkspace() {
  const raw = await readFile(path.join(WORKSPACE_ROOT, 'workspace.json'), 'utf8');
  const state = JSON.parse(raw);
  if (Array.isArray(state.sites)) {
    for (const site of state.sites) {
      if (site && typeof site.name === 'string' && typeof site.url === 'string') {
        site.name = friendlySiteName(site.name, site.url);
      }
    }
  }
  return state;
}

async function writeWorkspace(state) {
  const dir = path.join(WORKSPACE_ROOT, 'backups');
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try {
    await copyFile(path.join(WORKSPACE_ROOT, 'workspace.json'), path.join(dir, `workspace-${stamp}.json`));
  } catch (_) { /* first write has no backup */ }
  await writeFile(path.join(WORKSPACE_ROOT, 'workspace.json'), JSON.stringify(state, null, 2), 'utf8');
}

function encodeDataUrl(file, mime) {
  try {
    return `data:${mime};base64,` + readFileSync(file).toString('base64');
  } catch (_) {
    return '';
  }
}

async function buildState() {
  if (!WORKSPACE_ROOT) {
    return {
      schema: 1,
      workspace: { name: '', root: '', path: '', desktop: DESKTOP },
      counts: { projects: 0, library: 0, code: 0, data: 0, software: 0, sites: 0 },
      projects: [], library: [], code: [], data: [], software: [], sites: [], events: [],
      workspaces: workspaceSummaries(),
      author: AUTHOR_NAME,
      needsWorkspace: true,
      float: { active: floatActive, restoreSeq: floatRestoreSeq, panelOpen: floatPanelOpen, hasSession: !!floatSessionId },
    };
  }
  const state = await readWorkspace();
  state.workspace = { ...(state.workspace || {}), path: WORKSPACE_ROOT, desktop: DESKTOP };
  state.counts = {
    projects: state.projects.length,
    library: state.library.length,
    code: state.code.length,
    data: state.data.length,
    software: state.software.length,
    sites: Array.isArray(state.sites) ? state.sites.length : 0,
  };
  for (const item of state.software) {
    const icon = safePath(item.icon || '');
    if (existsSync(icon)) item.iconData = encodeDataUrl(icon, 'image/png');
  }
  for (const project of state.projects || []) {
    try {
      if (project.art && project.art.file) {
        const artFile = safePath(project.art.file);
        if (existsSync(artFile)) project.artData = encodeDataUrl(artFile, 'image/svg+xml');
      }
    } catch (_) { /* an invalid optional artwork reference must not hide the project */ }
  }
  for (const list of [state.code, state.data]) {
    for (const item of list) {
      try {
        const s = statSync(safePath(item.file));
        item.size = s.size;
        item.mtime = s.mtimeMs;
      } catch (_) { item.size = 0; item.mtime = 0; }
    }
  }
  try {
    const rawEvents = await readFile(path.join(WORKSPACE_ROOT, 'metrics', 'events.jsonl'), 'utf8');
    state.events = rawEvents.split(/\r?\n/).filter(Boolean).slice(-2000).map((line) => {
      try { return JSON.parse(line); } catch (_) { return null; }
    }).filter(Boolean);
  } catch (_) {
    state.events = [];
  }
  state.workspaces = workspaceSummaries();
  state.author = AUTHOR_NAME;
  state.needsWorkspace = false;
  state.float = { active: floatActive, restoreSeq: floatRestoreSeq, panelOpen: floatPanelOpen, hasSession: !!floatSessionId };
  return state;
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin)) return true;
  if (origin === 'null' || origin.startsWith('file://') || origin.startsWith('dsh-app://')) return true;
  return false;
}

function bad(res, message, status = 400) {
  json(res, status, { ok: false, error: message });
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 1024 * 1024) throw new Error('request too large');
  }
  if (!data) return {};
  return JSON.parse(data);
}

function launchDetached(file, args = [], options = {}) {
  const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true, ...options });
  child.on('error', () => {});
  child.unref();
}

function openWithDefault(abs) {
  const ext = path.extname(abs).toLowerCase();
  // Markdown/Python have no file association on this Windows install. Open them in
  // the built-in Notepad so every library row really opens something useful.
  if (ext === '.md' || ext === '.py' || ext === '.txt') {
    launchDetached('notepad.exe', [abs], { windowsHide: false });
  } else {
    launchDetached('explorer.exe', [abs], { windowsHide: false });
  }
}

function openUrl(url) {
  launchDetached('rundll32.exe', ['url.dll,FileProtocolHandler', url]);
}

function launchApp(target, workingDirectory = '') {
  const cwd = workingDirectory && existsSync(workingDirectory) ? workingDirectory : path.dirname(target);
  launchDetached(target, [], { cwd, windowsHide: false });
}

async function runWindowAction(action) {
  const script = path.join(HERE, 'window-action.ps1');
  await execFileAsync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Action', action,
  ], { timeout: 6000, windowsHide: true }).catch(() => {});
}

async function showFloatHelper() {
  const script = path.join(HERE, 'float-helper.ps1');
  const logo = path.join(HERE, 'float-logo.png');
  if (!existsSync(script) || !existsSync(logo)) throw new Error('floating logo helper not installed');
  if (floatProcess) {
    const previous = floatProcess;
    floatProcess = null;
    try { previous.kill(); } catch (_) {}
  }
  await runWindowAction('minimize');
  floatActive = true;
  floatPanelOpen = false;
  const child = spawn('powershell.exe', [
    '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', script, '-LogoPath', logo, '-Port', String(FALLBACK_PORT),
    '-LogPath', path.join(os.tmpdir(), 'gmu-workbench-float.log'),
  ], { detached: false, stdio: 'ignore', windowsHide: true });
  floatProcess = child;
  child.on('exit', () => {
    if (floatProcess === child) {
      floatProcess = null;
      floatActive = false;
      floatPanelOpen = false;
    }
  });
  child.on('error', () => {
    if (floatProcess === child) {
      floatProcess = null;
      floatActive = false;
      floatPanelOpen = false;
    }
  });
  child.unref();
}

function getSessionController() {
  if (!hostPluginCtx) return null;
  try {
    if (typeof hostPluginCtx.get === 'function') {
      const service = hostPluginCtx.get('sessionController');
      if (service) return service;
    }
    return hostPluginCtx.sessionController || null;
  } catch (_) { return null; }
}

function floatContentText(content) {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content.filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text).join('\n').trim();
}

async function floatWidgetState() {
  const base = {
    ok: true, active: floatActive, panelOpen: floatPanelOpen, connected: false,
    sessionId: floatSessionId, title: floatSessionTitle || '当前 DSH 会话',
    running: false, messages: [], error: '',
  };
  if (!floatActive) return base;
  const controller = getSessionController();
  if (!controller) return { ...base, error: 'DSH 会话服务暂不可用' };
  if (!floatSessionId) return { ...base, error: '没有连接到当前 DSH 会话' };
  try {
    const signal = new AbortController().signal;
    const page = await controller.events({
      address: { kind: 'session', sessionId: floatSessionId }, maxMessages: 600,
    }, signal);
    const state = await controller.state({ sessionId: floatSessionId }, signal);
    const messages = [];
    for (const entry of (page && page.records) || []) {
      if (!entry || entry.type !== 'event' || !entry.event) continue;
      const event = entry.event;
      if (event.type === 'user/message' && event.data && event.data.source && event.data.source.kind === 'user') {
        const text = floatContentText(event.data.content);
        if (text) messages.push({ role: 'user', text: text.slice(0, 12000), pending: false });
      } else if (event.type === 'assistant/message' && event.data && event.data.message) {
        const text = floatContentText(event.data.message.content);
        if (text) messages.push({ role: 'assistant', text: text.slice(0, 12000), pending: false });
      }
    }
    if (Array.isArray(state && state.queue)) {
      for (const queued of state.queue) {
        if (!queued || queued.placement === 'context') continue;
        const text = floatContentText(queued.content);
        if (text) messages.push({ role: 'user', text: text.slice(0, 12000), pending: true });
      }
    }
    return {
      ...base, connected: true, title: floatSessionTitle || '当前 DSH 会话',
      running: !!(state && state.running), messages: messages.slice(-20),
    };
  } catch (error) {
    return { ...base, error: '读取当前会话失败：' + (error && error.message ? error.message : String(error)) };
  }
}

async function floatPrompt(text) {
  const controller = getSessionController();
  if (!controller) return { ok: false, error: 'DSH 会话服务暂不可用' };
  if (!floatSessionId) return { ok: false, error: '没有连接到当前 DSH 会话；请双击 logo 回到工作台后重新打开' };
  try {
    let timeZone = 'Asia/Shanghai';
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || timeZone; } catch (_) {}
    const result = await controller.prompt({
      requestId: 'gmu-float-' + randomUUID(), sessionId: floatSessionId,
      mode: 'queue', content: [{ type: 'text', text }], clientTimeZone: timeZone,
    }, new AbortController().signal);
    if (result && result.accepted === false) return { ok: false, error: 'DSH 没有接受这条消息' };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: '发送失败：' + (error && error.message ? error.message : String(error)) };
  }
}

async function projectArtModelSelection() {
  if (!hostPluginCtx) throw new Error('DSH 宿主上下文不可用');
  const get = (name) => {
    try { return typeof hostPluginCtx.get === 'function' ? hostPluginCtx.get(name) : hostPluginCtx[name]; }
    catch (_) { return null; }
  };
  const modelController = get('modelController');
  if (modelController && typeof modelController.catalog === 'function') {
    const catalog = await modelController.catalog();
    if (catalog && catalog.default && catalog.default.provider && catalog.default.model) return catalog.default;
  }
  const defaultModel = get('agentDefaultModel');
  if (defaultModel && typeof defaultModel.currentSelection === 'function') {
    const selected = defaultModel.currentSelection();
    if (selected && selected.provider && selected.model) return selected;
  }
  throw new Error('没有可用的 DSH 文本模型，无法生成项目配图');
}

async function projectArtGenerationConfig() {
  const selected = await projectArtModelSelection();
  let reasoningEffort;
  try {
    const llm = hostPluginCtx.get('llm');
    if (llm && typeof llm.resolveModelInfo === 'function') {
      const info = await llm.resolveModelInfo(selected.provider, selected.model);
      const ids = info && info.reasoning && Array.isArray(info.reasoning.efforts)
        ? info.reasoning.efforts.map((item) => item.id) : [];
      if (ids.includes('off')) reasoningEffort = 'off';
      else if (ids.includes('low')) reasoningEffort = 'low';
      else if (ids.includes(selected.reasoningEffort)) reasoningEffort = selected.reasoningEffort;
    }
  } catch (_) { /* adapter may not expose metadata; keep provider defaults */ }
  return { provider: selected.provider, model: selected.model, reasoningEffort };
}

function sanitizeProjectArtSvg(raw) {
  const allowed = new Set([
    'svg', 'g', 'defs', 'title', 'desc', 'style', 'symbol', 'use', 'marker',
    'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'pattern', 'filter',
    'fegaussianblur', 'feoffset', 'femerge', 'femergenode', 'feblend', 'fecolormatrix',
    'fecomposite', 'feflood', 'feturbulence', 'fedisplacementmap', 'fepointlight',
    'fespotlight', 'fecomponenttransfer', 'fefunca', 'fefuncr', 'fefuncg', 'fefuncb',
    'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'textpath',
  ]);
  let svg = String(raw || '').trim().replace(/^\uFEFF/, '');
  if (!svg || svg.length > 120000) throw new Error('AI 返回的配图过大或为空');
  svg = svg.replace(/<!--[\s\S]*?-->/g, '').trim();
  const tagRe = /<\/?\s*([a-zA-Z][\w:-]*)\b/g;
  let match;
  while ((match = tagRe.exec(svg))) {
    if (!allowed.has(match[1].toLowerCase())) {
      throw new Error('AI 返回的 SVG 包含不支持的标签：' + match[1]);
    }
  }
  if (/\s+on[a-z][\w-]*\s*=/i.test(svg)) throw new Error('AI 返回的 SVG 包含事件处理器');
  const hrefRe = /\b(?:xlink:)?href\s*=\s*(["'])([\s\S]*?)\1/gi;
  while ((match = hrefRe.exec(svg))) {
    if (!String(match[2] || '').trim().startsWith('#')) throw new Error('AI 返回的 SVG 包含外部链接');
  }
  const withoutNamespaces = svg.replace(/\sxmlns(?::[a-z0-9_-]+)?\s*=\s*("[^"]*"|'[^']*')/gi, '');
  if (/\b(?:https?:|data:|file:|javascript:)/i.test(withoutNamespaces)) throw new Error('AI 返回的 SVG 包含外部资源');
  if (/@import\b/i.test(svg) || /url\(\s*['"]?(?!#)/i.test(withoutNamespaces)) throw new Error('AI 返回的 SVG 包含外部样式');
  if (!/\bviewBox\s*=\s*["'][^"']+["']/i.test(svg)) svg = svg.replace(/^<svg\b/i, '<svg viewBox="0 0 960 320"');
  if (!/\swidth\s*=\s*["']/i.test(svg.slice(0, svg.indexOf('>') + 1))) svg = svg.replace(/^<svg\b/i, '<svg width="960"');
  if (!/\sheight\s*=\s*["']/i.test(svg.slice(0, svg.indexOf('>') + 1))) svg = svg.replace(/^<svg\b/i, '<svg height="320"');
  return svg;
}

function extractProjectArtSvg(text) {
  let value = String(text || '').trim().replace(/^\uFEFF/, '');
  const fenced = value.match(/```(?:svg|xml)?\s*([\s\S]*?)```/i);
  if (fenced) value = fenced[1].trim();
  const start = value.search(/<svg(?:\s|>)/i);
  const end = value.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new Error('AI 没有返回完整的 SVG 配图，请重试');
  return sanitizeProjectArtSvg(value.slice(start, end + 6).trim());
}

async function generateProjectArtSvg(project, revision) {
  const llm = hostPluginCtx && hostPluginCtx.get('llm');
  if (!llm || typeof llm.stream !== 'function') throw new Error('当前 DSH 没有可用的文本生成服务');
  const config = await projectArtGenerationConfig();
  const directions = [
    '深蓝到青色的冷调，以光波、晶格、轨道或流体线条构成节奏',
    '暖金与深蓝的对照，以星尘、干涉纹或精密仪器意象构成画面',
    '米白纸感底色配克制的青绿与赭石，以科学手绘、剖面或几何构造表达',
    '暗色背景配柔和发光，以粒子轨迹、波前、等高线或时间切片表达',
  ];
  const direction = directions[Math.floor(Math.random() * directions.length)];
  const nonce = randomUUID().slice(0, 8);
  const title = String(project.name || '未命名项目').slice(0, 120);
  const system = '你是一位科学概念艺术指导。只输出一张完整、合法、可直接渲染的 SVG 源码：从 <svg 开始，到 </svg> 结束，不要解释，不要 Markdown 代码围栏。仅使用 SVG 内置矢量元素和 presentation attributes；禁止 script、foreignObject、image、iframe、object、embed、外部链接、字体文件、事件处理器。使用 <style> 时只能写内部类选择器，禁止 @import 和任何外部 url()。不要绘制伪造的定量坐标轴、数据点或公式，不要把封面做成统计图。所有 id 必须唯一，XML 文本中的 & < > 必须正确转义。';
  const prompt = '请为科研项目「' + title + '」创作一张 3:1 横幅概念封面，作为这个项目唯一的个性化配图。\n'
    + '目标：让读者一眼联想到标题里的研究主题，但采用原创的抽象、隐喻式科学艺术语言；构图有明确视觉中心、前后层次和呼吸感；色彩精致克制，接近顶级科学期刊封面或现代博物馆海报的质感。\n'
    + '此次是第 ' + revision + ' 版，随机种子 ' + nonce + '。请每次重新创作出不同的意象、构图与配色，而不是只换颜色；' + direction + '。\n'
    + '如写入标题，只使用简洁的小号文字；不得捏造数据、机构、作者或实验结论。\n'
    + '硬性格式：<svg xmlns="http://www.w3.org/2000/svg" width="960" height="320" viewBox="0 0 960 320">...</svg>。为 960×320 的完整横幅构图，所有关键元素位于画布内。篇幅紧凑，最多约 60 个元素。只输出 SVG。';
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 90000);
  let deltas = '';
  const completedBlocks = [];
  let finishError = '';
  try {
    const stream = llm.stream({
      provider: config.provider, model: config.model,
      ...(config.reasoningEffort ? { reasoningEffort: config.reasoningEffort } : {}),
      system, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      maxTokens: 8000, signal: controller.signal,
    });
    for await (const chunk of stream) {
      if (!chunk) continue;
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') deltas += chunk.text;
      else if (chunk.type === 'block-end' && chunk.block && chunk.block.type === 'text' && typeof chunk.block.text === 'string') completedBlocks.push(chunk.block.text);
      else if (chunk.type === 'finish' && chunk.reason) {
        if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
          finishError = chunk.reason.failure && chunk.reason.failure.message ? chunk.reason.failure.message : '模型生成未完成';
        } else if (chunk.reason.kind === 'max-tokens') finishError = '模型输出达到上限，配图不完整';
      }
    }
  } catch (error) {
    if (timedOut) throw new Error('AI 配图生成超时（90 秒），请重试');
    throw error;
  } finally { clearTimeout(timeout); }
  if (timedOut) throw new Error('AI 配图生成超时（90 秒），请重试');
  const finalText = deltas.trim() ? deltas : completedBlocks.join('\n');
  if (!/<\/svg>/i.test(finalText) && !finishError) finishError = '模型没有返回完整的 SVG 配图，请重试';
  if (finishError) throw new Error(finishError);
  return extractProjectArtSvg(finalText);
}

async function appendEvent(kind, payload) {
  try {
    await mkdir(path.join(WORKSPACE_ROOT, 'metrics'), { recursive: true });
    await appendFile(path.join(WORKSPACE_ROOT, 'metrics', 'events.jsonl'),
      JSON.stringify({ at: new Date().toISOString(), kind, ...payload }) + '\n', 'utf8');
  } catch (_) { /* event logging is best effort */ }
}

function nextNumericId(list, prefix) {
  let max = 0;
  for (const item of list || []) {
    const match = String(item && item.id || '').match(/(\d+)$/);
    if (match) max = Math.max(max, Number(match[1]) || 0);
  }
  return prefix + (max + 1);
}

function normalizeSiteUrl(raw) {
  let value = String(raw || '').trim();
  if (!value) throw new Error('请输入网站网址');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = 'https://' + value;
  let parsed;
  try { parsed = new URL(value); } catch (_) { throw new Error('请输入完整网址，例如 https://arxiv.org'); }
  if (!/^https?:$/i.test(parsed.protocol)) throw new Error('网址需以 http:// 或 https:// 开头');
  parsed.hash = '';
  return parsed;
}

function siteUrlIdentity(value) {
  try { return new URL(value).href.replace(/\/$/, '').toLowerCase(); }
  catch (_) { return String(value || '').replace(/\/$/, '').toLowerCase(); }
}

const SITE_BRANDS = [
  ['github.com', 'GitHub'], ['gist.github.com', 'GitHub Gist'], ['overleaf.com', 'Overleaf'],
  ['arxiv.org', 'arXiv'], ['ui.adsabs.harvard.edu', 'NASA ADS'], ['adsabs.harvard.edu', 'NASA ADS'],
  ['simbad.cds.unistra.fr', 'SIMBAD'], ['vizier.cds.unistra.fr', 'VizieR'],
  ['gea.esac.esa.int', 'Gaia Archive'], ['zenodo.org', 'Zenodo'], ['orcid.org', 'ORCID'],
  ['scholar.google.com', 'Google Scholar'], ['doi.org', 'DOI'], ['crossref.org', 'Crossref'],
  ['apps.webofknowledge.com', 'Web of Science'], ['scopus.com', 'Scopus'],
  ['inspirehep.net', 'INSPIRE-HEP'], ['nasa.gov', 'NASA'], ['esa.int', 'ESA'],
];

function siteBrandFromHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  for (const [domain, brand] of SITE_BRANDS) {
    if (host === domain || host.endsWith('.' + domain)) return brand;
  }
  return '';
}

function friendlySiteName(rawName, rawUrl) {
  let parsed = null;
  try { parsed = new URL(rawUrl); } catch (_) {}
  const host = parsed ? parsed.hostname.replace(/^www\./i, '') : '';
  const brand = siteBrandFromHost(host);
  if (brand) return brand;
  let value = decodeHtmlEntities(String(rawName || '')).replace(/\s+/g, ' ').trim();
  if (value) {
    value = value
      .replace(/^(?:(?:log|sign)\s*in|login|signin|log\s*on|register|sign\s*up|create\s+an?\s+account)\s*(?:to|into|at|on|for)?\s+/i, '')
      .replace(/^(?:登录|登入|注册|欢迎来到|欢迎访问)\s*/i, '');
    const left = value.split(/\s+(?:[-–—|·•:]\s+|::\s+)|,\s+|，|。|\s{2,}/)[0].trim()
      .replace(/^welcome\s+to\s+/i, '')
      .replace(/^[\s|·•\-–—:]+|[\s|·•\-–—:]+$/g, '');
    if (left.length >= 2 && left.length <= 24) return left;
  }
  return host || '网站';
}

function decodeHtmlEntities(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…' };
  return String(text || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (whole, ref) => {
    if (ref[0] === '#') {
      const code = ref[1].toLowerCase() === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : whole;
    }
    const entity = named[ref.toLowerCase()];
    return entity == null ? whole : entity;
  });
}

function htmlAttr(tag, name) {
  const match = String(tag).match(new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i'));
  return match ? decodeHtmlEntities(match[1] || match[2] || match[3] || '') : '';
}

function sniffImage(buffer) {
  if (!buffer || buffer.length < 8) return null;
  if (buffer[0] === 0x89 && buffer.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  if (buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1 && buffer[3] === 0) return 'image/x-icon';
  const head = buffer.toString('utf8', 0, Math.min(buffer.length, 400)).trimStart();
  if (head.startsWith('<svg') || (/^<\?xml/i.test(head) && head.includes('<svg'))) return 'image/svg+xml';
  return null;
}

async function readLimited(response, limit) {
  const reader = response.body && response.body.getReader ? response.body.getReader() : null;
  if (!reader) return Buffer.from(await response.arrayBuffer()).subarray(0, limit);
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || !value.length) continue;
    const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    if (total + chunk.length > limit) {
      chunks.push(chunk.subarray(0, limit - total));
      try { await reader.cancel(); } catch (_) {}
      break;
    }
    chunks.push(chunk);
    total += chunk.length;
  }
  return Buffer.concat(chunks, Math.min(total, limit));
}

async function detectSiteInfo(siteUrl) {
  let html = '';
  let finalUrl = siteUrl;
  try {
    const response = await fetch(siteUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) gmu-workbench/1.0',
        accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.4',
      },
    });
    if (response.ok) {
      finalUrl = response.url || finalUrl;
      const contentType = String(response.headers.get('content-type') || '').toLowerCase();
      if (!contentType || contentType.includes('html') || contentType.includes('xml')) {
        html = (await readLimited(response, 700 * 1024)).toString('utf8');
      } else {
        try { await response.body.cancel(); } catch (_) {}
      }
    } else {
      try { await response.body.cancel(); } catch (_) {}
    }
  } catch (_) { /* The site may still have /favicon.ico; try that below. */ }

  let title = '';
  let metaSiteName = '';
  const metas = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metas) {
    const key = (htmlAttr(tag, 'property') || htmlAttr(tag, 'name')).toLowerCase();
    if (key === 'og:site_name' || key === 'application-name') {
      metaSiteName = htmlAttr(tag, 'content').replace(/\s+/g, ' ').trim();
      if (metaSiteName) break;
    }
  }
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) title = decodeHtmlEntities(titleMatch[1].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  if (!title) title = metaSiteName;

  const candidates = [];
  const seen = new Set();
  const addCandidate = (href, score) => {
    if (!href) return;
    try {
      const absolute = new URL(href, finalUrl).href;
      if (!/^https?:/i.test(absolute) || seen.has(absolute)) return;
      seen.add(absolute);
      candidates.push({ url: absolute, score });
    } catch (_) {}
  };
  for (const tag of (html.match(/<link\b[^>]*>/gi) || [])) {
    const rel = htmlAttr(tag, 'rel').toLowerCase();
    if (!rel.includes('icon')) continue;
    const sizes = htmlAttr(tag, 'sizes');
    const nums = (sizes.match(/\d+/g) || []).map(Number);
    let score = rel.includes('apple-touch-icon') ? 100 : 10;
    score += Math.min(256, Math.max(0, ...nums));
    addCandidate(htmlAttr(tag, 'href'), score);
  }
  candidates.sort((a, b) => b.score - a.score);
  addCandidate(new URL('/favicon.ico', finalUrl).href, 0);

  let iconData = '';
  for (const candidate of candidates.slice(0, 6)) {
    try {
      const response = await fetch(candidate.url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(5000),
        headers: {
          accept: 'image/avif,image/webp,image/png,image/svg+xml,image/*,*/*;q=0.7',
          referer: finalUrl,
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) gmu-workbench/1.0',
        },
      });
      if (!response.ok) {
        try { await response.body.cancel(); } catch (_) {}
        continue;
      }
      const length = Number(response.headers.get('content-length') || 0);
      if (length > 400 * 1024) {
        try { await response.body.cancel(); } catch (_) {}
        continue;
      }
      const buffer = await readLimited(response, 320 * 1024);
      const mime = sniffImage(buffer);
      if (mime) { iconData = 'data:' + mime + ';base64,' + buffer.toString('base64'); break; }
    } catch (_) { /* try the next candidate */ }
  }

  if (!iconData) {
    try {
      const hostname = new URL(siteUrl).hostname;
      const response = await fetch('https://www.google.com/s2/favicons?domain=' + encodeURIComponent(hostname) + '&sz=64', {
        redirect: 'follow', signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        const buffer = await readLimited(response, 160 * 1024);
        const mime = sniffImage(buffer);
        if (mime) iconData = 'data:' + mime + ';base64,' + buffer.toString('base64');
      }
    } catch (_) {}
  }

  const hostname = new URL(siteUrl).hostname.replace(/^www\./i, '');
  return { title: friendlySiteName(metaSiteName || title || hostname, finalUrl), iconData, finalUrl };
}

let discoveredAppsCache = { at: 0, list: null };

async function listDiscoveredApps() {
  if (Array.isArray(discoveredAppsCache.list) && Date.now() - discoveredAppsCache.at < 30000) return discoveredAppsCache.list;
  const script = path.join(HERE, 'discover-apps.ps1');
  if (!existsSync(script)) throw new Error('software discovery helper not installed');
  const result = await execFileAsync('powershell.exe', [
    '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script,
  ], { encoding: 'utf8', timeout: 30000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  let list = JSON.parse(String(result.stdout || '').replace(/^\uFEFF/, '').trim() || '[]');
  if (!Array.isArray(list)) list = list ? [list] : [];
  list = list.filter((item) => item && typeof item.name === 'string' && typeof item.target === 'string'
    && item.name.trim() && existsSync(item.target)).map((item) => ({
      name: item.name.trim().slice(0, 100), target: path.resolve(item.target),
      source: String(item.source || '').slice(0, 40),
    }));
  discoveredAppsCache = { at: Date.now(), list };
  return list;
}

async function resolveShortcutInfo(linkPath) {
  const script = path.join(HERE, 'discover-apps.ps1');
  if (!existsSync(script)) throw new Error('shortcut resolver not installed');
  const result = await execFileAsync('powershell.exe', [
    '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script, '-ResolvePath', linkPath,
  ], { encoding: 'utf8', timeout: 15000, windowsHide: true, maxBuffer: 1024 * 1024 });
  let info = JSON.parse(String(result.stdout || '').replace(/^\uFEFF/, '').trim() || '{}');
  if (Array.isArray(info)) info = info[0] || { ok: false };
  return info;
}

async function moveToRemovedBackup(relativePath) {
  if (!relativePath) return null;
  const source = safePath(relativePath);
  if (!existsSync(source)) return null;
  const dir = path.join(WORKSPACE_ROOT, 'backups', 'removed');
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(dir, stamp + '-' + path.basename(source));
  await rename(source, target);
  return path.relative(WORKSPACE_ROOT, target).replace(/\\/g, '/');
}

async function readTextHead(filePath, maxBytes = 16384) {
  let handle = null;
  try {
    handle = await open(filePath, 'r');
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } catch (_) { return ''; }
  finally { if (handle) { try { await handle.close(); } catch (_) {} } }
}

function tabularShape(text, delimiter = ',') {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (!lines.length) return { rows: 0, columns: 0 };
  let columns = 1;
  let quoted = false;
  for (const ch of lines[0]) {
    if (ch === '"') quoted = !quoted;
    else if (ch === delimiter && !quoted) columns += 1;
  }
  return { rows: Math.max(0, lines.length - 1), columns };
}

function codeLanguageFor(fileName, sampleText = '') {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  const labels = {
    '.py': 'Python', '.pyw': 'Python', '.ipynb': 'Jupyter Notebook',
    '.wl': 'Wolfram Language', '.wls': 'Wolfram Language', '.nb': 'Mathematica Notebook', '.nbp': 'Mathematica Notebook',
    '.r': 'R', '.rmd': 'R Markdown', '.jl': 'Julia', '.c': 'C', '.h': 'C / C++ Header', '.cpp': 'C++', '.cc': 'C++', '.cxx': 'C++', '.hpp': 'C++ Header',
    '.js': 'JavaScript', '.jsx': 'React', '.ts': 'TypeScript', '.tsx': 'React', '.java': 'Java', '.go': 'Go', '.rs': 'Rust',
    '.f': 'Fortran', '.f90': 'Fortran', '.f95': 'Fortran', '.sql': 'SQL', '.sh': 'Shell', '.bash': 'Shell', '.ps1': 'PowerShell', '.tex': 'LaTeX',
    '.lua': 'Lua', '.rb': 'Ruby', '.php': 'PHP', '.swift': 'Swift', '.kt': 'Kotlin', '.scala': 'Scala', '.mjs': 'JavaScript', '.cjs': 'JavaScript',
  };
  if (ext === '.m') {
    const sample = String(sampleText || '');
    if (/\(\*/.test(sample) || /(?:^|\n)\s*(?:BeginPackage|ClearAll|Needs|SetDirectory)\s*\[/.test(sample)) return 'Mathematica';
    if (/^\s*%/m.test(sample) || /^\s*(?:function|classdef)\b/m.test(sample)) return 'MATLAB';
    return 'MATLAB / Mathematica';
  }
  return labels[ext] || '代码文件';
}

function dataShapeFromText(text, ext) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (!lines.length) return {};
  if (ext === '.csv') return tabularShape(text, ',');
  if (ext === '.tsv' || ext === '.tab') return tabularShape(text, '\t');
  if (ext === '.txt' || ext === '.dat') {
    const result = { rows: lines.length };
    const first = lines[0];
    if (first.includes('\t')) result.columns = tabularShape(text, '\t').columns;
    else if (first.includes(',')) result.columns = tabularShape(text, ',').columns;
    else {
      const counts = lines.slice(0, 12).map((line) => line.trim().split(/\s+/).length);
      if (counts.length > 1 && counts[0] > 1 && counts.every((n) => n === counts[0])) result.columns = counts[0];
    }
    return result;
  }
  return {};
}

async function handleApi(req, res, url) {
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin)) {
    res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', vary: 'Origin' });
    res.end(JSON.stringify({ ok: false, error: 'origin not allowed' }));
    return;
  }
  if (origin) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.writeHead(204);
    res.end();
    return;
  }
  let route = decodeURIComponent(url.pathname);
  if (route.startsWith(API_PREFIX)) route = route.slice(API_PREFIX.length);
  if (!route.startsWith('/')) route = '/' + route;

  if (route === '/state' && req.method === 'GET') {
    json(res, 200, { ok: true, workspace: WORKSPACE_ROOT, ...(await buildState()) });
    return;
  }
  if (route === '/health') {
    json(res, 200, { ok: true, service: 'gmu-workbench', workspace: WORKSPACE_ROOT });
    return;
  }
  if (route === '/software/candidates' && req.method === 'GET') {
    try {
      const candidates = await listDiscoveredApps();
      json(res, 200, { ok: true, candidates });
    } catch (error) {
      bad(res, '扫描桌面与开始菜单快捷方式失败：' + (error && error.message ? error.message : String(error)), 500);
    }
    return;
  }
  if (route === '/read' && req.method === 'GET') {
    const rel = url.searchParams.get('path') || '';
    const abs = safePath(rel);
    const text = await readFile(abs, 'utf8');
    const limit = 16000;
    json(res, 200, { ok: true, path: rel, text: text.length > limit ? text.slice(0, limit) + '\n…' : text, size: text.length });
    return;
  }
  if (route === '/float/status' && req.method === 'GET') {
    json(res, 200, {
      ok: true, active: floatActive, restoreSeq: floatRestoreSeq,
      panelOpen: floatPanelOpen, hasSession: !!floatSessionId,
    });
    return;
  }
  if (route === '/float/widget' && req.method === 'GET') {
    json(res, 200, await floatWidgetState());
    return;
  }
  if (route === '/float/restored') {
    floatActive = false;
    floatPanelOpen = false;
    floatRestoreSeq += 1;
    floatProcess = null;
    await runWindowAction('restore');
    json(res, 200, { ok: true });
    return;
  }
  if (req.method !== 'POST') { bad(res, 'not found', 404); return; }

  const body = await readBody(req);

  if (route === '/project-art/generate') {
    const projectId = String(body.id || '').trim();
    if (!projectId) { bad(res, '缺少项目 id'); return; }
    if (!WORKSPACE_ROOT) { bad(res, '请先新建或打开一个工作区'); return; }
    const wsRoot = WORKSPACE_ROOT;
    const inflightKey = wsRoot + '|' + projectId;
    if (projectArtInflight.has(inflightKey)) { bad(res, '这张 AI 配图正在生成，请稍候再试', 409); return; }
    projectArtInflight.add(inflightKey);
    try {
      const workspaceState = await readWorkspace();
      const project = (workspaceState.projects || []).find((item) => item.id === projectId);
      if (!project) { bad(res, '项目不存在', 404); return; }
      const revision = (Number(project.art && project.art.revision) || 0) + 1;
      const svg = await generateProjectArtSvg(project, revision);
      if (WORKSPACE_ROOT !== wsRoot) { bad(res, '工作区已切换，本次配图没有保存', 409); return; }
      const safeId = String(project.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      const artDir = path.join(wsRoot, 'projects', 'art');
      const relativeArt = 'projects/art/' + safeId + '.svg';
      await mkdir(artDir, { recursive: true });
      await writeFile(path.join(artDir, safeId + '.svg'), svg, 'utf8');
      const fresh = await readWorkspace();
      const target = (fresh.projects || []).find((item) => item.id === projectId);
      if (!target) throw new Error('项目在生成过程中被移除');
      target.art = { file: relativeArt, generatedAt: new Date().toISOString(), revision };
      await writeWorkspace(fresh);
      await appendEvent('project-art', { id: target.id, title: target.name, revision });
      const nextState = await buildState();
      json(res, 200, { ok: true, state: nextState, project: (nextState.projects || []).find((item) => item.id === projectId) });
    } catch (error) {
      bad(res, 'AI 配图生成失败：' + (error && error.message ? error.message : String(error)), 502);
    } finally {
      projectArtInflight.delete(inflightKey);
    }
    return;
  }

  if (route === '/float/context') {
    floatSessionId = typeof body.sessionId === 'string' ? body.sessionId.trim().slice(0, 160) : '';
    floatSessionTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
    json(res, 200, { ok: true, hasSession: !!floatSessionId });
    return;
  }
  if (route === '/float/panel') {
    floatPanelOpen = !!body.open;
    json(res, 200, { ok: true, panelOpen: floatPanelOpen });
    return;
  }
  if (route === '/float/prompt') {
    const text = String(body.text || '').trim();
    if (!text) { json(res, 200, { ok: false, error: '消息不能为空' }); return; }
    if (text.length > 12000) { json(res, 200, { ok: false, error: '消息过长（最多 12000 字符）' }); return; }
    json(res, 200, await floatPrompt(text));
    return;
  }
  if (route === '/float/cancel') {
    const controller = getSessionController();
    if (!controller || !floatSessionId) { json(res, 200, { ok: false, error: '没有可停止的当前会话' }); return; }
    try {
      const value = await controller.cancel({ sessionId: floatSessionId });
      json(res, 200, { ok: true, accepted: !!(value && value.accepted) });
    } catch (error) {
      json(res, 200, { ok: false, error: '停止失败：' + (error && error.message ? error.message : String(error)) });
    }
    return;
  }
  if (route === '/pick-folder') {
    try {
      const result = await execFileAsync('powershell.exe', [
        '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'pick-folder.ps1'),
      ], { encoding: 'utf8', timeout: 180000, windowsHide: true });
      const picked = String(result.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
      json(res, 200, { ok: true, path: picked && existsSync(picked) ? picked : null });
    } catch (error) {
      bad(res, 'folder picker failed: ' + (error && error.message ? error.message : String(error)), 500);
    }
    return;
  }
  if (route === '/create-workspace') {
    let value = String(body.path || '').trim().replace(/^["']|["']$/g, '');
    if (!value) { bad(res, '请选择或填写工作区文件夹'); return; }
    if (!path.isAbsolute(value)) { bad(res, '请填写绝对路径，例如 D:\\Research\\new-workspace'); return; }
    const folder = path.resolve(value);
    if (workspaceRegistry.items.some((item) => workspacePathKey(item.path) === workspacePathKey(folder))) {
      bad(res, '这个文件夹已在工作区列表中', 409);
      return;
    }
    if (existsSync(folder)) {
      if (!statSync(folder).isDirectory()) { bad(res, '所选路径不是文件夹'); return; }
      let entries = [];
      try { entries = readdirSync(folder); }
      catch (error) { bad(res, '无法读取文件夹：' + (error && error.message ? error.message : String(error)), 500); return; }
      if (entries.length) { bad(res, '请选择一个空文件夹（可在选择框里新建文件夹），以免覆盖已有内容'); return; }
    } else {
      try { await mkdir(folder, { recursive: true }); }
      catch (error) { bad(res, '无法创建文件夹：' + (error && error.message ? error.message : String(error)), 500); return; }
    }
    const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || path.basename(folder) || '新工作区';
    try {
      for (const sub of ['literature', 'code', 'data', 'software', 'projects', 'metrics', 'backups']) {
        await mkdir(path.join(folder, sub), { recursive: true });
      }
      const initial = {
        schema: 1, createdAt: new Date().toISOString(), workspace: { name, root: folder },
        projects: [], library: [], code: [], data: [], software: [],
        sites: [],
      };
      await writeFile(path.join(folder, 'workspace.json'), JSON.stringify(initial, null, 2), 'utf8');
      await writeFile(path.join(folder, 'metrics', 'events.jsonl'), '', 'utf8');
    } catch (error) {
      bad(res, '初始化工作区失败：' + (error && error.message ? error.message : String(error)), 500);
      return;
    }
    const next = { ...workspaceRegistry, active: folder, items: [...workspaceRegistry.items, { path: folder, name }] };
    await persistWorkspaceRegistry(next);
    WORKSPACE_ROOT = folder;
    json(res, 200, { ok: true, state: await buildState(), workspace: { path: folder, name } });
    return;
  }
  if (route === '/switch-workspace') {
    const key = workspacePathKey(body.path);
    const entry = workspaceRegistry.items.find((item) => workspacePathKey(item.path) === key);
    if (!entry) { bad(res, '这个工作区不在列表中', 404); return; }
    try {
      const raw = JSON.parse(readFileSync(path.join(entry.path, 'workspace.json'), 'utf8'));
      if (!raw || !Array.isArray(raw.library)) throw new Error('not a workspace');
    } catch (_) { bad(res, '这个工作区的 workspace.json 不可用', 404); return; }
    const next = { ...workspaceRegistry, active: entry.path };
    await persistWorkspaceRegistry(next);
    WORKSPACE_ROOT = entry.path;
    json(res, 200, { ok: true, state: await buildState(), workspace: entry });
    return;
  }
  if (route === '/rename-workspace') {
    const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) { bad(res, '请输入工作区名称'); return; }
    const key = workspacePathKey(body.path);
    const entry = workspaceRegistry.items.find((item) => workspacePathKey(item.path) === key);
    if (!entry) { bad(res, '这个工作区不在列表中', 404); return; }
    const file = path.join(entry.path, 'workspace.json');
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      raw.workspace = { ...(raw.workspace || {}), name, root: entry.path };
      await writeFile(file, JSON.stringify(raw, null, 2), 'utf8');
    } catch (error) {
      bad(res, '重命名失败：' + (error && error.message ? error.message : String(error)), 500);
      return;
    }
    const next = {
      ...workspaceRegistry,
      items: workspaceRegistry.items.map((item) => workspacePathKey(item.path) === key ? { ...item, name } : item),
    };
    await persistWorkspaceRegistry(next);
    json(res, 200, { ok: true, state: await buildState(), workspace: { path: entry.path, name } });
    return;
  }
  if (route === '/remove-workspace') {
    const key = workspacePathKey(body.path);
    const index = workspaceRegistry.items.findIndex((item) => workspacePathKey(item.path) === key);
    if (index < 0) { bad(res, '这个工作区不在列表中', 404); return; }
    const removed = workspaceRegistry.items[index];
    const remaining = workspaceRegistry.items.filter((_, itemIndex) => itemIndex !== index);
    let active = workspaceRegistry.active;
    if (workspacePathKey(active) === key) active = remaining.length ? remaining[0].path : '';
    const next = { ...workspaceRegistry, active, items: remaining };
    await persistWorkspaceRegistry(next);
    const activeChanged = workspacePathKey(active) !== workspacePathKey(WORKSPACE_ROOT);
    if (activeChanged) WORKSPACE_ROOT = active;
    json(res, 200, { ok: true, state: await buildState(), removed: { path: removed.path, name: removed.name }, activeChanged });
    return;
  }

  if (route === '/open-file') {
    const abs = safePath(body.path);
    await access(abs);
    openWithDefault(abs);
    await appendEvent('file-open', { path: body.path, title: body.title || path.basename(abs) });
    await new Promise((resolve) => setTimeout(resolve, 320));
    await showFloatHelper();
    json(res, 200, { ok: true });
    return;
  }
  if (route === '/open-folder') {
    const abs = body.path ? safePath(body.path) : WORKSPACE_ROOT;
    await access(abs);
    launchDetached('explorer.exe', [abs], { windowsHide: false });
    await new Promise((resolve) => setTimeout(resolve, 280));
    await showFloatHelper();
    json(res, 200, { ok: true, path: abs });
    return;
  }
  if (route === '/external') {
    const kind = body.kind;
    let target = null;
    if (kind === 'url') {
      if (typeof body.url !== 'string' || !/^https?:\/\//i.test(body.url)) { bad(res, 'invalid url'); return; }
      openUrl(body.url);
      target = body.url;
    } else if (kind === 'app') {
      const state = await readWorkspace();
      const app = state.software.find((item) => item.id === body.id);
      if (!app || !existsSync(app.target)) { bad(res, 'application target not found', 404); return; }
      launchApp(app.target, app.workingDirectory || '');
      target = app.target;
    } else { bad(res, 'kind must be url or app'); return; }
    await appendEvent('external-open', { kind, target, label: body.label || '' });
    await new Promise((resolve) => setTimeout(resolve, kind === 'url' ? 450 : 900));
    await showFloatHelper();
    json(res, 200, { ok: true });
    return;
  }
  if (route === '/launch-app') {
    const state = await readWorkspace();
    const app = state.software.find((item) => item.id === body.id);
    if (!app || !existsSync(app.target)) { bad(res, 'application target not found', 404); return; }
    launchApp(app.target, app.workingDirectory || '');
    await appendEvent('app-open', { target: app.target, title: app.name });
    await new Promise((resolve) => setTimeout(resolve, 800));
    await showFloatHelper();
    json(res, 200, { ok: true });
    return;
  }
  if (route === '/add-project') {
    const state = await readWorkspace();
    state.projects = Array.isArray(state.projects) ? state.projects : [];
    const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name) { bad(res, 'project name is required'); return; }
    const category = String(body.category || '').replace(/\s+/g, ' ').trim().slice(0, 40) || '科研项目';
    const description = String(body.description || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    let progress = Number(body.progress);
    if (!Number.isFinite(progress)) progress = 0;
    progress = Math.max(0, Math.min(100, Math.round(progress)));
    const project = { id: nextNumericId(state.projects, 'proj-'), name, category, description, progress };
    state.projects.push(project);
    await writeWorkspace(state);
    await appendEvent('project-add', { id: project.id, title: project.name });
    json(res, 200, { ok: true, state: await buildState(), project });
    return;
  }
  if (route === '/remove-project') {
    const state = await readWorkspace();
    state.projects = Array.isArray(state.projects) ? state.projects : [];
    const index = state.projects.findIndex((project) => project.id === body.id);
    if (index < 0) { bad(res, 'project not found', 404); return; }
    const [removed] = state.projects.splice(index, 1);
    let detached = 0;
    for (const key of ['library', 'code', 'data']) {
      for (const item of state[key] || []) {
        if (Array.isArray(item.projectIds) && item.projectIds.includes(removed.id)) {
          item.projectIds = item.projectIds.filter((id) => id !== removed.id);
          detached += 1;
        }
      }
    }
    await writeWorkspace(state);
    await appendEvent('project-remove', { id: removed.id, title: removed.name, detached });
    json(res, 200, { ok: true, state: await buildState(), detached });
    return;
  }
  if (route === '/pick-resource-file') {
    const kind = body.kind === 'code' ? 'code'
      : body.kind === 'data' ? 'data'
      : body.kind === 'library' ? 'library' : null;
    if (!kind) { bad(res, 'kind must be library, code or data'); return; }
    const filter = kind === 'library'
      ? 'Common literature (*.pdf;*.md;*.markdown;*.txt;*.doc;*.docx;*.odt;*.rtf;*.tex;*.epub;*.djvu;*.ppt;*.pptx)|*.pdf;*.md;*.markdown;*.txt;*.doc;*.docx;*.odt;*.rtf;*.tex;*.epub;*.djvu;*.ppt;*.pptx|All files (*.*)|*.*'
      : 'All files (*.*)|*.*';
    const title = kind === 'code' ? 'Choose any file for the code library (all formats)'
      : kind === 'data' ? 'Choose any file for the data library (all formats)'
      : 'Choose a literature file';
    try {
      const result = await execFileAsync('powershell.exe', [
        '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass',
        '-File', path.join(HERE, 'pick-exe.ps1'), '-Filter', filter, '-Title', title,
      ], { encoding: 'utf8', timeout: 180000, windowsHide: true });
      const picked = String(result.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
      json(res, 200, { ok: true, path: picked && existsSync(picked) ? picked : null });
    } catch (error) {
      bad(res, 'file picker failed: ' + (error && error.message ? error.message : String(error)), 500);
    }
    return;
  }
  if (route === '/import-resource') {
    const kind = body.kind;
    if (kind !== 'code' && kind !== 'data' && kind !== 'library') { bad(res, 'kind must be library, code or data'); return; }
    let sourcePath = String(body.path || '').trim();
    if (!sourcePath) { bad(res, 'path is required'); return; }
    sourcePath = path.resolve(sourcePath);
    if (!existsSync(sourcePath) || !statSync(sourcePath).isFile()) { bad(res, 'file not found'); return; }
    const ext = path.extname(sourcePath).toLowerCase();
    const state = await readWorkspace();
    const list = state[kind] = Array.isArray(state[kind]) ? state[kind] : [];
    let projectId = typeof body.projectId === 'string' && body.projectId ? body.projectId : null;
    if (projectId && !(state.projects || []).some((project) => project.id === projectId)) {
      bad(res, 'project not found', 404);
      return;
    }
    const dirName = kind === 'code' ? 'code' : kind === 'data' ? 'data' : 'literature';
    const dirAbs = path.join(WORKSPACE_ROOT, dirName);
    await mkdir(dirAbs, { recursive: true });
    const originalName = path.basename(sourcePath);
    const stem = path.basename(originalName, ext);
    let fileName = originalName;
    let suffix = 2;
    while (existsSync(path.join(dirAbs, fileName))) { fileName = stem + '-' + suffix + ext; suffix += 1; }
    await copyFile(sourcePath, path.join(dirAbs, fileName));
    const relativeFile = dirName + '/' + fileName;
    let title = String(body.title || stem).replace(/\s+/g, ' ').trim().slice(0, 80) || stem;
    const id = nextNumericId(list, kind === 'code' ? 'code-' : kind === 'data' ? 'data-' : 'lit-');
    let item;
    if (kind === 'code') {
      const sample = await readTextHead(path.join(dirAbs, fileName), 16384);
      item = { id, title, file: relativeFile, language: codeLanguageFor(originalName, sample), projectIds: projectId ? [projectId] : [] };
    } else if (kind === 'data') {
      item = { id, title, file: relativeFile, projectIds: projectId ? [projectId] : [] };
      const dataExt = ext.toLowerCase();
      if (['.csv', '.tsv', '.tab', '.txt', '.dat'].includes(dataExt) && statSync(path.join(dirAbs, fileName)).size <= 12 * 1024 * 1024) {
        const shape = dataShapeFromText(await readFile(path.join(dirAbs, fileName), 'utf8'), dataExt);
        if (shape.rows != null) item.rows = shape.rows;
        if (shape.columns != null) item.columns = shape.columns;
      }
    } else {
      let text = '';
      let note = '';
      if (['.md', '.markdown', '.txt'].includes(ext)) text = await readTextHead(path.join(dirAbs, fileName), 32768);
      else if (ext === '.tex') text = await readTextHead(path.join(dirAbs, fileName), 32768);
      const heading = text.match(/^\s*#\s+(.+?)\s*$/m);
      const texTitle = ext === '.tex' ? text.match(/\\title\s*\{([^{}\r\n]+)\}/) : null;
      if (heading) title = heading[1].replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || stem;
      else if (texTitle) title = texTitle[1].replace(/\s+/g, ' ').trim().slice(0, 80) || stem;
      if (['.md', '.markdown', '.txt'].includes(ext)) {
        const noteLine = text.match(/^\s*>\s*注释\s*[：:]\s*(.+?)\s*$/m);
        note = noteLine && !/[（(]尚未填写注释[)）]/.test(noteLine[1]) ? noteLine[1].trim() : '';
      }
      item = { id, title, note, file: relativeFile, isNew: true, projectIds: projectId ? [projectId] : [] };
    }
    list.unshift(item);
    await writeWorkspace(state);
    await appendEvent(kind + '-add', { id, title, path: relativeFile });
    json(res, 200, { ok: true, state: await buildState(), item });
    return;
  }
  if (route === '/remove-resource') {
    const kind = body.kind;
    if (kind !== 'library' && kind !== 'code' && kind !== 'data') { bad(res, 'kind must be library, code or data'); return; }
    const state = await readWorkspace();
    const list = Array.isArray(state[kind]) ? state[kind] : [];
    const index = list.findIndex((item) => item.id === body.id);
    if (index < 0) { bad(res, 'resource not found', 404); return; }
    const item = list[index];
    const projectId = typeof body.projectId === 'string' && body.projectId ? body.projectId : null;
    if (projectId) {
      if (!(state.projects || []).some((project) => project.id === projectId)) { bad(res, 'project not found', 404); return; }
      item.projectIds = Array.isArray(item.projectIds) ? item.projectIds.filter((id) => id !== projectId) : [];
      await writeWorkspace(state);
      await appendEvent('resource-detach', { kind, id: item.id, title: item.title, projectId });
      json(res, 200, { ok: true, state: await buildState(), detached: true });
      return;
    }
    list.splice(index, 1);
    state[kind] = list;
    await writeWorkspace(state);
    let removedFile = null;
    let fileMoveError = '';
    try { removedFile = await moveToRemovedBackup(item.file); }
    catch (error) { fileMoveError = error && error.message ? error.message : String(error); }
    await appendEvent(kind + '-remove', { id: item.id, title: item.title, path: item.file });
    json(res, 200, { ok: true, state: await buildState(), removed: item.id, removedFile, fileMoveError });
    return;
  }
  if (route === '/save-library') {
    const state = await readWorkspace();
    const item = state.library.find((entry) => entry.id === body.id);
    if (!item) { bad(res, 'library item not found', 404); return; }
    const title = String(body.title || '').trim();
    const note = String(body.note || '').trim();
    if (!title) { bad(res, 'title is required'); return; }
    const abs = safePath(item.file);
    const text = await readFile(abs, 'utf8');
    let lines = text.split(/\r?\n/);
    if (lines[0] && lines[0].startsWith('# ')) lines[0] = '# ' + title;
    try {
      let i = lines.findIndex((line) => line.startsWith('> 注释'));
      if (i >= 0) lines[i] = '> 注释：' + (note || '（尚未填写注释）');
      else {
        const heading = lines.findIndex((line) => line.startsWith('# '));
        if (heading >= 0) lines.splice(heading + 1, 0, '', '> 注释：' + (note || '（尚未填写注释）'));
      }
    } catch (_) { /* keep body */ }
    await writeFile(abs, lines.join('\n'), 'utf8');
    item.title = title;
    item.note = note;
    item.isNew = false;
    await writeWorkspace(state);
    await appendEvent('library-edit', { id: item.id, title });
    json(res, 200, { ok: true, state: await buildState() });
    return;
  }
  if (route === '/add-library') {
    const state = await readWorkspace();
    const title = String(body.title || '').replace(/\s+/g, ' ').trim();
    if (!title) { bad(res, 'title is required'); return; }
    const note = String(body.note || '').trim();
    const projectId = typeof body.projectId === 'string' && body.projectId ? body.projectId : null;
    if (projectId && !state.projects.some((project) => project.id === projectId)) {
      bad(res, 'project not found', 404);
      return;
    }
    const max = state.library.reduce((n, entry) => Math.max(n, Number(String(entry.id).replace(/\D/g, '')) || 0), 0);
    const id = 'lit-' + String(max + 1).padStart(2, '0');
    const rel = 'literature/' + id + '.md';
    const text = '# ' + title + '\n\n> 注释：' + (note || '（尚未填写注释）') + '\n\n## 阅读摘录\n\n这是在本机工作区新建的文献阅读文件。\n';
    await mkdir(WORKSPACE_ROOT + path.sep + 'literature', { recursive: true });
    await writeFile(path.join(WORKSPACE_ROOT, rel), text, 'utf8');
    state.library.unshift({
      id, title, note, file: rel, isNew: true, usage: '0 次 · 0m',
      projectIds: projectId ? [projectId] : [],
    });
    await writeWorkspace(state);
    await appendEvent('library-add', { id, title });
    json(res, 200, { ok: true, state: await buildState() });
    return;
  }
  if (route === '/save-code-title' || route === '/save-data-title') {
    const state = await readWorkspace();
    const listKey = route === '/save-code-title' ? 'code' : 'data';
    const item = state[listKey].find((entry) => entry.id === body.id);
    if (!item) { bad(res, 'item not found', 404); return; }
    const title = String(body.title || '').trim();
    if (!title) { bad(res, 'title is required'); return; }
    item.title = title;
    await writeWorkspace(state);
    await appendEvent(listKey + '-edit', { id: item.id, title });
    json(res, 200, { ok: true, state: await buildState() });
    return;
  }
  if (route === '/pick-exe') {
    const script = path.join(HERE, 'pick-exe.ps1');
    try {
      const result = await execFileAsync('powershell.exe', [
        '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script,
      ], { encoding: 'utf8', timeout: 180000, windowsHide: true });
      const picked = String(result.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
      json(res, 200, { ok: true, path: picked && existsSync(picked) ? picked : null });
    } catch (error) {
      bad(res, 'file picker failed: ' + (error && error.message ? error.message : String(error)), 500);
    }
    return;
  }
  if (route === '/add-software') {
    const rawTarget = String(body.path || '').trim();
    if (!rawTarget) { bad(res, 'path is required'); return; }
    let target = path.resolve(rawTarget);
    if (!existsSync(target) || !statSync(target).isFile()) { bad(res, 'executable or shortcut not found'); return; }
    const sourceExt = path.extname(target).toLowerCase();
    let workingDirectory = '';
    let shortcutSource = '';
    if (sourceExt === '.lnk') {
      try {
        const info = await resolveShortcutInfo(target);
        if (!info || !info.ok) { bad(res, '这个快捷方式无法解析为可启动的程序：' + ((info && info.error) || '目标不存在')); return; }
        if (String(info.arguments || '').trim()) { bad(res, '这个快捷方式带有启动参数，当前版本暂不支持。请选择软件主程序的 .exe，或使用不带参数的快捷方式。'); return; }
        shortcutSource = target;
        target = path.resolve(String(info.target));
        if (info.workingDirectory && existsSync(String(info.workingDirectory))) workingDirectory = String(info.workingDirectory);
      } catch (error) {
        bad(res, '读取快捷方式失败：' + (error && error.message ? error.message : String(error)), 500);
        return;
      }
    } else if (sourceExt !== '.exe') {
      bad(res, '请选择 .exe 程序，或桌面 / 开始菜单里的 .lnk 快捷方式');
      return;
    }
    if (!existsSync(target) || !statSync(target).isFile() || path.extname(target).toLowerCase() !== '.exe') {
      bad(res, '快捷方式的目标不是有效的 .exe 程序');
      return;
    }
    const state = await readWorkspace();
    if ((state.software || []).some((item) => path.resolve(item.target || '').toLowerCase() === target.toLowerCase())) {
      bad(res, 'this application is already in the shortcut list');
      return;
    }
    const id = 'app-' + Date.now().toString(36);
    const fallbackName = path.basename(shortcutSource || target, path.extname(shortcutSource || target));
    const display = String(body.name || fallbackName).trim().slice(0, 80) || fallbackName;
    const shortcutRel = 'software/' + id + '.lnk';
    const iconRel = 'software/icons/' + id + '.png';
    const shortcutAbs = safePath(shortcutRel);
    const iconAbs = safePath(iconRel);
    await mkdir(path.dirname(iconAbs), { recursive: true });
    await mkdir(path.dirname(shortcutAbs), { recursive: true });
    try {
      await execFileAsync('powershell.exe', [
        '-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', path.join(HERE, 'create-shortcut.ps1'),
        '-Target', target, '-Shortcut', shortcutAbs, '-Icon', iconAbs,
      ], { timeout: 30000, windowsHide: true });
    } catch (error) {
      bad(res, 'shortcut creation failed: ' + (error && error.message ? error.message : String(error)), 500);
      return;
    }
    if (!existsSync(shortcutAbs)) throw new Error('shortcut file was not created');
    state.software = Array.isArray(state.software) ? state.software : [];
    const appRecord = { id, name: display, target, shortcut: shortcutRel, icon: iconRel };
    if (workingDirectory) appRecord.workingDirectory = workingDirectory;
    state.software.push(appRecord);
    await writeWorkspace(state);
    await appendEvent('software-add', { id, title: display, target });
    json(res, 200, { ok: true, state: await buildState() });
    return;
  }
  if (route === '/remove-software') {
    const state = await readWorkspace();
    const index = (state.software || []).findIndex((item) => item.id === body.id);
    if (index < 0) { bad(res, 'application not found', 404); return; }
    const [removed] = state.software.splice(index, 1);
    for (const rel of [removed.shortcut, removed.icon]) {
      if (!rel) continue;
      try { await unlink(safePath(rel)); } catch (_) {}
    }
    await writeWorkspace(state);
    await appendEvent('software-remove', { id: removed.id, title: removed.name });
    json(res, 200, { ok: true, state: await buildState() });
    return;
  }
  if (route === '/add-site') {
    let parsed;
    try { parsed = normalizeSiteUrl(body.url); } catch (error) { bad(res, error.message); return; }
    const state = await readWorkspace();
    state.sites = Array.isArray(state.sites) ? state.sites : [];
    const identity = siteUrlIdentity(parsed.href);
    if (state.sites.some((site) => siteUrlIdentity(site.url) === identity)) {
      bad(res, '这个站点已在常用站点中', 409);
      return;
    }
    const info = await detectSiteInfo(parsed.href);
    let id = 'site-' + Date.now().toString(36);
    while (state.sites.some((site) => site.id === id)) id += 'x';
    const name = friendlySiteName(String(body.name || '').replace(/\s+/g, ' ').trim()
      || info.title || parsed.hostname.replace(/^www\./i, ''), parsed.href).slice(0, 48);
    const site = { id, name, url: parsed.href };
    if (info.iconData) site.iconData = info.iconData;
    state.sites.push(site);
    await writeWorkspace(state);
    await appendEvent('sites-update', { count: state.sites.length });
    json(res, 200, { ok: true, state: await buildState(), site: { id: site.id, name: site.name, url: site.url, iconFound: !!info.iconData } });
    return;
  }
  if (route === '/remove-site') {
    const state = await readWorkspace();
    state.sites = Array.isArray(state.sites) ? state.sites : [];
    const index = state.sites.findIndex((site) => site.id === body.id);
    if (index < 0) { bad(res, 'site not found', 404); return; }
    const [removed] = state.sites.splice(index, 1);
    await writeWorkspace(state);
    await appendEvent('sites-update', { count: state.sites.length });
    json(res, 200, { ok: true, state: await buildState(), removed: removed.id });
    return;
  }
  if (route === '/save-sites') {
    if (!Array.isArray(body.sites)) { bad(res, 'sites must be an array'); return; }
    const state = await readWorkspace();
    const cleaned = [];
    const usedIds = new Set();
    for (const entry of body.sites.slice(0, 60)) {
      if (!entry) continue;
      const name = String(entry.name || '').trim().slice(0, 48);
      const rawUrl = String(entry.url || '').trim();
      if (!name || !rawUrl) continue;
      let parsed;
      try { parsed = new URL(rawUrl); } catch (_) { bad(res, 'invalid site url: ' + rawUrl); return; }
      if (!/^https?:$/i.test(parsed.protocol)) { bad(res, 'site url must use http or https'); return; }
      let id = String(entry.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      if (!id || usedIds.has(id)) id = 'site-' + Date.now().toString(36) + '-' + cleaned.length;
      usedIds.add(id);
      cleaned.push({ id, name, url: parsed.href });
    }
    if (cleaned.length === 0 && body.sites.length > 0) { bad(res, 'no valid sites supplied'); return; }
    state.sites = cleaned;
    await writeWorkspace(state);
    await appendEvent('sites-update', { count: cleaned.length });
    json(res, 200, { ok: true, state: await buildState() });
    return;
  }
  if (route === '/event') {
    await appendEvent(String(body.kind || 'view'), { label: body.label || '', path: body.path || '' });
    json(res, 200, { ok: true });
    return;
  }
  bad(res, 'not found', 404);
}

function makeHandler() {
  return (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    handleApi(req, res, url).catch((err) => {
      if (!res.headersSent) bad(res, err && err.message ? err.message : String(err), 500);
      else res.end();
    });
  };
}

export function apply(ctx) {
  hostPluginCtx = ctx;
  ctx.effect(() => {
    const disposeRoute = ctx.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      handler: makeHandler(),
      auth: 'anonymous',
    });
    return disposeRoute;
  });
  ctx.effect(() => {
    const server = http.createServer(makeHandler());
    server.on('error', () => {});
    server.listen(FALLBACK_PORT, '127.0.0.1');
    fallbackServer = server;
    return () => {
      if (hostPluginCtx === ctx) hostPluginCtx = null;
      try { server.close(); } catch (_) {}
      if (fallbackServer === server) fallbackServer = null;
      try { if (floatProcess) floatProcess.kill(); } catch (_) {}
      floatProcess = null;
      floatActive = false;
      floatPanelOpen = false;
    };
  });
}
