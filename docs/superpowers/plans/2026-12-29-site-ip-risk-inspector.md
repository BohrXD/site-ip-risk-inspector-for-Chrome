# Site IP & Risk Inspector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一款零配置开箱即用的 Chrome MV3 扩展，自动在网页悬浮胶囊、工具栏图标 Badge 与 Popup 仪表盘中显示当前访问网站检测到的客户端出口 IP、简体中文归属地，以及访问被判定为 Robot、批量请求和代理的三维风险程度（0–100% 及命中依据）。

**Architecture:** Background Service Worker 通过只读 `webRequest` 被动捕获连接层 IP、Cloudflare 边缘响应头与站点滑动窗口请求速率，协同同源 `/cdn-cgi/trace` 与国内/国际 IPv4 同协议族双栈探针智能判定分流出口，并经三级情报降级链与本地 ASN 启发式库生成风险画像。Content Script 编译为自包含 IIFE 并在 `closed` Shadow DOM 中渲染无污染悬浮胶囊，配合环境指纹与 WebRTC 探测完成实时三维风控评估。

**Tech Stack:** Chrome Extension Manifest V3, Vanilla ES Modules (Node.js v24+), Node built-in test runner (`node:test`, `node:assert/strict`), Node `zlib` PNG binary encoder, Closed Shadow DOM CSS.

**Spec:** `docs/superpowers/specs/2026-12-29-site-ip-risk-inspector-design.md`

## Global Constraints

- 全部界面文案、风险因子描述、状态标签与交付文档必须使用简体中文。
- 严格遵守隐私红线：目标站点的 `connectionIp` 仅限本地内存判断协议族、回环与 Fake-IP（`198.18.0.0/15`）及本地展示，严禁外发至任何第三方 IP 情报接口。
- 严禁向非 Cloudflare 站点发起 `/cdn-cgi/trace` 请求；仅当主文档响应头明确包含 `cf-ray` 或 `server` 含 `cloudflare` 时方可探测同源 trace。
- 国内基准探针链严禁包含 `*.cloudflare.com` 或海外代理规则域名，防止代理分流污染国内直连出口缓存。
- 页面悬浮胶囊必须挂载在 `attachShadow({ mode: 'closed' })` 中，所有动态数据使用安全 DOM API（`textContent`）渲染，严禁将外部 API 字符串拼入 `innerHTML`；全屏模式与打印模式下自动隐藏。
- 对页面人机验证元素仅做只读检测提示，严禁执行任何点击、求解或绕过操作。
- 基准探针缓存 TTL 为 90 秒，IP 情报缓存 TTL 为 10 分钟（LRU 上限 100 条），并发相同探测请求必须合并（In-flight Deduplication）。

## Review Focus

1. **后缀伪造域名误匹配国内直连（如 `notbaidu.com` 或 `evil-qq.com`）**：域名后缀匹配若只用 `.endsWith('baidu.com')` 会把海外无关域名误判为国内直连，必须严格校验点号边界（精确相等或以 `.baidu.com` 结尾）—— 已固化于 Task 1 测试。
2. **强制门户/网关错误 HTML 被误解析为探针响应或导致 JSON 崩溃**：探针或情报 API 返回 HTML 登录页、`success: false` 或 Bogon 私网 IP 时，解析器必须安全返回 `null` 并优雅降级到下一数据源，绝不抛出未捕获异常 —— 已固化于 Task 2 测试。
3. **Clash 系统全局代理（`127.0.0.1`）与 TUN Fake-IP（`198.18.0.15`）下国内网站被误判为海外代理**：当 `cnProbeConnectionIp` 自身也是回环/Fake-IP 时，访问 `bilibili.com` 或 `gov.cn` 必须走 `split_direct` 国内直连出口，而仅在 `cnProbeConnectionIp` 为真实公网 IP 且页面连接 `127.0.0.1`（浏览器 PAC/SwitchyOmega 分流）时才优先判为代理 —— 已固化于 Task 3 测试。
4. **原生 IPv4/IPv6 双栈无代理宽带误报“分流代理”与“WebRTC 泄露”**：直连双栈用户在 WebRTC 同时暴露本机原生 IPv4 与 IPv6 时，不应触发 `+25` WebRTC 代理泄露告警 —— 已固化于 Task 3 与 Task 4 测试。
5. **恶意/异常 ISP 名称或 URL 注入导致悬浮窗/Popup XSS，以及同一时间多标签页并发触发外部 API 雪崩**：UI 渲染包含 `<img src=x onerror=...>` 的 ISP 字段时必须纯文本安全转义渲染；协调器并发刷新多个标签页时基准探针只发起一次网络调用 —— 已固化于 Task 6 与 Task 7 测试。

