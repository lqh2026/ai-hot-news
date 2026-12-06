# AI Hot News

> 🇬🇧 **English** (shown by default) · [🇨🇳 切换为中文](#中文说明)

A Chinese AI news aggregator with two implementations. This repository's default branch (`main`) holds the front-end Demo; the full relay-backed online edition lives in the `online-relay-edition` branch.

## Implementation 1 — Front-end Demo (this branch, `main`)

A single-page app that shows Chinese AI news from public RSS feeds out of the box. No API Key is required. **API Settings** are optional and only enable model-based generation/enhancement.

### Features

- Public RSS sources fetched server-side by the Worker; no client-side Key required
- Built-in Anthropic News source: because Anthropic does not publish an official RSS feed, the Worker parses the official Newsroom page on every refresh with no-store caching
- Built-in 新智元公众号 source: the official WeChat account is converted through a maintained public wechat2rss feed and re-fetched on every refresh
- Source manager: add, validate, enable/disable and delete custom RSS/Atom feeds; custom feeds are stored in the current browser and proxied through a URL-validated Worker endpoint
- Daily hotspot panel at the top of the feed: only items scored 85+ qualify (up to 6, sorted by score)
- Recent news grouped by calendar day across a 7-day window; click a date to expand or collapse its items
- Favorites: star button on every item, saved in localStorage and viewable from the sidebar "Favorites" entry
- Optional model API: Anthropic Claude, OpenAI, DeepSeek, Qwen, Zhipu GLM, Moonshot Kimi, Volcengine Ark, OpenRouter, or any OpenAI-compatible endpoint
- 9 fixed tag filters, scoring display, sources and rationale
- Manual refresh with timeout control and duplicate-request guard; real errors are shown with a retry action, never silently replaced by fake data
- Timeline rendered from original publication times; unknown times show `--:--` (never randomized)
- All model-produced fields are HTML-escaped before rendering; URLs pass a protocol allowlist; external links use `noopener,noreferrer`
- CSP restricts script source to same-origin `app.js`; network access is limited to the configured model endpoint
- Reset monitor: a sidebar view tracking official quota resets and reset cards for Codex, Antigravity, Claude and Grok Bot, with per-platform tabs, latest announcement card, X original post link and on-demand original text, 90-day stats, and a month-navigable calendar of real reset records
- Reset data is synchronised automatically: the Worker pulls the four reset trackers every 15 minutes (cached at the edge and in memory), merges new announcements into the built-in snapshot without overwriting verified entries, and falls back to the built-in snapshot when a source is unavailable; the page shows the last sync time and healthy source count
- Responsive layout (desktop / mobile), dark/light theme toggle persisted in the browser, live date-time clock in the top-left, GitHub repository entry with the official GitHub logo
- Keyboard accessible

### Run

1. Enable GitHub Pages in repository settings, or open `index.html` directly.
2. The page loads public AI news automatically. Optionally click **API Settings** to enable model generation.
3. Click Refresh in the top-right corner to fetch news.

API calls **incur costs**, billed to your own Key. The sidebar "Clear API Config" removes local credentials at any time. The page no longer blocks access with a login modal; configure the API in Settings after opening.

### Configuration

Open **API Settings** in the page. Presets fill the Base URL and model for each provider; both fields remain editable for custom endpoints.

| Field | Description |
| --- | --- |
| Provider | Preset for Anthropic / OpenAI / DeepSeek / Qwen / Zhipu / Moonshot / Ark / OpenRouter / custom |
| Base URL | OpenAI-compatible endpoints use `/chat/completions`; Anthropic uses `/messages` |
| Model | Model ID supported by the selected endpoint |
| API Key | Stored only in this browser |

### Security notes

- The API configuration is stored in browser `localStorage` and sent directly to the selected endpoint. Anthropic requests use `anthropic-dangerous-direct-browser-access`; OpenAI-compatible requests use `Authorization: Bearer`. Shared machines, browser extensions, or same-origin scripts may read it.
- **Production should use a server-side proxy**: keep the Key in a server environment variable and let the front end call your own backend.
- Mitigations in place: unified HTML escaping, field type checks and tag allowlist, URL protocol allowlist, errors emitted via `textContent`, and CSP restricting `script-src` / `connect-src` / `img-src`.

### Known limitations / planned

These features are **not implemented**; sidebar entries are placeholders that show an explicit notice rather than switching to the same data:

- Keyword search, dark-mode toggle, source submission, admin panel
- Multi-agent collection / summarization / translation pipeline, scheduled auto-refresh (currently manual)
- Server-side proxy, result cache, automated tests and CI

News content and original links are generated by the model and may be inaccurate or stale. Only Anthropic Claude uses the built-in web search tool; other providers may not have live web access. Always verify against the source site.

### File structure

| File | Purpose |
| --- | --- |
| `index.html` | Page structure and styles (incl. CSP), no inline scripts or inline handlers |
| `app.js` | Config, API calls, data validation, rendering and interactions (event delegation) |
| `README.md` | This document |

---
---

<a id="中文说明"></a>

## 中文说明

> [🇬🇧 Back to English](#ai-hot-news)

中文 AI 热点资讯项目，包含两套实现。本仓库默认分支（`main`）为纯前端 Demo；功能完整的在线版在 `online-relay-edition` 分支。

### 实现一：纯前端 Demo（当前分支 main）

打开页面即自动展示来自公开 RSS 源的中文 AI 资讯，无需配置 API Key。「API 设置」仅用于可选的模型生成与增强；无定时任务或数据流水线。

**功能**：
- 公开 RSS 源由 Worker 服务端抓取，页面打开即显示资讯，无需客户端 Key
- 内置 Anthropic 官网实时信源：官网未提供 RSS，Worker 在每次打开或刷新时以 no-store 方式实时解析官方 Newsroom 页面
- 内置「新智元公众号」信源：官方微信公众号内容经公开 wechat2rss 源转换，每次刷新实时拉取
- 信源管理：可添加、验证、启用/停用、删除自定义 RSS/Atom 信源；配置仅保存在当前浏览器，Worker 对自定义地址做公网域名与重定向校验
- 首页顶部「当日热点资讯」模块：仅评分 ≥ 85 分的资讯入选（最多 6 条，按评分排序）
- 最近 7 天资讯按日期分组，点击日期可展开或收起当天资讯
- 收藏：每条资讯右上角 ☆ 可收藏，数据保存在 localStorage，可在侧栏「收藏」中查看与取消
- 可选模型接口：Anthropic Claude、OpenAI、DeepSeek、通义千问、智谱 GLM、Moonshot Kimi、火山方舟、OpenRouter 或任意 OpenAI 兼容接口
- 标签筛选（9 个固定标签）、评分展示、来源与推荐理由
- 手动刷新、请求超时控制、防重复请求；失败时展示真实错误与重试入口，**不回退到假数据**
- 依据原文发布时间渲染时间轴，时间未知显示 `--:--`（不生成随机时间）
- 所有模型字段渲染前统一 HTML 转义；URL 做协议白名单校验；外链使用 `noopener,noreferrer`
- 通过 CSP 限制脚本来源（仅同源 `app.js`）；网络请求仅发往所配置的模型接口
- 重置监控：侧栏入口，追踪 Codex、Antigravity、Claude、Grok Bot 四个平台的官方额度重置与重置卡发放；含平台切换、上一次重置卡片、X 原帖链接与按需加载的英文原文、近 90 天统计、可前后翻月的真实重置日历
- 重置数据自动同步：Worker 每 15 分钟拉取四个重置追踪站（边缘缓存 + 内存缓存），将新公告合并进内置快照且不覆盖已核对条目；来源不可用时自动回落内置快照，页面显示最近同步时间与可用来源数
- 响应式布局（PC / 移动端）、侧栏深色/浅色背景切换并持久化、左上角实时日期时间（秒级）、GitHub 官方入口（使用 GitHub 官方 Logo 图片）
- 键盘可访问

**运行**：
1. 在仓库设置中开启 GitHub Pages，或直接用浏览器打开 `index.html`。
2. 页面会自动加载公开 AI 资讯；如需模型生成，可点击右上角「API 设置」。
3. 点击右上角「刷新」获取资讯。

API 调用会**产生费用**，由使用者自己的 Key 承担。侧栏「清除 API 配置」可随时删除本地凭据。页面不再以登录弹窗拦截访问，打开后在设置中配置 API 即可。

**配置**（在页面「API 设置」中填写）：预设会自动填入对应服务商的 Base URL 与模型，两者均可手动修改以支持自定义接口。

| 字段 | 说明 |
| --- | --- |
| 服务商 | Anthropic / OpenAI / DeepSeek / 通义千问 / 智谱 / Kimi / 火山方舟 / OpenRouter / 自定义 |
| Base URL | OpenAI 兼容接口自动拼接 `/chat/completions`；Anthropic 拼接 `/messages` |
| 模型 | 所选接口支持的模型 ID |
| API Key | 仅保存在当前浏览器 |

**安全说明**：
- API 配置保存在浏览器 `localStorage`，并直接发往所选接口。Anthropic 请求使用 `anthropic-dangerous-direct-browser-access` 头，OpenAI 兼容请求使用 `Authorization: Bearer`。共享设备、浏览器扩展或同源脚本都可能读取该 Key。
- **生产环境应改为服务端代理**：Key 放服务端环境变量，前端只请求自有后端。
- 已采取的防护：统一 HTML 转义、字段类型校验与标签白名单、URL 协议白名单、错误信息用 `textContent` 输出、CSP 限制 `script-src` / `connect-src` / `img-src`。

**已知限制 / 规划中**（以下功能**尚未实现**，侧栏入口为占位，点击会明确提示）：
- 关键词搜索、深浅色切换、信源提报、后台管理
- 多 Agent 采集 / 摘要 / 翻译流水线、定时自动更新（当前手动刷新）
- 服务端代理、结果缓存、自动化测试与 CI

资讯内容与原文链接由模型生成，可能不准确或链接失效。仅 Anthropic Claude 使用内置联网搜索工具，其他服务商可能不具备实时联网能力，请以来源站点为准。

### 实现二：AI 热点在线版（分支 online-relay-edition）

文件：`ai-hotspots-online.html` + `hotspots_relay.py`。九类以上信源并发抓取，服务端解析 RSS 与 HTML，浏览器端按日期分组展示。

**主要功能**：
- 侧边栏六项：精选（总分 ≥75）、全部 AI 动态、热点榜（Top5 含热度与来源日期）、AI 日报、主题、收藏；X（推特）菜单跳转 x.com
- 信源：量子位、36氪、极客公园、爱范儿、Solidot、少数派、OpenAI、Anthropic、虎嗅、DeepSeek 官方、MiniMax 官方、智谱官方、AIBase、IT之家（智能科技 / 科技公司发布 / 大模型），并支持自定义 RSS「名称|地址」与公众号公开 feed
- AI 增强：OpenAI 兼容接口筛选、评分、理由与今日速览，失败自动回退规则评分
- 收藏（localStorage）、品牌自定义（名称 / 小字 / LOGO）、深浅色切换、手机扫码查看
- X 通道：侧栏独立入口 + 设置博主账号 / Bearer Token / 代理模板；实时抓取需用户提供 RSSHub feed 或 API 凭证

**运行**：
```bash
pip install -r requirements.txt
python3 hotspots_relay.py
# 打开 http://127.0.0.1:8787/ai-hotspots-online.html
```
也可双击 `启动热点服务.command`；公网访问用 `启动公网访问.command`（免费隧道地址会轮换）。中转监听 `PORT`（默认 8787），`RELAY_HOST=127.0.0.1` 可收回本机；含 SSRF 白名单与 90 秒缓存。

**数据说明**：微信公众号无官方 RSS，优先用 Wechat2RSS 公开 feed（`https://wechat2rss.xlab.app/list/all.html`）；搜狗微信通道对部分出口 IP 限流，不保证可用。

### 文件结构

| 文件 | 作用 |
| --- | --- |
| `index.html` | 页面结构与样式（含 CSP），无内联脚本与内联事件 |
| `app.js` | 配置、API 调用、数据校验、渲染与交互 |
| `README.md` | 本文档 |
| `ai-hotspots-online.html` | 在线版页面（分支 online-relay-edition） |
| `hotspots_relay.py` | 在线版中转服务（同上） |

### 项目地址

https://github.com/lqh2026/ai-hot-news

> `worker.js` 为构建产物：重置同步逻辑的源文件是 `resets-sync.mjs`，由构建脚本内联进 `worker.js`；修改同步规则后需重新生成 `worker.js`。
