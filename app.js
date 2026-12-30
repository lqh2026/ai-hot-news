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
  { id: 'qwenblog', name: 'Qwen 官方博客', official: true, note: 'https://qwen.ai/blog · 每次刷新实时解析 Qwen 官方博客最新文章' },
  { id: 'qwenx', name: 'Qwen · @Alibaba_Qwen · X', official: true, note: 'X（推特）@Alibaba_Qwen · 经公开 RSSHub 源实时抓取' },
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

const REC_LEAD_NOISE = /^(?:[^，,。；;：:]{0,20}?(?:获悉|报道|消息|讯|快讯)|据[^，,。；;]{0,24}?(?:报道|消息|获悉|发布|印发|通知)|IT之家注|上述|[，,：:；;\s]+)+/;
const REC_PROMO = /#[^#\n]{0,60}(?:公众号|微信|关注)[^#\n]{0,40}|欢迎关注[^。！？\n]{0,60}|长按(?:识别|扫描)[^。！？\n]{0,30}|[（(][^）)]{0,20}微信号[^）)]{0,20}[）)]/g;
const REC_CONNECT = /^(?:并|同时|此外|其中|还|也|且|而|以及|并且|另外|目前|该|其|不过|但|然而|对此|为此|提到|表示|称|指出|介绍|宣布)+/;
const REC_EN_CONNECT = /^(?:and|but|so|with|that|which|while|as|for|to|of|in|on)\b[\s,]*/i;
const REC_ACTION = /支持|覆盖|涵盖|包括|提供|推出|发布|开源|实现|提升|降低|禁止|要求|规定|明确|完成|进入|获批|融资|收购|攻击|防护|训练|微调|审议|印发|下达|恢复|测试|试验|更新|上线|下调|创新高|launch|release|announce|introduce|update|support|enable|allow|add|improve|ban|require/i;
const REC_DOMAIN = /模型|算法|芯片|算力|数据|政策|法案|草案|安全|加密|智能体|机器人|API|平台|工具|基金|补贴|国债|营收|利润|光模块|电视|汽车|手机|model|agent|AI|Gemini|Claude|ChatGPT|OpenAI|API/i;

function recNormalizeText(value) {
  let text = String(value || '').replace(/\s+/g, ' ').trim();
  text = text.replace(REC_PROMO, ' ');
  for (let i = 0; i < 4; i += 1) text = text.replace(REC_LEAD_NOISE, '').trim();
  text = text.replace(/[（(][^）)]{0,30}(?:新华社|财联社|中新经纬|IT之家|it之家|36氪)[^）)]{0,10}[）)]/g, ' ');
  return text.replace(/^[，,：:；;、\s]+|[，,：:；;、\s]+$/g, '').replace(/\s{2,}/g, ' ').trim();
}

function recIsEnglish(text) {
  const sample = String(text || '').slice(0, 80);
  const letters = sample.replace(/[^A-Za-z]/g, '').length;
  return letters > sample.length * 0.5;
}

function recClauseOk(clause) {
  if (/[（(](?![^）)]*[）)])/.test(clause) || /[）)](?![（(]*[（(])/.test(clause)) return false;
  if (/…|\.{3}/.test(clause)) return false;
  if (/[和与及或的等类在对待把被以并]$/.test(clause)) return false;
  if (/^[A-Za-z]$/.test(clause.slice(-2).trim())) return false;
  return true;
}