---

### Task 1: IP/网络分类工具与地理时区中文化模块

**Files:**
- Create: `package.json`
- Create: `src/core/ip-utils.js`
- Create: `src/core/geo-format.js`
- Test: `tests/core/ip-and-geo.test.js`

**Interfaces:**
- Consumes: none
- Produces:
  - `src/core/ip-utils.js`:
    - `getIpFamily(ip: string) -> 'ipv4' | 'ipv6' | null`
    - `isLoopbackIp(ip: string) -> boolean`
    - `isFakeIp(ip: string) -> boolean`
    - `isPrivateOrReservedIp(ip: string) -> boolean`
    - `isPublicIp(ip: string) -> boolean`
    - `maskIp(ip: string) -> string`
    - `extractHostname(rawUrl: string) -> { protocol: string, hostname: string, isInspectableHttp: boolean }`
    - `isLocalHostname(hostname: string) -> boolean`
    - `isMainlandChinaDomain(hostname: string) -> boolean`
  - `src/core/geo-format.js`:
    - `countryCodeToFlag(countryCode: string) -> string`
    - `countryCodeToZhName(countryCode: string, fallbackName?: string) -> string`
    - `formatLocationText(input: { countryCode?: string, countryName?: string, regionName?: string, cityName?: string }) -> { countryCode: string, countryNameZh: string, regionName: string, cityName: string, locationText: string, shortLocationText: string, flagEmoji: string }`
    - `isTimezoneMismatched(browserTz: string, ipTz: string, ipCountryCode?: string) -> boolean`

- [ ] **Step 1: 创建 `package.json`（配置 `"type": "module"` 与 `"test": "node --test"`）并编写失败测试 `tests/core/ip-and-geo.test.js`**

测试覆盖：
- `getIpFamily`、`isLoopbackIp`（`127.0.0.1`, `::1`）、`isFakeIp`（`198.18.0.1`, `198.19.255.254` 为 `true`，`198.20.0.1` 为 `false`）、`isPublicIp`（排除 RFC1918 `10.0.0.1`, `172.16.5.4`, `192.168.1.1`, `169.254.1.1`, `fe80::1`, `fc00::1` 及 Fake-IP）。
- `maskIp('104.28.14.92') === '104.28.*.*'` 及 IPv6 打码 `'2606:4700:4700::1111' -> '2606:4700:*:*'`。
- `extractHostname` 对 `https://sub.bilibili.com:8443/video`、`chrome://extensions`、`http://localhost:3000` 的解析。
- `isMainlandChinaDomain`：`www.bilibili.com` -> `true`、`gov.cn` -> `true`、`notbaidu.com` -> `false`、`evil-qq.com` -> `false`、`chatgpt.com` -> `false`。
- `formatLocationText`：`'US'` -> `'🇺🇸'` & `'美国 · 加利福尼亚 · 洛杉矶'`；直辖市去重 `{ countryCode: 'CN', regionName: '上海市', cityName: '上海' }` -> `'中国 · 上海'`。
- `isTimezoneMismatched`：`('Asia/Shanghai', 'America/Los_Angeles', 'US')` -> `true`；`('Asia/Shanghai', 'Asia/Urumqi', 'CN')` -> `false`；任一为空时不误报返回 `false`。

- [ ] **Step 2: 运行测试验证其按预期失败（RED）**

