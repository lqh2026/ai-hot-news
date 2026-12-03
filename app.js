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
  { id: 'qbitai', name: '量子位' },
  { id: '36kr', name: '36氪快讯' },
  { id: 'geekpark', name: '极客公园' },
  { id: 'ifanr', name: '爱范儿' },
  { id: 'ithome', name: 'IT之家' },
  { id: 'sspai', name: '少数派' },
  { id: 'solidot', name: 'Solidot' },
  { id: 'openai', name: 'OpenAI News' },
];

const STORAGE_KEY = 'ai_hot_api_config';
const LEGACY_STORAGE_KEY = 'ai_hot_api_key';
const MODEL_TIMEOUT_MS = 60000;
const MODEL_MAX_TOKENS = 4000;

const $ = (id) => document.getElementById(id);

let allNews = [];
let visibleNews = [];
let activeFilter = '全部';
let API_KEY = '';
let loading = false;
let lastFetchedAt = null;

const FAV_STORAGE_KEY = 'ai_hot_favorites';
const HOTSPOT_MIN_SCORE = 85;
const HOTSPOT_LIMIT = 6;
const DATE_WINDOW_DAYS = 7;
let favorites = [];
let hotspots = [];
let currentView = 'feed';
const expandedDates = new Set();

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

function setUpdateLabel(text) {
  $('update-time').textContent = text;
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

function syncFilterButtons() {
  document.querySelectorAll('.tag-btn').forEach((button) => {
    button.classList.toggle('active', button.dataset.filter === activeFilter);
  });
}

function favKey(item) {
  if (!item) return '';
  return safeUrl(item.url) || String(item.title || '').trim();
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

function toggleFavorite(ref) {
  const parts = String(ref || '').split(':');
  const source = parts[0] === 'h' ? hotspots : visibleNews;
  const item = source[Number(parts[1])];
  if (!item) return;
  const key = favKey(item);
  if (!key) return;
  const at = favorites.findIndex((entry) => favKey(entry) === key);
  if (at >= 0) favorites.splice(at, 1);
  else favorites.unshift(item);
  persistFavorites();
  updateFavCount();
  renderCurrent();
}

function computeHotspots() {
  const high = allNews.filter((item) => item.score !== null && item.score >= HOTSPOT_MIN_SCORE);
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

function hotspotsHtml() {
  const result = computeHotspots();
  const rows = result.list.map((item, index) => {
    const time = item.publishedAt
      ? item.publishedAt.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : '时间未标注';
    return `
        <div class="hot-item" data-hot="${index}" role="link" tabindex="0">
          <span class="hot-rank">${index + 1}</span>
          <div class="hot-body">
            <div class="hot-item-title">${escHtml(item.title)}</div>
            <div class="hot-meta">${escHtml(item.source)} · ${escHtml(time)}</div>
          </div>
          <div class="hot-score">${item.score}</div>
          ${favButtonHtml(item, index, 'h')}
        </div>`;
  }).join('');
  return `
      <section class="hot-panel">
        <div class="hot-head">
          <div class="hot-title">🔥 当日热点资讯</div>
          <div class="hot-sub">评分 ≥ ${HOTSPOT_MIN_SCORE} 分入选 · ${result.isToday ? '今日' : '近期高分'} ${result.list.length} 条</div>
        </div>
        ${rows ? `<div class="hot-grid">${rows}</div>` : `<div class="hot-empty">暂无评分 ${HOTSPOT_MIN_SCORE} 分以上的资讯</div>`}
      </section>`;
}

function cardRowHtml(item, index, prefix, isLast) {
  const time = item.publishedAt
    ? item.publishedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : '--:--';
  const tags = item.tags.map((tag) => `<span class="card-tag">${escHtml(tag)}</span>`).join('');
  const score = item.score === null ? '-' : String(item.score);
  const high = item.score !== null && item.score >= 80;
  return `
      <div class="tl-item">
        <div class="tl-left">
          <span class="tl-time">${escHtml(time)}</span>
          <div class="tl-dot"></div>
          ${isLast ? '' : '<div class="tl-line"></div>'}
        </div>
        <div class="tl-card" data-index="${index}" role="link" tabindex="0">
          ${favButtonHtml(item, index, prefix)}
          <div class="card-source">${escHtml(item.source)}</div>
          <div class="card-title">${escHtml(item.title)}</div>
          <div class="card-desc">${escHtml(item.desc)}</div>
          <div class="card-tags">${tags}</div>
          <div class="card-footer">
            <div class="card-score${high ? ' high' : ''}">${escHtml(score)}</div>
            <div class="card-reason">${escHtml(item.reason)}</div>
          </div>
        </div>
      </div>`;
}

function renderList(items, options) {
  const opts = options || {};
  if (!items.length) {
    renderState(opts.emptyTitle || '暂无资讯', opts.emptyDetail || '');
    return;
  }
  const datePart = lastFetchedAt
    ? lastFetchedAt.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) + ' · '
    : '';
  const timePart = lastFetchedAt
    ? '数据获取于 ' + lastFetchedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + ' · '
    : '';
  const parts = [];
  if (opts.showHotspots) parts.push(hotspotsHtml());
  parts.push(`<div class="date-label">${escHtml(datePart + timePart + (opts.label || '共 ' + items.length + ' 条'))}</div>`);
  items.forEach((item, index) => parts.push(cardRowHtml(item, index, opts.favPrefix || 'n', index === items.length - 1)));
  $('feed').innerHTML = parts.join('');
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
    rows: rows.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime()),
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

function renderDateGroups(grouped) {
  const available = grouped.days.filter((day) => day.rows.length).map((day) => day.key);
  const hasVisibleDate = available.some((key) => expandedDates.has(key));
  if (!expandedDates.size || (available.length && !hasVisibleDate)) {
    const defaultKey = available.includes(dateKey(new Date())) ? dateKey(new Date()) : available[available.length - 1];
    if (defaultKey) expandedDates.add(defaultKey);
  }

  return grouped.days.map((day) => {
    const expanded = expandedDates.has(day.key);
    const rows = day.rows.map(({ item, index }, rowIndex) => (
      cardRowHtml(item, index, 'n', rowIndex === day.rows.length - 1)
    )).join('');
    const content = day.rows.length
      ? `<div class="day-items">${rows}</div>`
      : '<div class="day-empty">当天暂无资讯</div>';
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
  const filtered = activeFilter === '全部'
    ? allNews.slice()
    : allNews.filter((item) => item.tags.includes(activeFilter));
  const grouped = dateGroup(filtered);
  visibleNews = grouped.days.flatMap((day) => day.rows.map(({ item }) => item));
  const fetched = lastFetchedAt
    ? '数据获取于 ' + lastFetchedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + ' · '
    : '';
  $('feed').innerHTML = [
    hotspotsHtml(),
    `<div class="date-label">${escHtml(fetched + '最近 7 天 · 共 ' + grouped.total + ' 条')}</div>`,
    renderDateGroups(grouped),
  ].join('');
}

function renderFavorites() {
  visibleNews = favorites.slice();
  renderList(visibleNews, {
    showHotspots: false,
    emptyTitle: '暂无收藏',
    emptyDetail: '点击资讯卡片右上角的 ☆ 即可加入收藏；收藏仅保存在本机浏览器。',
    label: '我的收藏 · 共 ' + visibleNews.length + ' 条',
    favPrefix: 'n',
  });
}

function renderCurrent() {
  if (currentView === 'favorites') renderFavorites();
  else renderNews();
}

function syncNavHighlight(navLabel) {
  document.querySelectorAll('.nav-item[data-nav]').forEach((item) => {
    item.classList.toggle('active', item.dataset.nav === navLabel);
  });
  $('page-title').textContent = navLabel;
}

function resetToFeedView() {
  currentView = 'feed';
  syncNavHighlight('精选');
}

function openHotItem(index) {
  const item = hotspots[Number(index)];
  if (!item) return;
  if (item.url) window.open(item.url, '_blank', 'noopener,noreferrer');
  else window.alert('该资讯暂无原文链接。\n\n标题：' + item.title);
}

function openItem(index) {
  const item = visibleNews[Number(index)];
  if (!item) return;
  if (item.url) {
    window.open(item.url, '_blank', 'noopener,noreferrer');
  } else {
    window.alert('该资讯暂无原文链接。\n\n标题：' + item.title);
  }
}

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

async function loadPublicNews() {
  if (loading) return;
  loading = true;
  const button = $('refresh-btn');
  button.disabled = true;
  button.classList.add('spinning');
  renderState('正在加载公开资讯...', '正在从多个公开 RSS 源获取最新 AI 资讯');

  try {
    const results = await Promise.allSettled(PUBLIC_FEEDS.map(async (feed) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch(`/api/rss?name=${encodeURIComponent(feed.id)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`${feed.name}: HTTP ${response.status}`);
        const data = await response.json();
        return Array.isArray(data.items) ? data.items : [];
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
    resetToFeedView();
    visibleNews = allNews.slice();
    lastFetchedAt = new Date();
    setUpdateLabel('获取于 ' + lastFetchedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    renderNews();
  } catch (error) {
    showError('公开资讯加载失败', error && error.message ? error.message : String(error), false);
  } finally {
    loading = false;
    button.disabled = false;
    button.classList.remove('spinning');
  }
}

async function loadNews() {
  if (loading) return;
  if (!settingsReady()) { openSettings('请先配置模型 API'); return; }

  loading = true;
  const value = currentSettings();
  const button = $('refresh-btn');
  button.disabled = true;
  button.classList.add('spinning');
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
    setUpdateLabel('获取于 ' + lastFetchedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    renderNews();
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
      aborted
        ? `超过 ${MODEL_TIMEOUT_MS / 1000} 秒未响应，请检查网络后重试。`
        : keyIssue
          ? '已清除本机保存的 Key，请在设置中重新填写。'
          : message,
      keyIssue
    );
  } finally {
    button.disabled = false;
    button.classList.remove('spinning');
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
}

function persistSettings() {
  settings = currentSettings();
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_) { /* no-op */ }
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
  const draft = readSettingsForm();
  settings = draft;
  persistSettings();
  closeSettings();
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
  const draft = readSettingsForm();
  settings = draft;
  persistSettings();
  closeSettings();
  loadNews();
}

function clearSettings() {
  settings = { provider: 'deepseek', baseUrl: '', model: '', apiKey: '' };
  try { localStorage.removeItem(STORAGE_KEY); } catch (_) { /* no-op */ }
  try { localStorage.removeItem(LEGACY_STORAGE_KEY); } catch (_) { /* no-op */ }
  allNews = [];
  visibleNews = [];
  lastFetchedAt = null;
  activeFilter = '全部';
  syncFilterButtons();
  closeSettings();
  renderState('模型 API 已清除', '公开资讯仍会自动加载；如需 AI 生成，请点击右上角「API 设置」。', [{ action: 'open-settings', label: '打开 API 设置' }]);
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

let settings = { provider: 'deepseek', baseUrl: '', model: '', apiKey: '' };

function toggleSidebar() {
  $('sidebar').classList.toggle('open');
}

function handleNav(element) {
  document.querySelectorAll('.nav-item').forEach((item) => item.classList.remove('active'));
  element.classList.add('active');
  $('page-title').textContent = element.dataset.nav;
  $('sidebar').classList.remove('open');

  if (element.dataset.nav === '收藏') {
    currentView = 'favorites';
    activeFilter = '全部';
    syncFilterButtons();
    renderFavorites();
    return;
  }

  if (element.dataset.available === 'false') {
    renderState(`「${element.dataset.nav}」尚未实现`, '当前版本提供资讯流、当日热点、收藏与标签筛选，其余入口为规划占位。');
    return;
  }

  currentView = 'feed';
  activeFilter = '全部';
  syncFilterButtons();
  if (allNews.length) {
    renderNews();
  } else {
    renderState('尚未获取数据', '点击右上角「刷新」开始联网抓取。', [{ action: 'refresh', label: '立即刷新' }]);
  }
}

function setFilter(element) {
  if (currentView === 'favorites') resetToFeedView();
  activeFilter = element.dataset.filter;
  syncFilterButtons();
  if (allNews.length) renderNews();
}

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const favElement = target.closest('[data-fav]');
  if (favElement) {
    event.preventDefault();
    event.stopPropagation();
    toggleFavorite(favElement.dataset.fav);
    return;
  }

  const hotElement = target.closest('[data-hot]');
  if (hotElement) { openHotItem(Number(hotElement.dataset.hot)); return; }

  const actionElement = target.closest('[data-action]');
  if (actionElement) {
    switch (actionElement.dataset.action) {
      case 'open-settings': openSettings(); return;
      case 'close-settings': closeSettings(); return;
      case 'save-settings': saveSettings(); return;
      case 'ai-generate': aiGenerate(); return;
      case 'test-settings': testSettings(); return;
      case 'clear-settings': clearSettings(); return;
      case 'refresh': loadPublicNews(); return;
      case 'toggle-sidebar': toggleSidebar(); return;
      case 'toggle-date': toggleDate(actionElement.dataset.date); return;
      default: break;
    }
  }

  if (target.id === 'settings-modal') { closeSettings(); return; }

  const navElement = target.closest('[data-nav]');
  if (navElement) { handleNav(navElement); return; }

  const filterElement = target.closest('[data-filter]');
  if (filterElement) { setFilter(filterElement); return; }

  const cardElement = target.closest('[data-index]');
  if (cardElement) openItem(cardElement.dataset.index);
});

document.addEventListener('change', (event) => {
  if (event.target && event.target.id === 'provider-select') {
    applyProviderPreset(event.target.value);
  }
});

document.addEventListener('keydown', (event) => {
  const active = document.activeElement;
  if (!active) return;
  if ((active.id === 'api-key-input' || active.id === 'model-input' || active.id === 'base-url-input') && event.key === 'Enter') {
    saveSettings();
    return;
  }
  if (event.key === 'Escape' && $('settings-modal').style.display === 'flex') {
    closeSettings();
    return;
  }
  if ((event.key === 'Enter' || event.key === ' ') && active.matches('[data-index], [data-nav], [data-action], [data-hot]')) {
    event.preventDefault();
    active.click();
  }
});

document.addEventListener('DOMContentLoaded', () => {
  loadSettings();
  loadFavorites();
  updateFavCount();
  closeSettings();
  loadPublicNews();
});
