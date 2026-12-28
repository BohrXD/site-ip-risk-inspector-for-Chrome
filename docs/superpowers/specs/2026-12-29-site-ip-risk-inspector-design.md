# 网站视角 IP 与三维风控识别度检测 Chrome 插件（Site IP & Risk Inspector）设计规范

- **日期**：2026-12-29
- **产品名称**：透视 IP · 风控雷达（Site IP & Risk Inspector）
- **形态**：Chrome Extension（Manifest V3）
- **项目路径**：`C:\Users\VMUser\.gemini\antigravity\scratch\site-ip-risk-inspector`

---

## 1. 背景与核心意图（Intent & Why）

在日常浏览、跨境业务、开发调试以及使用规则分流代理（如 Clash、Surge、sing-box、V2Ray、SwitchyOmega、PAC 脚本）的场景中，用户面临两个核心痛点：

1. **传统 IP 插件无法反映“当前访问网站真正看到的我的 IP”**：
   绝大多数 IP 显示插件只向固定的单一第三方接口（如 `api.ipify.org`）查询一次公网 IP。在分流代理环境下，访问国内网站走直连（网站看到国内宽带 IP），访问海外网站走代理（网站看到美国/日本/新加坡等代理出口 IP），甚至不同网站走不同地区节点。单一探针插件对所有标签页都显示同一个死板的出口 IP，产生严重误导。此外，即使 HTTP 走了代理，若存在 WebRTC 泄露，目标网站前端脚本仍能直接拿到用户的真实本地/公网 IP。
2. **用户无从感知自己的访问在目标网站风控眼中“像不像机器人、批量爬虫或代理流量”**：
   现代网站普遍部署了 WAF 与反欺诈系统（如 Cloudflare Bot Management / Turnstile、Akamai、DataDome、reCAPTCHA）。用户经常莫名遭遇人机验证弹窗、限流（429）或封号，却不清楚究竟是因为**浏览器自动化指纹暴露（Robot）**、**请求速率过高/共享节点历史滥用（批量请求）**，还是**机房 ASN / 时区错位 / WebRTC 泄露（代理特征）**导致的。

因此，本插件旨在为每个正在访问的网页**自动、无感、零副作用地展示“该网站视角下的客户端出口 IP + 归属地”以及“Robot / 批量请求 / 代理”三维风险识别度（0–100%）与可解释的命中依据**。

---

## 2. 目标、非目标与反目标（Goals, Non-Goals & Anti-Goals）

### 2.1 目标（Goals）
1. **开箱即用、自动展示**：无需填写任何 API Key；访问任意 `http://` 或 `https://` 页面时，页面内悬浮胶囊（Floating HUD）与浏览器工具栏扩展图标 Badge 自动显示当前网站检测到的客户端 IP、中文归属地及三维风险状态。
2. **分流路由感知（Route-Aware Egress Detection）**：能够区分“同源边缘实测”、“国内直连通道”、“国际代理通道”与“全局统一出口”，并在存在 WebRTC 真实 IP 泄露时显式预警。
3. **真实可解释的三维风控评估（0–100%）**：
   - **Robot 识别度**：基于浏览器真实环境指纹（`navigator.webdriver`、自动化注入痕迹、Headless UA、WebGL 软件渲染器、插件/窗口异常、页面质询组件只读检测）与机房连带风险计算。
   - **批量请求度**：结合当前会话对该域名的实时滑动窗口请求频率（近 10 秒 / 60 秒导航数与总请求数、HTTP 429/503 限流响应捕获）及出口 IP 历史滥用声誉（`is_abuser` / 共享节点拥挤度）动态计算。
   - **代理识别度**：结合出口 IP 的 ASN/机房/VPN/Proxy/Tor 情报属性、浏览器时区与 IP 时区一致性、语言一致性、WebRTC 泄露及双栈分流差异计算。
   - 每个维度均提供明确的 0–100 百分比、风险等级（低/中/高/极高）以及逐条可查的命中/通过因子明细。
4. **高可用多源降级与离线启发式兜底**：任何单一免费 IP 接口超时或不可达时，自动无缝切换到备选接口，并内置 240+ 国家/地区中文名映射与 60+ 主流云厂商/IDC 机房 ASN 启发式识别库。
5. **交互友好与隐私可控**：页面悬浮胶囊支持拖拽位置记忆、折叠为迷你状态、一键隐藏当前域名、全局开关，以及一键 IP 隐私打码/复制。