Run: `node --test tests/core/ip-and-geo.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `src/core/ip-utils.js`

- [ ] **Step 3: 实现 `src/core/ip-utils.js` 与 `src/core/geo-format.js`**

内置 120+ 中国大陆常见直连根域名集合，严格按点号边界匹配；利用字典 + `Intl.DisplayNames(['zh-CN'], { type: 'region' })` 实现全量 ISO 国家/地区码简体中文转换；利用 `Intl.DateTimeFormat` 时区偏移对比与同国多时区白名单实现 `isTimezoneMismatched`。

- [ ] **Step 4: 运行测试验证全部通过（GREEN）**

Run: `node --test tests/core/ip-and-geo.test.js`
Expected: PASS (0 failures)

- [ ] **Step 5: 提交 Task 1**

```bash
git add package.json src/core/ip-utils.js src/core/geo-format.js tests/core/ip-and-geo.test.js
git commit -m "feat(core): add IP classification utilities and Chinese geo/timezone formatters"
```

---

### Task 2: 本地 ASN 机房启发式识别与多源探针/情报融合模块

**Files:**
- Create: `src/core/asn-heuristics.js`
- Create: `src/core/intel-providers.js`
- Test: `tests/core/intel-providers.test.js`

**Interfaces:**
- Consumes: `getIpFamily`, `isPublicIp` from `src/core/ip-utils.js`; `formatLocationText` from `src/core/geo-format.js`
- Produces:
  - `src/core/asn-heuristics.js`:
    - `classifyAsnAndOrg(input: { asn?: number | string | null, org?: string, isp?: string }) -> { isDatacenter: boolean, isVpnProvider: boolean, matchedRule: string | null }`
  - `src/core/intel-providers.js`:
    - `CN_PROBE_URLS: string[]` (纯国内接口列表，不含任何 `cloudflare.com` 域名)
    - `GLOBAL_PROBE_URLS: string[]` (首选 `https://1.1.1.1/cdn-cgi/trace` 与 `https://api-ipv4.ip.sb/geoip`)
    - `parseCfTrace(text: string) -> { ip: string, countryCode: string, colo: string } | null`
    - `parseIpipJson(payload: unknown) -> { ip: string, countryCode: string, countryName: string, regionName: string, cityName: string, isp: string } | null`
    - `parseUserAgentInfoJson(payload: unknown) -> { ip: string, countryCode: string, countryName: string, regionName: string, cityName: string, isp: string } | null`
    - `parsePconlineText(text: string) -> { ip: string, countryCode: string, regionName: string, cityName: string, isp: string } | null`
    - `mergeIpIntel(ip: string, partials: Array<object | null>) -> IpIntel`
    - `probeCnExit(fetchFn: Function, options?: { timeoutMs?: number }) -> Promise<object | null>`
    - `probeGlobalExit(fetchFn: Function, options?: { timeoutMs?: number }) -> Promise<object | null>`
    - `probeIpv6Exit(fetchFn: Function, options?: { timeoutMs?: number }) -> Promise<object | null>`
    - `probeSameOriginCfTrace(hostname: string, fetchFn: Function, options?: { timeoutMs?: number }) -> Promise<{ ip: string, countryCode: string, colo: string } | null>`
    - `lookupIpIntel(ip: string, fetchFn: Function, fallbackHint?: object | null) -> Promise<IpIntel>`

- [ ] **Step 1: 编写失败测试 `tests/core/intel-providers.test.js`**

测试覆盖：
- `classifyAsnAndOrg` 识别常见机房/云/VPN ASN（如 AS13335 Cloudflare, AS14061 DigitalOcean, AS20473 Choopa/Vultr, AS9009 M247, AS16509 AWS）为 `isDatacenter: true`，识别家庭宽带（如 AS4134 Chinanet, AS4837 China Unicom, AS7922 Comcast）为 `isDatacenter: false`。
- `CN_PROBE_URLS` 中断言不存在任何包含 `cloudflare` 的 URL。
- `parseCfTrace` 正确解析真实 trace 文本，且对强制门户 HTML `<html>Login</html>` 或私网 IP 返回 `null`。
- `probeCnExit` 与 `probeGlobalExit` 在首个接口超时/500 时自动降级到第二、第三顺位接口成功返回。
- `lookupIpIntel` 同时融合 `ipapi.is` 的风控布尔标记与 `ipwho.is?lang=zh-CN` 的中文省市名称；当 `ipapi.is` 失败时，自动降级到 `ipwho.is` + `classifyAsnAndOrg` 依然准确标出机房 `isDatacenter: true`；当所有外部情报均失败时，用 `fallbackHint` 安全返回基础 `IpIntel` 不崩溃。

- [ ] **Step 2: 运行测试验证失败（RED）**

Run: `node --test tests/core/intel-providers.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`

- [ ] **Step 3: 实现 `src/core/asn-heuristics.js` 与 `src/core/intel-providers.js`**

内置 60+ 主流云厂商/IDC/VPN 托管商 ASN 编号集合与组织关键词正则；实现各探针响应解析器、多源并发+降级请求管道与 `mergeIpIntel`。

- [ ] **Step 4: 运行测试套件验证通过（GREEN）**

Run: `node --test`
Expected: PASS (all tests in `ip-and-geo` and `intel-providers` green)

- [ ] **Step 5: 提交 Task 2**

```bash
git add src/core/asn-heuristics.js src/core/intel-providers.js tests/core/intel-providers.test.js
git commit -m "feat(core): add ASN datacenter heuristics and resilient multi-source IP intel pipeline"
```

---

