'use strict';

// 集中配置：模型 ID 或 API 版本失效时，只需修改这里并用 Models API 核对。
const CONFIG = {
  ALLOWED_TAGS: ['Agent', '产品更新', '大模型', '具身智能', '开源', '研究', '工具', '搜索'],
};

const MODEL_PROVIDERS = [
  { id: 'anthropic', label: 'Anthropic Claude', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-6', keyHint: 'sk-ant-...' },
  { id: 'openai', label: 'OpenAI', protocol: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.4-mini', keyHint: 'sk-...' },
  { id: 'deepseek', label: 'DeepSeek', protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash', keyHint: 'sk-...' },
  { id: 'qwen', label: '通义千问', protocol: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen3.7-plus', keyHint: 'sk-...' },
  { id: 'zhipu', label: '智谱 GLM', protocol: 'openai', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.6', keyHint: 'API Key' },
  { id: 'moonshot', label: 'Moonshot Kimi', protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k3.1-pro', keyHint: 'sk-...' },
  { id: 'ark', label: '火山方舟', protocol: 'openai', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-1-pro-260915', keyHint: 'API Key' },
  { id: 'openrouter', label: 'OpenRouter', protocol: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-5.4-mini', keyHint: 'sk-or-...' },
  { id: 'custom', label: '自定义（OpenAI 兼容）', protocol: 'openai', baseUrl: '', model: '', keyHint: 'API Key' },
];

const PUBLIC_FEEDS = [
  { id: 'anthropic', name: 'Claude 官方', official: true, note: 'https://claude.com/changelog · 每次刷新实时解析官方更新日志，仅显示综合评分 ≥85 的条目' },
  { id: 'gemini', name: 'Google Gemini 官方', official: true, note: 'https://blog.google/products/gemini/rss/ · 每次刷新实时解析官方 Gemini 产品与模型资讯' },
  { id: 'xinzhiyuan', name: '新智元公众号', official: true, note: '微信公众号 · 经公开 wechat2rss 源实时抓取' },
  { id: 'qbitai', name: '量子位' },
  { id: '36kr', name: '36氪快讯' },
  { id: 'geekpark', name: '极客公园' },
  { id: 'ifanr', name: '爱范儿' },
  { id: 'ithome', name: 'IT之家' },
  { id: 'sspai', name: '少数派' },
  { id: 'solidot', name: 'Solidot' },
  { id: 'openai', name: 'OpenAI News', official: true, note: 'https://openai.com/news · 每次刷新实时解析官方 Newsroom' },
];

const STORAGE_KEY = 'ai_hot_api_config';
const THEME_STORAGE_KEY = 'ai_hot_theme';
const LEGACY_STORAGE_KEY = 'ai_hot_api_key';
const FAV_STORAGE_KEY = 'ai_hot_favorites';
const SOURCE_STORAGE_KEY = 'ai_hot_custom_sources';
const READ_STORAGE_KEY = 'ai_hot_read_ids';
const SIDEBAR_STORAGE_KEY = 'ai_hot_sidebar_collapsed';
const MODEL_TIMEOUT_MS = 60000;
const MODEL_MAX_TOKENS = 4000;

const MAX_CUSTOM_SOURCES = 12;
const HOTSPOT_MIN_SCORE = 85;
const HOTSPOT_LIMIT = 6;
const DATE_WINDOW_DAYS = 7;

const $ = (id) => document.getElementById(id);

let allNews = [];
let visibleNews = [];
let activeFilter = '全部';
let activeSourceFilter = '全部';
let feedMode = 'curated'; // 'curated' | 'all'
let searchQuery = '';
let sortBy = 'time'; // 'time' | 'score'
let loading = false;
let lastFetchedAt = null;

let favorites = [];
let customSources = [];
let readSet = new Set();
let expandedAiMap = new Map();
let sourceBusy = false;
let sourceNotice = '';
let hotspots = [];
let currentView = 'feed'; // 'feed' | 'favorites' | 'sources' | 'resets'
const expandedDates = new Set();
let toastTimer = null;

function escHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  try {
    const parsed = new URL(raw);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : '';
  } catch (_) {
    return '';
  }
}

function showToast(message) {
  const toast = $('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2400);
}

function parseModelText(text) {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  const candidate = (start !== -1 && end > start) ? cleaned.slice(start, end + 1) : cleaned;
  return JSON.parse(candidate);
}

// 对模型返回的每条数据做类型校验与白名单过滤，避免渲染层因脏数据抛错。
function normalizeNews(value) {
  if (!Array.isArray(value)) throw new Error('模型返回内容不是数组');
  return value.map((raw) => {
    if (!raw || typeof raw !== 'object') return null;
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 200) : '';
    if (!title) return null;

    const tags = Array.isArray(raw.tags)
      ? raw.tags.filter((t) => typeof t === 'string' && CONFIG.ALLOWED_TAGS.includes(t)).slice(0, 4)
      : [];
    const numericScore = Number(raw.score);
    const score = Number.isFinite(numericScore)
      ? Math.min(99, Math.max(0, Math.round(numericScore)))
      : null;
    const parsedDate = typeof raw.publishedAt === 'string' && raw.publishedAt
      ? new Date(raw.publishedAt)
      : null;

    return {
      title,
      desc: typeof raw.desc === 'string' ? raw.desc.trim().slice(0, 300) : '',
      source: typeof raw.source === 'string' && raw.source.trim() ? raw.source.trim().slice(0, 80) : '未标注来源',
      url: safeUrl(raw.url),
      tags,
      reason: typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 80) : '',
      score,
      publishedAt: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null,
    };
  }).filter(Boolean);
}

function applyTheme(theme, persist) {
  const normalized = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = normalized;
  const label = $('theme-toggle-label');
  if (label) label.textContent = normalized === 'light' ? '深色模式' : '浅色模式';
  const button = document.querySelector('[data-action="toggle-theme"]');
  if (button) button.setAttribute('aria-label', normalized === 'light' ? '切换到深色背景' : '切换到浅色背景');
  if (persist) {
    try { localStorage.setItem(THEME_STORAGE_KEY, normalized); } catch (_) { /* no-op */ }
  }
}

function loadTheme() {
  let saved = '';
  try { saved = localStorage.getItem(THEME_STORAGE_KEY) || ''; } catch (_) { saved = ''; }
  applyTheme(saved === 'light' ? 'light' : 'dark', false);
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  applyTheme(next, true);
}

function applySidebarCollapsed(collapsed, persist) {
  document.body.classList.toggle('sidebar-collapsed', Boolean(collapsed));
  if (persist) {
    try { localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0'); } catch (_) { /* no-op */ }
  }
}

function loadSidebarCollapsed() {
  let saved = '';
  try { saved = localStorage.getItem(SIDEBAR_STORAGE_KEY) || ''; } catch (_) { saved = ''; }
  applySidebarCollapsed(saved === '1', false);
}

function toggleSidebarCollapse() {
  const next = !document.body.classList.contains('sidebar-collapsed');
  applySidebarCollapsed(next, true);
}

function setUpdateLabel(text) {
  const el = $('update-time');
  if (el) el.textContent = text;
}

function renderState(title, detail, actions) {
  const feed = $('feed');
  feed.textContent = '';
  const box = document.createElement('div');
  box.className = 'state-box';

  const heading = document.createElement('div');
  heading.className = 'state-text';
  heading.textContent = title;
  box.appendChild(heading);

  if (detail) {
    const description = document.createElement('div');
    description.className = 'state-detail';
    description.textContent = detail;
    box.appendChild(description);
  }

  if (actions && actions.length) {
    const row = document.createElement('div');
    row.className = 'state-actions';
    actions.forEach((entry) => {
      const button = document.createElement('button');
      button.className = 'btn';
      button.type = 'button';
      button.dataset.action = entry.action;
      button.textContent = entry.label;
      row.appendChild(button);
    });
    box.appendChild(row);
  }

  feed.appendChild(box);
}

function showError(title, detail, canResetKey) {
  setUpdateLabel('获取失败');
  const actions = [{ action: 'refresh', label: '重试' }];
  if (canResetKey) actions.push({ action: 'open-settings', label: '打开 API 设置' });
  renderState(title, detail, actions);
}

function itemKey(item) {
  if (!item) return '';
  return safeUrl(item.url) || String(item.title || '').trim();
}

function loadReadSet() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(READ_STORAGE_KEY) || '[]'); } catch (_) { raw = null; }
  readSet = new Set(Array.isArray(raw) ? raw.filter((v) => typeof v === 'string') : []);
}

function persistReadSet() {
  try { localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(Array.from(readSet).slice(-300))); } catch (_) { /* no-op */ }
}

function isRead(item) {
  const key = itemKey(item);
  return Boolean(key) && readSet.has(key);
}

function markRead(item, readState = true) {
  const key = itemKey(item);
  if (!key) return;
  if (readState) readSet.add(key);
  else readSet.delete(key);
  persistReadSet();
}

function favKey(item) {
  return itemKey(item);
}

function isFavorite(item) {
  const key = favKey(item);
  return Boolean(key) && favorites.some((entry) => favKey(entry) === key);
}

function reviveFavorite(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.title !== 'string' || !raw.title.trim()) return null;
  const parsedDate = raw.publishedAt ? new Date(raw.publishedAt) : null;
  const numericScore = Number(raw.score);
  return {
    title: raw.title.trim().slice(0, 200),
    desc: typeof raw.desc === 'string' ? raw.desc : '',
    source: typeof raw.source === 'string' && raw.source.trim() ? raw.source : '未标注来源',
    url: safeUrl(raw.url),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === 'string').slice(0, 4) : [],
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    score: Number.isFinite(numericScore) ? Math.min(99, Math.max(0, Math.round(numericScore))) : null,
    publishedAt: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null,
  };
}

function serializeFavorite(item) {
  return {
    title: item.title,
    desc: item.desc,
    source: item.source,
    url: item.url,
    tags: item.tags,
    reason: item.reason,
    score: item.score,
    publishedAt: item.publishedAt instanceof Date ? item.publishedAt.toISOString() : '',
  };
}

function loadFavorites() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) || '[]'); } catch (_) { raw = null; }
  favorites = Array.isArray(raw) ? raw.map(reviveFavorite).filter(Boolean) : [];
}