### 2.2 非目标（Non-Goals）
- 不内置 VPN/代理翻墙转发功能（只负责观测与诊断当前网络与浏览器环境，不修改用户的代理路由）。
- 不依赖自建后端服务器（纯客户端扩展 + 公开免 Key 标准接口，零运维成本）。
- 不对 `chrome://`、`edge://`、`about:`、Chrome 应用商店等浏览器受保护内置页面注入悬浮窗（在 Popup 中友好提示该页面为浏览器内置页，同时仍可展示本机基准出口 IP）。

### 2.3 反目标（Anti-Goals — 即使功能可用也绝不能触碰的红线）
- **绝不因插件自身行为增加用户的反爬暴露风险**：
  - 绝不向非 Cloudflare 站点盲目发送 `/cdn-cgi/trace` 请求（避免在目标网站留下莫名其妙的 404 请求或触发 WAF 扫描告警）；仅在 `webRequest` 被动观察到响应头确属 Cloudflare 边缘节点时才发起同源 trace。
  - 页面悬浮窗必须使用 `attachShadow({ mode: 'closed' })` 封闭 Shadow DOM，且 Content Script 构建为自包含 IIFE，不暴露 `web_accessible_resources`，不向宿主页面 DOM 注入 `<script>` 标签，不污染页面 `window` 全局对象。
- **绝不触碰、点击、求解或绕过任何 CAPTCHA / 人机验证挑战**：对页面中可能出现的人机验证元素仅做只读特征识别以告知用户风险状态，绝不执行任何自动化点击或绕过操作。
- **绝不上传用户的浏览历史或敏感页面内容**：仅在本地内存中按需解析出口 IP 的公开地理/ASN 情报。

---

## 3. 约束条件（Constraints）

- **技术栈与运行环境**：
  - Chrome Extension **Manifest V3**（兼容 Chrome 114+ 及 Chromium 内核浏览器如 Edge、Brave）。
  - 开发与测试环境：Node.js v24+ 原生 ES Modules（`.js` / `.mjs`），测试使用 Node.js 内置 `node:test` 与 `node:assert/strict`（零第三方重型运行时依赖，确保无外网沙盒环境下 100% 可构建、可测试、可生成图标与打包）。
- **语言规范**：全部 UI 界面文案、风险因子说明、README 与设计计划文档均使用**简体中文**。
- **性能与请求节流**：
  - 基准双栈出口探测结果默认缓存 **90 秒**（手动点击刷新或检测到出口 IP 变化时立即刷新）。
  - 同一 IP 的地理与风控情报缓存 **10 分钟**（LRU 上限 100 条），避免用户连续切换标签页时对外部情报 API 造成重复请求（更避免插件自己把外部 API 刷出 429）。
  - 所有外部网络请求均须设置 `AbortSignal.timeout`（探针 2500ms–3500ms，情报源 3500ms），单点超时绝不阻塞 UI 首次渲染。

---

## 4. 架构方案选型（Approaches Considered & Decision）

*（用户已明确授权由我们自行设计、开发、测试与交付，以下选项评估及最终选型均为工程自主决策记录）*

### 方案 A：单一全局 IP 接口 + 静态归属地展示
- **做法**：在后台定时请求 `ipapi.co/json`，所有标签页统一显示这一个 IP 和归属地，并用 `is_proxy` 字段打分。
- **优缺点**：实现最简单，但在分流代理（国内直连 + 海外代理）场景下至少有一半网站显示完全错误；无法感知实时请求频率、HTTP 429 限流、WebRTC 泄露或浏览器 WebDriver/WebGL 指纹。**不满足核心诉求，淘汰。**

### 方案 B：Content Script 在每个网页前端直接跨域请求第三方 IP 接口
- **做法**：由注入网页的 Content Script 直接 `fetch('https://api.ipapi.is')`。
- **优缺点**：会被严格配置了 `connect-src` CSP 或企业网络策略的环境干扰，会在网页开发者工具 Network 面板产生无关请求噪音，且每个 iframe/标签页各自请求无法共享缓存与统计全局同域名请求速率。**淘汰。**