### Task 3: 分流路由感知出口判定引擎

**Files:**
- Create: `src/core/route-resolver.js`
- Test: `tests/core/route-resolver.test.js`

**Interfaces:**
- Consumes: `getIpFamily`, `isLoopbackIp`, `isFakeIp`, `isPublicIp`, `isLocalHostname`, `isMainlandChinaDomain` from `src/core/ip-utils.js`
- Produces:
  - `isCloudflareResponseHeaders(headers?: Array<{ name: string, value?: string }>) -> boolean`
  - `describeConnectionIp(connectionIp?: string | null) -> { raw: string, kind: 'public_ipv4' | 'public_ipv6' | 'fake_ip' | 'local_proxy' | 'private' | 'unknown', label: string }`
  - `resolveSiteEgress(input: { hostname: string, sameOriginTrace?: { ip: string, countryCode?: string, colo?: string } | null, connectionIp?: string | null, cnProbeConnectionIp?: string | null, cnExit?: { ip: string, countryCode?: string, isDatacenter?: boolean } | null, globalExit?: { ip: string, countryCode?: string, isDatacenter?: boolean } | null, ipv6Exit?: { ip: string, countryCode?: string } | null, userOverride?: 'auto' | 'direct' | 'proxy' }) -> { ip: string | null, mode: string, modeLabel: string, confidence: 'exact' | 'high' | 'medium' | 'low', isSplitEnvironment: boolean, isProxyChannel: boolean, connectionInfo: object, reason: string }`

- [ ] **Step 1: 编写失败测试 `tests/core/route-resolver.test.js`**

测试覆盖规范 5.2 节全部分支：
- 内网地址 `localhost` / `192.168.1.1` -> `mode: 'local_network'`。
- Cloudflare 响应头识别（`cf-ray` 或 `server: cloudflare` 为 `true`，`server: nginx` 为 `false`）。
- P0 同源实测优先：即使在分流环境下，某站点有专属日本节点 `sameOriginTrace.ip = '172.67.1.9'`（实际客户端出口 IP `'45.32.18.99'`），返回 `'45.32.18.99'` 且 `mode: 'same_origin_trace'`。
- P1 用户手动覆盖：`userOverride: 'direct'` 与 `'proxy'`。
- P2 全局统一出口：`cnExit.ip === globalExit.ip` 时 `isSplitEnvironment: false, mode: 'unified_exit'`；若此时目标站点 `connectionIp` 是公网 IPv6 `'2606:4700::1'` 且存在 `ipv6Exit.ip = '240e:3a1::88'`，自动匹配返回客户端 IPv6 `'240e:3a1::88'`。
- P3.1 SwitchyOmega/PAC 浏览器分流：`cnProbeConnectionIp` 为公网 `'61.135.169.121'`，但当前 `.cn` 测试站点 `connectionIp` 为 `'127.0.0.1'` -> 判定走代理通道 `globalExit.ip`（`mode: 'split_proxy'`）。
- P3.2 Clash 系统代理（`cnProbeConnectionIp = '127.0.0.1'`, `connectionIp = '127.0.0.1'`）与 Clash TUN Fake-IP（`connectionIp = '198.18.0.25'`）下：访问 `www.bilibili.com` 准确返回 `cnExit.ip`（`mode: 'split_direct'`），访问 `github.com` 准确返回 `globalExit.ip`（`mode: 'split_proxy'`）。

- [ ] **Step 2: 运行测试验证失败（RED）**

Run: `node --test tests/core/route-resolver.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`

- [ ] **Step 3: 实现 `src/core/route-resolver.js`**

严格实现 5.2 节优先级状态机、`isCloudflareResponseHeaders` 与 `describeConnectionIp`。

- [ ] **Step 4: 运行测试套件验证通过（GREEN）**

Run: `node --test`
Expected: PASS (0 failures)

- [ ] **Step 5: 提交 Task 3**

```bash
git add src/core/route-resolver.js tests/core/route-resolver.test.js
git commit -m "feat(core): implement route-aware split-tunnel egress resolver"
```

---

### Task 4: 滑动窗口请求速率统计器与三维风控评分引擎

**Files:**
- Create: `src/core/request-tracker.js`
- Create: `src/core/risk-scorer.js`
- Test: `tests/core/risk-scorer.test.js`

