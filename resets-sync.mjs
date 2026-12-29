// 重置监控同步模块：定期从重置追踪站抓取各平台官方公告记录，与内置快照合并。
// 该文件为源文件，由构建脚本内联进 worker.js；也可在 Node 中直接 import 做回归测试。

export const RESET_SYNC_TTL_MS = 15 * 60 * 1000;
export const RESET_SYNC_CACHE_KEY = 'https://ai-hot-news.internal/api/resets-sync-v1';
export const RESET_SOURCES = [
  { id: 'codex', kind: 'codex', url: 'https://bytefwd.com/codex-reset-tracker/' },
  { id: 'codex-aihot', kind: 'codex-aihot', url: 'https://aihot.news/codex-reset' },
  { id: 'claude', kind: 'claude', url: 'https://bytefwd.com/claude-resets/' },
  { id: 'antigravity', kind: 'gemini', url: 'https://bytefwd.com/gemini-resets/' },
  { id: 'grok', kind: 'grok', url: 'https://bytefwd.com/grok-resets/' },
  { id: 'minimax', kind: 'minimax', url: 'https://aihot.news/minimax-reset' },
];

const CLAUDE_SCOPE_MAP = {
  all: '所有付费方案',
  'paid plans': '所有付费方案',
  'Pro + Max': 'Pro 与 Max',
  Max: 'Max',
  'affected users': '受影响用户',
  'Pro, Max + Team': 'Pro、Max 与 Team',
  'Pro, Max, Ultra + Team': 'Pro、Max、Ultra 与 Team',
  'Scope not listed': '未说明适用范围',
};

const GROK_SCOPE_MAP = {
  'All Grok Bot users': '所有 Grok Bot 用户',
  'All Grok Build users': '所有 Grok Build 用户',
  'All Grok Build accounts': '所有 Grok Build 账户',
  'Grok users specific eligible plans not stated': 'Grok 用户（未说明具体方案）',
  'Grok 4.5 users in the SpaceXAI console, Grok Build and Cursor': 'Grok 4.5 用户（SpaceXAI 控制台、Grok Build 与 Cursor）',
};

const OFFICIAL_EVIDENCE = ['catalog_announcement', 'primary_announcement'];

function decodeAttr(value) {
  return String(value || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&amp;/g, '&');
}

export function toIsoZ(value) {
  if (!value) return '';
  let text = String(value).trim().replace(/Z$/i, '+00:00');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) text += 'T00:00:00+00:00';
  text = text.replace(/(\.\d{3})\d+/, '$1');
  if (!/[+-]\d{2}:\d{2}$/.test(text)) text += '+00:00';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function statusLink(url) {
  const match = /^https?:\/\/(?:x|twitter)\.com\/([^/\s]+)\/status\/(\d{5,25})/.exec(String(url || '').trim());
  return match ? { handle: match[1], id: match[2], url: 'https://x.com/' + match[1] + '/status/' + match[2] } : null;
}

function resetCleanText(value, max = 600) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function pushEvent(list, event) {
  if (!event || !event.t || !event.u) return;
  list.push(event);
}

export function extractSnapshots(html) {
  const found = [];
  const pattern = /data-snapshot="([^"]+)"/g;
  let match = pattern.exec(html);
  while (match && found.length < 4) {
    try {
      const parsed = JSON.parse(decodeAttr(match[1]));
      if (parsed && typeof parsed === 'object') found.push(parsed);
    } catch (_) { /* 忽略无法解析的属性 */ }
    match = pattern.exec(html);
  }
  return found;
}

export function pickSnapshot(snapshots, kind) {
  const tests = {
    codex: (o) => Array.isArray(o.history),
    claude: (o) => Array.isArray(o.records) && o.records.some((r) => r && 'kind' in r),
    gemini: (o) => Array.isArray(o.records) && o.records.some((r) => r && r.company_id === 'google'),
    grok: (o) => Array.isArray(o.records) && o.records.some((r) => r && r.company_id === 'xai'),
  };
  const test = tests[kind];
  if (!test) return null;
  return snapshots.find(test) || null;
}

