// g_μν — personal research workbench, client half.
// The page is rendered inside a shadow root so its design system cannot leak into DSH.
const PANEL_ID = 'gmu-workbench';
const STORE_KEY = 'gmu-workbench.v1';
const VIEW_KEYS = ['home', 'projects', 'project', 'library', 'libraryAll', 'stats', 'code', 'database', 'projectLibrary', 'projectCode', 'projectData'];
const TAB_KEYS = ['lit', 'code', 'data'];
const NAV_VIEWS = ['home', 'projects', 'libraryAll', 'code', 'database'];
const TAB_OPEN_LABEL = { lit: '打开本项目文献库', code: '打开本项目代码库', data: '打开本项目数据库' };
const API_PREFIX = '/gmu-workbench-api';
const FALLBACK_BASE = 'http://127.0.0.1:47653';
let apiBase = null;
let hostConnected = false;
let hostState = null;

const ui = {
  view: 'home',
  projectTab: 'lit',
  projectId: null,
  projectFilter: null,
  editingLib: -1,
  preview: null,
  wsOpen: false,
  floating: false,
  searchOpen: false,
  searchQuery: '',
  chatCollapsed: false,
  chatDraft: '',
  statsRange: 7,
  dialog: null,
  projectQuery: '',
  artBusy: null,
};