**Interfaces:**
- Consumes: `getIpFamily`, `isPublicIp` from `src/core/ip-utils.js`; `isTimezoneMismatched` from `src/core/geo-format.js`
- Produces:
  - `src/core/request-tracker.js`:
    - `createRequestTracker(options?: { maxHosts?: number }) -> { recordEvent(event: { hostname: string, isNavigation?: boolean, statusCode?: number, isChallengeHeader?: boolean, now?: number }): void, getMetrics(hostname: string, now?: number): { navigations10s: number, navigations60s: number, requests10s: number, requests60s: number, rateLimited60s: number } }`
  - `src/core/risk-scorer.js`:
    - `scoreToLevel(score: number) -> { level: 'low' | 'medium' | 'high' | 'critical', label: string, color: string }`
    - `detectWebRtcLeak(params: { selectedIp: string | null, isProxyLike: boolean, webrtcPublicIps?: string[], knownDirectIps?: string[] }) -> { leaked: boolean, leakedIps: string[] }`
    - `evaluateSiteRisk(params: { intel: object | null, route: object, envSignals?: object | null, requestMetrics?: object | null, knownDirectIps?: string[] }) -> { overallScore: number, overallLevel: string, overallLabel: string, badgeColor: string, webrtcLeak: boolean, leakedIps: string[], dimensions: { robot: DimensionResult, bulk: DimensionResult, proxy: DimensionResult } }`

- [ ] **Step 1: 编写失败测试 `tests/core/risk-scorer.test.js`**

测试覆盖：
- `createRequestTracker` 在 `t=0..5000ms` 记录导航与子请求、在 `t=15000ms` 时 `10s` 窗口自动滑出而 `60s` 窗口保留，在 `t=65000ms` 全部过期归零；记录 `statusCode: 429` 时 `rateLimited60s` 递增；超过 `maxHosts` 时淘汰最旧主机。
- 纯净家庭宽带直连 + 正常桌面 Chrome 指纹 -> `robot.score < 15`, `bulk.score < 15`, `proxy.score < 15`，三个维度均为 `'low'`，且每个维度包含 `'safe'` 通过因子。
- 原生双栈直连用户（`isProxyLike: false`，HTTP 走原生 IPv6 `'240e:3a1::1'`，WebRTC 同时返回本机原生 IPv4 `'114.249.1.2'` 与 `'240e:3a1::1'`）-> `webrtcLeak === false`，绝不误加 `+25` 代理分。
- 代理场景 + WebRTC 暴露国内公网 IP + 时区 `Asia/Shanghai` vs `America/Los_Angeles` + 机房 ASN -> `proxy.score >= 75` (`critical`) 且 `webrtcLeak === true`，`leakedIps` 包含暴露的国内 IP。
- 高频突发请求 + HTTP 429 + `isAbuser: true` -> `bulk.score >= 75` (`critical`)。
- `webdriver: true` + `SwiftShader` 软件渲染 -> `robot.score >= 75` (`critical`)。

- [ ] **Step 2: 运行测试验证失败（RED）**

Run: `node --test tests/core/risk-scorer.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`

- [ ] **Step 3: 实现 `src/core/request-tracker.js` 与 `src/core/risk-scorer.js`**

严格按设计规范 5.4 节权重表实现三维打分、0–100 整数裁剪、等级配色映射与中文化可解释因子列表。

- [ ] **Step 4: 运行测试套件验证通过（GREEN）**

Run: `node --test`
Expected: PASS (0 failures)

- [ ] **Step 5: 提交 Task 4**

```bash
git add src/core/request-tracker.js src/core/risk-scorer.js tests/core/risk-scorer.test.js
git commit -m "feat(core): add sliding-window request tracker and 3D risk scoring engine"
```

---

### Task 5: 浏览器环境反爬指纹与 WebRTC 公网候选探测模块

**Files:**
- Create: `src/content/env-signals.js`
- Test: `tests/content/env-signals.test.js`

**Interfaces:**
- Consumes: `isPublicIp` from `src/core/ip-utils.js`
- Produces:
  - `inspectMainWorldAutomationGlobals(win: object) -> string[]` (纯只读函数，可序列化传入 `chrome.scripting.executeScript({ world: 'MAIN' })`)
  - `detectPageChallenge(doc: object) -> { challengeDetected: boolean, challengeType: string | null }` (只读检测 Turnstile / Cloudflare Challenge / reCAPTCHA / hCaptcha DOM 特征，零点击零修改)
  - `collectEnvironmentSignals(deps?: { win?: object, nav?: object, doc?: object, intl?: object, webglRenderer?: string }) -> EnvironmentSignals`
  - `detectWebRtcPublicIps(options?: { RTCPeerConnectionCtor?: Function, timeoutMs?: number }) -> Promise<string[]>`