function normalizeCodex(snapshot) {
  const events = [];
  const rows = Array.isArray(snapshot.history) ? snapshot.history : [];
  rows.forEach((row) => {
    if (!row) return;
    const t = toIsoZ(row.time);
    if (!t) return;
    const link = statusLink(row.url);
    const event = {
      p: 'codex',
      t,
      k: /banked/i.test(String(row.type || '')) ? 'banked' : 'reset',
      s: 'Codex 与 ChatGPT Work 付费用户',
      h: link ? link.handle : 'thsottiaux',
      u: link ? link.url : String(row.url || ''),
    };
    const text = resetCleanText(row.text);
    if (text) event.x = text;
    if (row.evidence !== 'Source announcement') event.v = 'observed';
    pushEvent(events, event);
  });
  // 待生效预告：仅在结构明确（时间 + 官方 X 链接）时纳入
  const scheduled = snapshot.scheduled;
  if (scheduled && typeof scheduled === 'object') {
    const t = toIsoZ(scheduled.time || scheduled.scheduled_for);
    const link = statusLink(scheduled.url);
    if (t && link) {
      pushEvent(events, {
        p: 'codex',
        t,
        k: /banked/i.test(String(scheduled.type || '')) ? 'banked' : 'reset',
        s: 'Codex 与 ChatGPT Work 付费用户',
        h: link.handle,
        u: link.url,
        v: 'forecast',
      });
    }
  }
  return events;
}

function normalizeClaude(snapshot) {
  const events = [];
  const rows = Array.isArray(snapshot.records) ? snapshot.records : [];
  rows.forEach((row) => {
    if (!row || row.kind !== 'reset') return;
    const t = toIsoZ(row.date);
    if (!t) return;
    const link = statusLink(row.url);
    const event = {
      p: 'claude',
      t,
      k: row.type === 'banked' ? 'banked' : 'reset',
      s: CLAUDE_SCOPE_MAP[row.scope] || resetCleanText(row.scope, 120) || '未说明适用范围',
      h: resetCleanText(row.account, 40) || 'ClaudeDevs',
      u: link ? link.url : String(row.url || ''),
    };
    const usableUntil = toIsoZ(row.usable_until);
    if (usableUntil) event.e = usableUntil;
    pushEvent(events, event);
  });
  return events;
}

function normalizeGemini(snapshot) {
  const events = [];
  const rows = Array.isArray(snapshot.records) ? snapshot.records : [];
  rows.forEach((row) => {
    if (!row || row.company_id !== 'google') return;
    const link = statusLink(row.source_url);
    if (!link) return; // 仅收录带官方 X 原帖的记录
    const t = toIsoZ(row.recorded_at);
    if (!t) return;
    const types = Array.isArray(row.types) ? row.types : [];
    const event = {
      p: 'antigravity',
      t,
      k: types.includes('banked_reset') ? 'banked' : 'reset',
      s: resetCleanText(row.scope, 160) || 'Antigravity · Gemini 额度',
      h: link.handle,
      u: link.url,
    };
    if (!OFFICIAL_EVIDENCE.includes(row.evidence_level)) event.v = 'observed';
    pushEvent(events, event);
  });
  return events;
}

function normalizeGrok(snapshot) {
  const events = [];
  const rows = Array.isArray(snapshot.records) ? snapshot.records : [];
  rows.forEach((row) => {
    if (!row) return;
    const types = Array.isArray(row.types) ? row.types : [];
    if (!types.includes('reported_reset') && !types.includes('banked_reset')) return;
    const candidates = [row.source_url].concat((Array.isArray(row.supporting_sources) ? row.supporting_sources : []).map((s) => s && s.url));
    const link = candidates.map(statusLink).find(Boolean);
    if (!link) return; // 没有官方 X 原帖的记录不纳入
    const t = toIsoZ(row.recorded_at);
    if (!t) return;
    const event = {
      p: 'grok',
      t,
      k: types.includes('banked_reset') ? 'banked' : 'reset',
      s: GROK_SCOPE_MAP[resetCleanText(row.scope, 120)] || 'Grok 用户（范围见原帖）',
      h: link.handle,
      u: link.url,
    };
    if (!OFFICIAL_EVIDENCE.includes(row.evidence_level)) event.v = 'observed';
    pushEvent(events, event);
  });
  return events;
}

// 解析 aihot.news 页面内嵌的 React Router RSC 数据流（含 MiniMax / Codex 官方事件与原帖）
function isRefDict(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length > 0
    && Object.keys(value).every((k) => /^_-?\d+$/.test(k));
}