function persistFavorites() {
  try { localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(favorites.map(serializeFavorite))); } catch (_) { /* no-op */ }
}

function updateFavCount() {
  const badge = $('fav-count');
  if (badge) badge.textContent = favorites.length ? String(favorites.length) : '';
}

function validateSourceUrl(raw) {
  let target = null;
  try { target = new URL(String(raw || '').trim()); } catch (_) { target = null; }
  if (!target || (target.protocol !== 'http:' && target.protocol !== 'https:')) {
    throw new Error('请输入 http:// 或 https:// 开头的 RSS/Atom 地址');
  }
  if (target.username || target.password || (target.port && target.port !== '80' && target.port !== '443')) {
    throw new Error('信源地址不能包含账号、密码或自定义端口');
  }
  const host = target.hostname.toLowerCase();
  const blocked = !host || !host.includes('.')
    || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')
    || host.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(host)
    || /^(10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|0|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|198\.(1[89]|2\d)|2(2[4-9]|[3-5]\d))(\.|$)/.test(host);
  if (blocked) throw new Error('仅支持公网域名，不能添加本机或内网地址');
  return target.href;
}

function normalizeSource(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || '').trim().slice(0, 40);
  const url = safeUrl(raw.url);
  if (!name || !url) return null;
  let canonical = '';
  try { canonical = validateSourceUrl(url); } catch (_) { return null; }
  return {
    id: String(raw.id || '').trim().slice(0, 60) || `src-${Date.now().toString(36)}`,
    name,
    url: canonical,
    enabled: raw.enabled !== false,
  };
}

function loadCustomSources() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(SOURCE_STORAGE_KEY) || '[]'); } catch (_) { raw = null; }
  const seen = new Set();
  customSources = (Array.isArray(raw) ? raw : [])
    .map(normalizeSource)
    .filter((source) => {
      if (!source || seen.has(source.url)) return false;
      seen.add(source.url);
      return true;
    })
    .slice(0, MAX_CUSTOM_SOURCES);
}

function persistCustomSources() {
  try { localStorage.setItem(SOURCE_STORAGE_KEY, JSON.stringify(customSources)); } catch (_) { /* no-op */ }
}

function updateSourceCount() {
  const badge = $('source-count');
  if (badge) badge.textContent = customSources.length ? String(customSources.length) : '';
}

function setSourceNotice(text) {
  sourceNotice = text || '';
  const element = $('source-notice');
  if (element) element.textContent = sourceNotice;
}

function sourceId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return `src-${window.crypto.randomUUID()}`;
  return `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function renderFilterBar() {
  const bar = $('filter-bar');
  if (!bar) return;

  if (currentView === 'resets') {
    bar.hidden = true;
    return;
  }

  bar.hidden = false;
  if (currentView === 'sources') {
    const sourceFilters = ['全部', '官方', '内置', '自定义'];
    bar.innerHTML = sourceFilters.map((label) => (
      `<button class="tag-btn${activeSourceFilter === label ? ' active' : ''}" data-source-filter="${label}" type="button">${label}</button>`
    )).join('');
    return;
  }

  const tags = ['全部', ...CONFIG.ALLOWED_TAGS];
  bar.innerHTML = tags.map((tag) => (
    `<button class="tag-btn${activeFilter === tag ? ' active' : ''}" data-filter="${escHtml(tag)}" type="button">${escHtml(tag)}</button>`
  )).join('');
}

function syncTopControls() {
  const modeSwitch = $('feed-mode-switch');
  const searchBox = $('search-box');
  const sortSelect = $('sort-select');
  const searchInput = $('search-input');

  if (modeSwitch) modeSwitch.hidden = currentView !== 'feed';
  if (searchBox) searchBox.hidden = currentView === 'resets';
  if (sortSelect) sortSelect.hidden = currentView === 'sources' || currentView === 'resets';
  if (searchInput) {
    searchInput.placeholder = currentView === 'sources' ? '搜索信源名称或地址...' : '搜索标题、摘要或信源...';
  }

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === feedMode);
  });
}

function builtinSourceRows(query) {
  return PUBLIC_FEEDS.filter((feed) => {
    const type = feed.official ? '官方' : '内置';
    if (activeSourceFilter !== '全部' && activeSourceFilter !== type) return false;
    if (query && !`${feed.name} ${feed.note || ''} ${feed.id}`.toLowerCase().includes(query)) return false;
    return true;
  }).map((feed) => `
    <div class="source-row">
      <div class="source-main">
        <div class="source-name">${escHtml(feed.name)}${feed.official ? '<span class="source-badge official">官方</span>' : ''}</div>
        <div class="source-url">${feed.note || `内置 RSS · /api/rss?name=${escHtml(feed.id)}`}</div>
      </div>
      <span class="source-state">内置</span>
    </div>`).join('');
}

function customSourceRows(query) {
  if (activeSourceFilter !== '全部' && activeSourceFilter !== '自定义') return '';
  const filtered = customSources.filter((source) => !query || `${source.name} ${source.url}`.toLowerCase().includes(query));
  if (!filtered.length) return '<div class="source-empty">尚未添加匹配的自定义信源。支持标准 RSS 2.0 或 Atom 地址。</div>';
  return filtered.map((source) => `
    <div class="source-row">
      <div class="source-main">
        <div class="source-name">${escHtml(source.name)}<span class="source-badge${source.enabled ? '' : ' muted'}">${source.enabled ? '已启用' : '已停用'}</span></div>
        <div class="source-url" title="${escHtml(source.url)}">${escHtml(source.url)}</div>
      </div>
      <div class="source-actions">
        <button class="source-action" type="button" data-action="toggle-source" data-source-id="${escHtml(source.id)}">${source.enabled ? '停用' : '启用'}</button>
        <button class="source-action danger" type="button" data-action="remove-source" data-source-id="${escHtml(source.id)}">删除</button>
      </div>
    </div>`).join('');
}

function renderSources() {
  const officialUrl = 'https://claude.com/changelog';
  const query = searchQuery.trim().toLowerCase();
  const builtinHtml = builtinSourceRows(query);
  const customHtml = customSourceRows(query);

  $('feed').innerHTML = `
    <section class="source-panel">
      <div class="source-head">
        <div>
          <div class="source-title">信源管理</div>
          <div class="source-desc">内置 ${PUBLIC_FEEDS.length} 个官方与公开信源 · 自定义 ${customSources.length}/${MAX_CUSTOM_SOURCES} 个</div>
        </div>
        <button class="btn" type="button" data-action="refresh">刷新全部</button>
      </div>
      <div class="source-note">Claude 官方更新日志未提供 RSS，内置信源会在每次打开页面或点击刷新时实时解析 <a href="${officialUrl}" target="_blank" rel="noopener noreferrer">官方更新日志</a>，并只展示综合评分 ≥85 的条目；自定义信源仅保存在本机浏览器。</div>
      <div id="source-notice" class="source-notice" aria-live="polite">${escHtml(sourceNotice)}</div>
      <div class="source-list">${builtinHtml || '<div class="source-empty">当前筛选下无内置信源</div>'}</div>
    </section>
    <section class="source-panel">
      <div class="source-head"><div class="source-title">添加自定义信源</div></div>
      <form id="source-form" class="source-form">
        <label class="source-label" for="source-name">信源名称</label>
        <input class="source-input" id="source-name" name="source-name" type="text" maxlength="40" placeholder="例如：某 AI 实验室博客" autocomplete="off">
        <label class="source-label" for="source-url">RSS / Atom 地址</label>
        <input class="source-input" id="source-url" name="source-url" type="url" placeholder="https://example.com/feed.xml" autocomplete="off">
        <div id="source-error" class="source-error" aria-live="polite"></div>
        <button class="btn primary" id="source-submit" type="submit">验证并添加</button>
      </form>
      ${customHtml ? `<div class="source-list">${customHtml}</div>` : ''}
    </section>`;
  sourceNotice = '';
}

async function addSource() {
  if (sourceBusy) return;
  const nameInput = $('source-name');
  const urlInput = $('source-url');
  const error = $('source-error');
  const submit = $('source-submit');
  if (!nameInput || !urlInput || !error || !submit) return;
  error.textContent = '';
  const name = nameInput.value.trim().slice(0, 40);
  let url = '';
  if (!name) { error.textContent = '请填写信源名称'; return; }
  try { url = validateSourceUrl(urlInput.value); } catch (errorObject) {
    error.textContent = errorObject && errorObject.message ? errorObject.message : String(errorObject);
    return;
  }
  if (customSources.some((source) => source.url === url)) { error.textContent = '该信源地址已存在'; return; }
  if (customSources.length >= MAX_CUSTOM_SOURCES) { error.textContent = `最多添加 ${MAX_CUSTOM_SOURCES} 个自定义信源`; return; }

  sourceBusy = true;
  submit.disabled = true;
  error.textContent = '正在验证信源并解析条目...';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(`/api/rss?url=${encodeURIComponent(url)}&label=${encodeURIComponent(name)}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    let data = null;
    try { data = await response.json(); } catch (_) { /* use status only */ }
    if (!response.ok) throw new Error(data && data.error ? data.error : `HTTP ${response.status}`);
    const count = data && Array.isArray(data.items) ? data.items.length : 0;
    if (!count) throw new Error('未从该地址解析到 RSS/Atom 条目');
    customSources.unshift({ id: sourceId(), name, url, enabled: true });
    persistCustomSources();
    updateSourceCount();
    nameInput.value = '';
    urlInput.value = '';
    setSourceNotice(`已添加「${name}」，验证到 ${count} 条资讯；正在刷新资讯流。`);
    loadPublicNews({ keepView: true });
  } catch (errorObject) {
    error.textContent = `添加失败：${errorObject && errorObject.message ? errorObject.message : String(errorObject)}`;
  } finally {
    clearTimeout(timer);
    sourceBusy = false;
    submit.disabled = false;
  }
}