- [ ] **Step 1: 编写失败测试 `tests/content/env-signals.test.js`**

测试覆盖：
- 正常桌面 Chrome 环境对象 -> `webdriver: false`, `headlessUa: false`, `softwareWebgl: false`, `missingChromeObject: false`。
- 注入 `navigator.webdriver = true`、`HeadlessChrome` UA、`Google SwiftShader` 渲染器、`window.__playwright = true`、以及含 `cf-turnstile` 容器的只读 DOM 节点 -> 各项特征被精准识别，且 DOM 节点未被任何点击或修改。
- 模拟 `RTCPeerConnection` 触发包含私网 `192.168.1.5`、mDNS `.local` 与公网 `114.249.88.12`、`240e:3a1::9` 的 ICE candidate 事件 -> `detectWebRtcPublicIps` 仅提取去重后的公网 IP `['114.249.88.12', '240e:3a1::9']`，并在结束或超时后必定调用 `pc.close()`。

- [ ] **Step 2: 运行测试验证失败（RED）**

Run: `node --test tests/content/env-signals.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`

- [ ] **Step 3: 实现 `src/content/env-signals.js`**

实现纯只读信号采集与带 `try/finally` 自动 `close()` 的 WebRTC STUN 候选提取器。

- [ ] **Step 4: 运行测试套件验证通过（GREEN）**

Run: `node --test`
Expected: PASS (0 failures)

- [ ] **Step 5: 提交 Task 5**

```bash
git add src/content/env-signals.js tests/content/env-signals.test.js
git commit -m "feat(content): add read-only browser bot-fingerprint and WebRTC public IP collectors"
```

---

### Task 6: 后台状态协调器与 MV3 Service Worker

**Files:**
- Create: `src/background/inspector-coordinator.js`
- Create: `src/background/service-worker.js`
- Test: `tests/background/inspector-coordinator.test.js`

**Interfaces:**
- Consumes: `extractHostname`, `maskIp` from `src/core/ip-utils.js`; `CN_PROBE_URLS`, `probeCnExit`, `probeGlobalExit`, `probeIpv6Exit`, `probeSameOriginCfTrace`, `lookupIpIntel` from `src/core/intel-providers.js`; `isCloudflareResponseHeaders`, `resolveSiteEgress` from `src/core/route-resolver.js`; `createRequestTracker` from `src/core/request-tracker.js`; `evaluateSiteRisk` from `src/core/risk-scorer.js`
- Produces:
  - `DEFAULT_SETTINGS: { showFloatingBadge: boolean, maskIpDisplay: boolean, hiddenDomains: string[], badgePosition: { corner: string, x: number | null, y: number | null }, domainOverrides: Record<string, 'auto' | 'direct' | 'proxy'> }`
  - `createInspectorCoordinator(deps: { fetchFn: Function, storage?: object, nowFn?: () => number, onBadgeUpdate?: (tabId: number, badge: { text: string, color: string, title: string }) => void, onSnapshotPush?: (tabId: number, payload: object) => void }) -> Coordinator`
  - Coordinator methods:
    - `init() -> Promise<void>`
    - `handleWebRequestEvent(details: { tabId: number, url: string, type: string, ip?: string, statusCode?: number, responseHeaders?: Array<{ name: string, value?: string }> }) -> void`
    - `inspectTab(tabId: number, url: string, options?: { forceRefresh?: boolean, envSignals?: object }) -> Promise<TabSnapshot>`
    - `updateTabEnvSignals(tabId: number, url: string, envSignals: object) -> Promise<TabSnapshot>`
    - `getTabSnapshot(tabId: number, url?: string) -> Promise<TabSnapshot>`
    - `updateSettings(patch: Partial<typeof DEFAULT_SETTINGS>) -> Promise<typeof DEFAULT_SETTINGS>`
    - `setDomainOverride(hostname: string, mode: 'auto' | 'direct' | 'proxy') -> Promise<TabSnapshot | null>`
    - `toggleDomainHidden(hostname: string, hidden?: boolean) -> Promise<typeof DEFAULT_SETTINGS>`
    - `removeTab(tabId: number) -> void`

- [ ] **Step 1: 编写失败测试 `tests/background/inspector-coordinator.test.js`**