### 方案 C（选定方案）：Service Worker 路由感知多探针协调架构 + 封闭式 Shadow DOM 轻量前端
- **做法**：
  1. **Background Service Worker** 担任核心协调中心：
     - 通过 `chrome.webRequest` 被动采集每个标签页主文档的真实远端服务器 IP（`details.ip`，识别 Fake-IP `198.18.0.0/15`、本地回环、公网服务器 IP）、边缘响应头特征（如 `cf-ray` / `server: cloudflare`）以及该域名在滑动时间窗口（10s / 60s）内的导航/请求速率与 `429`/`503` 状态码。
     - 当确认目标站点使用 Cloudflare 边缘网络时，发起同源 `https://<host>/cdn-cgi/trace` 获取 100% 精确的站点实测客户端 IP；对于非 Cloudflare 站点，结合“国内直连探针池”与“国际探针池”的双栈基准对比 + 连接层 Fake-IP/服务器归属地/域名后缀智能分流判定（并支持用户按域名一键手动切换校准），选出目标网站实际看到的出口 IP。
     - 通过三级降级情报链（`api.ipapi.is` → `ipwho.is` → `api.ip.sb` + 本地 ASN/ISP 机房启发式库）解析中文归属地与网络风险画像。
  2. **Content Script（自包含 IIFE + Closed Shadow DOM）**：
     - 采集当前浏览器环境的真实反爬指纹（Isolated World 环境指标 + 后台按需 `chrome.scripting.executeScript` `world: 'MAIN'` 只读无痕检测自动化全局变量 + 非阻塞 WebRTC 公网候选 IP 检测）。
     - 接收后台推送的完整快照，在封闭 Shadow DOM 中渲染高颜值毛玻璃悬浮胶囊（支持展开三维风险详情、拖拽记忆位置、折叠、当前域名隐藏）。
  3. **Popup 诊断仪表盘**：
     - 展示完整的站点视角 IP、双通道分流对比、WebRTC 泄露状态、三维风控评分仪表与逐条证据解释，以及全局/单站点显示设置。
- **选定理由**：唯一能在 MV3 规范下同时兼顾**分流场景准确性**、**零宿主页面污染/零无谓 404 噪音**、**真实三维风控信号融合**与**极致性能缓存**的架构。

---

## 5. 核心模块与算法详细设计