function decodeRscChunk(value) {
  if (typeof value !== 'string' || !value.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(value);
    return isRefDict(parsed) ? parsed : null;
  } catch (_) { return null; }
}

function decodeRscStream(html) {
  const chunks = [];
  const pattern = /streamController\.enqueue\(("(?:[^"\\]|\\.)*")\)/g;
  let match = pattern.exec(html);
  while (match) {
    try { chunks.push(JSON.parse(match[1])); } catch (_) { /* 跳过无效片段 */ }
    match = pattern.exec(html);
  }
  if (!chunks.length) return null;
  try { return JSON.parse(chunks.join('')); } catch (_) { return null; }
}

export function extractAihotResetSnapshot(html, kind) {
  const flat = decodeRscStream(html);
  if (!Array.isArray(flat)) return null;
  const cache = new Map();
  function get(index) {
    if (!Number.isInteger(index) || index < 0 || index >= flat.length) return null;
    if (cache.has(index)) return cache.get(index);
    const value = flat[index];
    let result = value;
    const ref = isRefDict(value) ? value : decodeRscChunk(value);
    if (ref) {
      result = {};
      Object.keys(ref).forEach((k) => {
        result[String(get(Number(k.slice(1))))] = get(ref[k]);
      });
    }
    cache.set(index, result);
    return result;
  }
  const root = get(0);
  const pageKey = kind === 'minimax' ? 'minimax-reset' : 'codex-reset';
  const data = root && root.loaderData && root.loaderData[pageKey];
  if (!data || !Array.isArray(data.calendar)) return null;
  const posts = new Map();
  for (let i = 0; i < flat.length; i += 1) {
    const item = get(i);
    if (item && /^\d{15,25}$/.test(String(item.id || '')) && item.url) {
      posts.set(String(item.id), item);
    }
  }
  const events = [];
  const cutoff = kind === 'codex-aihot' ? Date.now() - 40 * 24 * 3600 * 1000 : 0;
  const calendar = Array.isArray(data.calendar) ? data.calendar.map(get) : [];
  calendar.forEach((row) => {
    if (!row || !row.date || !row.eventId) return;
    const idMatch = /(\d{15,25})/.exec(String(row.eventId));
    const tweetId = idMatch ? idMatch[1] : '';
    const post = tweetId ? posts.get(tweetId) : null;
    const baseDate = row.startedAt || `${row.date}T12:00:00+08:00`;
    const t = toIsoZ(baseDate);
    if (!t || (cutoff && new Date(t).getTime() < cutoff)) return;
    const link = statusLink(post && post.url);
    const u = (link && link.url) || (tweetId ? `https://x.com/i/status/${tweetId}` : '');
    if (!u) return;
    const event = {
      p: kind === 'minimax' ? 'minimax' : 'codex',
      t,
      k: row.type === 'reset_credit' ? 'banked' : 'reset',
      s: kind === 'minimax' ? '所有 MiniMax 订阅用户' : 'Codex 与 ChatGPT Work 付费用户',
      h: (post && post.author) || (kind === 'minimax' ? 'ronny_minimax' : 'thsottiaux'),
      u,
    };
    const text = post && (post.fullText || post.text);
    if (text) event.x = resetCleanText(text);
    if (row.counted === false || /待核实|预告/.test(String(row.label || ''))) event.v = 'forecast';
    else if (row.state === 'pending') event.v = 'observed';
    pushEvent(events, event);
  });
  return { events };
}

const NORMALIZERS = {
  codex: normalizeCodex,
  'codex-aihot': (snapshot) => (snapshot && Array.isArray(snapshot.events) ? snapshot.events : []),
  claude: normalizeClaude,
  gemini: normalizeGemini,
  grok: normalizeGrok,
  minimax: (snapshot) => (snapshot && Array.isArray(snapshot.events) ? snapshot.events : []),
};

export function normalizeSnapshot(kind, snapshot) {
  const fn = NORMALIZERS[kind];
  return fn && snapshot ? fn(snapshot) : [];
}

// 以「平台 + 推文 ID」为键：同一官方推文在不同追踪站的时间粒度不同也视为同一事件。
function eventKey(event) {
  const match = /status\/(\d+)/.exec(String(event.u || ''));
  return match ? event.p + '|' + match[1] : event.p + '|' + String(event.u || '') + '|' + String(event.t || '');
}