测试覆盖：
- **反噪音铁律验证**：当某标签页主文档响应头不含 Cloudflare 特征时，`inspectTab` **绝不**请求 `https://<hostname>/cdn-cgi/trace`；当 `handleWebRequestEvent` 观察到 `cf-ray` 头时，`inspectTab` 自动请求同源 `/cdn-cgi/trace` 并采用实测出口 IP。
- **并发防雪崩与缓存验证**：5 个标签页同时调用 `inspectTab` 时，`cnExit` 与 `globalExit` 基准探针仅发起 1 轮底层 `fetchFn` 调用；90 秒内切换标签页复用缓存，传入 `forceRefresh: true` 时立即重新探测。
- **探针连接方式捕获**：`handleWebRequestEvent` 收到 `tabId: -1` 且 URL 属于 `CN_PROBE_URLS` 的事件时，自动记录 `cnProbeConnectionIp` 并传递给 `resolveSiteEgress`。
- **Badge 与设置同步**：完成检测后 `onBadgeUpdate` 收到 `{ text: 'US', color: '...' }`；对 `chrome://extensions` 返回 `inspectable: false` 且 Badge 为 `--`；切换 `setDomainOverride('bilibili.com', 'proxy')` 立即重算并持久化设置。

- [ ] **Step 2: 运行测试验证失败（RED）**

Run: `node --test tests/background/inspector-coordinator.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`

- [ ] **Step 3: 实现 `src/background/inspector-coordinator.js` 与 `src/background/service-worker.js`**

实现带并发 Promise 合并锁、LRU 情报缓存、TTL 基准缓存的 `createInspectorCoordinator`，并在 `service-worker.js` 中绑定 Chrome MV3 事件与消息路由（`INSPECT_CURRENT_TAB`, `REPORT_ENV_SIGNALS`, `GET_POPUP_STATE`, `REFRESH_TAB`, `UPDATE_SETTINGS`, `SET_DOMAIN_OVERRIDE`, `TOGGLE_DOMAIN_HIDDEN`）。

- [ ] **Step 4: 运行测试套件验证通过（GREEN）**

Run: `node --test`
Expected: PASS (0 failures)

- [ ] **Step 5: 提交 Task 6**

```bash
git add src/background/inspector-coordinator.js src/background/service-worker.js tests/background/inspector-coordinator.test.js
git commit -m "feat(background): add MV3 inspector coordinator with probe deduplication and cache"
```

---

### Task 7: 页面内 Closed Shadow DOM 自动悬浮胶囊与 Popup 深度诊断面板

**Files:**
- Create: `src/content/floating-badge.js`
- Create: `src/content/index.js`
- Create: `src/popup/popup.html`
- Create: `src/popup/popup.css`
- Create: `src/popup/popup-view.js`
- Create: `src/popup/popup.js`
- Test: `tests/ui/ui-rendering.test.js`

**Interfaces:**
- Consumes: `maskIp` from `src/core/ip-utils.js`; `collectEnvironmentSignals`, `detectWebRtcPublicIps` from `src/content/env-signals.js`
- Produces:
  - `src/content/floating-badge.js`:
    - `buildBadgeViewModel(snapshot: object, settings: object) -> BadgeViewModel`
    - `mountFloatingBadge(options: { doc: Document, win: Window, onAction: (action: object) => void }) -> { render(snapshot: object, settings: object): void, destroy(): void }`
  - `src/popup/popup-view.js`:
    - `buildPopupViewModel(snapshot: object, settings: object) -> PopupViewModel`
    - `renderPopupDom(rootEl: Element, viewModel: PopupViewModel, handlers: object) -> void`

- [ ] **Step 1: 编写失败测试 `tests/ui/ui-rendering.test.js`**

构建轻量真实 DOM 树桩（或最小标准 DOM 元素实现）验证真实行为：
- `buildBadgeViewModel` 与 `buildPopupViewModel`：
  - 在 `maskIpDisplay: true` 时自动把主出口 IP、双栈对比 IP 与 WebRTC 泄露 IP 打码展示，但保留 `rawIp` 供复制按钮使用；
  - 当当前域名在 `hiddenDomains` 中或 `showFloatingBadge: false` 或 `win.document.fullscreenElement` 存在时，`visible === false`；
  - 完整输出三维风险（`Robot 识别度`、`批量请求度`、`代理识别度`）百分比、中文等级标签及命中因子列表。
- **XSS 安全与 Closed Shadow DOM 行为测试**：
  - `mountFloatingBadge` 必须以 `{ mode: 'closed' }` 调用 `attachShadow`（宿主元素 `host.shadowRoot === null`）；
  - 当 `isp` 或 `locationText` 含有恶意字符串 `<img src=x onerror="window.__xss=1">` 时，渲染后节点 `textContent` 原样显示该文本且不存在任何 `<img>` 子节点。