### 5.1 目录与文件结构
```text
site-ip-risk-inspector/
├── src/
│   ├── core/
│   │   ├── ip-utils.js            # IPv4/IPv6 校验、私网/回环/Fake-IP(198.18.0.0/15) 判定、IP 打码、主机名与域名分类工具
│   │   ├── geo-format.js          # ISO 国家码->简体中文名/Emoji 国旗映射、中英文地名规范化拼接、时区区域比对
│   │   ├── asn-heuristics.js      # 60+ 云厂商/IDC/VPN 托管商 ASN 与组织名启发式识别器
│   │   ├── intel-providers.js     # 多探针(CN/Global/CF Trace)响应解析器与多源情报(ipapi.is/ipwho.is/ip.sb)归一化及融合器
│   │   ├── route-resolver.js      # 分流路由感知出口判定引擎（同源实测 / 用户覆盖 / Fake-IP / 服务器地域与域名分流匹配）
│   │   ├── request-tracker.js     # 按站点域名隔离的 10s/60s 滑动窗口请求速率与 429/503 限流事件追踪器
│   │   └── risk-scorer.js         # Robot、批量请求、代理 三维风控评分与可解释因子生成引擎
│   ├── content/
│   │   ├── env-signals.js         # 浏览器环境反爬指纹提取、只读质询组件识别与 WebRTC 公网 IP 泄露探测
│   │   ├── floating-badge.js      # Closed Shadow DOM 自动悬浮胶囊组件（渲染、展开、拖拽吸附、隐藏控制）
│   │   └── index.js               # Content Script 入口（生命周期、消息通信、SPA URL 变化监听）
│   ├── background/
│   │   ├── inspector-coordinator.js # 可依赖注入的后台状态协调器（探针缓存、情报缓存、Tab 快照组装、Badge 计算）
│   │   └── service-worker.js      # Chrome MV3 API 绑定层（webRequest, tabs, scripting, runtime, storage, action）
│   ├── popup/
│   │   ├── popup.html             # 扩展点击弹窗 HTML
│   │   ├── popup.css              # 现代深色科技感仪表盘样式
│   │   ├── popup-view.js          # 纯函数/DOM 视图渲染逻辑（便于单元测试）
│   │   └── popup.js               # Popup 交互绑定入口
│   └── manifest.json              # Manifest V3 配置模板
├── scripts/
│   ├── generate-icons.mjs         # 零依赖纯 Node.js zlib+PNG 编码器，生成 16/32/48/128 高清图标
│   └── build.mjs                  # 构建纯净可加载目录 `extension/`（含 Content Script IIFE 打包）及 `release/*.zip`
├── tests/                         # `node --test` 单元与集成测试套件
├── extension/                     # 构建产出的纯净 Chrome 已解压扩展目录（用户可直接加载）
└── release/                       # 打包好的 zip 发行文件
```

### 5.2 分流路由感知出口判定规则（`route-resolver.js`）
输入：
- `hostname`: 当前访问网页的域名（如 `www.bilibili.com`, `chatgpt.com`, `192.168.1.1`）
- `sameOriginTrace`: `{ ip, loc, colo } | null`（仅当响应头含 `cf-ray` 或 `server` 含 `cloudflare` 时探测得到）
- `connectionIp`: `webRequest` 记录的目标站点连接 IP（可能为公网 IPv4/IPv6、`198.18.x.x` Fake-IP、`127.0.0.1` 或空）
- `cnProbeConnectionIp`: `webRequest` 记录的国内基准探针自身请求连接 IP（用于区分“浏览器级 PAC/SwitchyOmega 分流”与“系统级全局本地代理端口 / TUN Fake-IP 内核分流”）
- `cnExit`: 国内 IPv4 探针结果 `{ ip, countryCode, asn, ... } | null`
- `globalExit`: 国际 IPv4 基准探针结果 `{ ip, countryCode, asn, ... } | null`
- `ipv6Exit`: 本机/代理 IPv6 探针结果 `{ ip, countryCode, asn, ... } | null`（可选，当网络支持 IPv6 时获得）
- `userOverride`: `'auto' | 'direct' | 'proxy'`（默认 `'auto'`）

> **隐私铁律**：目标站点的 `connectionIp` 仅在本地内存中用于协议族（IPv4/IPv6）、Fake-IP（`198.18.0.0/15`）及回环端口（`127.0.0.1`/`::1`）判断与本地 UI 展示，**绝不外发给任何第三方 IP 情报 API**，100% 杜绝浏览历史泄露。

判定优先级：
1. **本地内网/回环目标地址**（`hostname` 为 `localhost`、`.local` 或私网/回环 IP 字面量）：
   - 返回模式 `local_network`（提示“当前访问本地/内网地址，网站看到的是本机回环或局域网地址”，同时保留公网基准出口供参考）。
2. **P0 同源实测优先**（当 `userOverride === 'auto'` 且 `sameOriginTrace?.ip` 有效）：
   - 直接采用 `sameOriginTrace.ip`，模式标记为 `same_origin_trace`（文案：`同源实测`，连该站点专属地区分流节点和真实 IPv4/IPv6 协议族都 100% 精确还原）。
3. **P1 用户手动覆盖**（`userOverride === 'direct'` 或 `'proxy'`）：
   - `'direct'` 优先取 `cnExit || globalExit`（模式 `manual_direct`，文案：`手动指定·直连通道`）；
   - `'proxy'` 优先取 `globalExit || cnExit`（模式 `manual_proxy`，文案：`手动指定·代理通道`）。
4. **P2 原生 IPv6 直连协议族匹配与全局统一出口**：
   - 基准探针 `cnExit` 与 `globalExit` 均优先通过 IPv4 探针采样，确保同协议族对比（杜绝无代理原生双栈宽带下因一侧 IPv4、一侧 IPv6 导致误判分流）。
   - 当（`cnExit` 与 `globalExit` 均存在且 `cnExit.ip === globalExit.ip`）或（两者同属 `CN` 非机房常规宽带 ASN 的同运营商多出口）或（仅单侧探针可达）时：判定为非分流环境（两侧均可达时为 `unified_exit` `全局统一出口`，仅单侧可达时为 `single_probe` `标准出口探测`）。若此时目标站点 `connectionIp` 是公网 IPv6 地址且 `ipv6Exit?.ip` 有效，则优先返回 `ipv6Exit` 以匹配目标站点实际看到的 IPv6 客户端地址。
5. **P3 分流双出口智能匹配**（当 `cnExit.ip` 与 `globalExit.ip` 均有效且属于不同出口通道）：
   - **P3.1 浏览器级显式代理分流识别（SwitchyOmega / PAC 模式）**：若国内基准探针 `cnProbeConnectionIp` 为真实公网 IP（证明浏览器默认直连，并未开启全局系统代理或全局 TUN），而当前网页的 `connectionIp` 却是本地代理回环（`127.0.0.1` / `::1`），则说明浏览器分流插件明确将该域名送入了代理端口 → 匹配 `globalExit`（模式 `split_proxy`，文案：`分流匹配·代理通道`）。
   - **P3.2 国内直连域名规则匹配（兼容系统代理 `127.0.0.1` 与 TUN Fake-IP `198.18.0.0/15` 内核分流）**：若域名属于中国大陆直连特征（`.cn` / `.com.cn` / `.gov.cn` / `.edu.cn` / `.中国` 及内置 Top 120+ 中国主流互联网/云厂商/金融/媒体根域名表） → 匹配 `cnExit`（模式 `split_direct`，文案：`分流匹配·直连通道`）。
   - **P3.3 海外与代理通道匹配**：若 `connectionIp` 属于 Fake-IP 网段（`198.18.0.0/15`）或其他国际/海外域名 → 匹配 `globalExit`（若目标 `connectionIp` 为公网 IPv6 且 `ipv6Exit` 存在且属于海外代理则取 `ipv6Exit`，否则取 `globalExit`；模式 `split_proxy`，文案：`分流匹配·代理通道`）。

### 5.3 多源探针与情报接口契约（`intel-providers.js`）
- **国内 IPv4 基准探针链（按序 fallback，严禁混入海外/Cloudflare 域名以防代理规则污染）**：
  1. `https://myip.ipip.net/json`（解析 `data.ip` 及 `data.location`）
  2. `https://ip.useragentinfo.com/json`（解析 `ip`, `country`, `province`, `city`, `isp`, `short_name`）
  3. `https://whois.pconline.com.cn/ipJson.jsp?json=true`（纯国内 IPv4 JSON 接口，提取合法 IPv4 字符串；若前序与本接口均不可达则 `cnExit = null`，安全降级至 `single_probe`）
- **国际 IPv4 基准探针链（按序 fallback，强制 IPv4 优先以与 `cnExit` 同协议族对齐）**：
  1. `https://1.1.1.1/cdn-cgi/trace`（IPv4 字面量 HTTPS，必走 IPv4 栈，解析 `ip=...`, `loc=...`, `colo=...`）
  2. `https://api-ipv4.ip.sb/geoip`（纯 IPv4 端点，解析 `ip`, `country_code`, `region`, `city`, `isp`, `asn`, `timezone`）
  3. `https://www.cloudflare.com/cdn-cgi/trace` 与 `https://ipwho.is/`（通用双栈兜底）
- **可选 IPv6 补充探针（静默探测，超时或无 IPv6 环境直接返回 `null`）**：
  1. `https://[2606:4700:4700::1111]/cdn-cgi/trace` 或 `https://api-ipv6.ip.sb/geoip`
- **指定 IP 深度地理与风控情报融合**：
  给定任意选定的出口 `ip`，并发请求（独立 catch，任一成功即可产出结果，两者都成功则深度合并）：
  1. **风控与 ASN 主源**：`https://api.ipapi.is/?q=${encodeURIComponent(ip)}`
     - 提取：`is_datacenter`, `is_vpn`, `is_proxy`, `is_tor`, `is_abuser`, `is_crawler`, `is_bogon`, `asn.asn`, `asn.org`, `asn.type` (`hosting` | `isp` | `business` | `education` | `government`), `company.name`, `company.type`, `location.{country_code, country, state, city, timezone}`。
  2. **中文地理增强与备份源**：`https://ipwho.is/${encodeURIComponent(ip)}?lang=zh-CN`
     - 提取中文化 `country`, `region`, `city`，以及备份 `connection.{asn, org, isp}`, `timezone.id`。
  3. **第三级极速兜底源**（仅当前两者均失败时触发）：`https://api.ip.sb/geoip/${encodeURIComponent(ip)}`。
  4. **本地启发式增强（`asn-heuristics.js`）**：
     - 若 `ipapi.is` 未返回（例如降级到 `ipwho.is` / `ip.sb`），通过 `classifyAsnAndOrg(asn, org, isp)` 匹配本地 60+ 机房/云服务/VPN 托管商特征库，自动补全 `isDatacenter` 与 `isKnownVpnProvider` 推断标记，并在因子来源中注明“ASN 机房特征识别”。

归一化后的统一情报数据结构 `IpIntel`：
```js
{
  ip: string,
  countryCode: string,       // 如 'US', 'CN', 'JP'
  countryNameZh: string,     // 如 '美国', '中国', '日本'
  regionName: string,        // 如 '加利福尼亚', '广东'
  cityName: string,          // 如 '洛杉矶', '深圳'
  locationText: string,      // 如 '美国 · 加利福尼亚 · 洛杉矶'
  flagEmoji: string,         // 如 '🇺🇸', '🇨🇳'
  isp: string,               // 运营商/组织显示名
  asn: number | null,        // 如 13335
  asnOrg: string,            // 如 'Cloudflare, Inc.'
  asnType: string,           // 'hosting' | 'isp' | 'business' | 'education' | 'government' | 'unknown'
  timezone: string,          // 如 'America/Los_Angeles'
  flags: {
    isDatacenter: boolean,
    isVpn: boolean,
    isProxy: boolean,
    isTor: boolean,
    isAbuser: boolean,
    isCrawler: boolean
  },
  sources: string[]          // 实际命中的数据源标识，如 ['ipapi.is', 'ipwho.is']
}
```

### 5.4 三维风控评分模型（`risk-scorer.js`）

所有维度分数范围严格限制在 `0`–`100`（整数），风险等级映射统一为：
- `0–24`: `level: 'low'`, `label: '低风险'`（绿色 `#10b981`）
- `25–49`: `level: 'medium'`, `label: '轻度可疑'`（黄色 `#f59e0b`）
- `50–74`: `level: 'high'`, `label: '高度可疑'`（橙色 `#f97316`）
- `75–100`: `level: 'critical'`, `label: '极高危'`（红色 `#ef4444`）

#### 维度一：代理识别度（`proxy`）
| 信号条件 | 分值影响 | 因子说明示例 |
|---|---|---|
| `flags.isTor === true` | `+85` | 出口命中 Tor 匿名洋葱路由节点 |
| `flags.isVpn || flags.isProxy` | `+55` | 出口 IP 命中公开 VPN / 代理服务器库 |
| `flags.isDatacenter || asnType === 'hosting'` | `+45` | 出口属于云厂商/IDC 数据中心机房 ASN（非家庭宽带） |
| 浏览器时区与 IP 归属地时区跨区不匹配 | `+25` | 浏览器时区 (`Asia/Shanghai`) 与 IP 时区 (`America/Los_Angeles`) 不一致 |
| WebRTC 公网候选 IP 泄露真实网络（仅在当前走代理通道/匿名机房节点，且 WebRTC 暴露了与当前出口不同且不属于本机已知同通道双栈 IP 的公网地址；或同协议族 WebRTC 公网 IP ≠ 当前 HTTP 出口 IP 时触发） | `+25` | WebRTC 暴露了不同的真实公网 IP，前端可直接识破代理 |
| 分流双栈下当前走跨境代理通道（且未命中上面 VPN/DC，如住宅代理） | `+20` | 检测到分流代理通道（当前站点出口与本机直连出口不同） |
| 浏览器首选语言国家与 IP 国家不一致且已有其他代理/机房信号 | `+10` | 浏览器语言偏好 (`zh-CN`) 与出口国家 (`US`) 存在跨区差异 |
| 无上述风险信号（原生 ISP + 时区一致 + 无泄露） | `+0`（附带 `safe` 因子） | 原生家庭/商业宽带 ISP、时区与出口归属地一致、无 WebRTC 泄露 |

#### 维度二：批量请求度（`bulk`）
| 信号条件 | 分值影响 | 因子说明示例 |
|---|---|---|
| 近 60s 内捕获到该站点返回 HTTP `429` 或疑似限流 `503` | `+65` | 目标站点已返回 HTTP 429/503 速率限制或防刷响应 |
| 近 10s 突发高频：导航 `>= 6` 或总请求 `>= 120`（否则若导航 `>= 3` 或总请求 `>= 60` 则 `+30`） | `+55` / `+30` | 近 10 秒对该域名突发高频访问 |
| 近 60s 持续高频：导航 `>= 15` 或总请求 `>= 350`（否则若导航 `>= 8` 或总请求 `>= 180` 则 `+20`） | `+35` / `+20` | 近 60 秒对该域名持续高频请求 |
| `flags.isAbuser === true` | `+45` | 出口 IP 存在历史扫描/爬虫批量滥用黑名单记录（常见于多人共享节点） |
| 共享出口基础拥挤度：`isTor` `+35`，否则 `isVpn \|\| isProxy` `+20`，否则 `isDatacenter` `+15` | `+15` ~ `+35` | 机房/公共代理出口常被多用户共享并发请求，带有基础批量风控背景值 |
| 请求频率平稳且 IP 无滥用记录 | `+0`（附带 `safe` 因子） | 当前站点请求节奏平稳（人类正常浏览速率），IP 无滥用黑名单记录 |

#### 维度三：Robot / 自动化识别度（`robot`）
| 信号条件 | 分值影响 | 因子说明示例 |
|---|---|---|
| `env.webdriver === true` | `+65` | `navigator.webdriver` 为 `true`，暴露浏览器自动化控制标志 |
| `env.automationGlobals.length > 0` | `+55` | 检测到自动化框架全局注入特征（如 CDP / Playwright / Selenium） |
| `env.headlessUa === true` 或 `flags.isCrawler === true` | `+60` | User-Agent 含无头浏览器特征或 IP 被标记为已知爬虫 |
| `env.softwareWebgl === true`（SwiftShader / llvmpipe / Mesa OffScreen） | `+35` | WebGL 渲染器为软件虚拟显卡，符合云端无头浏览器特征 |
| `env.missingChromeObject === true`（Chromium UA 但无 `window.chrome`） | `+25` | 浏览器 UA 与运行时 `window.chrome` 对象特征不一致 |
| `env.emptyLanguages || env.zeroOuterDimensions` | `+25` | 浏览器语言列表为空或窗口外部尺寸为 0（无头环境异常） |
| 桌面端 UA 且 `env.pluginsCount === 0 && !env.pdfViewerEnabled` | `+20` | 桌面浏览器缺失标准插件与 PDF 查看器支持 |
| `env.challengeDetected === true`（只读发现页面存在 Turnstile/reCAPTCHA/hCaptcha 质询状态） | `+25` | 当前页面已触发人机验证/质询组件，站点风控正在校验访问者身份 |
| 网络环境连带惩罚：`isTor` (`+25`)，否则 `isDatacenter && isAbuser` (`+20`)，否则 `isDatacenter && timezoneMismatch` (`+15`) | `+15` ~ `+25` | 机房/高危出口叠加时区错位会拉低 WAF 人类访问置信度 |
| 浏览器指纹完整自然 | `+0`（附带 `safe` 因子） | WebDriver 未开启、硬件图形加速正常、浏览器环境指纹符合真实人类设备 |

### 5.5 UI 界面与交互设计

1. **页面内自动悬浮胶囊（Closed Shadow DOM HUD）**：
   - **默认折叠态（紧凑单行胶囊，不遮挡阅读）**：
     - 左侧：状态呼吸圆点（按三维最高风险着色）+ 国旗徽标 + **出口 IP**（若开启隐私打码则显示如 `104.28.*.*`）+ **归属地简写**（如 `美国 · 洛杉矶`）。
     - 右侧：三个微型三维胶囊指标 `R 15%` · `B 20%` · `P 70%`（或中文简标 `机 15%` `批 20%` `代 70%`，悬停/点击即刻平滑展开完整中文卡片）+ 最小化/关闭按钮。
   - **点击展开态（迷你浮层卡片）**：
     - 展示完整出口 IP（一键复制按钮）、详细归属地、ISP / ASN、检测模式标签（如 `同源实测` / `分流匹配·代理通道`）、WebRTC 泄露告警（如有）。
     - 展示 **Robot 识别度**、**批量请求度**、**代理识别度** 三条带动态配色的进度条 + 百分比 + 关键命中原因摘要。
     - 底部快捷操作：`重新检测`、`隐藏本页`、`本域名不再显示`、`收起`。
   - **位置与防遮挡**：默认固定于视口右下角 `right: 16px; bottom: 16px`，`z-index: 2147483640`，支持鼠标按住头部自由拖拽并自动持久化吸附角落/坐标到 `chrome.storage.local`；全屏播放视频（`document.fullscreenElement` 存在）或打印（`@media print`）时**自动隐藏**，绝不打扰看视频或打印网页！

2. **工具栏图标动态 Badge**：
   - Badge 文本：2 字母国家/地区代码（如 `CN`, `US`, `JP`, `SG`；加载中显示 `..`，内网显示 `LAN`，异常显示 `--`）。
   - Badge 背景色：取三个风控维度的最高风险等级颜色（绿 `#059669` / 琥珀 `#d97706` / 橙 `#ea580c` / 红 `#dc2626`）。

3. **扩展图标点击 Popup 深度诊断仪表盘（宽度 380px）**：
   - **顶部栏**：当前站点域名、连接状态徽章、一键刷新按钮、IP 隐私打码开关。
   - **主信息卡（当前网站检测到的你）**：大字号 IP + 一键复制、国旗 + 国家/省/市中文归属地、运营商/ASN 编号与类型标签、检测通道依据说明、目标网站服务器 IP 参考、WebRTC 检测状态。
   - **分流双通道对比条**（当检测到国内出口 ≠ 国际出口时显示）：并排展示 `直连出口 (CN)` 与 `代理出口 (Global)`，提供当前域名通道切换按钮（`自动判定` / `按直连算` / `按代理算`）。
   - **三维风控深度评估卡**：
     - 三个维度独立进度条、百分比与风险等级标签。
     - 点击任意维度（或默认展开高风险项）可查看该维度全部命中风险因子（`⚠`）与通过安全项（`✓`）。
   - **底部设置栏**：
     - `页面自动悬浮窗` 全局开关
     - `在当前域名显示悬浮窗` 开关
     - `悬浮窗默认位置重置` 按钮

### 5.6 权限声明与最小化原则（`manifest.json`）
- `"permissions"`:
  - `"storage"`: 保存悬浮窗开关、拖拽位置、隐藏域名白名单、隐私打码偏好及短期会话缓存。
  - `"tabs"`: 获取活动标签页 URL/状态以更新工具栏 Badge 与推送最新快照。
  - `"webRequest"`: 被动读取请求目标服务器连接 IP (`details.ip`)、Cloudflare 边缘响应头特征以及统计当前域名的请求速率与 429/503 限流状态（注意：仅使用只读观察型 `webRequest`，**不使用**拦截型 `webRequestBlocking`）。
  - `"scripting"`: 仅用于按需在目标标签页 `MAIN` world 执行纯只读、零副作用的自动化全局变量检查函数，以及在扩展刚安装/重载时向已打开的存量网页平滑注入悬浮窗而无需用户手动刷新所有旧标签页。
- `"host_permissions"`:
  - `"<all_urls>"`: 支持在用户访问的任意网站上执行同源 `/cdn-cgi/trace` 校验、`webRequest` 连接元数据读取以及跨域请求公开 IP 地理/风控情报 API。

---

## 6. 留给实施工程师的自由度（Left to the Builder）

- CSS 微动效过渡参数、圆角阴影细节及 SVG 矢量小图标绘制。
- 内部缓存数据结构（`Map` + 时间戳过期淘汰）的具体实现细节，只要遵守第 3 节规定的 TTL 与上限即可。
- 测试夹具（Fixtures）中具体模拟的样例 IP 与 ASN 数据选取，只要覆盖所有分支和边界条件即可。