// 内置快照优先：远程记录只补充本地没有的条目，不覆盖人工核对过的内容。
export function mergeResetEvents(base, remote) {
  const map = new Map();
  (Array.isArray(base) ? base : []).forEach((event) => { if (event && event.t && event.u) map.set(eventKey(event), event); });
  (Array.isArray(remote) ? remote : []).forEach((event) => {
    if (!event || !event.t || !event.u) return;
    const key = eventKey(event);
    if (!map.has(key)) map.set(key, event);
  });
  return Array.from(map.values()).sort((a, b) => (a.t < b.t ? 1 : a.t > b.t ? -1 : 0));
}

export async function fetchSourceSnapshot(source, fetchImpl, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(source.url, {
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; AIHOTNewsReader/1.0)',
        accept: 'text/html,application/xhtml+xml',
      },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const text = await response.text();
    if (text.length > 3 * 1024 * 1024) throw new Error('来源页面过大');
    if (source.kind === 'minimax' || source.kind === 'codex-aihot') {
      const snapshot = extractAihotResetSnapshot(text, source.kind);
      if (!snapshot) throw new Error('未解析到快照数据');
      return snapshot;
    }
    const snapshot = pickSnapshot(extractSnapshots(text), source.kind);
    if (!snapshot) throw new Error('未解析到快照数据');
    return snapshot;
  } finally {
    clearTimeout(timer);
  }
}

let memoryCache = null;

export function clearResetSyncMemoryCache() {
  memoryCache = null;
}

function isFresh(entry, now) {
  return !!(entry && entry.fetchedAt && now - entry.fetchedAt < RESET_SYNC_TTL_MS);
}

export async function loadResetEvents(base, options = {}) {
  const now = options.now || Date.now();
  const fetchImpl = options.fetchImpl || fetch;
  const cache = 'cache' in options
    ? options.cache
    : (typeof caches !== 'undefined' && caches && caches.default ? caches.default : null);

  if (isFresh(memoryCache, now)) {
    return Object.assign({}, memoryCache.payload, { sync: Object.assign({}, memoryCache.payload.sync, { mode: 'memory' }) });
  }

  if (cache) {
    try {
      const hit = await cache.match(RESET_SYNC_CACHE_KEY);
      if (hit) {
        const data = await hit.json();
        if (isFresh(data, now)) {
          memoryCache = { fetchedAt: data.fetchedAt, payload: data };
          return Object.assign({}, data, { sync: Object.assign({}, data.sync, { mode: 'cache' }) });
        }
      }
    } catch (_) { /* 缓存不可用时继续实时抓取 */ }
  }

  const results = await Promise.allSettled(RESET_SOURCES.map((source) => fetchSourceSnapshot(source, fetchImpl)));
  const remote = [];
  const sources = [];
  let firstError = '';
  results.forEach((result, index) => {
    const source = RESET_SOURCES[index];
    if (result.status === 'fulfilled') {
      const events = normalizeSnapshot(source.kind, result.value);
      remote.push(...events);
      sources.push({ id: source.id, ok: true, count: events.length });
    } else {
      const message = result.reason && result.reason.message ? result.reason.message : String(result.reason);
      if (!firstError) firstError = message;
      sources.push({ id: source.id, ok: false, count: 0, error: message.slice(0, 120) });
    }
  });

  const live = sources.filter((item) => item.ok).length;
  const events = live ? mergeResetEvents(base, remote) : (Array.isArray(base) ? base : []);
  const payload = {
    events,
    fetchedAt: now,
    sync: {
      ok: live > 0,
      mode: 'live',
      live,
      total: RESET_SOURCES.length,
      added: Math.max(0, events.length - (Array.isArray(base) ? base.length : 0)),
      syncedAt: new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      error: live ? '' : firstError.slice(0, 120),
      sources,
    },
  };

  memoryCache = { fetchedAt: now, payload };
  if (cache) {
    try {
      await cache.put(RESET_SYNC_CACHE_KEY, new Response(JSON.stringify(payload), { headers: { 'content-type': 'application/json' } }));
    } catch (_) { /* 缓存写入失败不影响本次响应 */ }
  }
  return payload;
}