- [ ] **Step 2: 运行测试验证失败（RED）**

Run: `node --test tests/ui/ui-rendering.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`

- [ ] **Step 3: 实现悬浮胶囊（`floating-badge.js`, `index.js`）与 Popup 诊断仪表盘（`popup.html`, `popup.css`, `popup-view.js`, `popup.js`）**

采用高对比深色毛玻璃科技风设计（支持圆润胶囊折叠态、平滑展开三维仪表条、鼠标拖拽吸附保存、全屏与打印自动隐藏、一键复制反馈、双栈分流切换、风险因子展开明细）。所有动态文本 100% 通过 `document.createElement` + `textContent` 构建。

- [ ] **Step 4: 运行测试套件验证通过（GREEN）**

Run: `node --test`
Expected: PASS (0 failures)

- [ ] **Step 5: 提交 Task 7**

```bash
git add src/content/floating-badge.js src/content/index.js src/popup/popup.html src/popup/popup.css src/popup/popup-view.js src/popup/popup.js tests/ui/ui-rendering.test.js
git commit -m "feat(ui): add closed-Shadow-DOM floating HUD and popup risk dashboard"
```

---

### Task 8: 高清 PNG 图标生成、扩展构建打包与 Manifest V3 完整性集成测试

**Files:**
- Create: `src/manifest.json`
- Create: `scripts/generate-icons.mjs`
- Create: `scripts/build.mjs`
- Test: `tests/integration/extension-build.test.js`

**Interfaces:**
- Consumes: All `src/**` files
- Produces:
  - `extension/manifest.json`
  - `extension/icons/icon-16.png`, `icon-32.png`, `icon-48.png`, `icon-128.png`
  - `extension/content/content-bundle.js` (自包含无 `import`/`export` IIFE)
  - `extension/background/**`, `extension/core/**`, `extension/popup/**`
  - `release/site-ip-risk-inspector-v1.0.0.zip`

- [ ] **Step 1: 编写失败集成测试 `tests/integration/extension-build.test.js`**

测试覆盖：
- 执行构建流程（调用 `generateIcons` 与 `buildExtension`），断言 `extension/manifest.json` 合法、`manifest_version === 3`。
- 校验 `extension/manifest.json` 中引用的所有图标、Service Worker、Popup HTML、Content Script 文件均真实存在，且**未声明** `web_accessible_resources`（防止网页反爬探测扩展指纹）。
- 校验生成的 4 个 PNG 图标文件包含标准 PNG 魔数 `\x89PNG\r\n\x1a\n` 且 IHDR 头解析出的像素宽高严格等于 `16x16`、`32x32`、`48x48`、`128x128`。
- 使用 Node `vm.Script` 编译校验 `extension/content/content-bundle.js` 语法合法、不含顶层 `import`/`export` 语句，并在沙盒 `chrome` 桩环境中执行验证其能自动采集信号、向后台请求快照并挂载 Closed Shadow DOM 悬浮窗！
- 校验 `release/site-ip-risk-inspector-v1.0.0.zip` 存在且大小大于 0。

- [ ] **Step 2: 运行测试验证失败（RED）**

Run: `node --test tests/integration/extension-build.test.js`
Expected: FAIL with `ERR_MODULE_NOT_FOUND`

- [ ] **Step 3: 实现 `src/manifest.json`、`scripts/generate-icons.mjs`、`scripts/build.mjs` 并在 `package.json` 添加 `"build": "node scripts/build.mjs"`**

- `generate-icons.mjs`：使用纯 Node `node:zlib` (`deflateSync`) + CRC32 编码绘制渐变圆角盾牌 + 经纬雷达环 + 状态光点抗锯齿图标（4x 超采样下采样抗锯齿）。
- `build.mjs`：按拓扑顺序内联 `src/content/index.js` 及其本地 ES Module 依赖为单个立即执行函数 `(function () { 'use strict'; ... })();` 输出到 `extension/content/content-bundle.js`，复制 `background/`、`core/`、`popup/`、`manifest.json`，生成图标并打包 `.zip`。

- [ ] **Step 4: 运行全量测试与构建命令验证通过（GREEN）**

Run: `npm run build ; npm test`
Expected: Build exits 0 and `node --test` passes all suites with 0 failures

- [ ] **Step 5: 提交 Task 8**

```bash
git add package.json src/manifest.json scripts/generate-icons.mjs scripts/build.mjs tests/integration/extension-build.test.js
git commit -m "build(extension): add zero-dep PNG icon generator, MV3 bundler, and E2E build tests"
```