function toggleSource(id) {
  const source = customSources.find((entry) => entry.id === id);
  if (!source) return;
  source.enabled = !source.enabled;
  persistCustomSources();
  setSourceNotice(`已${source.enabled ? '启用' : '停用'}「${source.name}」，正在刷新资讯流。`);
  loadPublicNews({ keepView: true });
}

function removeSource(id) {
  const index = customSources.findIndex((entry) => entry.id === id);
  if (index < 0) return;
  const [removed] = customSources.splice(index, 1);
  persistCustomSources();
  updateSourceCount();
  setSourceNotice(`已删除「${removed.name}」，正在刷新资讯流。`);
  loadPublicNews({ keepView: true });
}

function toggleFavorite(ref) {
  const parts = String(ref || '').split(':');
  const source = parts[0] === 'h' ? hotspots : visibleNews;
  const item = source[Number(parts[1])];
  if (!item) return;
  const key = favKey(item);
  if (!key) return;
  const at = favorites.findIndex((entry) => favKey(entry) === key);
  if (at >= 0) {
    favorites.splice(at, 1);
    showToast('已取消收藏');
  } else {
    favorites.unshift(item);
    showToast('已加入收藏');
  }
  persistFavorites();
  updateFavCount();
  renderCurrent();
}

function computeHotspots(poolList) {
  const sourceList = Array.isArray(poolList) ? poolList : allNews;
  const high = sourceList.filter((item) => item.score !== null && item.score >= HOTSPOT_MIN_SCORE);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setDate(tomorrowStart.getDate() + 1);
  const todayHigh = high.filter((item) => item.publishedAt && item.publishedAt.getTime() >= todayStart.getTime() && item.publishedAt.getTime() < tomorrowStart.getTime());
  const isToday = todayHigh.length > 0;
  const pool = (isToday ? todayHigh : high).slice();
  pool.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const bt = b.publishedAt ? b.publishedAt.getTime() : 0;
    const at = a.publishedAt ? a.publishedAt.getTime() : 0;
    return bt - at;
  });
  hotspots = pool.slice(0, HOTSPOT_LIMIT);
  return { list: hotspots, isToday };
}

function favButtonHtml(item, index, prefix) {
  const active = isFavorite(item);
  return `<button class="fav-btn${active ? ' active' : ''}" data-fav="${prefix}:${index}" type="button" aria-label="${active ? '取消收藏' : '加入收藏'}" title="${active ? '取消收藏' : '加入收藏'}">${active ? '★' : '☆'}</button>`;
}

function itemKeywords(item, limit = 3) {
  const text = `${item.title || ''} ${item.desc || ''} ${(item.tags || []).join(' ')}`;
  const rules = [
    ['融资上市', /ipo|融资|收购|上市|funding|s-1/i],
    ['大模型', /大模型|llm|large language model|模型/i],
    ['Claude', /claude|opus|sonnet|haiku/i],
    ['Gemini', /gemini/i],
    ['GPT/OpenAI', /gpt|openai|chatgpt/i],
    ['DeepSeek', /deepseek/i],
    ['Qwen/千问', /qwen|千问|通义/i],
    ['Agent', /agent|智能体/i],
    ['MCP', /mcp/i],
    ['编程', /coding|code|编程|开发者|程序员|software/i],
    ['多模态', /multimodal|多模态|image|vision|图像|视觉/i],
    ['研究', /research|paper|论文|研究|science|科学/i],
    ['开源', /open source|开源|github/i],
    ['产品更新', /launch|introducing|release|发布|上线|更新|推出|now available/i],
    ['安全隐私', /security|safety|privacy|安全|隐私/i],
    ['算力芯片', /算力|芯片|chip|gpu|nvidia|英伟达/i],
    ['机器人', /robot|机器人/i],
    ['搜索', /search|搜索/i],
  ];
  const hits = rules.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
  // 去重后取前 N 个；无匹配时用标签或「AI 资讯」兜底
  const unique = [...new Set(hits)];
  if (unique.length) return unique.slice(0, limit).join(' · ');
  const fallback = (item.tags || []).filter(Boolean).slice(0, limit).join(' · ');
  return fallback || 'AI 资讯';
}

function itemRecommendation(item) {
  let text = String(item.desc || '').trim() || String(item.title || '').trim();
  text = text.replace(/\s+/g, ' ');
  const first = text.match(/^[^。！？!?；;]+[。！？!?；;]?/);
  let sentence = first ? first[0].trim() : text;
  const lead = /^(?:[^，,。]{0,16}?(?:获悉|报道|消息|讯|快讯)|据[^，,。]{0,20}?(?:报道|消息|获悉|发布|印发)|近日|今天|昨日|本周|上述|[，,：:\s]+)/;
  for (let i = 0; i < 4; i++) sentence = sentence.replace(lead, '').trim();
  sentence = sentence
    .replace(/(?:\d{4}\s*年)?\d{1,2}\s*月\s*\d{1,2}\s*日(?:\s*\d{1,2}[:：]\d{2})?|(?:上午|下午|凌晨|晚间)?\d{1,2}[:：]\d{2}|今日|今天|昨日|近日|本周/g, '')
    .replace(/^[，,：:\s]+|[，,：:\s]+$/g, '')
    .trim();
  if (sentence.replace(/[，,。.\s]/g, '').length < 8) sentence = String(item.title || sentence).trim();
  return sentence.replace(/[。；;]+$/, '') || '值得关注的 AI 最新动态';
}

function hotspotReason(item) {
  const points = [];
  if (item.score !== null) points.push(`评分 ${item.score}`);
  if (item.publishedAt) {
    const hours = (Date.now() - item.publishedAt.getTime()) / 3600000;
    if (hours >= 0 && hours < 24) points.push('24h 内热点');
    else if (hours >= 24 && hours < 72) points.push('近期高热');
  }
  const source = String(item.source || '');
  if (/anthropic|openai|official|官方|公众号/i.test(source)) points.push('官方一手信源');
  else if (source) points.push(source);

  const text = `${item.title} ${item.desc} ${(item.tags || []).join(' ')}`;
  if (/ipo|融资|收购|上市|funding|s-1/i.test(text)) points.push('融资/上市动态');
  else if (/模型|claude|gpt|gemini|deepseek|qwen|大模型|llm/i.test(text)) points.push('大模型进展');
  else if (/agent|智能体/i.test(text)) points.push('Agent 方向');
  else if (/研究|论文|research|science|科学/i.test(text)) points.push('前沿研究');
  else if (/开源|open source|github/i.test(text)) points.push('开源项目');
  return points.slice(0, 3).join(' · ');
}

function aiTakeawayBlockHtml(item) {
  const key = itemKey(item);
  if (!expandedAiMap.has(key)) return '';
  const content = expandedAiMap.get(key);
  return `
    <div class="ai-takeaway-box">
      <div class="ai-takeaway-label">✨ AI 一句话提炼</div>
      <div>${escHtml(content)}</div>
    </div>`;
}

function hotspotsHtml(filteredPool) {
  if (feedMode !== 'curated') return '';
  const result = computeHotspots(filteredPool);
  const rows = result.list.map((item, index) => {
    const time = item.publishedAt
      ? item.publishedAt.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : '时间未标注';
    const desc = item.desc || '暂无摘要';
    const readClass = isRead(item) ? ' is-read' : '';
    const key = itemKey(item);
    const aiOpen = expandedAiMap.has(key);
    return `
      <div class="hot-item${readClass}" data-hot="${index}" role="link" tabindex="0">
        <span class="hot-rank">${index + 1}</span>
        <div class="hot-body">
          <div class="hot-top">
            <div class="hot-item-title">${escHtml(item.title)}</div>
            <div class="hot-score"><span class="hot-score-num">评分 ${item.score}</span><span class="hot-score-kw">${escHtml(itemKeywords(item, 2))}</span></div>
            ${favButtonHtml(item, index, 'h')}
          </div>
          <div class="hot-meta">
            <span>${escHtml(item.source)}</span>
            <span>·</span>
            <span>${escHtml(time)}</span>
            ${isRead(item) ? '<span class="read-pill">已读</span>' : ''}
          </div>
          <div class="hot-desc">${escHtml(desc)}</div>
          <div class="hot-reason"><strong>推荐：</strong>${escHtml(itemKeywords(item, 3))}</div>
          ${aiTakeawayBlockHtml(item)}
          <div class="card-ops">
            <div class="card-ops-left">
              <button class="op-btn ai-op" type="button" data-action="ai-item" data-ref="h:${index}">${aiOpen ? '收起提炼' : '✨ AI 提炼'}</button>
            </div>
            <div class="card-ops-right">
              <button class="op-btn" type="button" data-action="toggle-read" data-ref="h:${index}">${isRead(item) ? '标为未读' : '标为已读'}</button>
              <button class="op-btn" type="button" data-action="copy-item" data-ref="h:${index}">复制</button>
            </div>
          </div>
        </div>
      </div>`;
  }).join('');
  return `
    <section class="hot-panel">
      <div class="hot-head">
        <div class="hot-title">🔥 当日热点资讯</div>
        <div class="hot-sub">评分 ≥ ${HOTSPOT_MIN_SCORE} 分入选 · ${result.isToday ? '今日' : '近期高分'} ${result.list.length} 条</div>
      </div>
      ${rows ? `<div class="hot-grid">${rows}</div>` : `<div class="hot-empty">当前筛选条件下暂无评分 ${HOTSPOT_MIN_SCORE} 分以上的资讯</div>`}
    </section>`;
}