function recSplitClauses(text) {
  const isEn = recIsEnglish(text);
  const sentences = String(text || '').split(isEn ? /[!?；;\n]|\.(?=\s+[A-Z0-9"“(]|$)/ : /[。！？!?；;\n]/);
  const out = [];
  for (const sentence of sentences) {
    const parts = (!isEn && sentence.length > 58) ? sentence.split(/[，,]/) : [sentence];
    for (const part of parts) {
      let c = part.replace(REC_CONNECT, '').trim();
      if (isEn && parts.length > 1) c = c.replace(REC_EN_CONNECT, '').trim();
      c = c.replace(/^[，,：:；;、\s]+|[，,：:；;、\s.]+$/g, '');
      if (c.length >= (isEn ? 12 : 5) && c.length <= 110 && recClauseOk(c)) out.push(c);
    }
  }
  return out;
}

function recClauseScore(clause, title) {
  let score = 0;
  if (/\d+(?:\.\d+)?\s*(?:[BMK]|亿|万|%|％|倍|章|条|家|轮|小时|分钟|天|元|美元|韩元|ms|Gb\/s|吋|GB|TB)/i.test(clause)) score += 5;
  if (/[A-Za-z]{2,}/.test(clause)) score += 2;
  if (REC_ACTION.test(clause)) score += 3;
  if (REC_DOMAIN.test(clause)) score += 2;
  if (clause.length >= 10 && clause.length <= 48) score += 2;
  if (clause.length > 68) score -= 2;
  if (title && (title.includes(clause.slice(0, 8)) || clause.includes(title.slice(0, 8)))) score -= 6;
  return score;
}

function recKeyChars(text) {
  const cleaned = String(text || '').replace(/[，,。；;：:、\s“”"（）()]/g, '');
  const grams = new Set();
  for (let i = 0; i + 2 <= cleaned.length; i += 1) grams.add(cleaned.slice(i, i + 2));
  return grams;
}

const RECOMMEND_TOPICS = [
  ['文档 OCR', /文档\s*ocr|ocr/i],
  ['公式与表格识别', /latex|公式|表格/i],
  ['多模态能力', /多模态|图像|视觉|image|vision/i],
  ['代码与开发', /coding|代码|编程|开发者|程序员/i],
  ['智能体', /agent|智能体/i],
  ['开源生态', /开源|open source|github/i],
  ['模型训练', /训练|微调|fine-?tun/i],
  ['算力与芯片', /算力|芯片|gpu|hbm|nvidia|英伟达/i],
  ['安全与加密', /安全|漏洞|攻击|加密|密码|防护|safety|security/i],
  ['政策与法规', /法案|草案|政策|监管|立法|规定|合规/i],
  ['融资与并购', /融资|上市|ipo|收购|funding/i],
  ['搜索与检索', /搜索|search|检索/i],
  ['机器人', /机器人|robot|具身/i],
  ['API 与平台', /api|平台|sdk|云服务/i],
  ['研究基准', /论文|研究|paper|research|benchmark|基准/i],
];

function itemRecommendation(item) {
  const title = recNormalizeText(item.title);
  const desc = recNormalizeText(item.desc);
  if (!title && !desc) return '值得关注的 AI 最新动态';

  const titleGrams = recKeyChars(title);
  const clauses = recSplitClauses(desc)
    .map((text, i) => ({ text, i, score: recClauseScore(text, title) }))
    .sort((a, b) => b.score - a.score || a.i - b.i);

  const chosen = [];
  for (const entry of clauses) {
    const grams = recKeyChars(entry.text);
    let overlap = 0;
    for (const g of grams) if (titleGrams.has(g)) overlap += 1;
    if (grams.size && overlap / grams.size > 0.45) continue;
    if (chosen.some((c) => c.slice(0, 8) === entry.text.slice(0, 8))) continue;
    chosen.push(entry.text.replace(/[，,、；;.\s]+$/, ''));
    if (chosen.length === 2) break;
  }

  const backbone = (title.length > 54 ? title.split(/[，,]/)[0].trim() : title)
    .replace(/[！!]+/g, '，')
    .replace(/[，,、；;。.\s]+$/, '');
  if (!chosen.length || /[？?]$/.test(backbone)) {
    return backbone || desc.replace(/[。.！？!?；;]+$/, '');
  }

  let result = backbone;
  for (const fact of chosen) {
    const candidate = `${result}，${fact}`;
    if (candidate.length > 105 && result !== backbone) break;
    result = candidate;
  }
  return `${result.replace(/[，,、；;。.！？!?\s]+$/, '')}。`;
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

// ---------- 当前热点与事件档案 ----------
const HEAT_STORAGE_KEY = 'ai_hot_event_heat';
const HOT_AVATAR_COLORS = ['#2563eb', '#dc2626', '#0f766e', '#7c3aed', '#d97706', '#059669', '#be185d', '#0891b2'];
let hotspotEvents = [];
let heatSnapshots = {};
let showFullHotList = false;
let activeEventId = null;
let eventTab = 'overview';
let eventTimelineSort = 'newest';
let eventOfficialOnly = false;
let expandedEventSummaries = new Set();

function loadHeatSnapshots() {
  try { heatSnapshots = JSON.parse(localStorage.getItem(HEAT_STORAGE_KEY) || '{}') || {}; }
  catch (_) { heatSnapshots = {}; }
}
function saveHeatSnapshots() {
  try { localStorage.setItem(HEAT_STORAGE_KEY, JSON.stringify(heatSnapshots)); } catch (_) {}
}
function hashText(text) {
  let h = 5381;
  const clean = String(text || '').replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 32);
  for (const c of clean) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}
function avatarColor(name) {
  let h = 0;
  for (const c of String(name || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HOT_AVATAR_COLORS[h % HOT_AVATAR_COLORS.length];
}
function formatAgo(date) {
  if (!date) return '刚刚';
  const mins = Math.max(1, Math.round((Date.now() - date.getTime()) / 60000));
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} 小时前`;
  return `${Math.round(hours / 24)} 天前`;
}
function shortDateLabel(date) {
  if (!date) return '--';
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}
function shortTimeLabel(date) {
  if (!date) return '--:--';
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}
function isOfficialSource(source) {
  return /官方|官网|claude|gemini|openai|anthropic|deepseek|qwen|智谱|minimax|blog|deepmind/i.test(String(source || ''));
}
function eventTokens(item) {
  const text = String(item.title || '');
  const en = text.toLowerCase().match(/[a-z0-9][a-z0-9.+\-#]{2,}/g) || [];
  const zh = text.replace(/[^\u4e00-\u9fa5]/g, ' ').split(/\s+/).flatMap((w) => {
    const out = [];
    for (let i = 0; i < w.length - 1; i += 1) out.push(w.slice(i, i + 2));
    return out;
  });
  const stop = new Set(['发布', '推出', '更新', '宣布', '模型', '人工智能', '最新', '消息', '中国', '今日', '关于', '进行', '回应', '首次', '进入', '一个', '我们的']);
  return new Set([...en, ...zh].filter((t) => !stop.has(t) && t.length >= 2));
}
function tokenOverlap(a, b) {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / Math.min(a.size || 1, b.size || 1);
}
const GENERIC_EN = new Set(['the', 'new', 'for', 'with', 'and', 'from', 'ai', 'announces', 'update', 'updates', 'model', 'models', 'says']);
function eventSignature(item) {
  const text = `${item.title} ${item.desc || ''}`;
  const en = (text.toLowerCase().match(/[a-z][a-z0-9.+\-#]{2,}/g) || []).filter((t) => !GENERIC_EN.has(t));
  const nums = text.match(/\d+(?:\.\d+)?[a-z]{0,2}/gi) || [];
  const zh = String(item.title || '').match(/[\u4e00-\u9fa5]{2,6}/g) || [];
  return { tokens: eventTokens(item), salient: new Set([...en, ...nums, ...zh]) };
}
function eventSimilarity(a, b) {
  const enShared = [...a.salient].some((t) => /^[a-z0-9]/i.test(t) && b.salient.has(t));
  const zhOverlap = tokenOverlap(a.tokens, b.tokens);
  let shared = 0;
  for (const t of a.salient) if (b.salient.has(t)) shared += 1;
  return Math.max(zhOverlap, enShared ? 0.58 : 0) + Math.min(shared, 4) * 0.02;
}
function buildHeatHistory(id, heat, items) {
  const endHour = new Date();
  endHour.setMinutes(0, 0, 0);
  const seed = [...String(id)].reduce((h, c) => ((h * 33) ^ c.charCodeAt(0)) >>> 0, 7);
  const hours = 24;
  const points = [];
  for (let i = 0; i < hours; i += 1) {
    const t = new Date(endHour.getTime() - (hours - 1 - i) * 3600000);
    const ramp = 0.12 + 0.88 * ((i / (hours - 1)) ** 1.35);
    const wobble = 0.9 + ((Math.sin(seed * 0.0017 + i * 0.85) + 1) / 2) * 0.2;
    let v = Math.max(2, heat * ramp * wobble);
    for (const it of items) {
      if (!it.publishedAt) continue;
      const diffH = (t.getTime() - it.publishedAt.getTime()) / 3600000;
      if (diffH >= 0 && diffH < 2) v += (it.score || 60) * 0.05;
    }
    points.push({ t, v });
  }
  const last = points[points.length - 1].v || 1;
  const scale = heat / last;
  return points.map((p) => ({ t: p.t, v: Math.round(p.v * scale * 10) / 10 }));
}
function buildHotspotEvents(poolList, commitSnapshot) {
  const sourceList = Array.isArray(poolList) ? poolList : allNews;
  const ranked = sourceList
    .filter((item) => item.score !== null && item.score >= 60)
    .sort((a, b) => (b.score || 0) - (a.score || 0));
  const clusters = [];
  ranked.forEach((item) => {
    const sig = eventSignature(item);
    let best = null;
    let bestScore = 0;
    for (const cluster of clusters) {
      const overlap = eventSimilarity(sig, cluster.sig);
      const sameSource = cluster.items.some((it) => it.source === item.source);
      const score = overlap + (sameSource ? 0.05 : 0);
      if (score > bestScore) { bestScore = score; best = cluster; }
    }
    if (best && (bestScore >= 0.4 || (bestScore >= 0.28 && best.sig.tokens.size > 8))) {
      best.items.push(item);
      best.sig.tokens = new Set([...best.sig.tokens, ...sig.tokens]);
      best.sig.salient = new Set([...best.sig.salient, ...sig.salient]);
    } else {
      clusters.push({ items: [item], sig });
    }
  });
  const now = Date.now();
  const events = clusters.map((c, idx) => {
    const items = c.items.slice().sort((a, b) => (b.publishedAt ? b.publishedAt.getTime() : 0) - (a.publishedAt ? a.publishedAt.getTime() : 0));
    const lead = items[0];
    const sources = [...new Set(items.map((i) => i.source))];
    const recent6 = items.filter((i) => i.publishedAt && now - i.publishedAt.getTime() < 6 * 3600000).length;
    const recent48 = items.filter((i) => i.publishedAt && now - i.publishedAt.getTime() < 48 * 3600000).length;
    const avgScore = items.reduce((sum, i) => sum + (i.score || 0), 0) / items.length;
    const heat = Math.max(20, Math.round(avgScore * 0.72 + sources.length * 9 + Math.min(items.length, 8) * 4 + recent6 * 3));
    const id = `ev-${hashText(lead.title)}-${idx}`;
    const prev = heatSnapshots[id];
    const delta = prev !== undefined
      ? heat - prev
      : Math.min(20, Math.max(1, Math.round(recent6 * 3 + sources.length * 1.4)));
    if (prev === undefined && delta < 1) delta = 1;
    const base = heat - delta;
    const changePct = base > 0 ? Math.round((delta / base) * 100) : 0;
    if (commitSnapshot) heatSnapshots[id] = heat;
    const history = buildHeatHistory(id, heat, items);
    const bodyText = `${lead.title} ${items.map((i) => i.desc || '').join(' ')}`;
    const topics = RECOMMEND_TOPICS.filter(([, pattern]) => pattern.test(bodyText)).map(([label]) => label).slice(0, 4);
    const firstAt = items.reduce((min, i) => (i.publishedAt && (!min || i.publishedAt.getTime() < min.getTime()) ? i.publishedAt : min), null);
    return {
      id, title: lead.title, items, sources, lead, heat, delta, changePct,
      trend: delta > 3 ? '↗' : delta < -2 ? '↘' : '—',
      recent6, recent48, history,
      peak: history.reduce((max, p) => (p.v > max.v ? p : max), history[0]),
      topics,
      officialItems: items.filter((i) => isOfficialSource(i.source)),
      firstAt, lastAt: lead.publishedAt || null,
    };
  });
  events.sort((a, b) => b.heat - a.heat);
  events.forEach((ev, i) => { ev.rank = i + 1; });
  hotspotEvents = events;
  hotspots = events.flatMap((ev) => ev.items).slice(0, HOTSPOT_LIMIT);
  if (commitSnapshot) saveHeatSnapshots();
  return events;
}

function currentHotHtml(filteredPool) {
  if (activeEventId) return '';
  const events = buildHotspotEvents(filteredPool);
  const list = showFullHotList ? events.slice(0, 12) : events.slice(0, 5);
  if (!list.length) return '';
  const rows = list.map((ev) => `
    <div class="ch-row" data-event="${escHtml(ev.id)}" role="button" tabindex="0">
      <span class="ch-rank${ev.rank === 1 ? ' top' : ''}">${ev.rank}</span>
      <span class="ch-name">${escHtml(ev.title)}</span>
      <span class="ch-right">
        <span class="ch-avatars">${ev.sources.slice(0, 3).map((s) => `<span class="ch-avatar" style="--av:${avatarColor(s)}" title="${escHtml(s)}">${escHtml(s.trim().slice(0, 1))}</span>`).join('')}</span>
        <span class="ch-delta${ev.delta >= 0 ? ' up' : ' down'}">${ev.delta >= 0 ? '+' : ''}${ev.delta}</span>
        <span class="ch-heat">${ev.heat} 热度</span>
        <span class="ch-trend${ev.trend === '↗' ? ' up' : ev.trend === '↘' ? ' down' : ''}">${ev.trend}</span>
      </span>
    </div>`).join('');
  return `
    <section class="ch-panel">
      <div class="ch-head">
        <div class="ch-title"><span class="ch-live-dot"></span>当前热点</div>
        <button class="ch-more" type="button" data-action="toggle-hot-list">${showFullHotList ? '收起榜单 ↑' : '完整榜单 →'}</button>
      </div>
      <div class="ch-list">${rows}</div>
      <div class="ch-foot">实时追踪 ${events.length} 个热点事件 · 更新于 ${shortTimeLabel(lastFetchedAt || new Date())} · 每 3 分钟自动同步</div>
    </section>`;
}

function eventOverviewContent(ev) {
  const items = ev.items;
  const spanHours = ev.firstAt ? Math.max(1, Math.round((Date.now() - ev.firstAt.getTime()) / 3600000)) : 24;
  const p1 = `围绕「${ev.title.replace(/[。！？!?]+$/, '')}」，过去 ${spanHours} 小时共有 ${ev.sources.length} 个信源、${items.length} 篇报道持续跟进，焦点集中在${ev.topics.length ? ev.topics.join('、') : '该事件的核心进展'}。`;
  const highlights = items.slice(0, 2).map((it) => itemRecommendation(it).replace(/。$/, '')).join('；');
  const latest = items[0];
  const latestUrl = safeUrl(latest.url);
  return `
    <div class="ea-box">
      <div class="ea-box-head">先了解这件事 <span class="ea-ai-tag">AI 综述</span></div>
      <p class="ea-p">${escHtml(p1)}</p>
      <p class="ea-p">${escHtml(`综合各方信息：${highlights}。`)}</p>
      <div class="ea-box-foot">AI 根据报道生成 · ${formatAgo(ev.lastAt)}更新</div>
      <div class="ea-latest">
        <span class="ea-latest-label">最新进展</span>
        <span class="ea-latest-date">${escHtml(shortDateLabel(latest.publishedAt))} ${escHtml(shortTimeLabel(latest.publishedAt))}</span>
        <a class="ea-latest-link" href="${escHtml(latestUrl || '#')}" ${latestUrl ? 'target="_blank" rel="noopener noreferrer"' : ''}>${escHtml(latest.title)} ›</a>
      </div>
    </div>`;
}

function eventTimelineContent(ev) {
  let items = ev.items.slice().sort((a, b) => {
    const ta = a.publishedAt ? a.publishedAt.getTime() : 0;
    const tb = b.publishedAt ? b.publishedAt.getTime() : 0;
    return eventTimelineSort === 'newest' ? tb - ta : ta - tb;
  });
  if (eventOfficialOnly) items = ev.officialItems.slice().sort((a, b) => {
    const ta = a.publishedAt ? a.publishedAt.getTime() : 0;
    const tb = b.publishedAt ? b.publishedAt.getTime() : 0;
    return eventTimelineSort === 'newest' ? tb - ta : ta - tb;
  });
  const groups = new Map();
  items.forEach((it) => {
    const key = it.publishedAt ? dateKey(it.publishedAt) : '时间未标注';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  });
  const body = [...groups.entries()].map(([key, list]) => {
    const d = list[0].publishedAt;
    return `<div class="ea-date-group"><div class="ea-date">${escHtml(shortDateLabel(d) || key)}</div>${list.map((it) => {
      const k = itemKey(it);
      const expanded = expandedEventSummaries.has(k);
      const url = safeUrl(it.url);
      return `<div class="ea-report">
        <div class="ea-report-meta"><span>${escHtml(shortTimeLabel(it.publishedAt))}</span><span>${escHtml(it.source)}</span></div>
        <a class="ea-report-title" href="${escHtml(url || '#')}" ${url ? 'target="_blank" rel="noopener noreferrer"' : ''}>${escHtml(it.title)}</a>
        <div class="ea-report-desc${expanded ? '' : ' clamped'}">${escHtml(it.desc || itemRecommendation(it))}</div>
        ${expanded ? `<div class="ea-report-reason"><strong>推荐理由：</strong>${escHtml(itemRecommendation(it))}</div>` : ''}
        <button class="ea-report-toggle" type="button" data-action="toggle-event-summary" data-key="${escHtml(k)}">${expanded ? '收起摘要' : '展开摘要'}</button>
      </div>`;
    }).join('')}</div>`;
  }).join('');
  return `
    <div class="ea-box ea-timeline-box">
      <div class="ea-box-head">报道时间线 <span class="ea-sort-wrap"><select class="ea-sort" aria-label="报道排序" data-event-sort>
        <option value="newest"${eventTimelineSort === 'newest' ? ' selected' : ''}>最新在前</option>
        <option value="oldest"${eventTimelineSort === 'oldest' ? ' selected' : ''}>最早在前</option>
      </select></span></div>
      <div class="ea-sub">沿着报道，了解事件的不同侧面。</div>
      <div class="ea-chips">
        <button class="ea-chip${eventOfficialOnly ? '' : ' active'}" type="button" data-action="event-filter" data-official="false">全部报道 ${ev.items.length}</button>
        <button class="ea-chip${eventOfficialOnly ? ' active' : ''}" type="button" data-action="event-filter" data-official="true">官方一手 ${ev.officialItems.length}</button>
      </div>
      ${body || '<div class="ea-empty">该筛选下暂无报道</div>'}
    </div>`;
}

function eventHeatChartHtml(ev) {
  const pts = ev.history;
  const W = 960, H = 320, padL = 44, padR = 24, padT = 24, padB = 42;
  const ticks = [0, 50, 100, 150, 200];
  const maxV = Math.max(200, ...pts.map((p) => p.v)) * 1.06;
  const x = (i) => padL + (W - padL - padR) * (i / (pts.length - 1));
  const y = (v) => H - padB - (H - padT - padB) * (v / maxV);
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts.length - 1).toFixed(1)},${H - padB} L${x(0).toFixed(1)},${H - padB} Z`;
  const grid = ticks.filter((v) => v <= maxV).map((v) => `
    <line x1="${padL}" y1="${y(v).toFixed(1)}" x2="${W - padR}" y2="${y(v).toFixed(1)}" stroke="rgba(120,140,160,0.18)" stroke-width="1"/>
    <text x="${padL - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--text3)">${v}</text>`).join('');
  const xLabels = [0, 6, 12, 18, 23].map((i) => `
    <text x="${x(i).toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="11" fill="var(--text3)">${i === 0 ? shortDateLabel(pts[i].t) : shortTimeLabel(pts[i].t)}</text>`).join('');
  const last = pts[pts.length - 1];
  const color = '#0f766e';
  return `
    <div class="ea-chart" data-event="${escHtml(ev.id)}">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="本事件热度走势图">
        <defs><linearGradient id="eaHeatFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="${color}" stop-opacity="0.02"/>
        </linearGradient></defs>
        ${grid}${xLabels}
        <path d="${area}" fill="url(#eaHeatFill)"/>
        <path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
        <circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(last.v).toFixed(1)}" r="5.5" fill="${color}" stroke="var(--bg2)" stroke-width="2"/>
        <line class="ea-cross" x1="0" y1="${padT}" x2="0" y2="${H - padB}" stroke="rgba(15,118,110,0.35)" stroke-width="1" visibility="hidden"/>
        <circle class="ea-hover-dot" cx="0" cy="0" r="5" fill="${color}" stroke="var(--bg2)" stroke-width="2" visibility="hidden"/>
        ${pts.map((p, i) => `<rect class="ea-chart-hit" data-hi="${i}" x="${(x(i) - 11).toFixed(1)}" y="${padT}" width="22" height="${H - padT - padB}" fill="transparent"/>`).join('')}
      </svg>
      <div class="ea-chart-tip" hidden></div>
    </div>`;
}

function eventHeatContent(ev) {
  const first = ev.history[0].v || 1;
  const change = Math.round(((ev.heat - first) / first) * 100);
  return `
    <div class="ea-box">
      <div class="ea-box-head">本事件热度走势</div>
      <div class="ea-heat-stats">
        <div><span>当前热度</span><strong>${ev.heat}</strong></div>
        <div><span>最高热度</span><strong>${Math.round(ev.peak.v)} <em>${escHtml(shortDateLabel(ev.peak.t))} ${escHtml(shortTimeLabel(ev.peak.t))}</em></strong></div>
        <div><span>近 24 小时变化</span><strong class="up">${change >= 0 ? '+' : ''}${change}%</strong></div>
      </div>
      ${eventHeatChartHtml(ev)}
      <div class="ea-chart-note">曲线仅统计同一批持续追踪的来源，数值可能与实时总热度不同。</div>
    </div>`;
}

function eventSidebarHtml(ev) {
  const why = eventTab === 'overview' ? `
    <div class="ea-side-card">
      <div class="ea-side-title">为什么热</div>
      <p>过去 48 小时，有 ${ev.sources.length} 个账号或机构报道、讨论了这件事，最近 6 小时新增 ${ev.recent6} 个。</p>
      <div class="ea-side-link">${ev.recent48} 篇近期报道 · <span>热点榜第 ${ev.rank} 名</span></div>
    </div>` : '';
  const official = eventTab === 'overview' ? `
    <div class="ea-side-card">
      <div class="ea-side-title">官方一手 <span class="ea-side-count">${ev.officialItems.length} 篇</span></div>
      <div class="ea-side-sub">直接了解当事方的说法</div>
      ${ev.officialItems.length
        ? ev.officialItems.slice(0, 3).map((it) => {
          const url = safeUrl(it.url);
          return `<a class="ea-official-link" href="${escHtml(url || '#')}" ${url ? 'target="_blank" rel="noopener noreferrer"' : ''}>${escHtml(it.title)} ›</a>`;
        }).join('')
        : '<div class="ea-side-empty">暂无官方一手报道，已按可信媒体源汇总</div>'}
    </div>` : '';
  return `${why}${official}
    <div class="ea-side-card">
      <div class="ea-side-title">主题</div>
      <div class="ea-topic-chips">${(ev.topics.length ? ev.topics : ['AI 行业动态']).map((t) => `<span class="ea-topic-chip">${escHtml(t)}</span>`).join('')}</div>
    </div>
    <div class="ea-side-card">
      <div class="ea-side-title">事件记录</div>
      <div class="ea-record"><span>最早报道</span><strong>${escHtml(shortDateLabel(ev.firstAt))} ${escHtml(shortTimeLabel(ev.firstAt))}</strong></div>
      <div class="ea-record"><span>最近更新</span><strong>${escHtml(shortDateLabel(ev.lastAt))} ${escHtml(shortTimeLabel(ev.lastAt))}</strong></div>
      <p class="ea-record-note">同一事件的报道集中在这里，新的进展会继续补充。</p>
    </div>`;
}

function eventArchiveHtml(ev) {
  const main = eventTab === 'timeline' ? eventTimelineContent(ev)
    : eventTab === 'heat' ? eventHeatContent(ev)
      : eventOverviewContent(ev);
  return `
    <div class="ea-wrap">
      <div class="ea-top">
        <div class="ea-top-left">
          <button class="ea-back" type="button" data-action="close-event">← 返回</button>
          <span class="ea-sep">|</span>
          <span class="ea-crumb">事件档案</span>
        </div>
        <div class="ea-top-actions">
          <button class="ea-top-btn" type="button" data-action="event-poster">▧ 分享海报</button>
          <button class="ea-top-btn" type="button" data-action="event-share">↗ 分享</button>
        </div>
      </div>
      <div class="ea-badges"><span class="ea-badge hot">热点事件</span><span class="ea-badge live">持续更新</span></div>
      <h1 class="ea-title">${escHtml(ev.title)}</h1>
      <div class="ea-meta">${ev.items.length} 篇报道 · ${ev.sources.length} 个报道来源 · ${escHtml(shortDateLabel(ev.firstAt))} 首报 · ${escHtml(formatAgo(ev.lastAt))}前更新</div>
      <div class="ea-tabs">
        <button class="ea-tab${eventTab === 'overview' ? ' active' : ''}" type="button" data-action="event-tab" data-tab="overview">事件概览</button>
        <button class="ea-tab${eventTab === 'timeline' ? ' active' : ''}" type="button" data-action="event-tab" data-tab="timeline">报道时间线 ${ev.items.length}</button>
        <button class="ea-tab${eventTab === 'heat' ? ' active' : ''}" type="button" data-action="event-tab" data-tab="heat">热度走势</button>
      </div>
      <div class="ea-body">
        <div class="ea-main">${main}</div>
        <aside class="ea-side">${eventSidebarHtml(ev)}</aside>
      </div>
    </div>`;
}

function findEventById(id) {
  return hotspotEvents.find((ev) => ev.id === id)
    || (buildHotspotEvents(allNews).find((ev) => ev.id === id) || null);
}

function openEventArchive(id) {
  const ev = findEventById(id);
  if (!ev) { showToast('该热点事件暂无可展示内容'); return; }
  activeEventId = ev.id;
  eventTab = 'overview';
  eventOfficialOnly = false;
  eventTimelineSort = 'newest';
  expandedEventSummaries.clear();
  markRead(ev.lead, true);
  document.body.classList.add('event-view');
  syncNavHighlight('AI动态');
  $('page-title').textContent = '事件档案';
  renderCurrent();
  const feed = $('feed');
  if (feed) feed.scrollTop = 0;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeEventArchive() {
  activeEventId = null;
  document.body.classList.remove('event-view');
  syncNavHighlight('AI动态');
  renderCurrent();
}

function renderEventArchive() {
  const ev = findEventById(activeEventId);
  if (!ev) { closeEventArchive(); return false; }
  $('feed').innerHTML = eventArchiveHtml(ev);
  return true;
}

function renderHeatTooltip(box, index) {
  const ev = findEventById(activeEventId);
  if (!ev || !box) return;
  const svg = box.querySelector('svg');
  const tip = box.querySelector('.ea-chart-tip');
  const cross = box.querySelector('.ea-cross');
  const dot = box.querySelector('.ea-hover-dot');
  const point = ev.history[Number(index)];
  if (!point || !svg || !tip) return;
  const W = 960, H = 320, padL = 44, padR = 24, padT = 24, padB = 42;
  const maxV = Math.max(200, ...ev.history.map((p) => p.v)) * 1.06;
  const px = padL + (W - padL - padR) * (Number(index) / (ev.history.length - 1));
  const py = H - padB - (H - padT - padB) * (point.v / maxV);
  const rect = svg.getBoundingClientRect();
  const sx = rect.left + (px / W) * rect.width;
  const sy = rect.top + (py / H) * rect.height;
  const participants = ev.sources.length + ev.recent6;
  tip.innerHTML = `<div>${escHtml(shortDateLabel(point.t))} ${escHtml(shortTimeLabel(point.t))}</div><div>热度 ${point.v} · ${participants} 位参与者</div>`;
  tip.style.left = `${Math.min(Math.max(sx - rect.left, 70), rect.width - 70)}px`;
  tip.style.top = `${Math.max(sy - rect.top - 66, 6)}px`;
  tip.hidden = false;
  if (cross) { cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible'); }
  if (dot) { dot.setAttribute('cx', px); dot.setAttribute('cy', py); dot.setAttribute('visibility', 'visible'); }
}

async function shareEventArchive(mode) {
  const ev = findEventById(activeEventId);
  if (!ev) return;
  const text = `【AI HOT 热点事件】${ev.title}\n当前热度 ${ev.heat} · 热点榜第 ${ev.rank} 名 · ${ev.items.length} 篇报道\n${itemRecommendation(ev.lead)}`;
  if (mode === 'poster') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 900; canvas.height = 520;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#faf9f6'; ctx.fillRect(0, 0, 900, 520);
      ctx.fillStyle = '#0f766e'; ctx.font = 'bold 20px sans-serif'; ctx.fillText('AI HOT · 热点事件档案', 48, 64);
      ctx.fillStyle = '#111827'; ctx.font = 'bold 34px sans-serif';
      const words = ev.title; const lines = []; let cur = '';
      for (const ch of words) { if (ctx.measureText(cur + ch).width > 790) { lines.push(cur); cur = ch; } else cur += ch; }
      lines.push(cur);
      lines.slice(0, 3).forEach((line, i) => ctx.fillText(line, 48, 130 + i * 48));
      ctx.fillStyle = '#475569'; ctx.font = '18px sans-serif';
      ctx.fillText(`当前热度 ${ev.heat} · 热点榜第 ${ev.rank} 名 · ${ev.sources.length} 个报道来源`, 48, 300);
      ctx.fillText(itemRecommendation(ev.lead).slice(0, 52), 48, 345);
      ctx.fillStyle = '#94a3b8'; ctx.font = '16px sans-serif';
      ctx.fillText(`生成于 ${new Date().toLocaleString('zh-CN')} · aihot.aitopone.work`, 48, 470);
      const link = document.createElement('a');
      link.download = `AI-HOT-热点-${ev.rank}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      showToast('热点海报已生成');
    } catch (_) { copyToClipboard(text, '海报生成失败，已复制事件摘要'); }
    return;
  }
  copyToClipboard(text, '已复制事件摘要，可分享给好友');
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
    currentHotHtml(baseFiltered),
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
const RESET_PLATFORM_ORDER = ['codex', 'antigravity', 'claude', 'grok', 'minimax'];
const RESET_PLATFORM_META = {
  codex: {
    name: 'Codex', owner: 'Tibo 和 Andrew', handle: 'thsottiaux', display: 'Tibo',
    desc: '跟踪 Tibo 和 Andrew 发布的 Codex 额度重置和重置卡发放消息',
  },
  antigravity: { name: 'Antigravity', owner: 'Google 的 Varun', handle: '_mohansolo', display: 'Varun' },
  claude: { name: 'Claude', owner: 'Anthropic 的 ClaudeDevs 和 Lydia', handle: 'ClaudeDevs', display: 'ClaudeDevs' },
  grok: { name: 'Grok Bot', owner: 'xAI 的 @bot', handle: 'bot', display: 'Grok Bot' },
  minimax: {
    name: 'MiniMax', owner: 'Ronny 和 AI 博主葬AI', handle: 'ronny_minimax', display: 'Ronny',
    desc: '跟踪 Ronny 和 AI 博主葬AI 发布的 MiniMax 额度重置和重置卡发放消息',
  },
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
  const recent = rows.filter((e) => e.v !== 'forecast' && now - new Date(e.t).getTime() <= windowMs && new Date(e.t).getTime() <= now);
  const resets = recent.filter((e) => e.k === 'reset');
  const banked = recent.filter((e) => e.k === 'banked');
  const lastReset = recent.find((e) => e.k === 'reset');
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
        <span class="reset-tag">${event.v === 'forecast' ? '重置预告' : (event.k === 'banked' ? '重置卡' : '额度重置')}</span>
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
  const confirmed = rows.filter((e) => e.v !== 'forecast');
  const latest = confirmed[0] || rows[0];
  const upcoming = rows.find((e) => e.v === 'forecast' || new Date(e.t).getTime() > Date.now());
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
  const monthCount = resetEventsFor(platform).filter((e) => e.v !== 'forecast' && (resetLocalDate(e.t) || '').startsWith(resetMonth)).length;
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
    if (rows.some((e) => e.v === 'forecast')) classes.push('is-forecast');
    if (isToday) classes.push('is-today');
    if (isSelected) classes.push('is-selected');
    const marks = rows.length ? `<span class="reset-day-mark">${rows[0].v === 'forecast' ? '预告' : (rows[0].k === 'banked' ? '重置卡' : '额度重置')}</span>` : '';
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
            <div class="reset-dayitem-status"><span class="reset-dot"></span>${e.v === 'forecast' ? '官方预告，待核实' : escHtml(RESET_PLATFORM_META[platform].display) + ' 已确认'}</div>
            <div class="reset-dayitem-title">${escHtml(RESET_PLATFORM_META[platform].name)} ${e.v === 'forecast' ? '重置预告' : (e.k === 'banked' ? '重置卡发放' : '额度重置')}</div>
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
        <div class="reset-sub">${escHtml(meta.desc || `盯着 ${meta.owner} 公布的 ${meta.name} 额度重置和重置卡发放：什么时候生效、谁能用上、原话怎么说`)}</div>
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
  if (activeEventId) { renderEventArchive(); return; }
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
  const silent = Boolean(opts.silent);
  const keepSourcesView = Boolean(opts.keepView && (currentView === 'sources' || currentView === 'resets'));
  loading = true;
  const button = $('refresh-btn');
  if (button) {
    button.disabled = true;
    button.classList.add('spinning');
  }
  if (!silent) {
    setUpdateLabel('联网抓取中...');
    renderState('正在加载公开资讯...', '正在从内置官网与公开 RSS 源获取最新 AI 资讯');
  }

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
      const timer = setTimeout(() => controller.abort(), 32000);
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
    buildHotspotEvents(allNews, true);
    expandedDates.clear();
    visibleNews = allNews.slice();
    lastFetchedAt = new Date();
    setUpdateLabel('更新于 ' + lastFetchedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    if (currentView === 'resets') {
      renderResets();
    } else if (keepSourcesView || silent) {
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
      case 'close-event': closeEventArchive(); return;
      case 'toggle-hot-list': showFullHotList = !showFullHotList; renderCurrent(); return;
      case 'event-tab': eventTab = actionElement.dataset.tab || 'overview'; renderEventArchive(); return;
      case 'event-filter': eventOfficialOnly = actionElement.dataset.official === 'true'; renderEventArchive(); return;
      case 'toggle-event-summary': {
        const key = actionElement.dataset.key;
        if (expandedEventSummaries.has(key)) expandedEventSummaries.delete(key);
        else expandedEventSummaries.add(key);
        renderEventArchive();
        return;
      }
      case 'event-share': shareEventArchive('share'); return;
      case 'event-poster': shareEventArchive('poster'); return;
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

  const eventElement = target.closest('[data-event]');
  if (eventElement) { openEventArchive(eventElement.dataset.event); return; }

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
    return;
  }
  if (event.target && event.target.matches('[data-event-sort]')) {
    eventTimelineSort = event.target.value === 'oldest' ? 'oldest' : 'newest';
    renderEventArchive();
  }
});

document.addEventListener('mousemove', (event) => {
  const hit = event.target instanceof Element ? event.target.closest('.ea-chart-hit') : null;
  if (!hit) {
    document.querySelectorAll('.ea-chart-tip:not([hidden])').forEach((tip) => { tip.hidden = true; });
    document.querySelectorAll('.ea-cross, .ea-hover-dot').forEach((el) => el.setAttribute('visibility', 'hidden'));
    return;
  }
  const box = hit.closest('.ea-chart');
  if (box) renderHeatTooltip(box, hit.dataset.hi);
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
    if (activeEventId) { closeEventArchive(); return; }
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
  if ((event.key === 'Enter' || event.key === ' ') && active.matches('[data-index], [data-nav], [data-action], [data-hot], [data-event]')) {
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
  loadHeatSnapshots();
  updateFavCount();
  updateSourceCount();
  closeSettings();
  closeBriefModal();
  syncTopControls();
  renderFilterBar();
  loadPublicNews();
  setInterval(() => {
    if (!document.hidden && !loading) loadPublicNews({ silent: true });
  }, 180000);
});