let store = null;
let toastTimer = 0;
let floatCleanup = null;
let floatPollTimer = 0;
let searchResults = [];
let softwareCandidates = [];

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function formatBytes(n) {
  if (!n) return '0 KB';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

function formatWhen(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, '0');
  return (d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function fallbackStore() {
  return {
    library: [],
    project: [],
    code: [],
    data: [],
    software: [],
    projects: [],
    sites: null,
    events: [],
    workspaces: [],
    author: '六安爷',
    needsWorkspace: false,
    workspace: { name: '正在连接…', path: '正在连接…', root: '' },
    counts: { projects: 0, library: 0, code: 0, data: 0, software: 0 },
  };
}

function getData() {
  if (!store) store = fallbackStore();
  return store;
}

function listForProject(kind, projectId) {
  const d = getData();
  const list = kind === 'library' ? d.library : kind === 'code' ? d.code : d.data;
  if (!Array.isArray(list)) return [];
  if (!projectId) return list;
  return list.filter((item) => Array.isArray(item.projectIds) && item.projectIds.includes(projectId));
}

function visibleList(kind) {
  return listForProject(kind, ui.projectFilter);
}

function currentProject() {
  const projects = getData().projects || [];
  return projects.find((item) => item.id === ui.projectId) || projects[0] || {
    id: null, name: '科研项目', category: '科研项目', description: '本地工作区中的项目资源', progress: 0,
  };
}

function activeProjectFilter() {
  if (!ui.projectFilter) return null;
  return (getData().projects || []).find((item) => item.id === ui.projectFilter) || null;
}

const ACTIVITY_CATS = [
  { key: 'literature', label: '文献', color: '#4f72e2' },
  { key: 'code', label: '代码', color: '#8b6be5' },
  { key: 'data', label: '数据', color: '#2c9b86' },
  { key: 'software', label: '软件', color: '#d8893c' },
  { key: 'web', label: '网站', color: '#5699dd' },
  { key: 'project', label: '项目', color: '#c2a24f' },
  { key: 'other', label: '其他', color: '#92a2b0' },
];
const ACTIVITY_CAT = Object.fromEntries(ACTIVITY_CATS.map((item) => [item.key, item]));

function activityCategoryOf(event) {
  const kind = String(event.kind || '');
  if (kind === 'layout-debug') return null;
  if (kind === 'file-open') {
    const file = String(event.path || '');
    if (file.startsWith('literature/')) return 'literature';
    if (file.startsWith('code/')) return 'code';
    if (file.startsWith('data/')) return 'data';
    if (file.startsWith('projects/')) return 'project';
    return 'other';
  }
  if (kind === 'library-edit' || kind === 'library-add' || kind === 'library-remove') return 'literature';
  if (kind === 'code-edit' || kind === 'code-add' || kind === 'code-remove') return 'code';
  if (kind === 'data-edit' || kind === 'data-add' || kind === 'data-remove') return 'data';
  if (kind === 'url' || kind === 'sites-update') return 'web';
  if (kind === 'app' || kind === 'app-open' || kind === 'software-add' || kind === 'software-remove') return 'software';
  if (kind === 'view' || kind === 'project-add' || kind === 'project-remove' || kind === 'project-art' || kind === 'resource-detach') return 'project';
  return 'other';
}

function activityActionOf(event) {
  const kind = String(event.kind || '');
  return ({ 'file-open': '打开', 'library-edit': '编辑文献', 'library-add': '新增文献', 'library-remove': '删除文献', 'code-add': '导入代码', 'code-remove': '删除代码', 'code-edit': '编辑代码标题', 'data-add': '导入数据', 'data-remove': '删除数据', 'data-edit': '编辑数据标题', 'project-add': '新建项目', 'project-remove': '删除项目', 'project-art': 'AI 生成项目配图', 'resource-detach': '从项目移出', 'url': '访问网站', 'app': '启动软件', 'app-open': '启动软件', 'software-add': '添加软件', 'software-remove': '移除软件', 'sites-update': '调整站点', view: '浏览' })[kind] || '活动';
}

function activitySubjectOf(event) {
  const kind = String(event.kind || '');
  if (kind === 'url' || kind === 'app') {
    const target = String(event.target || '');
    return String(event.label || event.title || target.replace(/^https?:\/\//i, '').replace(/\/$/, '') || '未命名').replace(/^打开\s+/, '');
  }
  if (kind === 'sites-update') return '常用站点（' + (Number(event.count) || 0) + ' 个）';
  return String(event.title || event.id || event.path || event.target || '未命名');
}

function normalizedActivityEvents() {
  const raw = Array.isArray(getData().events) ? getData().events : [];
  const out = [];
  for (const event of raw) {
    if (!event || typeof event !== 'object') continue;
    const category = activityCategoryOf(event);
    if (!category) continue;
    const date = new Date(event.at || 0);
    if (!Number.isFinite(date.getTime())) continue;
    out.push({ ...event, _cat: category, _date: date, _ts: date.getTime(), _subject: activitySubjectOf(event), _action: activityActionOf(event) });
  }
  out.sort((a, b) => a._ts - b._ts);
  return out;
}

function activityDayKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function aggregateActivity(rangeDays) {
  const span = Math.max(1, Math.min(90, Number(rangeDays) || 7));
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (span - 1));
  const events = normalizedActivityEvents().filter((event) => event._ts >= start.getTime() && event._ts < end.getTime());
  const days = [];
  const dayMap = new Map();
  const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  for (let i = 0; i < span; i += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const item = {
      key: activityDayKey(date), label: String(date.getMonth() + 1).padStart(2, '0') + '.' + String(date.getDate()).padStart(2, '0'),
      weekday: weekNames[date.getDay()], count: 0, byCat: {},
      showLabel: span <= 7 || i === 0 || i === span - 1 || i % 5 === 0,
    };
    days.push(item);
    dayMap.set(item.key, item);
  }
  const byCategory = Object.fromEntries(ACTIVITY_CATS.map((item) => [item.key, 0]));
  const byHour = Array.from({ length: 24 }, () => 0);
  const topMap = new Map();
  let editCount = 0;
  for (const event of events) {
    byCategory[event._cat] += 1;
    byHour[event._date.getHours()] += 1;
    const day = dayMap.get(activityDayKey(event._date));
    if (day) { day.count += 1; day.byCat[event._cat] = (day.byCat[event._cat] || 0) + 1; }
    const key = event._cat + '|' + event._subject;
    const previous = topMap.get(key);
    if (previous) previous.count += 1;
    else topMap.set(key, { cat: event._cat, subject: event._subject, count: 1 });
    if (/edit|add|remove|detach|sites-update/.test(String(event.kind || ''))) editCount += 1;
  }
  const sessions = [];
  for (const event of events) {
    const last = sessions[sessions.length - 1];
    if (!last || event._ts - last.last > 15 * 60 * 1000) sessions.push({ first: event._ts, last: event._ts });
    else last.last = event._ts;
  }
  const spanMinutes = Math.round(sessions.reduce((sum, item) => sum + (item.last - item.first) / 60000, 0));
  const activeDays = days.filter((item) => item.count > 0).length;
  const categories = ACTIVITY_CATS.map((item) => ({ ...item, count: byCategory[item.key] || 0 })).filter((item) => item.count > 0).sort((a, b) => b.count - a.count);
  return {
    rangeDays: span, days, events: events.slice().reverse(), total: events.length, activeDays,
    editCount, spanMinutes, sessions: sessions.length, byCategory, byHour, categories,
    uniqueCount: new Set(events.map((event) => event._cat + '|' + event._subject)).size,
    top: Array.from(topMap.values()).sort((a, b) => b.count - a.count || a.subject.localeCompare(b.subject)).slice(0, 7),
    refreshedAt: new Date(),
  };
}

function activityCountForLibrary(item) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const events = normalizedActivityEvents();
  let count = 0;
  for (const event of events) {
    if (event._ts < start.getTime() || event._ts >= now.getTime() + 24 * 60 * 60 * 1000) continue;
    if ((item.file && event.path === item.file) || (item.id && event.id === item.id)) count += 1;
  }
  return count;
}

function liveHomeCopy(now) {
  const date = now instanceof Date ? now : new Date();
  const hour = date.getHours();
  const greeting = hour < 5 ? '夜深了'
    : hour < 8 ? '早上好'
    : hour < 11 ? '上午好'
    : hour < 13 ? '中午好'
    : hour < 18 ? '下午好'
    : hour < 23 ? '晚上好' : '夜深了';
  const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const startOfYear = Date.UTC(date.getFullYear(), 0, 1);
  const thisDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const dayOfYear = Math.floor((thisDay - startOfYear) / 86400000) + 1;
  const pad = (value) => String(value).padStart(2, '0');
  return {
    eyebrowHtml: '<span class="dot"></span>' + (date.getMonth() + 1) + '月' + date.getDate() + '日 · ' + weekNames[date.getDay()]
      + '<span class="sep"></span>第 ' + dayOfYear + ' 日<span class="sep"></span>'
      + '<span class="gmu-hero-clock">' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + '</span>',
    heading: greeting + '，继续向未知靠近。',
  };
}

function applyLiveHomeCopy(root) {
  if (!root) return;
  const copy = liveHomeCopy(new Date());
  const eyebrow = root.querySelector('.home-hero .hero-eyebrow');
  if (eyebrow) eyebrow.innerHTML = copy.eyebrowHtml;
  const heading = root.querySelector('.home-hero .hero-copy h1');
  if (heading) heading.textContent = copy.heading;
}

function formatActivityMinutes(minutes) {
  const value = Math.max(0, Math.round(Number(minutes) || 0));
  if (value < 60) return value + 'm';
  return Math.floor(value / 60) + 'h ' + String(value % 60).padStart(2, '0') + 'm';
}

function activityOverviewMarkup(agg) {
  const max = Math.max(1, ...agg.days.map((day) => day.count));
  const bars = agg.days.map((day) => (
    '<div class="gmu-ov-day" title="' + esc(day.key) + ' · ' + day.count + ' 次活动">'
      + '<i style="height:' + (day.count ? Math.max(7, Math.round(day.count / max * 72)) : 2) + 'px"></i>'
      + '<span>' + esc(day.label.slice(3)) + '</span></div>'
  )).join('');
  const chips = agg.categories.slice(0, 5).map((item) => (
    '<span class="gmu-ov-chip"><i style="background:' + item.color + '"></i>' + esc(item.label) + '<b>' + item.count + '</b></span>'
  )).join('');
  return '<div class="gmu-daily-summary">'
    + '<div class="gmu-ov-head"><div class="gmu-ov-title"><span class="gmu-ov-icon">' + icon('spark') + '</span><div><small>DAILY ACTIVITY · LOCAL LOG</small><h2>每日工作统计</h2></div></div>'
    + '<span class="gmu-ov-live"><i></i>本地实时</span></div>'
    + '<div class="gmu-ov-period">近 ' + agg.rangeDays + ' 日 · 按本地日期汇总</div>'
    + '<div class="gmu-ov-big"><b>' + agg.total + '</b><span>次活动</span><small>' + agg.activeDays + ' 天有记录 · 活跃跨度 ' + formatActivityMinutes(agg.spanMinutes) + '</small></div>'
    + '<div class="gmu-ov-chart"><div class="gmu-ov-bars">' + bars + '</div></div>'
    + '<div class="gmu-ov-chips">' + (chips || '<span class="gmu-ov-empty">打开文件、编辑笔记或启动软件后，这里会自动出现统计。</span>') + '</div>'
    + '<div class="gmu-ov-foot"><span>来源 metrics/events.jsonl · 实时计算</span><button type="button" class="gmu-ov-more" data-gmu-open-stats>查看详细统计 →</button></div>'
    + '<div class="gmu-ov-note">活跃跨度按相邻事件≤15分钟估算；不是精确前台计时。</div>'
    + '</div>';
}

function activityStatsMarkup(agg) {
  const max = Math.max(1, ...agg.days.map((day) => day.count));
  const trend = agg.days.map((day) => {
    let segments = '';
    for (const cat of ACTIVITY_CATS) {
      const count = day.byCat[cat.key] || 0;
      if (!count) continue;
      segments += '<i title="' + esc(cat.label + ' ' + count + ' 次') + '" style="height:' + Math.max(2, count / max * 128) + 'px;background:' + cat.color + '"></i>';
    }
    return '<div class="gmu-trend-col" title="' + esc(day.key) + ' · ' + day.count + ' 次"><div class="gmu-trend-stack">' + segments + '</div>'
      + '<span>' + (day.showLabel ? esc(day.label) : '') + '</span></div>';
  }).join('');
  const legend = ACTIVITY_CATS.filter((item) => agg.byCategory[item.key] > 0)
    .map((item) => '<span><i style="background:' + item.color + '"></i>' + item.label + '</span>').join('') || '<span>暂无活动</span>';
  const categoryRows = agg.categories.map((item) => {
    const pct = agg.total ? Math.max(2, Math.round(item.count / agg.total * 100)) : 0;
    return '<div class="gmu-cat-row"><span class="gmu-cat-name"><i style="background:' + item.color + '"></i>' + item.label + '</span>'
      + '<div class="gmu-cat-track"><i style="width:' + pct + '%;background:' + item.color + '"></i></div>'
      + '<b>' + item.count + '</b><small>' + pct + '%</small></div>';
  }).join('') || '<div class="gmu-stats-empty">当前区间还没有活动记录。</div>';
  const topRows = agg.top.map((item, index) => {
    const cat = ACTIVITY_CAT[item.cat] || ACTIVITY_CAT.other;
    return '<div class="gmu-top-row"><span class="gmu-top-no">' + String(index + 1).padStart(2, '0') + '</span>'
      + '<span class="gmu-top-dot" style="background:' + cat.color + '"></span>'
      + '<span class="gmu-top-name" title="' + esc(item.subject) + '">' + esc(item.subject) + '</span>'
      + '<span class="gmu-top-cat">' + cat.label + '</span><b>' + item.count + ' 次</b></div>';
  }).join('') || '<div class="gmu-stats-empty">暂无资源排行。</div>';
  const maxHour = Math.max(1, ...agg.byHour);
  const hourBars = agg.byHour.map((count, hour) => (
    '<div class="gmu-hour-col" title="' + hour + ':00–' + hour + ':59 · ' + count + ' 次"><i style="height:' + (count ? Math.max(4, Math.round(count / maxHour * 68)) : 2) + 'px"></i>'
      + (hour % 6 === 0 ? '<span>' + hour + '</span>' : '') + '</div>'
  )).join('');
  const detailRows = agg.events.slice(0, 16).map((event) => {
    const cat = ACTIVITY_CAT[event._cat] || ACTIVITY_CAT.other;
    const date = event._date;
    const time = String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0') + ' '
      + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
    const detail = String(event.path || event.target || '');
    return '<tr><td class="gmu-mono">' + time + '</td><td><span class="gmu-cat-chip" style="--gmu-cat-color:' + cat.color + '">' + cat.label + '</span></td>'
      + '<td>' + esc(event._action) + '</td><td title="' + esc(detail) + '">' + esc(event._subject) + '</td></tr>';
  }).join('');
  const detail = detailRows
    ? '<div class="gmu-activity-table-wrap"><table class="gmu-activity-table"><thead><tr><th>时间</th><th>类别</th><th>动作</th><th>对象</th></tr></thead><tbody>' + detailRows + '</tbody></table></div>'
    : '<div class="gmu-stats-empty">当前区间还没有可显示的活动明细。</div>';
  const rangeButtons = [[1, '今日'], [7, '近 7 天'], [30, '近 30 天']].map(([value, label]) => (
    '<button type="button" class="gmu-range-btn' + (Number(ui.statsRange) === value ? ' active' : '') + '" data-stats-range="' + value + '">' + label + '</button>'
  )).join('');
  const refreshed = agg.refreshedAt.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return '<section class="gmu-stats-head">'
    + '<div><div class="gmu-stats-kicker">ACTIVITY REVIEW</div><h1>统计记录</h1><p>由 <code>metrics/events.jsonl</code> 的数值记录实时汇总 · 本地日期 · 最近刷新 ' + refreshed + '</p></div>'
    + '<div class="gmu-stats-toolbar"><div class="gmu-range-tabs" role="tablist" aria-label="统计区间">' + rangeButtons + '</div>'
    + '<button type="button" class="gmu-stats-refresh" data-gmu-refresh-stats>' + icon('refresh') + '刷新</button></div></section>'
    + '<div class="gmu-stat-cards">'
    + '<div class="gmu-stat-tile"><small>活动次数</small><b>' + agg.total + '</b><span>' + agg.rangeDays + ' 日区间</span></div>'
    + '<div class="gmu-stat-tile"><small>活跃天数</small><b>' + agg.activeDays + '</b><span>共 ' + agg.rangeDays + ' 天</span></div>'
    + '<div class="gmu-stat-tile"><small>活跃跨度 <em title="相邻事件间隔 ≤15 分钟记为同一段">≈</em></small><b>' + formatActivityMinutes(agg.spanMinutes) + '</b><span>' + agg.sessions + ' 个连续时段</span></div>'
    + '<div class="gmu-stat-tile"><small>涉及资源</small><b>' + agg.uniqueCount + '</b><span>去重后的对象</span></div>'
    + '<div class="gmu-stat-tile"><small>编辑 / 新增</small><b>' + agg.editCount + '</b><span>含设置变动</span></div>'
    + '</div>'
    + '<div class="gmu-stats-grid">'
    + '<article class="chart-card card gmu-stats-trend"><div class="gmu-chart-head"><div><div class="gmu-stats-kicker">DAILY ACTIVITY</div><h3>每日活动趋势</h3><p>按类别堆叠的每日活动次数</p></div><span class="gmu-chart-chip">' + agg.rangeDays + ' 日 · ' + agg.total + ' 次</span></div>'
    + '<div class="gmu-trend-legend">' + legend + '</div><div class="gmu-trend-days">' + trend + '</div></article>'
    + '<article class="chart-card card gmu-stats-cat"><div class="gmu-chart-head"><div><div class="gmu-stats-kicker">BY CATEGORY</div><h3>活动分类构成</h3><p>哪类研究活动最多</p></div></div>' + categoryRows + '</article>'
    + '<article class="chart-card card gmu-stats-hour"><div class="gmu-chart-head"><div><div class="gmu-stats-kicker">BY HOUR</div><h3>活跃时段分布</h3><p>按事件发生的本地小时统计</p></div></div><div class="gmu-hour-bars">' + hourBars + '</div></article>'
    + '<article class="chart-card card gmu-stats-top"><div class="gmu-chart-head"><div><div class="gmu-stats-kicker">TOP RESOURCES</div><h3>最常访问的资源</h3><p>按对象标题 / 网站 / 软件去重</p></div></div>' + topRows + '</article>'
    + '<article class="chart-card card gmu-stats-details"><div class="gmu-chart-head"><div><div class="gmu-stats-kicker">RECENT EVENTS</div><h3>最近活动明细</h3><p>来自文件的最新记录（最多显示 16 条）</p></div></div>' + detail + '</article>'
    + '</div>'
    + '<div class="gmu-stats-source">数据源：<code>' + esc((currentWorkspace().path || '') + '\\metrics\\events.jsonl') + '</code> · 已过滤内部调试记录 · 数值与图表由事件时间戳实时计算</div>';
}

function adoptState(state) {
  if (!state || !Array.isArray(state.library)) return;
  hostState = state;
  hostConnected = true;
  const lib = state.library;
  store = {
    library: lib,
    project: lib.map((x) => ({ id: x.id, title: x.title, note: x.note, file: x.file })),
    code: Array.isArray(state.code) ? state.code : [],
    data: Array.isArray(state.data) ? state.data : [],
    software: Array.isArray(state.software) ? state.software : [],
    projects: Array.isArray(state.projects) ? state.projects : [],
    sites: Array.isArray(state.sites) ? state.sites : [],
    events: Array.isArray(state.events) ? state.events : [],
    workspaces: Array.isArray(state.workspaces) ? state.workspaces : [],
    author: state.author || '六安爷',
    needsWorkspace: !!state.needsWorkspace,
    workspace: state.workspace || { name: '主工作区', path: '', root: '' },
    counts: state.counts || {},
  };
}

async function discoverApi() {
  if (apiBase !== null) return apiBase;
  const bases = [];
  if (location.protocol === 'http:' || location.protocol === 'https:') bases.push('');
  bases.push(FALLBACK_BASE);
  for (const base of bases) {
    let timer = 0;
    try {
      const controller = new AbortController();
      timer = window.setTimeout(() => controller.abort(), 1600);
      const response = await fetch(base + API_PREFIX + '/state', { cache: 'no-store', signal: controller.signal });
      if (!response.ok) continue;
      const data = await response.json();
      if (data && data.ok) {
        apiBase = base;
        adoptState(data);
        return base;
      }
    } catch (_) { /* try next base */ }
    finally { if (timer) clearTimeout(timer); }
  }
  throw new Error('无法连接本地工作区服务');
}

async function api(method, path, body) {
  const base = await discoverApi();
  let response;
  try {
    response = await fetch(base + API_PREFIX + path, {
      method,
      cache: 'no-store',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (_) {
    apiBase = null;
    hostConnected = false;
    throw new Error('本地工作区服务已断开');
  }
  let data = null;
  try { data = await response.json(); } catch (_) { /* non-json */ }
  if (!response.ok || !data || data.ok === false) {
    throw new Error((data && data.error) || ('请求失败 HTTP ' + response.status));
  }
  if (data.state) adoptState(data.state);
  return data;
}

async function refreshHost() {
  try {
    const data = await api('GET', '/state');
    adoptState(data);
    return true;
  } catch (_) {
    hostConnected = false;
    return false;
  }
}

function currentWorkspace() {
  return getData().workspace || { name: '本地工作区', path: '', root: '' };
}

function icon(name) {
  return '<svg class="ico" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
}

function fileExtensionLabel(file) {
  const name = String(file || '').replace(/\\/g, '/').split('/').pop() || '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toUpperCase() : '本地';
}

function artButtonMarkup(project, extraClass = '') {
  const busy = ui.artBusy === project.id;
  return '<button type="button" class="gmu-art-btn ' + extraClass + (busy ? ' is-busy' : '') + '" data-project-ai="' + esc(project.id) + '"'
    + (busy ? ' disabled' : '')
    + ' title="ai个性化：按项目标题生成关联配图，可重复点击重新生成">'
    + (busy ? '<span class="gmu-art-spinner" aria-hidden="true"></span><span>ai个性化 · 生成中</span>' : icon('spark') + '<span>ai个性化</span>')
    + '</button>';
}

function projectArtZoneMarkup(project) {
  const hasArt = !!project.artData;
  const busy = ui.artBusy === project.id;
  return '<div class="pf-insight gmu-project-art ' + (hasArt ? 'has-art' : 'is-blank') + (busy ? ' is-busy' : '') + '">'
    + (hasArt
      ? '<img class="gmu-project-art-image" src="' + esc(project.artData) + '" alt="' + esc(project.name || '项目') + ' 的 AI 个性化配图" draggable="false">'
        + '<span class="gmu-art-label">' + icon('spark') + 'AI 概念配图</span>'
      : '<div class="gmu-art-empty"><span class="gmu-art-empty-icon">' + icon('spark') + '</span>'
        + '<div><b>配图留白</b><small>根据项目标题，一键生成专属概念插画</small></div></div>')
    + artButtonMarkup(project, 'gmu-art-main-btn')
    + '</div>';
}

function projectItems(tab) {
  if (tab === 'code') return getData().code.map((x) => ({
    ...x, note: (x.language || '代码文件') + ' · ' + formatBytes(x.size) + ' · 点击打开真实文件',
  }));
  if (tab === 'data') return getData().data.map((x) => ({
    ...x, note: (x.rows != null ? x.rows + ' 行 · ' : '') + fileExtensionLabel(x.file) + ' 文件 · ' + formatBytes(x.size) + ' · 点击打开真实文件',
  }));
  return getData().project;
}

function projectRows(tab) {
  return projectItems(tab).map((item, i) => (
    '<div class="pv6-row" role="button" tabindex="0" data-project-row="' + i + '">'
      + '<div class="pv6-row-copy"><div class="pv6-row-title">' + esc(item.title) + '</div>'
      + '<p class="pv6-row-note">' + esc(item.note) + '</p></div>'
      + '<span class="pv6-row-open">' + icon('arrow-ne') + '</span></div>'
  )).join('');
}

function libraryEntryMarkup(item, i) {
  const seq = String(i + 1).padStart(2, '0');
  const editing = ui.editingLib === i;
  const newClass = item.isNew && !editing ? ' new' : '';
  if (editing) {
    return '<div class="lib-entry editing" data-lib-index="' + i + '">'
      + '<div class="lib-index">' + seq + '</div>'
      + '<div class="edit-form">'
      + '<div class="field-line"><span class="field-label">标题</span>'
      + '<input class="title-input gmu-title-input" data-field="title" spellcheck="false" value="' + esc(item.title) + '"></div>'
      + '<div class="field-line"><span class="field-label">注释</span>'
      + '<textarea class="note-box gmu-note-box" data-field="note" spellcheck="false">' + esc(item.note) + '</textarea></div>'
      + '<div class="edit-bottom"><span class="edit-hint">仅保存在此浏览器 · 不改动原文件。</span>'
      + '<div class="edit-buttons"><button class="btn-cancel" type="button">取消</button>'
      + '<button class="btn-save" type="button">保存修改</button></div></div></div>'
      + '<div class="lib-usage"><small>近 7 日</small><b>' + activityCountForLibrary(item) + ' 次</b></div>'
      + resourceRemoveButtonMarkup('library', item)
      + '<span class="lib-open" data-open-lib="' + i + '">' + icon('arrow-ne') + '</span></div>';
  }
  const noteMarkup = item.note
    ? '<span class="lib-note">' + esc(item.note) + '</span>'
    : '<span class="lib-note placeholder"><b>尚未填写注释</b> · 点击编辑，补充你的阅读笔记。</span>';
  return '<div class="lib-entry' + newClass + '" data-lib-index="' + i + '">'
    + '<div class="lib-index">' + seq + '</div>'
    + '<div class="lib-copy"><div class="lib-title-line"><span class="lib-title">' + esc(item.title) + '</span>'
    + '<button class="edit-mini" type="button" title="编辑标题" data-edit-lib="' + i + '">' + icon('edit') + '</button>'
    + (item.isNew ? '<span class="flag-new">' + icon('check') + '新添加 · 本地文件</span>' : '')
    + '</div><div class="lib-note-line">' + noteMarkup
    + '<button class="edit-mini" type="button" title="编辑注释" data-edit-lib="' + i + '">' + icon('edit') + '</button>'
    + '</div></div>'
    + '<div class="lib-usage"><small>近 7 日</small><b>' + activityCountForLibrary(item) + ' 次</b></div>'
    + resourceRemoveButtonMarkup('library', item)
    + '<span class="lib-open" data-open-lib="' + i + '">' + icon('arrow-ne') + '</span></div>';
}

function previewMarkup(preview) {
  const kicker = preview.kind === 'data' ? '数据表 · 示例详情'
    : preview.kind === 'code' ? '代码仓库 · 示例详情' : '文献 · 示例详情';
  const note = preview.note || '这个条目还没有备注。';
  return '<div class="gmu-modal" role="dialog" aria-modal="true" aria-label="条目详情">'
    + '<div class="gmu-modal-backdrop" data-gmu-close-preview></div>'
    + '<div class="gmu-modal-card"><div class="gmu-modal-top">'
    + '<div><div class="gmu-modal-kicker">' + kicker + '</div><h3>' + esc(preview.title) + '</h3></div>'
    + '<button class="ws-close" type="button" aria-label="关闭详情" data-gmu-close-preview>' + icon('close') + '</button></div>'
    + '<p class="gmu-modal-note">' + esc(note) + '</p>'
    + '<div class="gmu-modal-actions"><button class="ws-btn-primary" type="button" data-gmu-close-preview>' + icon('check') + '关闭详情</button></div>'
    + '</div></div>';
}

function floatingMarkup() {
  return '<div class="gmu-float-layer" aria-hidden="false">'
    + '<div class="gmu-float-item" role="button" tabindex="0" aria-label="g 悬浮 Logo，单击开关 AI 对话，按住拖动可移动位置，双击回到工作台">'
    + '<div class="gmu-float-logo"><span>g</span><sub>μν</sub></div>'
    + '<div class="gmu-float-tip"><b>单击开关 AI 对话</b><small>按住拖动可移动位置 · 双击回到工作台</small></div>'
    + '</div></div>';
}

function workspaceOverlayMarkup() {
  return BUNDLE.templates.workspaceOverlay;
}

function onboardingMarkup() {
  return '<div class="stage gmu-welcome-stage" data-page="welcome" data-active="welcome">'
    + '<div class="brand gmu-welcome-brand"><span class="brand-mark"><i class="gm">g</i><sub class="gsub">μν</sub></span><span class="brand-author">By ' + esc(getData().author || '六安爷') + '</span></div>'
    + '<div class="gmu-welcome-orbit one"></div><div class="gmu-welcome-orbit two"></div>'
    + '<section class="gmu-welcome-card">'
    + '<div class="gmu-welcome-eyebrow"><span class="dot"></span>FRESH START · LOCAL ONLY</div>'
    + '<h1>从第一个工作区开始<span>。</span></h1>'
    + '<p class="gmu-welcome-lede">这里没有预置内容。选择一个本地文件夹并命名，工作台会为它建立一套独立的研究工作区——之后由你从零添加项目、文献、代码、数据与常用站点。</p>'
    + '<div class="gmu-welcome-steps">'
    + '<div class="gmu-welcome-step"><b>01</b><span><strong>选择位置</strong><small>空文件夹或尚未创建的新路径</small></span></div>'
    + '<div class="gmu-welcome-step"><b>02</b><span><strong>命名工作区</strong><small>之后可随时在左上角重命名</small></span></div>'
    + '<div class="gmu-welcome-step"><b>03</b><span><strong>从零搭建</strong><small>项目 / 文献 / 代码 / 数据 / 站点</small></span></div>'
    + '</div>'
    + '<button type="button" class="gmu-welcome-start" data-gmu-workspace-start>' + icon('plus') + '<span>新建工作区</span></button>'
    + '<p class="gmu-welcome-note">' + icon('lock') + '所有文件只保存在你选择的本地文件夹。工作区可在「当前工作区」中切换、重命名或移除。</p>'
    + '</section>'
    + '<div class="gmu-welcome-foot">g_μν personal research desk · 本地优先</div>'
    + '</div>';
}

function allSearchableItems() {
  const d = getData();
  const items = [];
  for (const x of d.projects || []) items.push({
    type: 'project', kind: '项目', title: x.name || x.title || '', detail: [x.category, x.description].filter(Boolean).join(' · '), item: x,
  });
  for (const x of d.library || []) items.push({
    type: 'file', kind: '文献', title: x.title, detail: (x.note ? x.note + ' · ' : '') + (x.file || ''), item: x,
  });
  for (const x of d.code || []) items.push({
    type: 'file', kind: '代码', title: x.title, detail: [x.language || '代码文件', x.file, formatBytes(x.size)].filter(Boolean).join(' · '), item: x,
  });
  for (const x of d.data || []) items.push({
    type: 'file', kind: '数据', title: x.title, detail: [x.rows != null ? x.rows + ' 行' : '', fileExtensionLabel(x.file) + ' 文件', x.file, formatBytes(x.size)].filter(Boolean).join(' · '), item: x,
  });
  for (const x of d.software || []) items.push({
    type: 'app', kind: '软件', title: x.name, detail: x.shortcut || x.target || '', item: x,
  });
  return items;
}

function filteredSearchItems(raw) {
  const q = String(raw || '').trim().toLowerCase();
  const all = allSearchableItems();
  if (!q) return all.slice(0, 9);
  const terms = q.split(/\s+/).filter(Boolean);
  return all.filter((x) => terms.every((t) => (x.title + ' ' + x.detail + ' ' + x.kind).toLowerCase().includes(t))).slice(0, 14);
}

function searchResultMarkup(list) {
  if (!list.length) return '<div class="gmu-search-empty">没有找到匹配的本地条目。试试文献标题、脚本名或关键词。</div>';
  return list.map((x, i) => '<button type="button" class="gmu-search-result" data-search-index="' + i + '">'
    + '<span class="gmu-sr-kind">' + esc(x.kind) + '</span>'
    + '<span class="gmu-sr-copy"><b>' + esc(x.title) + '</b><small>' + esc(x.detail || '') + '</small></span>'
    + '<span class="gmu-sr-arrow">' + icon('arrow-ne') + '</span></button>').join('');
}

function searchMarkup() {
  return '<div class="gmu-search" role="dialog" aria-modal="true" aria-label="搜索本地工作区">'
    + '<div class="gmu-search-backdrop" data-gmu-close-search></div>'
    + '<div class="gmu-search-card">'
    + '<div class="gmu-search-head"><div><div class="gmu-modal-kicker">LOCAL SEARCH</div><h3>搜索本地工作区</h3></div>'
    + '<button class="ws-close" type="button" aria-label="关闭搜索" data-gmu-close-search>' + icon('close') + '</button></div>'
    + '<label class="gmu-search-field">' + icon('search') + '<input class="gmu-search-input" type="search" autocomplete="off" spellcheck="false" placeholder="搜索文献标题、注释、脚本、数据表或软件…" value="' + esc(ui.searchQuery) + '"></label>'
    + '<div class="gmu-search-meta">文献 ' + (getData().library || []).length + ' · 代码 ' + (getData().code || []).length + ' · 数据 ' + (getData().data || []).length + ' · 软件 ' + (getData().software || []).length + ' · Enter 打开选中项</div>'
    + '<div class="gmu-search-results" data-gmu-search-results>' + searchResultMarkup(searchResults) + '</div>'
    + '<div class="gmu-search-foot">点击结果可打开对应的真实文件或软件（文本用记事本，其他文件用系统默认程序）。Esc 关闭，Ctrl K 随时打开。</div>'
    + '</div></div>';
}

function dialogMarkup() {
  const dialog = ui.dialog;
  if (!dialog) return '';
  const busy = !!dialog.busy;
  const disabled = busy ? ' disabled' : '';
  const fields = Array.isArray(dialog.fields) ? dialog.fields : [];
  const fieldHtml = fields.map((field) => {
    const value = field.value == null ? '' : String(field.value);
    const fieldId = 'gmu-dialog-field-' + field.name;
    const input = field.kind === 'select'
      ? '<select id="' + fieldId + '" class="gmu-dialog-input gmu-dialog-select" data-dialog-field="' + esc(field.name) + '"' + disabled + '>'
        + (field.options || []).map((option) => '<option value="' + esc(option.value) + '"' + (String(option.value) === value ? ' selected' : '') + '>' + esc(option.label) + '</option>').join('')
        + '</select>'
      : field.kind === 'textarea'
        ? '<textarea id="' + fieldId + '" class="gmu-dialog-input gmu-dialog-textarea" data-dialog-field="' + esc(field.name) + '" rows="2" spellcheck="false" placeholder="' + esc(field.placeholder || '') + '"' + disabled + '>' + esc(value) + '</textarea>'
        : '<input id="' + fieldId + '" class="gmu-dialog-input" data-dialog-field="' + esc(field.name) + '" type="' + esc(field.type || 'text') + '" value="' + esc(value) + '" spellcheck="false" autocomplete="off" placeholder="' + esc(field.placeholder || '') + '"'
          + (field.min != null ? ' min="' + esc(field.min) + '"' : '') + (field.max != null ? ' max="' + esc(field.max) + '"' : '') + disabled + '>';
    return '<label class="gmu-dialog-field" for="' + fieldId + '"><span class="gmu-dialog-label">' + esc(field.label)
      + (field.required ? '<i>必填</i>' : '') + '</span>' + input
      + (field.hint ? '<small class="gmu-dialog-hint">' + esc(field.hint) + '</small>' : '') + '</label>';
  }).join('');
  const body = dialog.type === 'confirm'
    ? '<div class="gmu-dialog-message">' + esc(dialog.message || '').replace(/\n/g, '<br>') + '</div>'
    : '<div class="gmu-dialog-fields">' + fieldHtml + '</div>';
  return '<div class="gmu-dialog" role="dialog" aria-modal="true" aria-label="' + esc(dialog.title || '') + '">'
    + '<div class="gmu-dialog-backdrop" data-gmu-dialog-cancel></div>'
    + '<form class="gmu-dialog-card" data-gmu-dialog-form novalidate>'
    + '<div class="gmu-dialog-head"><div><div class="gmu-dialog-kicker">' + esc(dialog.kicker || 'GMU WORKBENCH') + '</div>'
    + '<h3>' + esc(dialog.title || '') + '</h3></div>'
    + '<button class="gmu-dialog-close" type="button" aria-label="关闭" data-gmu-dialog-cancel' + disabled + '>' + icon('close') + '</button></div>'
    + (dialog.description ? '<p class="gmu-dialog-desc">' + esc(dialog.description) + '</p>' : '')
    + body
    + (dialog.error ? '<div class="gmu-dialog-error" role="alert">' + icon('warning') + '<span>' + esc(dialog.error) + '</span></div>' : '')
    + '<div class="gmu-dialog-actions"><button class="gmu-dialog-cancel" type="button" data-gmu-dialog-cancel' + disabled + '>取消</button>'
    + '<button class="gmu-dialog-submit' + (dialog.tone === 'danger' ? ' danger' : '') + '" type="submit"' + disabled + '>'
    + esc(busy ? (dialog.busyLabel || '处理中…') : (dialog.submitLabel || '确定')) + '</button></div>'
    + '</form></div>';
}

function resourceRemoveButtonMarkup(kind, item) {
  const scoped = !!ui.projectFilter;
  const label = scoped ? '从本项目移出' : '删除资源';
  return '<button class="edit-mini gmu-resource-remove" type="button" title="' + esc(label + '：' + item.title)
    + '" aria-label="' + esc(label + '：' + item.title) + '" data-remove-resource="' + esc(item.id)
    + '" data-resource-kind="' + esc(kind) + '" data-resource-scope="' + (scoped ? 'project' : 'global') + '">' + icon('close') + '</button>';
}

function chatRestoreMarkup() {
  return '<button class="gmu-chat-restore" type="button" title="展开 AI 对话" aria-label="展开 AI 对话">'
    + icon('spark') + '<span>展开 AI 对话</span></button>';
}

function mountWorkbench(host, options) {
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = BUNDLE.css;
  shadow.appendChild(style);

  const app = document.createElement('div');
  app.className = 'gmu-app';
  app.innerHTML = '<div class="gmu-fit"><div class="gmu-zoom"><div class="gmu-sprite"></div><div class="gmu-stage-host"></div></div></div>';
  shadow.appendChild(app);
  const fitEl = app.querySelector('.gmu-fit');
  const zoom = app.querySelector('.gmu-zoom');
  const spriteHost = app.querySelector('.gmu-sprite');
  const stageHost = app.querySelector('.gmu-stage-host');
  spriteHost.innerHTML = BUNDLE.sprite;

  const toastEl = document.createElement('div');
  toastEl.className = 'gmu-toast';
  toastEl.style.display = 'none';
  app.appendChild(toastEl);

  let stage = null;
  let scale = 1;
  let hoverZone = null;
  let toastHide = 0;
  let liveClockTimer = 0;
  let disposed = false;

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.style.display = 'block';
    toastEl.classList.remove('out');
    if (toastHide) clearTimeout(toastHide);
    toastHide = window.setTimeout(() => {
      toastEl.classList.add('out');
      toastHide = window.setTimeout(() => { toastEl.style.display = 'none'; }, 220);
    }, 2200);
  }

  function applyWorkspaceLabels(root) {
    const ws = currentWorkspace();
    const copy = root.querySelector('.workspace-copy b');
    const path = root.querySelector('.workspace-path');
    if (copy) copy.textContent = ws.name;
    if (path) {
      const full = ws.path || ws.root || '';
      path.textContent = full.replace(/^([A-Za-z]:)\\.*?(\\Desktop\\[^\\]+)$/, '$1\\…$2');
      path.title = full;
    }
    const storePath = root.querySelector('.store-pill b');
    if (storePath) {
      const fullStorePath = (ws.path || ws.root || '') + '\\metrics';
      storePath.textContent = fullStorePath.replace(/^([A-Za-z]:)\\.*?(\\Desktop\\[^\\]+\\metrics)$/, '$1\\…$2');
      storePath.title = fullStorePath;
    }
    const counts = getData().counts || {};
    const nav = root.querySelectorAll('.side-nav .nav-item');
    const setCount = (i, n) => {
      if (nav[i] && nav[i].querySelector('em') && Number.isFinite(Number(n))) nav[i].querySelector('em').textContent = String(n);
    };
    setCount(1, counts.projects || getData().project.length);
    setCount(2, counts.library || getData().library.length);
    setCount(3, counts.code || getData().code.length);
    setCount(4, counts.data || getData().data.length);
  }

  function decorateDemo(root) {
    const brand = root.querySelector('.sidebar .brand');
    if (brand && !brand.querySelector('.brand-author')) {
      const author = document.createElement('span');
      author.className = 'brand-author';
      author.textContent = 'By ' + String(getData().author || '六安爷');
      brand.appendChild(author);
    }
    const status = root.querySelector('.tb-status');
    if (status) {
      status.classList.toggle('gmu-demo-status', !hostConnected);
      status.title = hostConnected ? '桌面工作区已连接：' + (currentWorkspace().path || '') : '正在连接桌面工作区';
      status.innerHTML = hostConnected
        ? '<i class="live-dot"></i><span>本地工作区</span><span class="tb-dot">·</span><span>已连接</span>'
        : '<i class="live-dot"></i><span>本地工作区</span><span class="tb-dot">·</span><span>连接中…</span>';
    }
    const chatStatus = root.querySelector('.chat-online');
    if (chatStatus) {
      chatStatus.classList.remove('gmu-demo-chip');
      chatStatus.innerHTML = '<i></i>DSH 入口';
      chatStatus.title = '点击对话区域打开 DSH 继续对话';
    }
    const chatSub = root.querySelector('.chat-brand small');
    if (chatSub) chatSub.textContent = 'DSH · 点击进入对话';
    const compose = root.querySelector('.compose-placeholder');
    if (compose) compose.textContent = '点击此处或右上角「打开 DSH」继续对话';
    const composeHint = root.querySelector('.compose-hint');
    if (composeHint) composeHint.textContent = '已载入 ' + getData().library.length + ' 篇本地文献';
    const addCopy = root.querySelector('.lib-add-copy b');
    const addNote = root.querySelector('.lib-add-copy small');
    const addButton = root.querySelector('.lib-add-btn');
    if (ui.view === 'code' || ui.view === 'projectCode') {
      if (addCopy) addCopy.textContent = '导入本地文件（代码库不限格式）';
      if (addNote) addNote.textContent = '不限扩展名：代码、笔记本、脚本及相关资料都可以收录；原样复制到 code/ 并归属当前视图。';
      if (addButton) addButton.innerHTML = icon('plus') + '导入代码';
    } else if (ui.view === 'database' || ui.view === 'projectData') {
      if (addCopy) addCopy.textContent = '导入本地文件（数据库不限格式）';
      if (addNote) addNote.textContent = '不限扩展名：表格、文本、二进制、图像或任何数据相关文件都可以收录；原样复制到 data/ 并归属当前视图。';
      if (addButton) addButton.innerHTML = icon('plus') + '导入数据';
    } else if (ui.view === 'library' || ui.view === 'libraryAll' || ui.view === 'projectLibrary') {
      if (addCopy) addCopy.textContent = '导入本地文献文件';
      if (addNote) addNote.textContent = '支持 PDF、Markdown、Word、LaTeX、文本等任意文献文件；复制到 literature/ 并归属当前视图。';
      if (addButton) addButton.innerHTML = icon('plus') + '导入文献';
      const barIcon = root.querySelector('.lib-addbar .lib-link-icon use');
      if (barIcon) barIcon.setAttribute('href', '#i-upload');
    }
    const heroSub = root.querySelector('.home-hero .hero-sub');
    if (heroSub) heroSub.textContent = '本地文件已连接；每日统计由 metrics/events.jsonl 实时计算。';
  }

  function fillAssetCards(cards, library, code, data, opts) {
    if (cards.length < 3) return;
    const [lit, codeCard, dataCard] = cards;
    const scope = opts && opts.scope === 'project' ? 'project' : 'all';
    if (scope === 'project') {
      const names = ['文献库', '代码库', '数据库'];
      [lit, codeCard, dataCard].forEach((card, i) => {
        const title = card.querySelector('.asset-head h3');
        if (title) title.textContent = names[i];
      });
    }
    const libraryCount = library.length;
    const codeCount = code.length;
    const dataCount = data.length;
    const byteTotal = data.reduce((sum, x) => sum + (x.size || 0), 0);

    const litNum = lit.querySelector('.stat-number');
    if (litNum) litNum.innerHTML = libraryCount + '<span>篇</span>';
    const litPill = lit.querySelector('.stat-pill');
    if (litPill) litPill.textContent = scope === 'project' ? '本项目' : '本地文档';
    const litKicker = lit.querySelector('.asset-kicker');
    if (litKicker) litKicker.textContent = scope === 'project' ? 'LIBRARY · THIS PROJECT' : 'LIBRARY · LOCAL FILES';
    lit.querySelectorAll('.paper-row').forEach((row, i) => {
      const item = library[i];
      row.style.display = item ? '' : 'none';
      if (!item) return;
      const b = row.querySelector('.paper-copy b');
      const span = row.querySelector('.paper-copy span');
      const tag = row.querySelector('.mini-tag');
      if (b) b.textContent = item.title;
      if (span) span.textContent = 'literature/' + String(item.file || '').split('/').pop();
      if (tag) { tag.textContent = '本地'; tag.className = 'mini-tag read'; }
    });
    const litFoot = lit.querySelector('.asset-foot');
    if (litFoot) litFoot.innerHTML = icon('link') + (scope === 'project' ? libraryCount + ' 篇本项目文献' : libraryCount + ' 份真实文档位于 literature/');

    const codeNum = codeCard.querySelector('.stat-number');
    if (codeNum) codeNum.innerHTML = codeCount + '<span>个文件</span>';
    const codePill = codeCard.querySelector('.stat-pill');
    if (codePill) codePill.textContent = scope === 'project' ? '本项目' : '本地代码文件';
    const codeKicker = codeCard.querySelector('.asset-kicker');
    if (codeKicker) codeKicker.textContent = scope === 'project' ? 'CODE · THIS PROJECT' : 'CODE · LOCAL';
    codeCard.querySelectorAll('.repo-row').forEach((row, i) => {
      const item = code[i];
      row.style.display = item ? '' : 'none';
      if (!item) return;
      const dot = row.querySelector('.lang-dot');
      if (dot) dot.className = 'lang-dot py';
      const name = row.querySelector('.repo-copy code');
      const meta = row.querySelector('.repo-copy span');
      if (name) name.textContent = item.title;
      if (meta) meta.textContent = (item.language || '代码文件') + ' · ' + formatBytes(item.size || 0);
      const branch = row.querySelector('.branch');
      if (branch) branch.textContent = '本地';
    });
    const codeFoot = codeCard.querySelector('.asset-foot');
    if (codeFoot) codeFoot.innerHTML = icon('link') + (scope === 'project' ? codeCount + ' 个本项目代码文件' : codeCount + ' 个代码文件位于 code/');

    const dataNum = dataCard.querySelector('.stat-number');
    if (dataNum) dataNum.innerHTML = dataCount + '<span>个文件</span>';
    const dataPill = dataCard.querySelector('.stat-pill');
    if (dataPill) dataPill.textContent = formatBytes(byteTotal);
    const dataKicker = dataCard.querySelector('.asset-kicker');
    if (dataKicker) dataKicker.textContent = scope === 'project' ? 'DATA · THIS PROJECT' : 'DATA · LOCAL FILES';
    const dataRows = Array.from(dataCard.querySelectorAll('.db-row')).slice(1);
    dataRows.forEach((row, i) => {
      const item = data[i];
      row.style.display = item ? '' : 'none';
      if (!item) return;
      const spans = row.querySelectorAll('span');
      if (spans[0]) spans[0].innerHTML = '<i class="db-dot ' + ['blue', 'gold', 'teal'][i] + '"></i>' + esc(item.title);
      if (spans[1]) spans[1].textContent = item.rows != null ? String(item.rows) : '—';
    });
    const dataFoot = dataCard.querySelector('.asset-foot');
    if (dataFoot) dataFoot.innerHTML = icon('link') + (scope === 'project' ? dataCount + ' 个本项目数据文件' : dataCount + ' 个本地数据文件位于 data/');
  }

  function decorateHomeAssets(root) {
    const cards = Array.from(root.querySelectorAll('.asset-card'));
    const d = getData();
    fillAssetCards(cards, d.library || [], d.code || [], d.data || [], { scope: 'all' });
  }

  function decorateHomeProjects(root) {
    const projects = getData().projects || [];
    const section = root.querySelector('.home-projects');
    if (!section) return;
    const grid = section.querySelector('.project-grid');
    if (!grid) return;
    const countChip = section.querySelector('.count-chip');
    if (countChip) countChip.textContent = projects.length + ' 个进行中';
    const newLink = section.querySelector('.head-actions .text-link.accent');
    const headActions = section.querySelector('.head-actions');
    if (headActions && !headActions.querySelector('[data-gmu-all-projects]')) {
      headActions.insertAdjacentHTML('afterbegin', '<a href="#" class="text-link gmu-home-all-projects" data-gmu-all-projects>全部项目 →</a>');
    }
    if (newLink) {
      newLink.dataset.gmuAddProject = '';
      newLink.innerHTML = icon('plus') + '新建项目';
      newLink.title = '在当前工作区新建科研项目';
    }
    if (!projects.length) {
      grid.innerHTML = '<div class="gmu-home-project-empty">还没有科研项目。点击右上角「新建项目」，创建后用三类资源库逐步填充。</div>';
      grid.style.gridTemplateColumns = '1fr';
      grid.style.height = 'auto';
      return;
    }
    const featureTemplate = grid.querySelector('.project-feature');
    const miniTemplates = Array.from(grid.querySelectorAll('.project-mini'));
    if (!featureTemplate) return;
    const counts = (project) => listForProject('library', project.id).length
      + listForProject('code', project.id).length + listForProject('data', project.id).length;
    const progressOf = (project) => Math.max(0, Math.min(100, Number(project.progress) || 0));
    const feature = featureTemplate.cloneNode(true);
    const first = projects[0];
    feature.querySelector('h3').textContent = first.name || '未命名项目';
    feature.querySelector('.project-desc').textContent = first.description || '这个项目还没有描述。';
    const firstTag = feature.querySelector('.pf-top .tag');
    if (firstTag) firstTag.textContent = first.category || '科研项目';
    const firstProgress = progressOf(first);
    const firstRing = feature.querySelector('.progress-ring circle:nth-of-type(2)');
    if (firstRing) firstRing.setAttribute('stroke-dasharray', (131.95 * firstProgress / 100).toFixed(1) + ' 131.95');
    const firstPct = feature.querySelector('.progress-ring text');
    if (firstPct) firstPct.textContent = firstProgress + '%';
    const firstMilestone = feature.querySelector('.milestone-row b');
    if (firstMilestone) firstMilestone.textContent = '点击进入项目查看资源与进度';
    const firstDue = feature.querySelector('.milestone-row .due');
    if (firstDue) firstDue.textContent = counts(first) + ' 项资源';
    const firstInsight = feature.querySelector('.pf-insight');
    if (firstInsight) firstInsight.outerHTML = projectArtZoneMarkup(first);
    grid.innerHTML = '';
    grid.style.gridTemplateColumns = '';
    grid.style.height = '';
    grid.appendChild(feature);
    const rest = projects.slice(1, 3);
    if (!rest.length) {
      grid.style.gridTemplateColumns = '1fr';
      return;
    }
    const stack = document.createElement('div');
    stack.className = 'project-stack';
    rest.forEach((project, index) => {
      const template = miniTemplates[index] || miniTemplates[0];
      if (!template) return;
      const mini = template.cloneNode(true);
      mini.classList.toggle('warm', index % 2 === 0);
      mini.classList.toggle('cool', index % 2 === 1);
      mini.querySelector('h3').textContent = project.name || '未命名项目';
      mini.querySelector('p').textContent = project.description || '这个项目还没有描述。';
      const tag = mini.querySelector('.mini-top .tag');
      if (tag) tag.textContent = project.category || '科研项目';
      const progress = progressOf(project);
      const pct = mini.querySelector('.mini-pct');
      if (pct) pct.textContent = progress + '%';
      const bar = mini.querySelector('.mini-bar i');
      if (bar) bar.style.width = progress + '%';
      const next = mini.querySelector('.mini-next');
      if (next) next.innerHTML = icon('arrow') + '项目资源 ' + counts(project) + ' 项';
      mini.querySelectorAll('.mini-deco').forEach((node) => node.remove());
      if (project.artData) {
        const art = document.createElement('img');
        art.className = 'mini-deco gmu-mini-art';
        art.alt = '';
        art.src = project.artData;
        art.draggable = false;
        mini.appendChild(art);
      }
      if (next) next.insertAdjacentHTML('afterend', artButtonMarkup(project, 'gmu-art-mini-btn'));
      stack.appendChild(mini);
    });
    grid.appendChild(stack);
  }

  // ── real DSH conversation in the right-hand pane ────────────────────────────
  let chatPaintFrame = 0;
  let chatBoundId = null;
  let chatBoundBinding = null;
  let chatBoundOff = [];
  let chatSending = false;
  let chatRootOff = [];

  function chatSessionId() {
    const uiSession = options.chat && options.chat.uiSession;
    try {
      const current = uiSession && uiSession.adapter && uiSession.adapter.current;
      const snapshot = current && current.getSnapshot();
      if (snapshot && snapshot.key) return String(snapshot.key);
    } catch (_) { /* fall through to mainView retention */ }
    const sessions = options.chat && options.chat.sessions;
    const list = sessions && sessions.list ? sessions.list.getSnapshot() : null;
    const row = list && Object.values(list.byId || {}).find((candidate) => (candidate.retainedBy && candidate.retainedBy.mainView || 0) > 0);
    return row ? String(row.id) : null;
  }

  function chatBinding() {
    const id = chatSessionId();
    return id && options.chat && options.chat.sessions ? options.chat.sessions.binding(id) || null : null;
  }

  function chatContentText(blocks) {
    if (!Array.isArray(blocks)) return '';
    return blocks.filter((block) => block && block.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('\n').trim();
  }

  function chatBubbleMarkup(message) {
    const pending = message.pending ? '<span class="gmu-chat-pending-mark">发送中</span>' : '';
    if (message.role === 'user') {
      return '<div class="msg user"><div class="msg-bubble gmu-chat-bubble">' + esc(message.text) + pending + '</div></div>';
    }
    return '<div class="msg ai"><div class="msg-avatar">' + icon('spark') + '</div>'
      + '<div class="msg-bubble gmu-chat-bubble">' + esc(message.text) + '</div></div>';
  }

  function scheduleChatPaint() {
    if (disposed || chatPaintFrame) return;
    chatPaintFrame = requestAnimationFrame(() => {
      chatPaintFrame = 0;
      if (!disposed) paintChat();
    });
  }

  function detachChatBinding() {
    chatBoundOff.forEach((off) => { try { off(); } catch (_) {} });
    chatBoundOff = [];
    chatBoundId = null;
    chatBoundBinding = null;
  }

  function syncChatBinding() {
    const id = chatSessionId();
    const candidate = id && options.chat && options.chat.sessions ? options.chat.sessions.binding(id) || null : null;
    if (id === chatBoundId && candidate === chatBoundBinding) {
      scheduleChatPaint();
      return;
    }
    detachChatBinding();
    chatBoundId = id;
    chatBoundBinding = candidate;
    if (candidate) {
      chatBoundOff.push(candidate.session.subscribe(scheduleChatPaint));
      chatBoundOff.push(candidate.eventSource.subscribe(scheduleChatPaint));
    }
    scheduleChatPaint();
  }

  function realChatMarkup() {
    return '<div class="chat-head">'
      + '<div class="chat-brand"><div class="chat-logo">' + icon('spark') + '</div><div><h3>AI 对话</h3><small>DSH · DIRECT CHAT</small></div></div>'
      + '<div class="gmu-chat-head-actions"><span class="chat-online gmu-chat-status"><i></i><span data-gmu-chat-status>连接中</span></span>'
      + '<button class="gmu-chat-collapse" type="button" title="收起 AI 对话" aria-label="收起 AI 对话" data-gmu-chat-collapse>' + icon('chev') + '<span>收起</span></button></div>'
      + '</div>'
      + '<div class="chat-context"><span class="ctx-label">' + icon('link') + '当前会话</span><span class="ctx-main" data-gmu-chat-title>正在读取当前会话…</span><span class="ctx-side">实时</span></div>'
      + '<div class="chat-body gmu-chat-body"><div class="gmu-chat-messages" data-gmu-chat-messages></div></div>'
      + '<div class="chat-compose gmu-chat-compose">'
      + '<div class="gmu-chat-composer"><textarea class="gmu-chat-input" data-gmu-chat-input rows="2" placeholder="在当前 DSH 会话里继续对话…" spellcheck="false" aria-label="在当前 DSH 会话里发消息"></textarea>'
      + '<div class="gmu-chat-composer-row"><span class="gmu-chat-hint">Enter 发送 · Shift+Enter 换行</span>'
      + '<button class="gmu-chat-stop" type="button" data-gmu-chat-stop hidden>停止</button>'
      + '<button class="gmu-chat-send" type="button" title="发送（Enter）" aria-label="发送消息">' + icon('send') + '</button></div></div>'
      + '<div class="chat-footnote" data-gmu-chat-footnote>消息会直接发送到当前 DSH 会话。</div></div>';
  }

  function decorateRealChat(root) {
    const card = root.querySelector('.chat-card');
    if (!card) return;
    card.classList.add('gmu-real-chat');
    card.innerHTML = realChatMarkup();
    paintChat();
  }

  function paintChat() {
    if (disposed) return;
    const card = stage && stage.querySelector('.chat-card.gmu-real-chat');
    if (!card) return;
    const binding = chatBinding();
    const sessions = options.chat && options.chat.sessions;
    const list = sessions && sessions.list ? sessions.list.getSnapshot() : null;
    const id = chatSessionId();
    const summary = id && list && list.byId ? list.byId[id] : null;
    const snapshot = binding ? binding.session.getSnapshot() : null;
    const titleEl = card.querySelector('[data-gmu-chat-title]');
    const sessionTitle = summary ? (summary.displayTitle || summary.title || '当前会话') : (id ? '会话 ' + String(id).slice(0, 10) : '未选择会话');
    if (titleEl) { titleEl.textContent = sessionTitle; titleEl.title = sessionTitle; }
    const statusWrap = card.querySelector('.gmu-chat-status');
    const statusEl = card.querySelector('[data-gmu-chat-status]');
    if (statusEl) {
      const status = !binding ? '未连接' : snapshot && snapshot.running ? '回复中' : '已连接';
      statusEl.textContent = status;
      if (statusWrap) {
        statusWrap.classList.toggle('gmu-chat-busy', !!(snapshot && snapshot.running));
        statusWrap.classList.toggle('gmu-chat-offline', !binding);
      }
    }
    const messagesEl = card.querySelector('[data-gmu-chat-messages]');
    if (messagesEl) {
      let inner = '';
      if (!binding) {
        inner = '<div class="gmu-chat-empty">没有连接到当前 DSH 会话。请先在 DSH 中打开或新建一个会话。</div>';
      } else {
        const entries = binding.eventSource.getSnapshot().entries || [];
        const messages = [];
        for (const entry of entries) {
          if (!entry || entry.type !== 'event' || !entry.event) continue;
          const event = entry.event;
          if (event.type === 'user/message' && event.data && event.data.source && event.data.source.kind === 'user') {
            const text = chatContentText(event.data.content);
            if (text) messages.push({ role: 'user', text });
          } else if (event.type === 'assistant/message' && event.data && event.data.message) {
            const text = chatContentText(event.data.message.content);
            if (text) messages.push({ role: 'assistant', text });
          }
        }
        const visible = messages.slice(-16);
        if (messages.length > visible.length) inner += '<div class="gmu-chat-earlier">仅显示已载入的最近 ' + visible.length + ' 条消息</div>';
        inner += visible.map(chatBubbleMarkup).join('');
        const pending = snapshot && Array.isArray(snapshot.pendingSubmissions) ? snapshot.pendingSubmissions : [];
        for (const item of pending) {
          if (item && item.text) inner += chatBubbleMarkup({ role: 'user', text: item.text, pending: true });
        }
        if (snapshot && snapshot.running) {
          inner += '<div class="msg ai gmu-chat-thinking"><div class="msg-avatar">' + icon('spark') + '</div>'
            + '<div class="msg-bubble gmu-chat-bubble"><span class="gmu-chat-dots"><i></i><i></i><i></i></span>正在回复…</div></div>';
        }
        if (!inner) inner = '<div class="gmu-chat-empty">这个会话还没有消息。在下方输入，直接继续当前 DSH 对话。</div>';
      }
      if (messagesEl.dataset.gmuHtml !== inner) {
        const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 100;
        messagesEl.innerHTML = inner;
        messagesEl.dataset.gmuHtml = inner;
        if (nearBottom || !messagesEl.dataset.gmuScrolled) {
          messagesEl.scrollTop = messagesEl.scrollHeight;
          messagesEl.dataset.gmuScrolled = '1';
        }
      }
    }
    const input = card.querySelector('[data-gmu-chat-input]');
    if (input) {
      if (input.value !== ui.chatDraft) input.value = ui.chatDraft;
      input.disabled = !binding;
    }
    const send = card.querySelector('[data-gmu-chat-send]');
    if (send) send.disabled = !binding || chatSending || !String(ui.chatDraft || '').trim();
    const stop = card.querySelector('[data-gmu-chat-stop]');
    if (stop) stop.hidden = !(snapshot && snapshot.running);
    const footnote = card.querySelector('[data-gmu-chat-footnote]');
    if (footnote) {
      if (snapshot && snapshot.promptError && snapshot.promptError.error) {
        footnote.textContent = '上次发送失败：' + (snapshot.promptError.error.message || snapshot.promptError.error.code || '未知原因');
      } else if (snapshot && snapshot.lastAgentError) {
        footnote.textContent = '上次回复出错：' + snapshot.lastAgentError;
      } else if (chatSending) {
        footnote.textContent = '正在发送到当前 DSH 会话…';
      } else {
        footnote.textContent = '消息会直接发送到当前 DSH 会话，与 DSH 主界面的对话保持同步。';
      }
    }
  }

  async function sendChatMessage() {
    if (chatSending) return;
    const card = stage && stage.querySelector('.chat-card.gmu-real-chat');
    const input = card && card.querySelector('[data-gmu-chat-input]');
    const text = String((input ? input.value : ui.chatDraft) || '').trim();
    if (!text) return;
    const binding = chatBinding();
    if (!binding) { showToast('当前没有可用的 DSH 会话'); return; }
    chatSending = true;
    let submission = null;
    try {
      try { submission = binding.session.beginSubmission({ mode: 'queue', text, attachments: [] }); } catch (_) { submission = null; }
      const result = await binding.session.prompt([{ type: 'text', text }], 'queue', undefined, submission ? submission.requestId : undefined);
      if (result && result.ok === false) {
        throw new Error(result.error && (result.error.message || result.error.code) || '发送失败');
      }
      ui.chatDraft = '';
      if (input) input.value = '';
    } catch (error) {
      if (submission) { try { submission.abandon(); } catch (_) {} }
      showToast('发送失败：' + (error && error.message ? error.message : String(error)));
    } finally {
      chatSending = false;
      scheduleChatPaint();
    }
  }

  async function stopChatMessage() {
    const binding = chatBinding();
    if (!binding) return;
    try {
      const result = await binding.session.cancel();
      if (result && result.ok === false) showToast('停止失败：' + (result.error && (result.error.message || result.error.code) || '未知原因'));
    } catch (error) {
      showToast('停止失败：' + (error && error.message ? error.message : String(error)));
    }
  }

  function decorateWorkspaceOverlay(root) {
    const ws = currentWorkspace();
    const counts = getData().counts || {};
    const rootPath = ws.path || ws.root || '';
    const workspaces = Array.isArray(getData().workspaces) && getData().workspaces.length
      ? getData().workspaces
      : [{ path: rootPath, name: ws.name || '主工作区', active: true, available: true, counts }];
    const auto = root.querySelector('.ws-auto');
    if (auto) {
      auto.classList.remove('gmu-demo-flag');
      auto.innerHTML = '<i></i>桌面工作区已连接';
    }
    const lede = root.querySelector('.ws-lede');
    if (lede) lede.textContent = '工作区是桌面上的本地总文件夹，不是项目子目录；以下路径是本机真实目录，文件与元数据均保存在其中。你可以新建、切换或重命名；从列表移除不会删除电脑上的文件夹。';
    const title = root.querySelector('.ws-folder-head h2');
    const folderPath = root.querySelector('.ws-folder-path');
    if (title) title.textContent = ws.name || '主工作区';
    if (folderPath) folderPath.textContent = rootPath;
    const treeRoot = root.querySelector('.ws-tree-root');
    if (treeRoot) treeRoot.innerHTML = icon('folder') + esc(rootPath) + '<span>工作区根目录 · 总文件夹</span>';
    const items = root.querySelector('.ws-items');
    if (items) {
      items.innerHTML = workspaces.map((workspace) => {
        const activeClass = workspace.active ? ' active' : '';
        const unavailableClass = workspace.available === false ? ' unavailable' : '';
        const meta = workspace.available === false
          ? '文件夹不可用'
          : workspace.counts
            ? (workspace.counts.projects || 0) + ' 个项目 · ' + (workspace.counts.library || 0) + ' 篇文献'
            : '';
        const path = String(workspace.path || '');
        return '<div class="ws-item' + activeClass + unavailableClass + '" role="button" tabindex="0" data-workspace-path="' + esc(path) + '">'
          + '<span class="ws-item-icon">' + icon('folder') + '</span>'
          + '<span class="ws-item-copy"><b>' + esc(workspace.name || '未命名工作区') + '</b>'
          + '<span class="ws-item-path" title="' + esc(path) + '">' + esc(path) + '</span>'
          + (meta ? '<em>' + esc(meta) + '</em>' : '') + '</span>'
          + (workspace.active ? '<span class="ws-check">' + icon('check') + '当前</span>' : '')
          + '<span class="ws-item-tools">'
          + '<button class="ws-tool" type="button" data-ws-action="rename" data-workspace-path="' + esc(path) + '" title="重命名工作区" aria-label="重命名工作区">' + icon('edit') + '</button>'
          + '<button class="ws-tool danger" type="button" data-ws-action="remove" data-workspace-path="' + esc(path) + '" title="从插件列表移除（不删除文件夹）" aria-label="从插件列表移除工作区">' + icon('close') + '</button>'
          + '</span></div>';
      }).join('') + '<button class="ws-item new" type="button" data-ws-action="create"><span class="ws-item-icon">' + icon('plus') + '</span><span class="ws-item-copy"><b>新建工作区…</b><span>选择文件夹位置并为它命名</span></span></button>';
    }
    const note = root.querySelector('.ws-list-note span');
    if (note) note.textContent = '切换只读入另一个工作区的数据；移除只从插件列表移出，不删除电脑上的文件夹或文件。';
    const sub = root.querySelector('.ws-folder-sub');
    if (sub) sub.textContent = '后续新增或修改的数据会自动归入以下文件夹。';
    const metas = root.querySelectorAll('.ws-tree-item .ws-tree-meta');
    const metaText = [
      (counts.projects || 0) + ' 个项目', (counts.library || 0) + ' 篇', (counts.code || 0) + ' 个文件',
      (counts.data || 0) + ' 个文件', (counts.software || 0) + ' 个', 'events.jsonl', '本地目录', 'workspace-*.json',
    ];
    metas.forEach((el, i) => { if (metaText[i]) el.textContent = metaText[i]; });
    const descs = root.querySelectorAll('.ws-tree-item .ws-tree-desc');
    const descText = [
      '项目简介与状态（真实 Markdown）', '本地文献文件（PDF / Markdown / Word / LaTeX 等）', '任意相关本地文件（代码库不限格式）',
      '任意相关本地文件（数据库不限格式）', '真实的 Windows .lnk 快捷方式', '工作台交互事件记录（仅记账）',
      '本地上下文目录（当前仅说明）', '写入元数据前的备份',
    ];
    descs.forEach((el, i) => { if (descText[i]) el.textContent = descText[i]; });
    const primary = root.querySelector('.ws-btn-primary');
    if (primary) primary.innerHTML = icon('check') + '关闭';
  }

  function decorateProject(root) {
    const project = currentProject();
    if (project.id) ui.projectId = project.id;
    const head = root.querySelector('.pv6-heading h1');
    if (head) head.textContent = project.name || '科研项目';
    const desc = root.querySelector('.pv6-heading p');
    if (desc) desc.textContent = project.description || '';
    const tag = root.querySelector('.project-meta-line .tag');
    if (tag) tag.textContent = project.category || '科研项目';
    const progress = Number(project.progress || 0);
    const track = root.querySelector('.pv6-track i');
    if (track) track.style.width = Math.max(0, Math.min(100, progress)) + '%';
    const progressText = root.querySelector('.pv6-progress b');
    if (progressText) progressText.textContent = progress + '%';
    const next = root.querySelector('.pv6-next');
    if (next) next.remove();
    const crumbs = root.querySelector('.crumbs .crumb-current');
    if (crumbs) crumbs.textContent = project.name || '科研项目';
    const parentCrumb = root.querySelector('.crumbs .crumb-parent');
    if (parentCrumb) parentCrumb.dataset.gmuCrumb = 'projects';

    // The old read-only tab/list block is replaced by the same three library cards
    // used on the overview. Opening one enters that library filtered to this project.
    root.querySelectorAll('.pv6-tabs, .pv6-directory, .pv6-scrollbar').forEach((node) => node.remove());
    const holder = document.createElement('div');
    holder.innerHTML = BUNDLE.templates.home;
    const row = holder.querySelector('.asset-row').cloneNode(true);
    row.classList.add('gmu-project-assets');
    fillAssetCards(
      Array.from(row.querySelectorAll('.asset-card')),
      listForProject('library', project.id),
      listForProject('code', project.id),
      listForProject('data', project.id),
      { scope: 'project' },
    );
    root.querySelector('.sub-main').appendChild(row);
    decorateSoftware(root);
  }

  function decorateProjectList(root) {
    const layout = root.querySelector('.home-layout');
    if (!layout) return;
    layout.classList.add('gmu-project-index-layout');
    const projects = getData().projects || [];
    const cards = projects.map((project, index) => {
      const progress = Math.max(0, Math.min(100, Number(project.progress) || 0));
      const lit = listForProject('library', project.id).length;
      const code = listForProject('code', project.id).length;
      const data = listForProject('data', project.id).length;
      const searchText = [project.name, project.category, project.description].join(' ').toLowerCase();
      const art = project.artData
        ? '<img class="gmu-project-card-art" src="' + esc(project.artData) + '" alt="" draggable="false">' : '';
      return '<div class="gmu-project-card-wrap" data-gmu-project-search="' + esc(searchText) + '">'
        + '<button class="gmu-project-card' + (project.artData ? ' has-art' : '') + '" type="button" data-project-id="' + esc(project.id) + '">'
        + art
        + '<div class="gmu-project-card-top"><span class="gmu-project-card-no">' + String(index + 1).padStart(2, '0') + '</span>'
        + '<span class="gmu-project-card-cat">' + esc(project.category || '科研项目') + '</span></div>'
        + '<h2>' + esc(project.name || '未命名项目') + '</h2>'
        + '<p>' + esc(project.description || '') + '</p>'
        + '<div class="gmu-project-card-progress"><span>进度</span><span class="track"><i style="width:' + progress + '%"></i></span><b>' + progress + '%</b></div>'
        + '<div class="gmu-project-card-stats"><span><b>' + lit + '</b> 篇文献</span><span><b>' + code + '</b> 个代码文件</span><span><b>' + data + '</b> 张数据表</span></div>'
        + '<div class="gmu-project-card-foot"><span>进入项目</span>' + icon('arrow-ne') + '</div></button>'
        + artButtonMarkup(project, 'gmu-project-ai-btn')
        + '<button class="gmu-project-delete" type="button" data-delete-project="' + esc(project.id) + '" title="删除项目：' + esc(project.name || '未命名项目') + '">' + icon('close') + '</button>'
        + '</div>';
    }).join('');
    layout.innerHTML = '<div class="gmu-projects-page">'
      + '<header class="gmu-projects-head"><div><div class="gmu-projects-kicker">RESEARCH PROJECTS</div><h1>科研项目</h1>'
      + '<p>' + projects.length + ' 个本地项目 · 先选择项目，再查看它的文献库、代码库与数据库</p></div>'
      + '<div class="gmu-projects-tools">'
      + '<label class="gmu-projects-filter">' + icon('search') + '<input type="search" data-gmu-project-filter autocomplete="off" spellcheck="false" placeholder="筛选项目名 / 类别…" value="' + esc(ui.projectQuery || '') + '"></label>'
      + '<button class="gmu-projects-new" type="button" data-gmu-add-project>' + icon('plus') + '新建项目</button>'
      + '<button class="gmu-projects-folder" type="button" data-gmu-open-projects-folder>' + icon('folder') + '项目文件夹</button></div></header>'
      + '<div class="gmu-project-index">' + cards
      + '<div class="gmu-empty-note gmu-project-empty" data-gmu-project-empty style="display:none">还没有科研项目。点击「新建项目」开始。</div></div>'
      + '<div class="gmu-projects-foot"><span data-gmu-projects-count>共 ' + projects.length + ' 个项目</span><span>项目元数据保存在 workspace.json · 资源计数来自各资源的 projectIds</span></div></div>';
    const crumbs = root.querySelector('.crumbs');
    if (crumbs) crumbs.innerHTML = '<strong class="crumb-current">科研项目</strong>';
    applyProjectFilter();
  }

  function applyProjectFilter() {
    if (ui.view !== 'projects' || !stage) return;
    const query = String(ui.projectQuery || '').trim().toLowerCase();
    const wraps = Array.from(stage.querySelectorAll('.gmu-project-card-wrap'));
    let shown = 0;
    wraps.forEach((wrap) => {
      const matched = !query || String(wrap.dataset.gmuProjectSearch || '').includes(query);
      wrap.style.display = matched ? '' : 'none';
      if (matched) shown += 1;
    });
    const empty = stage.querySelector('[data-gmu-project-empty]');
    if (empty) {
      empty.style.display = shown === 0 ? 'block' : 'none';
      empty.textContent = wraps.length
        ? '没有匹配「' + String(ui.projectQuery || '').trim() + '」的项目。'
        : '还没有科研项目。点击「新建项目」开始。';
    }
    const count = stage.querySelector('[data-gmu-projects-count]');
    if (count) count.textContent = query ? '显示 ' + shown + ' / ' + wraps.length + ' 个项目' : '共 ' + wraps.length + ' 个项目';
  }

  function decorateActivitySummary(root) {
    const card = root.querySelector('.quant-card');
    if (!card) return;
    card.innerHTML = activityOverviewMarkup(aggregateActivity(7));
    card.classList.add('gmu-daily-card');
  }

  function decorateStatsPage(root) {
    const main = root.querySelector('.sub-main.stats-page');
    if (!main) return;
    main.innerHTML = activityStatsMarkup(aggregateActivity(ui.statsRange));
    main.classList.add('gmu-stats-page');
  }

  function decorateSoftware(root) {
    const wrap = root.querySelector('.software-logos');
    if (!wrap) return;
    const apps = getData().software || [];
    const label = root.querySelector('.software-label');
    if (label) label.innerHTML = '本机科研软件<em>真实快捷方式</em>';
    wrap.innerHTML = apps.map((app) => (
      '<span class="software-wrap"><a class="software-logo" href="#" role="button" title="启动 ' + esc(app.name) + '" data-software-id="' + esc(app.id) + '">'
        + (app.iconData ? '<img src="' + app.iconData + '" alt="' + esc(app.name) + '">' : esc(app.name.slice(0, 1)))
      + '</a><button class="software-remove" type="button" title="删除 ' + esc(app.name) + ' 的快捷方式" aria-label="删除 ' + esc(app.name) + '" data-remove-software="' + esc(app.id) + '">×</button></span>'
    )).join('') + '<button class="software-logo add" type="button" title="添加软件快捷方式" aria-label="添加软件快捷方式"><svg class="ico"><use href="#i-plus"/></svg></button>';
  }

  function decorateDock(root) {
    const container = root.querySelector('.dock-sites');
    if (!container) return;
    const urlKey = (value) => {
      try { return new URL(value).href.replace(/\/$/, '').toLowerCase(); }
      catch (_) { return String(value || '').toLowerCase(); }
    };
    const originals = new Map();
    container.querySelectorAll('.dock-site').forEach((node) => {
      originals.set(urlKey(node.getAttribute('href')), node.cloneNode(true));
    });
    const configured = Array.isArray(getData().sites) ? getData().sites : null;
    const sites = configured || Array.from(originals.values()).map((node) => ({
      id: 'site-' + String(node.getAttribute('href') || '').replace(/^https?:\/\//i, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase(),
      name: (node.querySelector('.dock-name') || {}).textContent || node.getAttribute('href'),
      url: node.getAttribute('href'),
    }));
    container.innerHTML = '';
    sites.forEach((site) => {
      const original = originals.get(urlKey(site.url));
      let node;
      if (original) {
        node = original.cloneNode(true);
      } else {
        node = document.createElement('div');
        node.className = 'dock-site';
        node.setAttribute('role', 'button');
        node.setAttribute('tabindex', '0');
        node.innerHTML = '<span class="dock-logo">'
          + (site.iconData ? '<img class="gmu-site-favicon" src="' + esc(site.iconData) + '" alt="">' : icon('globe'))
          + '</span><span class="dock-name">' + esc(site.name) + '</span>';
      }
      node.dataset.siteId = site.id;
      node.dataset.url = site.url;
      node.title = '打开 ' + site.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'dock-remove';
      remove.dataset.removeSite = site.id;
      remove.title = '删除常用站点 ' + site.name;
      remove.setAttribute('aria-label', '删除常用站点 ' + site.name);
      remove.textContent = '×';
      node.appendChild(remove);
      container.appendChild(node);
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'dock-add';
    add.title = '添加常用站点';
    add.setAttribute('aria-label', '添加常用站点');
    add.innerHTML = '<span class="dock-logo">' + icon('plus') + '</span><span class="dock-name">添加</span>';
    container.appendChild(add);
  }

  function decorateLibraryGlobal(root) {
    if (ui.view !== 'libraryAll' && ui.view !== 'projectLibrary') return;
    const scoped = ui.view === 'projectLibrary' ? activeProjectFilter() : null;
    const visible = visibleList('library');
    const h1 = root.querySelector('.lib-hero h1');
    const sub = root.querySelector('.lib-hero p');
    if (h1) h1.textContent = scoped ? '文献库' : '个人文献库';
    if (sub) sub.textContent = scoped
      ? scoped.name + ' · ' + visible.length + ' 篇项目文献 · 点击铅笔即可编辑标题或注释'
      : visible.length + ' 篇本地文献 · 点击铅笔即可编辑标题或注释 · 点击箭头打开真实文件';
    const crumbs = root.querySelector('.crumbs');
    if (crumbs) crumbs.innerHTML = scoped
      ? '<span class="crumb-parent" role="button" tabindex="0" data-gmu-crumb="projects">科研项目</span><span class="crumb-sep">›</span>'
        + '<span class="crumb-parent" role="button" tabindex="0" data-gmu-crumb="project">' + esc(scoped.name) + '</span><span class="crumb-sep">›</span>'
        + '<strong class="crumb-current">文献库</strong>'
      : '<strong class="crumb-current">个人文献库</strong>';
    const scope = root.querySelector('.scope-pill');
    if (scope) scope.remove();
    const search = root.querySelector('.tb-search span');
    if (search) search.textContent = '搜索个人文献…';
    const ctxMain = root.querySelector('.chat-context .ctx-main');
    const ctxSide = root.querySelector('.chat-context .ctx-side');
    if (ctxMain) ctxMain.textContent = '个人文献库 · ' + (scoped ? scoped.name : '全部文献');
    if (ctxSide) ctxSide.textContent = scoped ? '项目资源' : '全部文献';
    const firstBubble = root.querySelector('.chat-body .msg.ai .msg-bubble');
    if (firstBubble) firstBubble.innerHTML = scoped
      ? '当前只列出 <b>' + scoped.name + '</b> 的 <b>' + visible.length + ' 篇项目文献</b>，每一篇都有工作区中的真实 Markdown 文件。'
      : '个人文献库现有 <b>' + visible.length + ' 篇本地文献</b>，每一篇都有工作区中的真实 Markdown 文件。';
    if (scoped) insertProjectFilterStrip(root, scoped);
  }

  function insertProjectFilterStrip(root, scoped) {
    const host = root.querySelector('.sub-main');
    const hero = host && host.querySelector('.lib-hero');
    if (!host || !hero) return;
    let strip = host.querySelector('.gmu-project-filter-strip');
    if (!strip) {
      strip = document.createElement('div');
      strip.className = 'gmu-project-filter-strip';
      hero.insertAdjacentElement('afterend', strip);
    }
    const count = ['library', 'libraryAll', 'projectLibrary'].includes(ui.view)
      ? visibleList('library').length
      : ['code', 'projectCode'].includes(ui.view) ? visibleList('code').length : visibleList('data').length;
    strip.innerHTML = '<span class="gmu-project-filter-label">' + icon('folder') + '仅显示 <b>' + esc(scoped.name) + '</b> 的项目资源</span>'
      + '<span class="gmu-project-filter-count">' + count + ' 项</span>'
      + '<button class="gmu-filter-clear" type="button" data-gmu-project-back>返回项目</button>';
  }

  function decorateLibrary(root) {
    const entries = root.querySelector('.lib-entries');
    if (!entries) return;
    const scoped = activeProjectFilter();
    const visible = visibleList('library');
    if (ui.view === 'library') {
      const sub = root.querySelector('.lib-hero p');
      if (sub) sub.textContent = scoped
        ? scoped.name + ' · ' + visible.length + ' 篇项目文献 · 点击铅笔编辑标题或注释'
        : '本地文献 ' + visible.length + ' 篇 · 点击铅笔编辑标题或注释 · 点击箭头打开真实文件';
    }
    entries.innerHTML = visible.length
      ? visible.map(libraryEntryMarkup).join('')
      : '<div class="gmu-empty-note">' + (scoped ? '这个项目还没有文献资源。点击上方「新建文献」添加。' : '还没有文献资源。点击上方「新建文献」添加。') + '</div>';
    if (ui.editingLib >= 0) {
      const input = entries.querySelector('.lib-entry.editing input[data-field="title"]');
      if (input) {
        requestAnimationFrame(() => {
          if (!disposed) {
            input.focus();
            try { input.setSelectionRange(input.value.length, input.value.length); } catch (_) {}
          }
        });
      }
    }
    if (scoped) insertProjectFilterStrip(root, scoped);
  }

  function applyTitleEdits(root, which) {
    const list = visibleList(which);
    const scoped = activeProjectFilter();
    if (scoped) {
      const h1 = root.querySelector('.lib-hero h1');
      if (h1) h1.textContent = which === 'code' ? '代码库' : '数据库';
      const crumbs = root.querySelector('.crumbs');
      if (crumbs) crumbs.innerHTML = '<span class="crumb-parent" role="button" tabindex="0" data-gmu-crumb="projects">科研项目</span><span class="crumb-sep">›</span>'
        + '<span class="crumb-parent" role="button" tabindex="0" data-gmu-crumb="project">' + esc(scoped.name) + '</span><span class="crumb-sep">›</span>'
        + '<strong class="crumb-current">' + (which === 'code' ? '代码库' : '数据库') + '</strong>';
    }
    const entries = Array.from(root.querySelectorAll('.asset-entry'));
    if (entries.length && entries.length < list.length) {
      const entryTemplate = entries[0].cloneNode(true);
      const entryHost = entries[0].parentElement;
      while (entries.length < list.length) {
        const extra = entryTemplate.cloneNode(true);
        entryHost.appendChild(extra);
        entries.push(extra);
      }
    }
    entries.forEach((entry, i) => {
      const item = list[i];
      if (!item) { entry.remove(); return; }
      const el = entry.querySelector('.entry-title');
      if (!el) return;
      el.textContent = item.title;
      el.dataset.gmuId = item.id;
      el.dataset.gmuKind = which;
      const codeLabel = item.language || '代码文件';
      const meta = entry.querySelector('.meta-row');
      if (meta) {
        if (which === 'code') {
          meta.innerHTML = '<span class="meta-item">' + esc(codeLabel) + '</span><span class="meta-sep"></span>'
            + '<span class="meta-item">' + esc(String(item.file || '').replace(/^code\//, '')) + '</span><span class="meta-sep"></span>'
            + '<span class="meta-item">' + formatBytes(item.size) + '</span>';
        } else {
          const shape = [];
          if (item.rows != null) shape.push('<b>' + esc(item.rows) + ' 行</b>');
          if (item.columns != null) shape.push(esc(item.columns) + ' 列');
          let dataMeta = shape.length ? '<span class="meta-item">' + shape.join(' · ') + '</span><span class="meta-sep"></span>' : '';
          dataMeta += '<span class="meta-item">' + esc(fileExtensionLabel(item.file)) + ' 文件</span><span class="meta-sep"></span>'
            + '<span class="meta-item">' + formatBytes(item.size || 0) + '</span><span class="meta-sep"></span>'
            + '<span class="meta-item">修改于 ' + formatWhen(item.mtime) + '</span>';
          meta.innerHTML = dataMeta;
        }
      }
      const sub = entry.querySelector('.commit-line');
      if (sub) sub.innerHTML = '<span class="commit-text">打开本地文件 · 修改于 ' + formatWhen(item.mtime) + '</span>';
      const tag = entry.querySelector('.project-tag');
      if (tag) tag.textContent = which === 'code'
        ? (codeLabel === '代码文件' ? codeLabel : codeLabel + ' 文件')
        : (fileExtensionLabel(item.file) + ' 数据文件');
      const usage = entry.querySelector('.asset-entry-usage');
      if (usage) usage.innerHTML = '<small>真实文件</small><b>' + formatBytes(item.size || 0) + '</b>';
      if (!entry.querySelector('.gmu-resource-remove')) {
        const open = entry.querySelector('.lib-open');
        if (open) open.insertAdjacentHTML('beforebegin', resourceRemoveButtonMarkup(which, item));
        else entry.insertAdjacentHTML('beforeend', resourceRemoveButtonMarkup(which, item));
      }
    });
    const heroP = root.querySelector('.lib-hero p');
    if (heroP) heroP.textContent = which === 'code'
      ? (scoped ? scoped.name + ' · ' : '') + list.length + ' 个本地代码文件 · 点击箭头打开真实文件'
      : (scoped ? scoped.name + ' · ' : '') + list.length + ' 个本地数据文件 · 点击箭头打开真实文件';
    const tableHead = root.querySelector('.asset-tablehead');
    if (tableHead) {
      tableHead.innerHTML = '<span>' + (which === 'code' ? '代码目录 · 本地文件' : '数据目录 · 本地文件') + '</span><span class="right">文件信息</span>';
    }
    if (!list.length) {
      const panel = root.querySelector('.lib-panel');
      if (panel) panel.insertAdjacentHTML('beforeend', '<div class="gmu-empty-note">' + (scoped
        ? '这个项目还没有' + (which === 'code' ? '代码' : '数据') + '资源。'
        : '还没有' + (which === 'code' ? '代码' : '数据') + '资源。') + '点击上方「' + (which === 'code' ? '导入代码' : '导入数据') + '」添加。</div>');
    }
    if (scoped) insertProjectFilterStrip(root, scoped);
  }

  function computeHover(clientX, clientY) {
    if (!stage) return null;
    const r = stage.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const x = clientX - r.left;
    const y = clientY - r.top;
    const sideOpen = !stage.classList.contains('side-collapsed');
    const dockOpen = !stage.classList.contains('dock-collapsed');
    const sidePx = sideOpen ? 224 : 76;
    const dockPx = dockOpen ? 100 : 26;
    const sideCenter = { x: sidePx, y: r.height / 2 };
    const dockCenter = { x: (r.width + sidePx) / 2, y: dockOpen ? r.height - dockPx : r.height - 16 };
    const threshold = 34;
    const nearSide = Math.abs(x - sideCenter.x) <= threshold && Math.abs(y - sideCenter.y) <= threshold;
    const nearDock = Math.abs(x - dockCenter.x) <= threshold && Math.abs(y - dockCenter.y) <= threshold;
    if (nearSide) return 'side';
    if (nearDock) return 'dock';
    return null;
  }

  function updateHoverAt(clientX, clientY) {
    if (!stage || ui.floating) return;
    const zone = computeHover(clientX, clientY);
    if (zone === hoverZone) return;
    hoverZone = zone;
    stage.classList.toggle('show-handles', !!zone);
    if (zone) stage.dataset.hover = zone;
    else delete stage.dataset.hover;
  }

  function clearHover() {
    hoverZone = null;
    if (!stage) return;
    stage.classList.remove('show-handles');
    delete stage.dataset.hover;
  }

  function fit() {
    if (disposed) return;
    // The responsive CSS fills the real window; never shrink the whole canvas to fit.
    fitEl.style.width = '100%';
    fitEl.style.height = '100%';
    zoom.style.width = '100%';
    zoom.style.height = '100%';
    zoom.style.transform = 'none';
    scale = 1;
    if (!ui.floating) clearHover();
  }

  function exitFloat() {
    if (!ui.floating) return;
    ui.floating = false;
    host.style.pointerEvents = 'auto';
    app.style.background = '';
    if (floatPollTimer) { clearInterval(floatPollTimer); floatPollTimer = 0; }
    fitEl.style.display = '';
    clearHover();
  }

  function enterFloat() {
    if (ui.floating) return;
    ui.floating = true;
    host.style.pointerEvents = 'none';
    app.style.background = 'transparent';
    fitEl.style.display = 'none';
    clearHover();
    if (floatPollTimer) clearInterval(floatPollTimer);
    floatPollTimer = window.setInterval(async () => {
      try {
        const status = await api('GET', '/float/status');
        if (!status.active) exitFloat();
      } catch (_) { /* DSH may be minimized; the host timer keeps running */ }
    }, 650);
  }

  async function rememberFloatContext() {
    const sessionId = chatSessionId() || '';
    const titleEl = stage && stage.querySelector('[data-gmu-chat-title]');
    const title = titleEl ? String(titleEl.textContent || '').trim() : '';
    try {
      await api('POST', '/float/context', { sessionId, title });
    } catch (_) { /* the floating widget still opens; it will show a no-session hint */ }
  }

  async function openLocalFile(item) {
    if (!item || !item.file) {
      showToast('没有找到这个条目的本地文件');
      return;
    }
    if (ui.floating) return;
    try {
      await rememberFloatContext();
      await api('POST', '/open-file', { path: item.file, title: item.title });
      showToast('已在本地应用中打开：' + item.title);
      enterFloat();
    } catch (error) {
      showToast('打开失败：' + (error && error.message ? error.message : String(error)));
    }
  }

  async function openFolder(relative) {
    if (ui.floating) return;
    try {
      await rememberFloatContext();
      await api('POST', '/open-folder', relative ? { path: relative } : {});
      showToast('已在资源管理器中打开本地文件夹');
      enterFloat();
    } catch (error) {
      showToast('打开文件夹失败：' + (error && error.message ? error.message : String(error)));
    }
  }

  async function beginExternal(kind, payload) {
    if (ui.floating) return;
    try {
      await rememberFloatContext();
      await api('POST', '/external', { kind, ...payload });
      enterFloat();
    } catch (error) {
      showToast('打开失败：' + (error && error.message ? error.message : String(error)));
    }
  }

  function render() {
    if (disposed || !ui.view) return;
    if (getData().needsWorkspace) {
      stageHost.innerHTML = onboardingMarkup();
      stage = stageHost.querySelector('.stage');
      if (!stage) return;
      if (ui.dialog) stage.insertAdjacentHTML('beforeend', dialogMarkup());
      hoverZone = null;
      stage.classList.remove('show-handles');
      delete stage.dataset.hover;
      return;
    }
    const templateKey = ui.view === 'libraryAll' || ui.view === 'projectLibrary' ? 'library'
      : ui.view === 'code' || ui.view === 'projectCode' ? 'code'
      : ui.view === 'database' || ui.view === 'projectData' ? 'database'
      : ui.view === 'projects' ? 'home' : ui.view;
    stageHost.innerHTML = BUNDLE.templates[templateKey];
    stage = stageHost.querySelector('.stage');
    if (!stage) return;

    if (ui.sideCollapsed) stage.classList.add('side-collapsed');
    if (ui.dockCollapsed) stage.classList.add('dock-collapsed');
    applyWorkspaceLabels(stage);
    decorateDemo(stage);

    if (ui.view === 'projects') decorateProjectList(stage);
    if (ui.view === 'project') decorateProject(stage);
    if (ui.view === 'library' || ui.view === 'libraryAll' || ui.view === 'projectLibrary') decorateLibrary(stage);
    if (ui.view === 'libraryAll' || ui.view === 'projectLibrary') decorateLibraryGlobal(stage);
    if (ui.view === 'code' || ui.view === 'projectCode') applyTitleEdits(stage, 'code');
    if (ui.view === 'database' || ui.view === 'projectData') applyTitleEdits(stage, 'data');
    if (ui.view === 'home') {
      decorateHomeProjects(stage);
      decorateHomeAssets(stage);
      decorateActivitySummary(stage);
      applyLiveHomeCopy(stage);
    }
    if (ui.view === 'stats') decorateStatsPage(stage);
    decorateDock(stage);
    const activeNav = ['home', 'stats'].includes(ui.view) ? 0
      : ['projects', 'project', 'projectLibrary', 'projectCode', 'projectData'].includes(ui.view) ? 1
      : ui.view === 'libraryAll' ? 2 : ui.view === 'code' ? 3 : ui.view === 'database' ? 4 : 0;
    stage.querySelectorAll('.nav-item').forEach((item, i) => item.classList.toggle('active', i === activeNav));
    const searchLabel = stage.querySelector('.tb-search span');
    if (searchLabel) searchLabel.textContent = '搜索本地工作区…';
    if (stage.querySelector('.chat-card')) {
      decorateRealChat(stage);
      if (ui.chatCollapsed) {
        stage.classList.add('chat-collapsed');
        stage.insertAdjacentHTML('beforeend', chatRestoreMarkup());
      }
    }

    if (ui.wsOpen) {
      stage.insertAdjacentHTML('beforeend', workspaceOverlayMarkup());
      decorateWorkspaceOverlay(stage);
    }
    if (ui.preview) stage.insertAdjacentHTML('beforeend', previewMarkup(ui.preview));
    if (ui.searchOpen) {
      if (!searchResults.length) searchResults = filteredSearchItems(ui.searchQuery);
      stage.insertAdjacentHTML('beforeend', searchMarkup());
    }
    if (ui.dialog) stage.insertAdjacentHTML('beforeend', dialogMarkup());
    if (ui.floating) {
      // Floating is a shell-level state; render() normally only runs with it off.
      fitEl.style.display = 'none';
    }
    hoverZone = null;
    stage.classList.remove('show-handles');
    delete stage.dataset.hover;
  }

  function go(view) {
    if (!VIEW_KEYS.includes(view)) return;
    ui.view = view;
    if (!['projectLibrary', 'projectCode', 'projectData'].includes(view)) ui.projectFilter = null;
    ui.editingLib = -1;
    ui.preview = null;
    ui.wsOpen = false;
    ui.searchOpen = false;
    ui.searchQuery = '';
    ui.dialog = null;
    searchResults = [];
    if (view === 'project') ui.projectTab = ui.projectTab || 'lit';
    render();
  }

  function closePreview() {
    ui.preview = null;
    const node = stage && stage.querySelector('.gmu-modal');
    if (node) node.remove();
  }

  function openWorkspace() {
    ui.wsOpen = true;
    render();
  }

  function closeWorkspace() {
    ui.wsOpen = false;
    const nodes = stage ? stage.querySelectorAll('.ws-backdrop, .ws-modal') : [];
    nodes.forEach((node) => node.remove());
  }

  function workspacePathKey(value) {
    return String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  }

  function resetWorkspaceUiState() {
    ui.view = 'home';
    ui.projectId = null;
    ui.projectFilter = null;
    ui.projectTab = 'lit';
    ui.editingLib = -1;
    ui.preview = null;
    ui.wsOpen = false;
    ui.searchOpen = false;
    ui.searchQuery = '';
    ui.dialog = null;
    ui.statsRange = 7;
    ui.projectQuery = '';
    ui.artBusy = null;
    searchResults = [];
  }

  async function switchWorkspace(path) {
    if (workspacePathKey(path) === workspacePathKey(currentWorkspace().path || '')) {
      ui.wsOpen = false;
      render();
      return;
    }
    try {
      await api('POST', '/switch-workspace', { path });
      resetWorkspaceUiState();
      go('home');
      showToast('已切换到工作区：' + (currentWorkspace().name || ''));
    } catch (error) {
      showToast('切换工作区失败：' + dialogError(error));
    }
  }

  async function beginWorkspaceCreate() {
    try {
      const picked = await api('POST', '/pick-folder', {});
      if (!picked.path) return;
      const folderName = String(picked.path).split(/[\\/]/).filter(Boolean).pop() || '新工作区';
      openDialog({
        type: 'form', id: 'workspace-add', kicker: 'NEW LOCAL WORKSPACE',
        title: '新建工作区',
        description: '会在所选空文件夹中创建工作区基础目录与 workspace.json，并立即切换过去。工作区独立保存自己的项目、文献、代码、数据和统计。',
        submitLabel: '创建并切换', busyLabel: '正在创建并切换…',
        fields: [
          { name: 'name', label: '工作区名称', value: folderName, required: true },
          { name: 'path', label: '文件夹位置', value: picked.path, required: true, hint: '必须是空文件夹或尚不存在的绝对路径；不会覆盖已有内容。' },
        ],
        busy: false, error: '',
      });
    } catch (error) {
      showToast('选择文件夹失败：' + dialogError(error));
    }
  }

  function openWorkspaceRenameDialog(workspace) {
    openDialog({
      type: 'form', id: 'workspace-rename', kicker: 'RENAME WORKSPACE',
      title: '重命名工作区',
      description: '只修改工作区的显示名称，不会移动、重命名或删除文件夹。',
      submitLabel: '保存名称', busyLabel: '正在保存…',
      fields: [{ name: 'name', label: '工作区名称', value: workspace.name || '', required: true }],
      payload: { path: workspace.path, oldName: workspace.name || '' }, busy: false, error: '',
    });
  }

  function confirmWorkspaceRemove(workspace) {
    const isLast = (getData().workspaces || []).length <= 1;
    openDialog({
      type: 'confirm', kind: 'workspace-remove', kicker: 'REMOVE FROM LIST',
      title: '从列表移除工作区',
      message: '从插件的工作区列表中移除「' + (workspace.name || '未命名工作区') + '」？\n\n只会移除插件里的这条登记，不会删除电脑上的文件夹或其中的任何文件。'
        + (workspace.active ? (isLast
          ? '\n\n这是最后一个工作区；移除后会回到初始页，电脑上的文件夹仍会保留。'
          : '\n\n这是当前工作区；移除后会自动切换到列表中的另一个工作区。') : ''),
      submitLabel: '从列表移除', busyLabel: '正在移除…', tone: 'danger',
      payload: { path: workspace.path, name: workspace.name || '', active: !!workspace.active }, busy: false, error: '',
    });
  }

  function refreshSearchResults() {
    searchResults = filteredSearchItems(ui.searchQuery);
    const box = stage && stage.querySelector('[data-gmu-search-results]');
    if (box) box.innerHTML = searchResultMarkup(searchResults);
  }

  function openSearch() {
    if (ui.floating) return;
    ui.searchOpen = true;
    ui.searchQuery = '';
    searchResults = filteredSearchItems('');
    render();
    requestAnimationFrame(() => {
      if (disposed || !stage) return;
      const input = stage.querySelector('.gmu-search-input');
      if (input) input.focus();
    });
  }

  function closeSearch() {
    ui.searchOpen = false;
    ui.searchQuery = '';
    searchResults = [];
    const node = stage && stage.querySelector('.gmu-search');
    if (node) node.remove();
  }

  async function openSearchResult(index) {
    const result = searchResults[index];
    if (!result) return;
    if (result.type === 'project') {
      const item = result.item || {};
      if (item.id) ui.projectId = item.id;
      ui.projectFilter = null;
      ui.projectTab = 'lit';
      ui.searchOpen = false;
      searchResults = [];
      go('project');
      return;
    }
    ui.searchOpen = false;
    searchResults = [];
    render();
    if (result.type === 'app') beginExternal('app', { id: result.item.id, label: result.item.name || result.item.title });
    else openLocalFile(result.item);
  }

  function openLibraryEditor(index) {
    ui.editingLib = index;
    render();
  }

  async function saveLibraryEditor() {
    const entry = stage && stage.querySelector('.lib-entry.editing');
    if (!entry) return;
    const index = Number(entry.dataset.libIndex);
    const titleEl = entry.querySelector('[data-field="title"]');
    const noteEl = entry.querySelector('[data-field="note"]');
    const title = titleEl ? titleEl.value.trim() : '';
    if (!title) { showToast('标题不能为空'); if (titleEl) titleEl.focus(); return; }
    const item = visibleList('library')[index];
    if (!item) return;
    const note = noteEl ? noteEl.value.trim() : '';
    try {
      await api('POST', '/save-library', { id: item.id, title, note });
      ui.editingLib = -1;
      render();
      showToast('已写入本地文件：' + item.file);
    } catch (error) {
      showToast('保存失败：' + (error && error.message ? error.message : String(error)));
    }
  }

  async function generateProjectArt(projectId) {
    const project = (getData().projects || []).find((item) => item.id === projectId);
    if (!project) { showToast('项目不存在'); return; }
    if (ui.artBusy) { showToast('上一张 AI 配图还在生成，请稍候再点击'); return; }
    const workspaceAtStart = workspacePathKey(currentWorkspace().path || '');
    ui.artBusy = projectId;
    render();
    try {
      const result = await api('POST', '/project-art/generate', { id: projectId });
      if (ui.artBusy === projectId) ui.artBusy = null;
      if (workspaceAtStart !== workspacePathKey(currentWorkspace().path || '')) {
        await refreshHost();
        render();
        return;
      }
      render();
      showToast('已生成「' + (result.project && result.project.name || project.name) + '」的 AI 个性化配图 · 再次点击可重新生成');
    } catch (error) {
      if (ui.artBusy === projectId) ui.artBusy = null;
      render();
      showToast(dialogError(error));
    }
  }

  function dialogValue(dialog, name) {
    const field = (dialog.fields || []).find((item) => item.name === name);
    return field ? String(field.value == null ? '' : field.value) : '';
  }

  function dialogError(error) {
    return error && error.message ? error.message : String(error);
  }

  function openDialog(dialog) {
    ui.preview = null;
    ui.searchOpen = false;
    ui.wsOpen = false;
    ui.dialog = dialog;
    render();
    requestAnimationFrame(() => {
      if (disposed || !stage || !ui.dialog) return;
      const input = stage.querySelector('.gmu-dialog-input');
      if (input) {
        input.focus();
        try { input.select(); } catch (_) {}
      }
    });
  }

  function closeDialog() {
    if (!ui.dialog || ui.dialog.busy) return;
    ui.dialog = null;
    render();
  }

  function openSiteDialog() {
    openDialog({
      type: 'form', id: 'site-add', kicker: 'NEW COMMON SITE',
      title: '添加常用站点',
      description: '输入网站地址后，会自动读取网页标题与 favicon 图标；添加完成即可点击打开网站。',
      submitLabel: '识别并添加', busyLabel: '正在识别站点和图标…',
      fields: [{ name: 'url', label: '网站网址', placeholder: 'https://arxiv.org', required: true, hint: '没有写 https:// 时会自动补上。图标识别失败时使用通用地球图标。' }],
      busy: false, error: '',
    });
  }

  function openProjectDialog() {
    openDialog({
      type: 'form', id: 'project-add', kicker: 'NEW RESEARCH PROJECT',
      title: '新建科研项目',
      description: '新建项目后会进入项目页，可以继续向它的文献库、代码库和数据库添加资源。',
      submitLabel: '创建项目', busyLabel: '正在创建项目…',
      fields: [
        { name: 'name', label: '项目名称', placeholder: '例如：星系团的弥散射电辐射', required: true },
        { name: 'category', label: '方向 / 类别', placeholder: '例如：观测分析（留空则为「科研项目」）' },
        { name: 'description', label: '项目简介', kind: 'textarea', placeholder: '用一两句话说明研究目标（可选）' },
        { name: 'progress', label: '进度（0–100）', type: 'number', value: '0', min: 0, max: 100, hint: '仅用于展示，不会自动测量。' },
      ],
      busy: false, error: '',
    });
  }

  function confirmSiteRemove(site) {
    openDialog({
      type: 'confirm', kind: 'site-remove', kicker: 'REMOVE COMMON SITE',
      title: '移除常用站点', message: '从常用站点中移除「' + site.name + '」？\n\n不会删除网站本身，也不会改变已经记录的历史活动。',
      submitLabel: '移除站点', busyLabel: '正在移除…', tone: 'danger',
      payload: { id: site.id, name: site.name }, busy: false, error: '',
    });
  }

  function confirmSoftwareRemove(app) {
    openDialog({
      type: 'confirm', kind: 'software-remove', kicker: 'REMOVE SHORTCUT',
      title: '删除软件快捷方式', message: '删除快捷方式「' + app.name + '」？\n\n只删除工作区 software/ 下的 .lnk 和图标，不会卸载真实软件。',
      submitLabel: '删除快捷方式', busyLabel: '正在删除…', tone: 'danger',
      payload: { id: app.id, name: app.name }, busy: false, error: '',
    });
  }

  function confirmProjectRemove(project) {
    openDialog({
      type: 'confirm', kind: 'project-remove', kicker: 'REMOVE RESEARCH PROJECT',
      title: '删除科研项目', message: '删除科研项目「' + project.name + '」？\n\n只删除项目的名称、简介和进度。项目中的文献、代码、数据不会被删除，而是解除与这个项目的关联，继续保留在左侧对应的个人总库中。',
      submitLabel: '删除项目', busyLabel: '正在解除关联…', tone: 'danger',
      payload: { id: project.id, name: project.name }, busy: false, error: '',
    });
  }

  function confirmResourceRemove(kind, item) {
    const typeLabel = kind === 'library' ? '文献' : kind === 'code' ? '代码' : '数据';
    const scoped = !!ui.projectFilter;
    if (scoped) {
      const project = activeProjectFilter();
      openDialog({
        type: 'confirm', kind: 'resource-detach', kicker: 'REMOVE FROM PROJECT',
        title: '从本项目移出' + typeLabel,
        message: '把' + typeLabel + '「' + item.title + '」从项目「' + (project ? project.name : '') + '」移出？\n\n文件仍在工作区的 ' + item.file + '，会继续保留在左侧个人总库。不会删除文件。',
        submitLabel: '移出项目', busyLabel: '正在移出…', tone: 'danger',
        payload: { kind, id: item.id, title: item.title, projectId: ui.projectFilter }, busy: false, error: '',
      });
    } else {
      openDialog({
        type: 'confirm', kind: 'resource-remove', kicker: 'REMOVE RESOURCE',
        title: '删除' + typeLabel + '资源',
        message: '删除' + typeLabel + '「' + item.title + '」？\n\n会从 workspace.json 和所有项目关联中移除，并把文件移动到 backups/removed/（仍可恢复）。',
        submitLabel: '删除资源', busyLabel: '正在删除…', tone: 'danger',
        payload: { kind, id: item.id, title: item.title }, busy: false, error: '',
      });
    }
  }

  async function submitDialog() {
    const dialog = ui.dialog;
    if (!dialog || dialog.busy) return;
    const fail = (message) => {
      if (ui.dialog !== dialog) return;
      dialog.busy = false;
      dialog.error = String(message || '操作失败');
      render();
    };
    if (dialog.type === 'confirm') {
      dialog.busy = true;
      dialog.error = '';
      render();
      try {
        if (dialog.kind === 'site-remove') {
          await api('POST', '/remove-site', { id: dialog.payload.id });
          ui.dialog = null;
          render();
          showToast('已移除常用站点：' + dialog.payload.name);
        } else if (dialog.kind === 'software-remove') {
          await api('POST', '/remove-software', { id: dialog.payload.id });
          ui.dialog = null;
          render();
          showToast('已删除软件快捷方式：' + dialog.payload.name);
        } else if (dialog.kind === 'project-remove') {
          const result = await api('POST', '/remove-project', { id: dialog.payload.id });
          if (ui.projectId === dialog.payload.id) ui.projectId = null;
          ui.projectFilter = null;
          ui.dialog = null;
          go('projects');
          showToast('已删除项目；' + (Number(result.detached) || 0) + ' 项资源已保留在个人总库');
        } else if (dialog.kind === 'resource-detach' || dialog.kind === 'resource-remove') {
          const result = await api('POST', '/remove-resource', {
            kind: dialog.payload.kind, id: dialog.payload.id,
            projectId: dialog.kind === 'resource-detach' ? dialog.payload.projectId : undefined,
          });
          ui.dialog = null;
          render();
          if (dialog.kind === 'resource-detach') showToast('已从本项目移出，文件保留在个人总库：' + dialog.payload.title);
          else if (result.fileMoveError) showToast('已从库中移除；文件移动失败：' + result.fileMoveError);
          else showToast('已删除资源，原文件已移到 backups/removed：' + dialog.payload.title);
        } else if (dialog.kind === 'workspace-remove') {
          const result = await api('POST', '/remove-workspace', { path: dialog.payload.path });
          ui.dialog = null;
          const noWorkspace = !result.state || !Array.isArray(result.state.workspaces) || result.state.workspaces.length === 0;
          if (noWorkspace) {
            resetWorkspaceUiState();
            go('home');
          } else {
            if (result.activeChanged) resetWorkspaceUiState();
            ui.wsOpen = true;
            render();
          }
          showToast('已从插件列表移除工作区「' + dialog.payload.name + '」；文件夹和文件未删除');
        }
      } catch (error) { fail(dialogError(error)); }
      return;
    }
    if (dialog.id === 'workspace-add') {
      const name = dialogValue(dialog, 'name').replace(/\s+/g, ' ').trim();
      const path = dialogValue(dialog, 'path').trim();
      if (!name) { fail('请输入工作区名称'); return; }
      if (!path) { fail('请选择或填写文件夹位置'); return; }
      dialog.busy = true;
      dialog.error = '';
      render();
      try {
        await api('POST', '/create-workspace', { name, path });
        resetWorkspaceUiState();
        go('home');
        showToast('已新建并切换到工作区：' + (currentWorkspace().name || name));
      } catch (error) { fail(dialogError(error)); }
      return;
    }
    if (dialog.id === 'workspace-rename') {
      const name = dialogValue(dialog, 'name').replace(/\s+/g, ' ').trim();
      if (!name) { fail('请输入工作区名称'); return; }
      dialog.busy = true;
      dialog.error = '';
      render();
      try {
        await api('POST', '/rename-workspace', { path: dialog.payload.path, name });
        ui.dialog = null;
        ui.wsOpen = true;
        render();
        showToast('已重命名工作区：' + name);
      } catch (error) { fail(dialogError(error)); }
      return;
    }
    if (dialog.id === 'site-add') {
      let raw = dialogValue(dialog, 'url').trim();
      if (!raw) { fail('请输入网站网址'); return; }
      if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = 'https://' + raw;
      let parsed;
      try { parsed = new URL(raw); } catch (_) { fail('请输入完整网址，例如 https://arxiv.org'); return; }
      if (!/^https?:$/i.test(parsed.protocol)) { fail('网址需以 http:// 或 https:// 开头'); return; }
      dialog.busy = true;
      dialog.error = '';
      render();
      try {
        const result = await api('POST', '/add-site', { url: parsed.href });
        const site = result.site || {};
        ui.dialog = null;
        render();
        showToast(site.iconFound ? '已添加常用站点：' + (site.name || parsed.hostname) : '已添加站点：' + (site.name || parsed.hostname) + '（未识别到图标，已用通用图标）');
      } catch (error) { fail(dialogError(error)); }
      return;
    }
    if (dialog.id === 'project-add') {
      const name = dialogValue(dialog, 'name').replace(/\s+/g, ' ').trim();
      if (!name) { fail('请输入项目名称'); return; }
      const progress = Number(dialogValue(dialog, 'progress'));
      if (!Number.isFinite(progress) || progress < 0 || progress > 100) { fail('进度请输入 0–100 的数字'); return; }
      dialog.busy = true;
      dialog.error = '';
      render();
      try {
        const result = await api('POST', '/add-project', {
          name, category: dialogValue(dialog, 'category'), description: dialogValue(dialog, 'description'), progress,
        });
        const project = result.project || {};
        ui.dialog = null;
        ui.projectId = project.id || null;
        ui.projectFilter = null;
        ui.projectTab = 'lit';
        ui.projectQuery = '';
        go('project');
        showToast('已创建科研项目：' + name);
      } catch (error) { fail(dialogError(error)); }
      return;
    }
    if (dialog.id === 'software-pick') {
      const choice = dialogValue(dialog, 'candidate');
      if (choice === '__browse__') {
        ui.dialog = null;
        render();
        await browseSoftwareFile();
        return;
      }
      const candidate = softwareCandidates[Number(choice)];
      if (!candidate) { fail('请选择一个软件，或选择“浏览其他程序 / 快捷方式…”'); return; }
      openSoftwareNameDialog({ path: candidate.target, name: candidate.name });
      return;
    }
    if (dialog.id === 'software-add') {
      const name = dialogValue(dialog, 'name').replace(/\s+/g, ' ').trim();
      if (!name) { fail('请输入快捷方式显示名称'); return; }
      dialog.busy = true;
      dialog.error = '';
      render();
      try {
        await api('POST', '/add-software', { path: dialog.payload.path, name });
        ui.dialog = null;
        render();
        showToast('已添加软件快捷方式：' + name);
      } catch (error) { fail(dialogError(error)); }
    }
  }

  function openSoftwareNameDialog(picked) {
    const base = String(picked.name || String(picked.path || '').split(/[\\/]/).pop() || '')
      .replace(/\.(?:exe|lnk)$/i, '').trim();
    openDialog({
      type: 'form', id: 'software-add', kicker: 'NEW APPLICATION SHORTCUT',
      title: '添加科研软件',
      description: '已选择：' + picked.path,
      submitLabel: '创建快捷方式', busyLabel: '正在创建 .lnk 和图标…',
      fields: [{ name: 'name', label: '快捷方式显示名称', value: base, required: true, hint: '支持 .exe 程序或 .lnk 快捷方式；会在工作区 software/ 创建真实 .lnk 和图标文件，不修改原始程序。' }],
      payload: { path: picked.path }, busy: false, error: '',
    });
  }

  async function browseSoftwareFile() {
    try {
      const picked = await api('POST', '/pick-exe', {});
      if (picked.path) openSoftwareNameDialog(picked);
    } catch (error) {
      showToast('打开软件选择器失败：' + dialogError(error));
    }
  }

  async function pickSoftwareItem() {
    try {
      const result = await api('GET', '/software/candidates');
      softwareCandidates = Array.isArray(result.candidates) ? result.candidates : [];
      if (!softwareCandidates.length) { await browseSoftwareFile(); return; }
      const options = softwareCandidates.map((candidate, index) => ({
        value: String(index), label: candidate.name + (candidate.source ? '  ·  ' + candidate.source : ''),
      })).concat([{ value: '__browse__', label: '浏览其他程序 / 快捷方式…' }]);
      openDialog({
        type: 'form', id: 'software-pick', kicker: 'ADD RESEARCH SOFTWARE',
        title: '添加科研软件',
        description: '已自动发现桌面与开始菜单里的软件快捷方式（.lnk）和可执行程序。选择一项后点“下一步”确认名称；找不到时可选择最后一项，手动浏览任意 .exe 或 .lnk 快捷方式。',
        submitLabel: '下一步',
        fields: [{ name: 'candidate', label: '已发现的软件', kind: 'select', value: '0', options }],
        busy: false, error: '',
      });
    } catch (error) {
      showToast('自动扫描软件失败，改用文件选择：' + dialogError(error));
      await browseSoftwareFile();
    }
  }

  async function pickResourceFile(kind) {
    try {
      const picked = await api('POST', '/pick-resource-file', { kind });
      if (!picked.path) return;
      const result = await api('POST', '/import-resource', { kind, path: picked.path, projectId: ui.projectFilter || null });
      render();
      showToast('已导入' + (kind === 'library' ? '文献' : kind === 'code' ? '代码' : '数据') + '：' + (result.item ? result.item.title : ''));
    } catch (error) {
      showToast('导入失败：' + dialogError(error));
    }
  }

  async function openProjectRow(row) {
    const items = projectItems(ui.projectTab);
    const item = items[row];
    if (item) await openLocalFile(item);
  }

  async function openLibraryRow(index) {
    const item = visibleList('library')[index];
    if (item) await openLocalFile(item);
  }

  async function openStoreRow(entry) {
    const list = visibleList(ui.view === 'code' || ui.view === 'projectCode' ? 'code' : 'data');
    const index = Array.from(stage.querySelectorAll('.asset-entry')).indexOf(entry);
    const item = list[index];
    if (item) await openLocalFile(item);
  }

  function beginTitleEdit(el) {
    el.dataset.gmuOriginal = el.dataset.gmuOriginal || el.textContent.trim();
    el.dataset.gmuBefore = el.textContent;
    el.setAttribute('contenteditable', 'true');
    el.setAttribute('spellcheck', 'false');
    el.focus();
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    } catch (_) {}
  }

  async function finishTitleEdit(el) {
    if (!el.isContentEditable) return;
    const original = el.dataset.gmuOriginal;
    const value = el.textContent.replace(/\s+/g, ' ').trim();
    el.removeAttribute('contenteditable');
    if (!value || !original) { el.textContent = original || ''; return; }
    if (value === el.dataset.gmuBefore) return;
    const id = el.dataset.gmuId;
    const route = ui.view === 'code' || ui.view === 'projectCode' ? '/save-code-title' : '/save-data-title';
    try {
      await api('POST', route, { id, title: value });
      render();
      showToast('标题已写入 workspace.json');
    } catch (error) {
      el.textContent = original;
      showToast('保存失败：' + (error && error.message ? error.message : String(error)));
    }
  }

  async function onShadowClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const local = (selector) => target.closest(selector);

    if (ui.floating) return;
    if (ui.dialog) {
      if (local('[data-gmu-dialog-cancel]')) { event.preventDefault(); closeDialog(); return; }
      return;
    }
    if (local('[data-gmu-workspace-start]')) { event.preventDefault(); await beginWorkspaceCreate(); return; }
    if (local('[data-gmu-close-preview]')) { event.preventDefault(); closePreview(); return; }
    if (ui.searchOpen) {
      if (local('[data-gmu-close-search]')) { event.preventDefault(); closeSearch(); return; }
      const result = local('[data-search-index]');
      if (result) { event.preventDefault(); openSearchResult(Number(result.dataset.searchIndex)); return; }
      return;
    }
    if (ui.wsOpen) {
      if (local('.ws-close') || local('.ws-backdrop') || local('.ws-btn-primary')) {
        event.preventDefault(); ui.wsOpen = false;
        if (local('.ws-btn-primary')) { render(); }
        else { closeWorkspace(); }
        return;
      }
      const wsAction = local('[data-ws-action]');
      if (wsAction) {
        event.preventDefault();
        const action = wsAction.dataset.wsAction;
        const path = wsAction.dataset.workspacePath || '';
        if (action === 'create') { await beginWorkspaceCreate(); return; }
        const workspace = (getData().workspaces || []).find((item) => item.path === path);
        if (!workspace) return;
        if (action === 'rename') { openWorkspaceRenameDialog(workspace); return; }
        if (action === 'remove') { confirmWorkspaceRemove(workspace); return; }
        return;
      }
      const item = local('.ws-item');
      if (item && item.dataset.workspacePath) {
        event.preventDefault();
        await switchWorkspace(item.dataset.workspacePath);
        return;
      }
    }

    const handle = local('.boundary-handle');
    if (handle) {
      if (handle.classList.contains('side-edge')) {
        ui.sideCollapsed = !ui.sideCollapsed;
        stage.classList.toggle('side-collapsed', ui.sideCollapsed);
      } else {
        ui.dockCollapsed = !ui.dockCollapsed;
        stage.classList.toggle('dock-collapsed', ui.dockCollapsed);
      }
      clearHover();
      return;
    }
    if (local('[data-gmu-project-back]')) {
      event.preventDefault();
      ui.projectFilter = null;
      ui.editingLib = -1;
      go('project');
      return;
    }
    if (local('[data-gmu-open-projects-folder]')) { event.preventDefault(); await openFolder('projects'); return; }
    if (local('[data-gmu-add-project]')) { event.preventDefault(); openProjectDialog(); return; }
    if (local('[data-gmu-all-projects]')) { event.preventDefault(); ui.projectQuery = ''; go('projects'); return; }
    if (local('[data-stats-range]')) {
      event.preventDefault();
      ui.statsRange = Number(local('[data-stats-range]').dataset.statsRange) || 7;
      render();
      return;
    }
    if (local('[data-gmu-refresh-stats]')) {
      event.preventDefault();
      const ok = await refreshHost();
      if (ui.view === 'stats') render();
      showToast(ok ? '统计已按 metrics/events.jsonl 的最新数据刷新' : '刷新失败：无法读取本地工作区');
      return;
    }
    if (local('[data-gmu-chat-collapse]')) {
      event.preventDefault();
      ui.chatCollapsed = true;
      render();
      return;
    }
    if (local('.gmu-chat-restore')) {
      event.preventDefault();
      ui.chatCollapsed = false;
      render();
      return;
    }
    if (local('.gmu-chat-send')) { event.preventDefault(); sendChatMessage(); return; }
    if (local('.gmu-chat-stop')) { event.preventDefault(); stopChatMessage(); return; }
    if (local('.tb-dsh')) { event.preventDefault(); options.openDsh(); return; }
    if (local('.workspace-switch')) { event.preventDefault(); ui.preview = null; openWorkspace(); return; }
    if (local('.store-pill')) { event.preventDefault(); openWorkspace(); return; }
    if (local('.quant-card')) {
      event.preventDefault();
      ui.projectFilter = null;
      go('stats');
      refreshHost().then((ok) => { if (ok && !disposed && ui.view === 'stats') render(); });
      return;
    }
    const asset = local('.asset-card');
    if (asset) {
      event.preventDefault();
      const idx = Array.from(stage.querySelectorAll('.asset-card')).indexOf(asset);
      if (ui.view === 'project') {
        const project = currentProject();
        ui.projectId = project.id;
        ui.projectFilter = project.id || null;
        go(idx === 0 ? 'projectLibrary' : idx === 1 ? 'projectCode' : 'projectData');
      } else {
        ui.projectFilter = null;
        go(idx === 0 ? 'libraryAll' : idx === 1 ? 'code' : 'database');
      }
      return;
    }
    const projectAi = local('[data-project-ai]');
    if (projectAi) {
      event.preventDefault();
      event.stopPropagation();
      await generateProjectArt(projectAi.dataset.projectAi);
      return;
    }
    const deleteProject = local('[data-delete-project]');
    if (deleteProject) {
      event.preventDefault();
      const project = (getData().projects || []).find((item) => item.id === deleteProject.dataset.deleteProject);
      if (project) confirmProjectRemove(project);
      return;
    }
    const projectCard = local('.gmu-project-card');
    if (projectCard) {
      event.preventDefault();
      ui.projectId = projectCard.dataset.projectId || ui.projectId;
      ui.projectFilter = null;
      ui.projectTab = 'lit';
      go('project');
      return;
    }
    const proj = local('.project-feature, .project-mini');
    if (proj) {
      event.preventDefault();
      const cards = Array.from(stage.querySelectorAll('.project-feature, .project-mini'));
      const idx = cards.indexOf(proj);
      const project = (getData().projects || [])[idx];
      if (project) ui.projectId = project.id;
      ui.projectTab = 'lit';
      ui.projectFilter = null;
      go('project');
      return;
    }
    const nav = local('.nav-item');
    if (nav) {
      event.preventDefault();
      const idx = Array.from(stage.querySelectorAll('.nav-item')).indexOf(nav);
      if (NAV_VIEWS[idx]) { ui.projectFilter = null; ui.editingLib = -1; go(NAV_VIEWS[idx]); }
      return;
    }
    const crumb = local('.crumb-parent');
    if (crumb) {
      const text = crumb.textContent.trim();
      const target = crumb.dataset.gmuCrumb;
      if (target === 'projects' || text === '科研项目') { ui.projectFilter = null; go('projects'); }
      else if (target === 'project') { ui.projectFilter = null; go('project'); }
      else if (text === '总览') { ui.projectFilter = null; go('home'); }
      event.preventDefault();
      return;
    }
    const tab = local('.pv6-tab');
    if (tab) {
      event.preventDefault();
      const idx = Array.from(stage.querySelectorAll('.pv6-tab')).indexOf(tab);
      ui.projectTab = TAB_KEYS[idx] || 'lit';
      render();
      return;
    }
    if (local('.pv6-open')) {
      event.preventDefault();
      go(ui.projectTab === 'lit' ? 'library' : ui.projectTab === 'code' ? 'code' : 'database');
      return;
    }
    const prow = local('.pv6-row');
    if (prow && stage.contains(prow)) { event.preventDefault(); openProjectRow(Number(prow.dataset.projectRow)); return; }
    const removeResource = local('[data-remove-resource]');
    if (removeResource) {
      event.preventDefault();
      const kind = removeResource.dataset.resourceKind;
      const item = (getData()[kind] || []).find((entry) => entry.id === removeResource.dataset.removeResource);
      if (item) confirmResourceRemove(kind, item);
      return;
    }
    const editBtn = local('.edit-mini');
    if (editBtn && local('.lib-entry')) {
      event.preventDefault();
      openLibraryEditor(Number(editBtn.closest('.lib-entry').dataset.libIndex));
      return;
    }
    if (local('.btn-save')) { event.preventDefault(); saveLibraryEditor(); return; }
    if (local('.btn-cancel')) { event.preventDefault(); ui.editingLib = -1; render(); return; }
    if (local('.lib-add-btn')) {
      event.preventDefault();
      if (ui.view === 'library' || ui.view === 'libraryAll' || ui.view === 'projectLibrary') await pickResourceFile('library');
      else await pickResourceFile(ui.view === 'code' || ui.view === 'projectCode' ? 'code' : 'data');
      return;
    }
    const libopen = local('.lib-open');
    if (libopen) {
      event.preventDefault();
      const entry = libopen.closest('.lib-entry');
      if (entry) openLibraryRow(Number(entry.dataset.libIndex));
      else if (libopen.closest('.asset-entry')) openStoreRow(libopen.closest('.asset-entry'));
      return;
    }
    const assetEntry = local('.asset-entry');
    if (assetEntry && local('.edit-mini')) {
      event.preventDefault();
      const titleEl = assetEntry.querySelector('.entry-title');
      if (titleEl) beginTitleEdit(titleEl);
      return;
    }
    const removeSite = local('[data-remove-site]');
    if (removeSite) {
      event.preventDefault();
      const target = (getData().sites || []).find((site) => site.id === removeSite.dataset.removeSite);
      if (target) confirmSiteRemove(target);
      return;
    }
    const site = local('.dock-site');
    if (site) {
      event.preventDefault();
      const href = site.dataset.url || site.getAttribute('href');
      const label = String(site.dataset.url ? (site.querySelector('.dock-name')?.textContent || href) : (site.getAttribute('title') || href)).replace(/^打开\s+/, '');
      if (href && /^https?:/i.test(href)) beginExternal('url', { url: href, label });
      return;
    }
    if (local('.dock-add')) {
      event.preventDefault();
      openSiteDialog();
      return;
    }
    const removeSoftware = local('[data-remove-software]');
    if (removeSoftware) {
      event.preventDefault();
      const target = (getData().software || []).find((item) => item.id === removeSoftware.dataset.removeSoftware);
      if (target) confirmSoftwareRemove(target);
      return;
    }
    const software = local('.software-logo');
    if (software) {
      event.preventDefault();
      if (software.classList.contains('add')) { await pickSoftwareItem(); return; }
      const index = Array.from(stage.querySelectorAll('.software-logo:not(.add)')).indexOf(software);
      const app = getData().software[index];
      if (app) beginExternal('app', { id: app.id, label: app.name });
      else showToast('这个快捷方式没有对应的真实软件');
      return;
    }
    if (local('.lib-tablehead')) return;
    if (local('.tb-search')) {
      event.preventDefault();
      openSearch();
      return;
    }
    if (local('.text-link.accent')) { event.preventDefault(); openProjectDialog(); return; }
    if (local('.ws-btn-ghost')) { event.preventDefault(); await openFolder(''); return; }
    if (local('.suggestion') || local('.compose-box') || local('.compose-send')) {
      event.preventDefault();
      options.openDsh();
      return;
    }
    if (local('.chart-tag')) { event.preventDefault(); return; }
    const anchor = local('a');
    if (anchor && anchor.getAttribute('href') === '#') event.preventDefault();
  }

  function onSubmitDialog(event) {
    if (!ui.dialog) return;
    event.preventDefault();
    submitDialog();
  }

  function onKeyDown(event) {
    if (ui.dialog) {
      if (event.key === 'Escape') { event.preventDefault(); closeDialog(); }
      return;
    }
    if (ui.searchOpen && event.key === 'Escape') { event.preventDefault(); closeSearch(); return; }
    if (ui.searchOpen && event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.matches('.gmu-search-input')) {
      event.preventDefault();
      if (searchResults.length) openSearchResult(0);
      return;
    }
    if (event.target instanceof HTMLElement && event.target.matches('[data-gmu-chat-input]')
      && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendChatMessage();
      return;
    }
    if (ui.preview && event.key === 'Escape') { event.preventDefault(); closePreview(); return; }
    if (ui.wsOpen && event.key === 'Escape') { event.preventDefault(); ui.wsOpen = false; closeWorkspace(); return; }
    if (ui.floating && event.key === 'Escape') { event.preventDefault(); exitFloat(); return; }
    const editing = event.target instanceof HTMLElement && event.target.matches('.entry-title[contenteditable="true"]');
    if (editing) {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.target.blur();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.target.textContent = event.target.dataset.gmuOriginal || '';
        event.target.blur();
        return;
      }
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const cursor = event.target instanceof Element ? event.target : null;
      if (!cursor) return;
      const tab = cursor.closest('.pv6-tab');
      if (tab) { event.preventDefault(); tab.click(); return; }
      const row = cursor.closest('.pv6-row');
      if (row) { event.preventDefault(); row.click(); return; }
      const q = cursor.closest('.quant-card');
      if (q) { event.preventDefault(); q.click(); return; }
      const crumbKey = cursor.closest('.crumb-parent');
      if (crumbKey) { event.preventDefault(); crumbKey.click(); return; }
      const dockKey = cursor.closest('.dock-site');
      if (dockKey) { event.preventDefault(); dockKey.click(); return; }
    }
  }

  function onFocusOut(event) {
    const el = event.target;
    if (el instanceof HTMLElement && el.matches('.entry-title[contenteditable="true"]')) finishTitleEdit(el);
  }

  function onShadowInput(event) {
    const target = event.target;
    if (ui.dialog && target instanceof HTMLElement && target.dataset && target.dataset.dialogField) {
      const field = (ui.dialog.fields || []).find((item) => item.name === target.dataset.dialogField);
      if (field) field.value = target.value;
      return;
    }
    if (target instanceof HTMLInputElement && target.matches('[data-gmu-project-filter]')) {
      ui.projectQuery = target.value;
      applyProjectFilter();
      return;
    }
    if (target instanceof HTMLInputElement && target.matches('.gmu-search-input')) {
      ui.searchQuery = target.value;
      refreshSearchResults();
    } else if (target instanceof HTMLTextAreaElement && target.matches('[data-gmu-chat-input]')) {
      ui.chatDraft = target.value;
      paintChat();
    }
  }

  function onPointerMove(event) {
    updateHoverAt(event.clientX, event.clientY);
  }

  function onWindowKeyDown(event) {
    if (ui.dialog) {
      if (event.key === 'Escape') { event.preventDefault(); closeDialog(); }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !ui.floating) {
      event.preventDefault();
      openSearch();
      return;
    }
    if (event.key === 'Escape') {
      if (ui.preview) { event.preventDefault(); closePreview(); }
      else if (ui.wsOpen) { event.preventDefault(); ui.wsOpen = false; closeWorkspace(); }
      else if (ui.floating) { event.preventDefault(); exitFloat(); }
    }
  }

  shadow.addEventListener('click', onShadowClick);
  shadow.addEventListener('pointermove', onPointerMove);
  shadow.addEventListener('pointerleave', clearHover);
  shadow.addEventListener('focusout', onFocusOut);
  shadow.addEventListener('keydown', onKeyDown);
  shadow.addEventListener('input', onShadowInput);
  shadow.addEventListener('submit', onSubmitDialog);
  window.addEventListener('resize', fit);
  window.addEventListener('keydown', onWindowKeyDown);
  document.addEventListener('pointerdown', onDocumentPointerDown);

  if (options.chat && options.chat.uiSession && options.chat.uiSession.adapter && options.chat.uiSession.adapter.current) {
    chatRootOff.push(options.chat.uiSession.adapter.current.subscribe(syncChatBinding));
  }
  if (options.chat && options.chat.sessions && options.chat.sessions.list) {
    chatRootOff.push(options.chat.sessions.list.subscribe(syncChatBinding));
  }
  syncChatBinding();

  function onDocumentPointerDown(event) {
    if (!stage) return;
    // Only show the boundary affordances through pointer movement inside this overlay.
    if (event.target !== host && !host.contains(event.target)) clearHover();
  }

  render();
  fit();
  refreshHost().then((ok) => {
    if (disposed) return;
    render();
    if (!ok) showToast('无法连接本地工作区服务；请确认插件已启用。');
    else if (!getData().needsWorkspace) showToast('已连接桌面工作区：' + (currentWorkspace().path || ''));
  });
  liveClockTimer = window.setInterval(() => {
    if (!disposed && ui.view === 'home' && stage) applyLiveHomeCopy(stage);
  }, 15000);

  return function disposeWorkbench() {
    disposed = true;
    if (chatPaintFrame) { cancelAnimationFrame(chatPaintFrame); chatPaintFrame = 0; }
    chatRootOff.forEach((off) => { try { off(); } catch (_) {} });
    chatRootOff = [];
    detachChatBinding();
    if (floatCleanup) { floatCleanup(); floatCleanup = null; }
    if (floatPollTimer) { clearInterval(floatPollTimer); floatPollTimer = 0; }
    if (toastHide) clearTimeout(toastHide);
    if (liveClockTimer) { clearInterval(liveClockTimer); liveClockTimer = 0; }
    shadow.removeEventListener('click', onShadowClick);
    shadow.removeEventListener('pointermove', onPointerMove);
    shadow.removeEventListener('pointerleave', clearHover);
    shadow.removeEventListener('focusout', onFocusOut);
    shadow.removeEventListener('keydown', onKeyDown);
    shadow.removeEventListener('input', onShadowInput);
    shadow.removeEventListener('submit', onSubmitDialog);
    window.removeEventListener('resize', fit);
    window.removeEventListener('keydown', onWindowKeyDown);
    document.removeEventListener('pointerdown', onDocumentPointerDown);
    host.style.pointerEvents = 'auto';
    ui.floating = false;
    shadow.innerHTML = '';
  };
}

function GmuSidebarIcon(props) {
  const size = props && props.size ? props.size : 18;
  return h('svg', { width: size, height: size, viewBox: '0 0 36 36', 'aria-hidden': true, style: { display: 'block', overflow: 'visible' } },
    h('circle', { cx: 18, cy: 18, r: 16, fill: '#eaf2ff' }),
    h('text', { x: 8, y: 27, fill: '#2344b6', fontFamily: 'Georgia, "Times New Roman", serif', fontStyle: 'italic', fontSize: 27, lineHeight: 1 }, 'g'),
    h('circle', { cx: 28, cy: 24.5, r: 2.2, fill: '#e6a153' })
  );
}

function GmuEmptyPanel() {
  return null;
}

return {
  inject: ['slots', 'layout', 'sessions', 'uiSession'],
  apply(ctx) {
    function GmuOverlay() {
      const ref = React.useRef(null);
      const activeId = React.useSyncExternalStore(
        ctx.layout.panelInfo.subscribe,
        () => ctx.layout.panelInfo.getSnapshot().activePanelId,
        () => ctx.layout.panelInfo.getSnapshot().activePanelId
      );
      const isActive = activeId === PANEL_ID;
      React.useEffect(() => {
        if (!isActive || !ref.current) return undefined;
        return mountWorkbench(ref.current, {
          openDsh: () => ctx.layout.selectPanel(null),
          chat: { sessions: ctx.sessions, uiSession: ctx.uiSession },
        });
      }, [isActive]);
      if (!isActive) return null;
      return h('div', {
        ref,
        'data-gmu-workbench': 'true',
        // DSH's Windows caption row is drawn above every column. Start below it
        // (and respect fullscreen), otherwise our brand, topbar button and search
        // would collide with the window menu and caption controls.
        style: { position: 'fixed', top: 'var(--dsh-frame-chrome-top, 0px)', left: '0', right: '0', bottom: '0', zIndex: 1000, pointerEvents: 'auto' },
      });
    }
    ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, GmuEmptyPanel));
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, order: -10, label: () => 'g_μν 科研工作台',
    }, GmuSidebarIcon));
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay', id: PANEL_ID + '.overlay', order: -20,
    }, GmuOverlay));
  },
};