function cardRowHtml(item, index, prefix, isLast) {
  const time = item.publishedAt
    ? item.publishedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : '--:--';
  const score = item.score === null ? '-' : String(item.score);
  const high = item.score !== null && item.score >= 80;
  const readClass = isRead(item) ? ' is-read' : '';
  const key = itemKey(item);
  const aiOpen = expandedAiMap.has(key);

  return `
    <div class="tl-item">
      <div class="tl-left">
        <span class="tl-time">${escHtml(time)}</span>
        <div class="tl-dot"></div>
        ${isLast ? '' : '<div class="tl-line"></div>'}
      </div>
      <div class="tl-card${readClass}" data-index="${index}" role="link" tabindex="0">
        ${favButtonHtml(item, index, prefix)}
        <div class="card-source">
          <span>${escHtml(item.source)}</span>
          ${isRead(item) ? '<span class="read-pill">已读</span>' : ''}
        </div>
        <div class="card-title">${escHtml(item.title)}</div>
        <div class="card-desc">${escHtml(item.desc)}</div>
        ${aiTakeawayBlockHtml(item)}
        <div class="card-ops">
          <div class="card-ops-left">
            <div class="card-score${high ? ' high' : ''}">${escHtml(score)}</div>
            <div class="card-recommend"><strong>推荐理由：</strong>${escHtml(itemRecommendation(item))}</div>
          </div>
          <div class="card-ops-right">
            <button class="op-btn ai-op" type="button" data-action="ai-item" data-ref="${prefix}:${index}">${aiOpen ? '收起提炼' : '✨ AI 提炼'}</button>
            <button class="op-btn" type="button" data-action="toggle-read" data-ref="${prefix}:${index}">${isRead(item) ? '标为未读' : '标为已读'}</button>
            <button class="op-btn" type="button" data-action="copy-item" data-ref="${prefix}:${index}">复制</button>
          </div>
        </div>
      </div>
    </div>`;
}

function applySearchAndSort(items) {
  const q = searchQuery.trim().toLowerCase();
  let list = items.filter((item) => {
    if (activeFilter !== '全部' && !item.tags.includes(activeFilter)) return false;
    if (q) {
      const hay = `${item.title} ${item.desc} ${item.source} ${(item.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sortBy === 'score') {
    list = [...list].sort((a, b) => {
      const sa = a.score === null ? -1 : a.score;
      const sb = b.score === null ? -1 : b.score;
      if (sb !== sa) return sb - sa;
      const bt = b.publishedAt ? b.publishedAt.getTime() : 0;
      const at = a.publishedAt ? a.publishedAt.getTime() : 0;
      return bt - at;
    });
  } else {
    list = [...list].sort((a, b) => {
      const bt = b.publishedAt ? b.publishedAt.getTime() : 0;
      const at = a.publishedAt ? a.publishedAt.getTime() : 0;
      return bt - at;
    });
  }
  return list;
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dateGroup(items) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const start = new Date(today);
  start.setDate(start.getDate() - (DATE_WINDOW_DAYS - 1));

  const buckets = new Map();
  for (let offset = DATE_WINDOW_DAYS - 1; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(date.getDate() - offset);
    buckets.set(dateKey(date), []);
  }

  const recent = [];
  items.forEach((item) => {
    if (!item.publishedAt) return;
    const time = item.publishedAt.getTime();
    if (time < start.getTime() || time >= tomorrow.getTime()) return;
    const key = dateKey(item.publishedAt);
    if (!buckets.has(key)) return;
    buckets.get(key).push(item);
    recent.push(item);
  });

  const days = Array.from(buckets, ([key, rows]) => ({
    key,
    rows: sortBy === 'score'
      ? rows.sort((a, b) => (b.score || -1) - (a.score || -1))
      : rows.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime()),
  })).reverse();
  const ordered = days.flatMap((day) => day.rows);
  const indexes = new Map(ordered.map((item, index) => [item, index]));
  days.forEach((day) => {
    day.rows = day.rows.map((item) => ({ item, index: indexes.get(item) }));
  });

  return { total: recent.length, days };
}

function dateHeading(key) {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  const today = dateKey(new Date());
  const prefix = key === today ? '今天' : date.toLocaleDateString('zh-CN', { weekday: 'long' });
  return `${prefix} · ${month}月${day}日`;
}

function toggleDate(key) {
  if (!key) return;
  if (expandedDates.has(key)) expandedDates.delete(key);
  else expandedDates.add(key);
  const panel = document.getElementById(`day-panel-${key}`);
  const button = document.querySelector(`[data-date="${key}"]`);
  if (panel) panel.hidden = !expandedDates.has(key);
  if (button) button.setAttribute('aria-expanded', String(expandedDates.has(key)));
}

function expandAllDates(expand) {
  document.querySelectorAll('[data-action="toggle-date"]').forEach((btn) => {
    const key = btn.dataset.date;
    if (!key) return;
    if (expand) expandedDates.add(key);
    else expandedDates.delete(key);
    const panel = document.getElementById(`day-panel-${key}`);
    if (panel) panel.hidden = !expand;
    btn.setAttribute('aria-expanded', String(expand));
  });
}

function renderDateGroups(grouped) {
  const available = grouped.days.filter((day) => day.rows.length).map((day) => day.key);
  const hasVisibleDate = available.some((key) => expandedDates.has(key));
  if (!expandedDates.size || (available.length && !hasVisibleDate)) {
    const defaultKey = available.includes(dateKey(new Date())) ? dateKey(new Date()) : available[0];
    if (defaultKey) expandedDates.add(defaultKey);
  }

  return grouped.days.map((day) => {
    const expanded = expandedDates.has(day.key);
    const rows = day.rows.map(({ item, index }, rowIndex) => (
      cardRowHtml(item, index, 'n', rowIndex === day.rows.length - 1)
    )).join('');
    const content = day.rows.length
      ? `<div class="day-items">${rows}</div>`
      : '<div class="day-empty">当天暂无匹配资讯</div>';
    return `
      <section class="day-group">
        <button class="day-header" type="button" data-action="toggle-date" data-date="${day.key}" aria-expanded="${expanded}" aria-controls="day-panel-${day.key}">
          <span class="day-chevron" aria-hidden="true"></span>
          <span class="day-title">${escHtml(dateHeading(day.key))}</span>
          <span class="day-count">${day.rows.length} 条</span>
        </button>
        <div class="day-panel" id="day-panel-${day.key}" role="region" aria-label="${escHtml(dateHeading(day.key))}"${expanded ? '' : ' hidden'}>${content}</div>
      </section>`;
  }).join('');
}

function renderNews() {
  if (!allNews.length) {
    renderState('尚未获取数据', '点击右上角「刷新」开始联网抓取。', [{ action: 'refresh', label: '立即刷新' }]);
    return;
  }

  const baseFiltered = applySearchAndSort(allNews);
  const feedPool = feedMode === 'curated'
    ? baseFiltered.filter((item) => item.score !== null && item.score >= HOTSPOT_MIN_SCORE)
    : baseFiltered;

  const grouped = dateGroup(feedPool);
  visibleNews = grouped.days.flatMap((day) => day.rows.map(({ item }) => item));

  if (!baseFiltered.length) {
    renderState('没有匹配的 AI 动态', '请尝试切换分类标签或清空搜索关键词。', [{ action: 'clear-search', label: '清空搜索' }]);
    return;
  }

  const fetched = lastFetchedAt
    ? '更新于 ' + lastFetchedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + ' · '
    : '';
  const modeLabel = feedMode === 'curated' ? `精选动态（评分 ≥ ${HOTSPOT_MIN_SCORE}）` : '全部动态';

  $('feed').innerHTML = [
    hotspotsHtml(baseFiltered),
    `<div class="timeline-bar">
      <div class="date-label">${escHtml(fetched + modeLabel + ' · 最近 7 天共 ' + grouped.total + ' 条')}</div>
      <div class="timeline-actions">
        <button class="mini-btn" type="button" data-action="expand-all-dates">全部展开</button>
        <button class="mini-btn" type="button" data-action="collapse-all-dates">全部收起</button>
      </div>
    </div>`,
    renderDateGroups(grouped),
  ].join('');
}

function renderFavorites() {
  visibleNews = applySearchAndSort(favorites);
  if (!visibleNews.length) {
    renderState('暂无收藏', '点击任意资讯卡片右上角的 ☆ 即可加入收藏；收藏仅保存在本机浏览器。');
    return;
  }
  const parts = [`<div class="timeline-bar"><div class="date-label">我的收藏 · 共 ${visibleNews.length} 条</div></div>`];
  visibleNews.forEach((item, index) => parts.push(cardRowHtml(item, index, 'n', index === visibleNews.length - 1)));
  $('feed').innerHTML = parts.join('');
}

// ---------- 重置监控（完整保留） ----------
const RESET_PLATFORM_ORDER = ['codex', 'antigravity', 'claude', 'grok'];
const RESET_PLATFORM_META = {
  codex: { name: 'Codex', owner: 'OpenAI 的 Tibo', handle: 'thsottiaux', display: 'Tibo' },
  antigravity: { name: 'Antigravity', owner: 'Google 的 Varun', handle: '_mohansolo', display: 'Varun' },
  claude: { name: 'Claude', owner: 'Anthropic 的 ClaudeDevs 和 Lydia', handle: 'ClaudeDevs', display: 'ClaudeDevs' },
  grok: { name: 'Grok Bot', owner: 'xAI 的 @bot', handle: 'bot', display: 'Grok Bot' },
};
let resetEvents = [];
let resetPlatforms = {};
let resetUpdatedAt = '';
let resetSync = null;
let resetLoading = false;
let resetError = '';
let resetPlatform = 'codex';
let resetMonth = null;
let resetDay = null;
const resetTweetCache = new Map();
const resetOpenTweets = new Set();

function resetLocalDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function resetLocalTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function resetShortDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function resetEventsFor(platform) {
  return resetEvents.filter((e) => e.p === platform);
}

function resetStats(platform) {
  const rows = resetEventsFor(platform);
  const now = Date.now();
  const windowMs = 90 * 24 * 3600 * 1000;
  const recent = rows.filter((e) => now - new Date(e.t).getTime() <= windowMs && new Date(e.t).getTime() <= now);
  const resets = recent.filter((e) => e.k === 'reset');
  const banked = recent.filter((e) => e.k === 'banked');
  const lastReset = rows.find((e) => e.k === 'reset');
  let gap = null;
  const sorted = resets.map((e) => new Date(e.t).getTime()).sort((a, b) => b - a);
  if (sorted.length >= 2) {
    let total = 0;
    for (let i = 0; i < sorted.length - 1; i += 1) total += sorted[i] - sorted[i + 1];
    gap = total / (sorted.length - 1) / (24 * 3600 * 1000);
  }
  return { resets: resets.length, banked: banked.length, gap, lastReset };
}

function resetTweetId(url) {
  const match = /status\/(\d+)/.exec(String(url || ''));
  return match ? match[1] : '';
}

function resetTweetCardHtml(event, key) {
  const meta = RESET_PLATFORM_META[event.p] || {};
  const id = resetTweetId(event.u);
  const open = resetOpenTweets.has(key);
  const cached = resetTweetCache.get(id);
  const body = cached && cached.text
    ? escHtml(cached.text)
    : (event.x ? escHtml(event.x) : '该条记录未收录帖子文本，点击下方「英文原文」从官方帖子加载。');
  const avatar = cached && cached.avatar
    ? `<img class="reset-tweet-avatar" src="${escHtml(cached.avatar)}" alt="">`
    : `<span class="reset-tweet-avatar placeholder">${escHtml((meta.display || 'X').slice(0, 1))}</span>`;
  return `
    <div class="reset-tweet">
      <div class="reset-tweet-head">
        ${avatar}
        <div class="reset-tweet-id">
          <div class="reset-tweet-name">${escHtml((cached && cached.name) || meta.display || '')}</div>
          <div class="reset-tweet-handle">@${escHtml((cached && cached.handle) || meta.handle || '')}</div>
        </div>
        <span class="reset-tag">${event.k === 'banked' ? '重置卡' : '额度重置'}</span>
      </div>
      <div class="reset-tweet-body">${body}</div>
      <div class="reset-tweet-foot">
        <span class="reset-tweet-time">${escHtml(resetShortDate(event.t))} ${escHtml(resetLocalTime(event.t))}</span>
        <a class="reset-x-link" href="${escHtml(event.u)}" target="_blank" rel="noopener noreferrer">在 X 查看 ↗</a>
      </div>
      <button class="reset-raw-toggle" type="button" data-action="toggle-tweet" data-tweet-id="${escHtml(id)}" data-tweet-key="${escHtml(key)}" aria-expanded="${open ? 'true' : 'false'}">${open ? '收起英文原文' : '英文原文'}</button>
      ${open ? `<div class="reset-raw" data-raw-for="${escHtml(id)}">${cached ? (cached.error ? escHtml(cached.error) : escHtml(cached.text || '官方帖子未返回文本，请点击「在 X 查看」。')) : '正在加载官方帖子…'}</div>` : ''}
    </div>`;
}

function resetLatestHtml(platform) {
  const rows = resetEventsFor(platform);
  if (!rows.length) return '<div class="reset-card"><div class="reset-empty">暂无该平台的官方重置记录。</div></div>';
  const latest = rows[0];
  const upcoming = rows.find((e) => new Date(e.t).getTime() > Date.now());
  const meta = RESET_PLATFORM_META[platform];
  const isBanked = latest.k === 'banked';
  const headline = isBanked
    ? `上一次重置卡发放：${new Date(latest.t).getMonth() + 1}月${new Date(latest.t).getDate()}日确认`
    : `上一次额度重置：${new Date(latest.t).getMonth() + 1}月${new Date(latest.t).getDate()}日确认`;
  const expiry = latest.e
    ? `<div class="reset-note">重置卡有效期至 ${escHtml(resetShortDate(latest.e))} ${escHtml(resetLocalTime(latest.e))}（北京时间）。</div>`
    : '';
  return `
    <div class="reset-card">
      <div class="reset-card-main">
        <div class="reset-status"><span class="reset-dot"></span>${upcoming ? '已有新的待生效预告' : '暂无新的待生效预告'}</div>
        <div class="reset-headline">${escHtml(headline)}</div>
        <div class="reset-scope">适用范围：${escHtml(latest.s || '未说明适用范围')}</div>
        ${expiry}
        <div class="reset-note">确认帖时间不代表精确到账时间。不预测尚未宣布的下一次重置。${escHtml(meta.display)} 发布后，这里会第一时间更新预计时间与原帖。</div>
      </div>
      ${resetTweetCardHtml(latest, platform + ':' + latest.t)}
    </div>`;
}

function resetStatsHtml(platform) {
  const stats = resetStats(platform);
  const gap = stats.gap === null ? '—' : `${stats.gap.toFixed(1)} 天`;
  const last = stats.lastReset ? `${new Date(stats.lastReset.t).getMonth() + 1}月${new Date(stats.lastReset.t).getDate()}日` : '—';
  const cells = [
    ['近 90 天额度重置', `${stats.resets} 次`],
    ['近 90 天重置卡', `${stats.banked} 次`],
    ['通常间隔', gap],
    ['上次额度重置', last],
  ];
  return `<div class="reset-stats">${cells.map(([label, value]) => `
    <div class="reset-stat">
      <div class="reset-stat-label">${escHtml(label)}</div>
      <div class="reset-stat-value">${escHtml(value)}</div>
    </div>`).join('')}</div>
    <div class="reset-foot">推算记录也计入统计。</div>`;
}

function resetMonthKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

function resetCalendarHtml(platform) {
  const [year, month] = resetMonth.split('-').map(Number);
  const first = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const todayKey = resetLocalDate(new Date().toISOString());
  const byDay = new Map();
  resetEventsFor(platform).forEach((e) => {
    const key = resetLocalDate(e.t);
    if (!key || !key.startsWith(resetMonth)) return;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(e);
  });
  const monthCount = resetEventsFor(platform).filter((e) => (resetLocalDate(e.t) || '').startsWith(resetMonth)).length;
  const cells = [];
  for (let i = 0; i < lead; i += 1) cells.push('<div class="reset-day is-blank"></div>');
  for (let d = 1; d <= daysInMonth; d += 1) {
    const pad = (n) => String(n).padStart(2, '0');
    const key = `${year}-${pad(month)}-${pad(d)}`;
    const rows = byDay.get(key) || [];
    const isToday = key === todayKey;
    const isSelected = key === resetDay;
    const classes = ['reset-day'];
    if (rows.length) classes.push('has-event');
    if (rows.some((e) => e.k === 'banked')) classes.push('is-banked');
    if (isToday) classes.push('is-today');
    if (isSelected) classes.push('is-selected');
    const marks = rows.length ? `<span class="reset-day-mark">${rows[0].k === 'banked' ? '重置卡' : '额度重置'}</span>` : '';
    cells.push(`<button class="${classes.join(' ')}" type="button" data-action="select-reset-day" data-day="${key}" aria-label="${key}${rows.length ? ' 有重置记录' : ' 无记录'}"><span class="reset-day-num">${d}${isToday ? '<i class="reset-today-dot"></i>' : ''}</span>${marks}</button>`);
  }
  const trailing = (7 - (cells.length % 7)) % 7;
  for (let i = 0; i < trailing; i += 1) cells.push('<div class="reset-day is-blank"></div>');
  return `
    <div class="reset-calendar">
      <div class="reset-cal-head">
        <div>
          <div class="reset-cal-title">${year} 年 ${month} 月</div>
          <div class="reset-cal-count">${monthCount ? `本月 额度重置 ${monthCount} 次` : '本月没有记录'}</div>
        </div>
        <div class="reset-cal-nav">
          <button class="reset-cal-btn" type="button" data-action="reset-month" data-delta="-1" aria-label="上个月">‹</button>
          <button class="reset-cal-btn" type="button" data-action="reset-month" data-delta="1" aria-label="下个月">›</button>
        </div>
      </div>
      <div class="reset-weekdays">${['一', '二', '三', '四', '五', '六', '日'].map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="reset-days">${cells.join('')}</div>
      <div class="reset-legend">
        <span><i class="reset-lg reset-lg-reset"></i>额度重置</span>
        <span><i class="reset-lg reset-lg-banked"></i>重置卡</span>
        <span><i class="reset-lg reset-lg-forecast"></i>已预告或推算，到账未核实</span>
      </div>
    </div>`;
}

function resetDayPanelHtml(platform) {
  const rows = resetEventsFor(platform).filter((e) => resetLocalDate(e.t) === resetDay);
  const [y, m, d] = resetDay.split('-').map(Number);
  const isToday = resetDay === resetLocalDate(new Date().toISOString());
  const title = `${m} 月 ${d} 日${isToday ? ' 今天' : ''}`;
  if (!rows.length) {
    const latest = resetEventsFor(platform)[0];
    const nearest = latest ? `最近一条相关帖子：${resetShortDate(latest.t)} ${resetLocalTime(latest.t)}` : '';
    return `
      <div class="reset-daypanel">
        <div class="reset-daypanel-head"><span class="reset-daypanel-date">${escHtml(title)}</span><span class="reset-daypanel-year">${y}</span></div>
        <div class="reset-daypanel-empty">
          <div class="reset-empty-icon">📅</div>
          <div class="reset-empty-title">这一天没有记录</div>
          ${nearest ? `<div class="reset-empty-sub">${escHtml(nearest)}</div>` : ''}
          <div class="reset-empty-hint">暂未收录这一天的重置或发卡记录。点日历上带标签的日期查看已有记录。</div>
        </div>
      </div>`;
  }
  return `
    <div class="reset-daypanel">
      <div class="reset-daypanel-head"><span class="reset-daypanel-date">${escHtml(title)}</span><span class="reset-daypanel-year">${y}</span></div>
      <div class="reset-daypanel-body">
        ${rows.map((e) => `
          <div class="reset-dayitem">
            <div class="reset-dayitem-status"><span class="reset-dot"></span>${escHtml(RESET_PLATFORM_META[platform].display)} 已确认</div>
            <div class="reset-dayitem-title">${escHtml(RESET_PLATFORM_META[platform].name)} ${e.k === 'banked' ? '重置卡发放' : '额度重置'}</div>
            <div class="reset-dayitem-meta">确认帖 ${escHtml(resetShortDate(e.t))} ${escHtml(resetLocalTime(e.t))}（发帖时间，非精确到账时间）</div>
            <div class="reset-dayitem-scope">适用范围：${escHtml(e.s || '未说明适用范围')}</div>
            ${e.e ? `<div class="reset-dayitem-meta">有效期至 ${escHtml(resetShortDate(e.e))} ${escHtml(resetLocalTime(e.e))}</div>` : ''}
            ${resetTweetCardHtml(e, platform + ':' + e.t)}
          </div>`).join('')}
      </div>
    </div>`;
}

function resetStamp(iso) {
  if (!iso) return '—';
  const date = resetLocalDate(iso);
  const time = resetLocalTime(iso);
  return date ? date + (time ? ' ' + time : '') : '—';
}

function resetSourceHtml() {
  const tail = '确认帖时间不等于你的账号到账时间。';
  if (!resetSync) {
    return `<div class="reset-source">数据来自各平台官方 X 账号公告，更新于 ${escHtml(resetStamp(resetUpdatedAt))}。${tail}</div>`;
  }
  if (resetSync.ok) {
    return `<div class="reset-source">数据来自各平台官方 X 账号公告，每 15 分钟自动同步一次，最近同步 ${escHtml(resetStamp(resetSync.syncedAt))}（${Number(resetSync.live) || 0}/${Number(resetSync.total) || 0} 个来源正常）。${tail}</div>`;
  }
  const reason = resetSync.error ? `（${escHtml(resetSync.error)}）` : '';
  return `<div class="reset-source">数据来自各平台官方 X 账号公告。自动同步暂不可用${reason}，当前显示内置快照，更新于 ${escHtml(resetStamp(resetUpdatedAt))}。${tail}</div>`;
}

function renderResets() {
  if (resetLoading) {
    $('feed').innerHTML = '<div class="reset-wrap"><div class="reset-loading">正在加载官方重置记录…</div></div>';
    return;
  }
  if (resetError) {
    $('feed').innerHTML = `<div class="reset-wrap"><div class="reset-error">${escHtml(resetError)}</div><button class="btn" type="button" data-action="reload-resets">重新加载</button></div>`;
    return;
  }
  const meta = RESET_PLATFORM_META[resetPlatform];
  $('feed').innerHTML = `
    <div class="reset-wrap">
      <div class="reset-head">
        <div class="reset-title">重置监控</div>
        <div class="reset-sub">盯着 ${escHtml(meta.owner)} 公布的 ${escHtml(meta.name)} 额度重置和重置卡发放：什么时候生效、谁能用上、原话怎么说</div>
        <div class="reset-tz">全部为北京时间 · GMT+8</div>
      </div>
      <div class="reset-tabs" role="tablist">
        ${RESET_PLATFORM_ORDER.map((id) => `
          <button class="reset-tab${id === resetPlatform ? ' is-on' : ''}" type="button" role="tab" aria-selected="${id === resetPlatform}" data-action="select-reset-platform" data-platform="${id}">${escHtml(RESET_PLATFORM_META[id].name)}</button>`).join('')}
      </div>
      ${resetLatestHtml(resetPlatform)}
      ${resetStatsHtml(resetPlatform)}
      <div class="reset-cal-headline">重置日历</div>
      <div class="reset-cal-desc">点日期查看当天的重置、发卡和原帖。</div>
      <div class="reset-cal-grid">
        ${resetCalendarHtml(resetPlatform)}
        ${resetDayPanelHtml(resetPlatform)}
      </div>
      ${resetSourceHtml()}
    </div>`;
}

async function loadResets() {
  if (resetLoading) return;
  resetLoading = true;
  resetError = '';
  renderResets();
  try {
    const response = await fetch('/api/resets', { cache: 'no-store' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    resetEvents = Array.isArray(data.events) ? data.events : [];
    resetPlatforms = data.platforms || {};
    resetUpdatedAt = data.updatedAt || '';
    resetSync = data.sync || null;
    if (!resetEvents.length) throw new Error('暂无重置记录');
    if (!resetMonth) {
      const latest = resetEventsFor(resetPlatform)[0];
      resetMonth = resetLocalDate(latest ? latest.t : new Date().toISOString()).slice(0, 7);
      resetDay = resetLocalDate(new Date().toISOString());
    }
  } catch (error) {
    resetError = '加载重置记录失败：' + (error && error.message ? error.message : String(error));
  } finally {
    resetLoading = false;
    if (currentView === 'resets') renderCurrent();
  }
}

function selectResetPlatform(platform) {
  if (!RESET_PLATFORM_META[platform]) return;
  resetPlatform = platform;
  const latest = resetEventsFor(platform)[0];
  if (latest) resetMonth = resetLocalDate(latest.t).slice(0, 7);
  renderResets();
}

function shiftResetMonth(delta) {
  const [year, month] = resetMonth.split('-').map(Number);
  const next = new Date(year, month - 1 + delta, 1);
  resetMonth = resetMonthKey(next);
  renderResets();
}

function selectResetDay(day) {
  resetDay = day;
  renderResets();
}

async function toggleResetTweet(id, key) {
  if (!id) return;
  if (resetOpenTweets.has(key)) {
    resetOpenTweets.delete(key);
    if (currentView === 'resets') renderResets();
    return;
  }
  resetOpenTweets.add(key);
  if (currentView === 'resets') renderResets();
  if (resetTweetCache.has(id)) return;
  try {
    const response = await fetch('/api/tweet?id=' + encodeURIComponent(id), { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok || data.error) throw new Error(data.error || ('HTTP ' + response.status));
    resetTweetCache.set(id, { text: data.text || '', name: data.name || '', handle: data.handle || '', avatar: data.avatar || '', error: '' });
  } catch (error) {
    resetTweetCache.set(id, { text: '', name: '', handle: '', avatar: '', error: '未能加载官方帖子原文，请点击「在 X 查看」。' });
  }
  if (currentView === 'resets') renderResets();
}

function renderCurrent() {
  syncTopControls();
  renderFilterBar();
  if (currentView === 'sources') renderSources();
  else if (currentView === 'favorites') renderFavorites();
  else if (currentView === 'resets') renderResets();
  else renderNews();
}

function syncNavHighlight(navLabel) {
  document.querySelectorAll('.nav-item[data-nav]').forEach((item) => {
    item.classList.toggle('active', item.dataset.nav === navLabel);
  });
  $('page-title').textContent = navLabel === 'AI动态' ? 'AI 动态' : navLabel;
}

function resetToFeedView() {
  currentView = 'feed';
  syncNavHighlight('AI动态');
}

function resolveRefItem(ref) {
  const parts = String(ref || '').split(':');
  const source = parts[0] === 'h' ? hotspots : visibleNews;
  return source[Number(parts[1])] || null;
}

function openHotItem(index) {
  const item = hotspots[Number(index)];
  if (!item) return;
  markRead(item, true);
  renderCurrent();
  if (item.url) window.open(item.url, '_blank', 'noopener,noreferrer');
  else showToast('该资讯暂无原文链接');
}

function openItem(index) {
  const item = visibleNews[Number(index)];
  if (!item) return;
  markRead(item, true);
  renderCurrent();
  if (item.url) window.open(item.url, '_blank', 'noopener,noreferrer');
  else showToast('该资讯暂无原文链接');
}

async function handleAiItem(ref) {
  const item = resolveRefItem(ref);
  if (!item) return;
  const key = itemKey(item);
  if (expandedAiMap.has(key)) {
    expandedAiMap.delete(key);
    renderCurrent();
    return;
  }

  if (settingsReady()) {
    expandedAiMap.set(key, '正在调用模型提炼核心结论...');
    renderCurrent();
    try {
      const prompt = `请用 1 句简洁中文（50字以内）提炼下面这条 AI 资讯的核心价值与影响：\n标题：${item.title}\n摘要：${item.desc}\n来源：${item.source}`;
      const text = await callModel(currentSettings(), prompt, 180);
      expandedAiMap.set(key, text.trim());
    } catch (err) {
      expandedAiMap.set(key, `${item.desc || item.title}（模型调用失败，已展示本地摘要）`);
    }
    renderCurrent();
    return;
  }

  const fallback = item.desc
    ? `${item.desc}（提示：在左下角「API 设置」配置密钥后可启用大模型深度提炼）`
    : `${item.title}（在左下角「API 设置」配置密钥后可启用大模型深度提炼）`;
  expandedAiMap.set(key, fallback);
  renderCurrent();
}

function openBriefModal() {
  const result = computeHotspots(allNews);
  const list = result.list.length ? result.list : allNews.slice(0, 5);
  const contentEl = $('brief-content');
  const subEl = $('brief-subtitle');
  if (!list.length) {
    contentEl.innerHTML = '<div class="source-empty">暂无可用于生成早报的资讯，请先点击刷新获取最新内容。</div>';
  } else {
    subEl.textContent = settingsReady()
      ? `基于今日高分热点自动整理 · 可点击「用模型深度总结」调用 ${getProvider(currentSettings().provider).label}`
      : '基于今日高分热点自动结构化整理 · 配置 API Key 后可启用大模型深度总结';
    contentEl.innerHTML = list.map((item, idx) => `
      <div class="brief-item">
        <div class="brief-item-head">
          <span>#${idx + 1} · ${escHtml(item.source)}</span>
          <span>评分 ${item.score === null ? '-' : item.score}</span>
        </div>
        <div class="brief-item-title">${escHtml(item.title)}</div>
        <div class="brief-item-desc">${escHtml(item.desc || hotspotReason(item))}</div>
      </div>`).join('');
  }
  $('brief-modal').style.display = 'flex';
}

function closeBriefModal() {
  $('brief-modal').style.display = 'none';
}

async function generateAiBrief() {
  if (!settingsReady()) {
    closeBriefModal();
    openSettings('使用大模型深度总结早报前，请先配置 API Key');
    return;
  }
  const result = computeHotspots(allNews);
  const list = result.list.length ? result.list : allNews.slice(0, 5);
  if (!list.length) return;

  const btn = $('brief-ai-btn');
  const contentEl = $('brief-content');
  if (btn) btn.disabled = true;
  contentEl.innerHTML = '<div class="reset-loading">正在调用大模型生成今日深度早报，请稍候…</div>';
  try {
    const context = list.map((it, i) => `${i + 1}. [${it.source}] ${it.title}：${it.desc}`).join('\n');
    const prompt = `请根据以下今日 AI 热点，生成一份简洁清晰的「今日 AI 早报」（包含 1 句今日趋势总览 + 分条核心要点，总字数 300 字以内，不要使用 markdown 代码块）：\n${context}`;
    const summary = await callModel(currentSettings(), prompt, 800);
    contentEl.innerHTML = `<div class="brief-item"><div class="brief-item-desc" style="white-space:pre-wrap;">${escHtml(summary.trim())}</div></div>`;
  } catch (err) {
    contentEl.innerHTML = `<div class="reset-error">早报生成失败：${escHtml(err && err.message ? err.message : String(err))}</div>`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

function copyBriefText() {
  const result = computeHotspots(allNews);
  const list = result.list.length ? result.list : allNews.slice(0, 5);
  const text = '【AI HOT 今日早报】\n' + list.map((it, i) => `${i + 1}. [${it.source}] ${it.title}\n   ${it.desc || ''}`).join('\n\n');
  copyToClipboard(text, '已复制今日早报');
}

function copyToClipboard(text, msg) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(msg)).catch(() => fallbackCopy(text, msg));
  } else {
    fallbackCopy(text, msg);
  }
}

function fallbackCopy(text, msg) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast(msg);
  } catch (_) {
    showToast('复制失败，请手动复制');
  }
  document.body.removeChild(ta);
}

// ---------- 模型配置与抓取（完整保留） ----------
let settings = { provider: 'deepseek', baseUrl: '', model: '', apiKey: '' };

function getProvider(id) {
  return MODEL_PROVIDERS.find((item) => item.id === id)
    || MODEL_PROVIDERS.find((item) => item.id === 'deepseek')
    || MODEL_PROVIDERS[MODEL_PROVIDERS.length - 1];
}

function normalizeBaseUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function currentSettings() {
  return {
    provider: getProvider(settings.provider).id,
    baseUrl: normalizeBaseUrl(settings.baseUrl),
    model: String(settings.model || '').trim(),
    apiKey: String(settings.apiKey || '').trim(),
  };
}

function settingsReady() {
  const value = currentSettings();
  return Boolean(value.apiKey && value.baseUrl && value.model);
}

function syncApiDot() {
  const dot = $('api-dot');
  if (dot) {
    dot.classList.toggle('ready', settingsReady());
    dot.title = settingsReady() ? '已配置模型 API' : '未配置模型 API';
  }
}

function buildPrompt(dateStr) {
  return `今天是${dateStr}。请使用联网搜索，找出今天最新的 AI 热点资讯，涵盖大模型发布、AI 产品更新、研究突破、开源项目等。

返回一个 JSON 数组，包含 10 条资讯，每条格式如下：
{
  "title": "中文标题，简洁有力",
  "desc": "中文简介，60 字以内",
  "source": "来源网站或媒体名称",
  "url": "原文完整链接；无法确认则留空字符串",
  "publishedAt": "原文发布时间，ISO 8601 格式；无法确认则留空字符串",
  "tags": ["标签1","标签2"],
  "reason": "推荐理由，20 字以内，中文",
  "score": 60 到 99 之间的整数
}

tags 只能从以下值中选择：Agent、产品更新、大模型、具身智能、开源、研究、工具、搜索。
不要编造资讯或链接；无法确认发布时间时 publishedAt 留空。
只返回纯 JSON 数组，不要 markdown 代码块或任何多余文字。`;
}

function buildRequest(value, prompt, maxTokens = MODEL_MAX_TOKENS) {
  const provider = getProvider(value.provider);
  const base = value.baseUrl.replace(/\/+$/, '');
  if (provider.protocol === 'anthropic') {
    return {
      url: `${base}/messages`,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': value.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: {
        model: value.model,
        max_tokens: maxTokens,
        tools: [{
          type: 'web_search_20250305',
          name: 'web_search',
          allowed_callers: ['direct'],
          max_uses: 5,
        }],
        messages: [{ role: 'user', content: prompt }],
      },
    };
  }
  return {
    url: `${base}/chat/completions`,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${value.apiKey}`,
    },
    body: {
      model: value.model,
      max_tokens: maxTokens,
      temperature: 0.3,
      messages: [
        { role: 'system', content: '你是 AI 热点资讯编辑。若模型支持联网搜索，请优先检索最新资讯；否则基于已知信息生成，并保证输出为纯 JSON 数组。' },
        { role: 'user', content: prompt },
      ],
    },
  };
}

function extractModelText(protocol, data) {
  if (protocol === 'anthropic') {
    return (Array.isArray(data && data.content) ? data.content : [])
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('');
  }
  const choices = data && Array.isArray(data.choices) ? data.choices : [];
  return choices
    .map((choice) => choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : '')
    .join('');
}

async function callModel(value, prompt, maxTokens) {
  const provider = getProvider(value.provider);
  const request = buildRequest(value, prompt, maxTokens);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  try {
    const response = await fetch(request.url, {
      method: 'POST',
      signal: controller.signal,
      headers: request.headers,
      body: JSON.stringify(request.body),
    });
    let data = null;
    try { data = await response.json(); } catch (_) { /* use status only */ }
    if (!response.ok) {
      const apiMessage = data && data.error && typeof data.error.message === 'string'
        ? data.error.message
        : (data && typeof data.message === 'string' ? data.message : '');
      throw new Error(`API 返回 ${response.status}${apiMessage ? '：' + apiMessage : ''}`);
    }
    const text = extractModelText(provider.protocol, data);
    if (!text.trim()) throw new Error('API 响应中没有可解析的文本内容');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function dedupePublicItems(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = String(item.url || '').trim().toLowerCase()
      || String(item.title || '').trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function loadPublicNews(options) {
  if (loading) return;
  const opts = options || {};
  const keepSourcesView = Boolean(opts.keepView && (currentView === 'sources' || currentView === 'resets'));
  loading = true;
  const button = $('refresh-btn');
  if (button) {
    button.disabled = true;
    button.classList.add('spinning');
  }
  setUpdateLabel('联网抓取中...');
  renderState('正在加载公开资讯...', '正在从内置官网与公开 RSS 源获取最新 AI 资讯');

  try {
    const requests = PUBLIC_FEEDS.map((feed) => ({
      name: feed.name,
      url: `/api/rss?name=${encodeURIComponent(feed.id)}&t=${Date.now()}`,
    })).concat(customSources.filter((source) => source.enabled).map((source) => ({
      name: source.name,
      url: `/api/rss?url=${encodeURIComponent(source.url)}&label=${encodeURIComponent(source.name)}&t=${Date.now()}`,
    })));
    const results = await Promise.allSettled(requests.map(async (feed) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch(feed.url, { cache: 'no-store', signal: controller.signal });
        let data = null;
        try { data = await response.json(); } catch (_) { /* use status only */ }
        if (!response.ok) {
          const detail = data && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`;
          throw new Error(`${feed.name}: ${detail}`);
        }
        return data && Array.isArray(data.items) ? data.items : [];
      } finally {
        clearTimeout(timer);
      }
    }));
    const items = [];
    const errors = [];
    results.forEach((result) => {
      if (result.status === 'fulfilled') items.push(...result.value);
      else errors.push(result.reason && result.reason.message ? result.reason.message : String(result.reason));
    });
    const ranked = dedupePublicItems(items).sort((a, b) => {
      const da = new Date(a.publishedAt || 0).getTime() || 0;
      const db = new Date(b.publishedAt || 0).getTime() || 0;
      return db - da;
    });
    if (!ranked.length) throw new Error(`公开资讯源暂无可用内容${errors.length ? '：' + errors.slice(0, 2).join('；') : ''}`);

    const normalized = normalizeNews(ranked);
    if (!normalized.length) throw new Error('公开资讯字段校验失败');
    allNews = normalized.slice(0, 80);
    expandedDates.clear();
    visibleNews = allNews.slice();
    lastFetchedAt = new Date();
    setUpdateLabel('更新于 ' + lastFetchedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    if (currentView === 'resets') {
      renderResets();
    } else if (keepSourcesView) {
      renderCurrent();
    } else {
      resetToFeedView();
      renderCurrent();
    }
  } catch (error) {
    showError('公开资讯加载失败', error && error.message ? error.message : String(error), false);
  } finally {
    loading = false;
    if (button) {
      button.disabled = false;
      button.classList.remove('spinning');
    }
  }
}

async function loadNews() {
  if (loading) return;
  if (!settingsReady()) { openSettings('请先配置模型 API'); return; }

  loading = true;
  const value = currentSettings();
  const button = $('refresh-btn');
  if (button) {
    button.disabled = true;
    button.classList.add('spinning');
  }
  setUpdateLabel('AI 生成中...');
  renderState('正在抓取最新 AI 资讯...', `正在通过 ${getProvider(value.provider).label} 获取资讯，请稍候`);

  try {
    const dateStr = new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
    const text = await callModel(value, buildPrompt(dateStr));
    const items = normalizeNews(parseModelText(text));
    if (!items.length) throw new Error('未解析到有效资讯');

    allNews = items;
    expandedDates.clear();
    resetToFeedView();
    lastFetchedAt = new Date();
    setUpdateLabel('更新于 ' + lastFetchedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    renderCurrent();
  } catch (error) {
    console.error('[ai-hot-news]', error);
    const message = error && error.message ? String(error.message) : String(error);
    const aborted = error && error.name === 'AbortError';
    const keyIssue = /401|403|invalid x-api-key|authentication|unauthorized|api key/i.test(message);
    if (keyIssue) {
      settings.apiKey = '';
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_) { /* no-op */ }
      $('api-key-input').value = '';
      $('api-key-error').textContent = 'API Key 无效或没有权限，请重新输入。';
      openSettings('API Key 已失效');
    }
    showError(
      aborted ? '请求超时' : keyIssue ? 'API Key 无效' : '获取资讯失败',
      aborted ? `超过 ${MODEL_TIMEOUT_MS / 1000} 秒未响应，请检查网络后重试。` : keyIssue ? '已清除本机保存的 Key，请在设置中重新填写。' : message,
      keyIssue
    );
  } finally {
    loading = false;
    if (button) {
      button.disabled = false;
      button.classList.remove('spinning');
    }
  }
}

function loadSettings() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (_) { raw = null; }
  if (!raw) {
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) raw = { provider: 'anthropic', apiKey: legacy };
  }
  const provider = getProvider(raw && raw.provider);
  settings = {
    provider: provider.id,
    baseUrl: raw && raw.baseUrl ? raw.baseUrl : provider.baseUrl,
    model: raw && raw.model ? raw.model : provider.model,
    apiKey: raw && raw.apiKey ? raw.apiKey : '',
  };
  try { localStorage.removeItem(LEGACY_STORAGE_KEY); } catch (_) { /* no-op */ }
  syncApiDot();
}

function persistSettings() {
  settings = currentSettings();
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_) { /* no-op */ }
  syncApiDot();
}

function fillSettingsForm() {
  loadSettings();
  const providerSelect = $('provider-select');
  if (!providerSelect) return;
  providerSelect.value = settings.provider;
  $('base-url-input').value = settings.baseUrl;
  $('model-input').value = settings.model;
  $('api-key-input').value = settings.apiKey;
  $('api-key-error').textContent = '';
}

function applyProviderPreset(providerId) {
  const provider = getProvider(providerId);
  $('base-url-input').value = provider.baseUrl;
  $('model-input').value = provider.model;
  $('api-key-input').placeholder = provider.keyHint;
  $('api-key-error').textContent = '';
}

function openSettings(message) {
  fillSettingsForm();
  if (message) $('api-key-error').textContent = message;
  $('settings-modal').style.display = 'flex';
}

function closeSettings() {
  $('settings-modal').style.display = 'none';
}

function readSettingsForm() {
  return {
    provider: $('provider-select').value,
    baseUrl: $('base-url-input').value,
    model: $('model-input').value,
    apiKey: $('api-key-input').value.trim(),
  };
}

function saveSettings() {
  settings = readSettingsForm();
  persistSettings();
  closeSettings();
  showToast('API 设置已保存');
  loadPublicNews();
}

function requireApiKey() {
  if (!$('api-key-input').value.trim()) {
    $('api-key-error').textContent = '使用 AI 生成前请先填写 API Key';
    return false;
  }
  return true;
}

function aiGenerate() {
  if (!requireApiKey()) return;
  settings = readSettingsForm();
  persistSettings();
  closeSettings();
  loadNews();
}

async function testSettings() {
  const draft = readSettingsForm();
  if (!requireApiKey()) return;
  if (!normalizeBaseUrl(draft.baseUrl) || !String(draft.model).trim()) {
    $('api-key-error').textContent = '请先填写 API Key、Base URL 和模型';
    return;
  }
  const value = {
    provider: draft.provider,
    baseUrl: normalizeBaseUrl(draft.baseUrl),
    model: String(draft.model).trim(),
    apiKey: draft.apiKey.trim(),
  };
  $('api-key-error').style.color = 'var(--text3)';
  $('api-key-error').textContent = '正在测试连接...';
  try {
    await callModel(value, '请只回复 OK。', 16);
    $('api-key-error').textContent = '连接成功';
  } catch (error) {
    $('api-key-error').style.color = '#f09595';
    $('api-key-error').textContent = `连接失败：${error && error.message ? error.message : String(error)}`;
  } finally {
    setTimeout(() => { $('api-key-error').style.color = ''; }, 3000);
  }
}

function toggleSidebar(forceOpen) {
  const sidebar = $('sidebar');
  const backdrop = $('sidebar-backdrop');
  const open = typeof forceOpen === 'boolean' ? forceOpen : !sidebar.classList.contains('open');
  sidebar.classList.toggle('open', open);
  if (backdrop) backdrop.classList.toggle('open', open);
}

function handleNav(element) {
  const targetNav = element.dataset.nav;
  syncNavHighlight(targetNav);
  toggleSidebar(false);

  if (targetNav === '收藏') {
    currentView = 'favorites';
    activeFilter = '全部';
    renderCurrent();
    return;
  }

  if (targetNav === '信源') {
    currentView = 'sources';
    activeSourceFilter = '全部';
    renderCurrent();
    return;
  }

  if (targetNav === '重置监控') {
    currentView = 'resets';
    if (!resetEvents.length && !resetLoading) loadResets();
    else renderCurrent();
    return;
  }

  currentView = 'feed';
  activeFilter = '全部';
  renderCurrent();
}

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  if (target.id === 'sidebar-backdrop') { toggleSidebar(false); return; }

  const favElement = target.closest('[data-fav]');
  if (favElement) {
    event.preventDefault();
    event.stopPropagation();
    toggleFavorite(favElement.dataset.fav);
    return;
  }

  const actionElement = target.closest('[data-action]');
  if (actionElement) {
    event.stopPropagation();
    switch (actionElement.dataset.action) {
      case 'open-settings': toggleSidebar(false); openSettings(); return;
      case 'close-settings': closeSettings(); return;
      case 'save-settings': saveSettings(); return;
      case 'ai-generate': aiGenerate(); return;
      case 'test-settings': testSettings(); return;
      case 'open-brief': openBriefModal(); return;
      case 'close-brief': closeBriefModal(); return;
      case 'copy-brief': copyBriefText(); return;
      case 'generate-ai-brief': generateAiBrief(); return;
      case 'refresh': loadPublicNews(); return;
      case 'toggle-sidebar': toggleSidebar(); return;
      case 'toggle-collapse': toggleSidebarCollapse(); return;
      case 'toggle-theme': toggleTheme(); return;
      case 'set-feed-mode':
        feedMode = actionElement.dataset.mode === 'all' ? 'all' : 'curated';
        renderCurrent();
        return;
      case 'clear-search':
        searchQuery = '';
        if ($('search-input')) $('search-input').value = '';
        if ($('search-clear')) $('search-clear').classList.remove('visible');
        renderCurrent();
        return;
      case 'expand-all-dates': expandAllDates(true); return;
      case 'collapse-all-dates': expandAllDates(false); return;
      case 'toggle-date': toggleDate(actionElement.dataset.date); return;
      case 'ai-item': handleAiItem(actionElement.dataset.ref); return;
      case 'toggle-read': {
        const item = resolveRefItem(actionElement.dataset.ref);
        if (item) {
          markRead(item, !isRead(item));
          renderCurrent();
        }
        return;
      }
      case 'copy-item': {
        const item = resolveRefItem(actionElement.dataset.ref);
        if (item) copyToClipboard(`${item.title} ${item.url || ''}`.trim(), '已复制标题与链接');
        return;
      }
      case 'toggle-source': toggleSource(actionElement.dataset.sourceId); return;
      case 'remove-source': removeSource(actionElement.dataset.sourceId); return;
      case 'select-reset-platform': selectResetPlatform(actionElement.dataset.platform); return;
      case 'select-reset-day': selectResetDay(actionElement.dataset.day); return;
      case 'reset-month': shiftResetMonth(Number(actionElement.dataset.delta)); return;
      case 'toggle-tweet': toggleResetTweet(actionElement.dataset.tweetId, actionElement.dataset.tweetKey); return;
      case 'reload-resets': loadResets(); return;
      default: break;
    }
  }

  if (target.id === 'settings-modal') { closeSettings(); return; }
  if (target.id === 'brief-modal') { closeBriefModal(); return; }

  const navElement = target.closest('[data-nav]');
  if (navElement) { handleNav(navElement); return; }

  const filterElement = target.closest('[data-filter]');
  if (filterElement) {
    activeFilter = filterElement.dataset.filter;
    renderCurrent();
    return;
  }

  const sourceFilterElement = target.closest('[data-source-filter]');
  if (sourceFilterElement) {
    activeSourceFilter = sourceFilterElement.dataset.sourceFilter;
    renderCurrent();
    return;
  }

  const hotElement = target.closest('[data-hot]');
  if (hotElement) { openHotItem(Number(hotElement.dataset.hot)); return; }

  const cardElement = target.closest('[data-index]');
  if (cardElement) openItem(cardElement.dataset.index);
});

document.addEventListener('input', (event) => {
  if (event.target && event.target.id === 'search-input') {
    searchQuery = event.target.value;
    const clearBtn = $('search-clear');
    if (clearBtn) clearBtn.classList.toggle('visible', Boolean(searchQuery));
    renderCurrent();
  }
});

document.addEventListener('change', (event) => {
  if (event.target && event.target.id === 'provider-select') {
    applyProviderPreset(event.target.value);
    return;
  }
  if (event.target && event.target.id === 'sort-select') {
    sortBy = event.target.value === 'score' ? 'score' : 'time';
    renderCurrent();
  }
});

document.addEventListener('submit', (event) => {
  if (event.target && event.target.id === 'source-form') {
    event.preventDefault();
    addSource();
  }
});

document.addEventListener('keydown', (event) => {
  const active = document.activeElement;
  if (event.key === 'Escape') {
    if ($('settings-modal').style.display === 'flex') closeSettings();
    if ($('brief-modal').style.display === 'flex') closeBriefModal();
    toggleSidebar(false);
    return;
  }
  if (!active) return;
  if ((active.id === 'api-key-input' || active.id === 'model-input' || active.id === 'base-url-input') && event.key === 'Enter') {
    saveSettings();
    return;
  }
  if ((event.key === 'Enter' || event.key === ' ') && active.matches('[data-index], [data-nav], [data-action], [data-hot]')) {
    event.preventDefault();
    active.click();
  }
});

document.addEventListener('DOMContentLoaded', () => {
  loadTheme();
  loadSidebarCollapsed();
  loadSettings();
  loadFavorites();
  loadReadSet();
  loadCustomSources();
  updateFavCount();
  updateSourceCount();
  closeSettings();
  closeBriefModal();
  syncTopControls();
  renderFilterBar();
  loadPublicNews();
});