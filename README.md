# 透视 IP · 风控雷达 (Site IP & Risk Inspector)

一款**零配置、开箱即用、分流代理感知**的 Chrome 浏览器扩展（Manifest V3）。访问任意网站时，自动显示**当前网站检测到的客户端出口 IP 与简体中文归属地**，并从现代反爬与风控系统（Cloudflare / Akamai / DataDome 等）的视角，实时评估本次访问被识别为 **Robot（自动化机器人）**、**批量请求（高频/共享节点滥用）** 和 **代理（Proxy / VPN / 机房节点）** 的程度（0–100% 及逐条命中依据）。

---

## 一、快速安装指南（无需编译，直接加载）

本项目已完成构建打包，提供**直接加载目录**与 **ZIP 发行包**两种方式：

### 方式 1：下载安装包或克隆仓库后直接加载（推荐）
1. 下载本仓库 [`release/site-ip-risk-inspector-v1.0.0.zip`](./release/site-ip-risk-inspector-v1.0.0.zip) 并解压（或执行 `git clone https://github.com/BohrXD/site-ip-risk-inspector-for-Chrome.git`）。
2. 在 Chrome 地址栏输入 `chrome://extensions/`（Edge 输入 `edge://extensions/`）并回车。
3. 打开右上角的 **「开发者模式」** 开关。
4. 点击左上角 **「加载已解压的扩展程序」**。
5. 若使用 ZIP 安装包，直接选择解压后的文件夹；若克隆源码仓库，选择仓库下的 **`extension`** 文件夹。
6. 加载完成后，打开或刷新任意 `http://` / `https://` 网页：
   - **网页右下角**将自动浮现毛玻璃状态胶囊（显示国旗、出口 IP、归属地与 `机 / 批 / 代` 三维风险简标，点击可展开详情，按住可拖拽位置）；
   - **浏览器右上角扩展图标**将自动显示当前出口国家/地区代码（如 `CN`、`US`、`JP`、`SG`）及风险状态颜色，点击图标可打开深度诊断仪表盘。

### 方式 2：ZIP 安装包位置
- 仓库内置打包好的发行安装包：[`release/site-ip-risk-inspector-v1.0.0.zip`](./release/site-ip-risk-inspector-v1.0.0.zip)。

---

## 二、核心功能亮点

### 1. 真正站在“当前访问网站视角”的分流出口 IP 检测
传统 IP 插件只请求单一第三方接口，在规则分流环境（Clash / Surge / sing-box / V2Ray / SwitchyOmega / PAC）下经常把直连国内站误报成海外代理 IP，或把海外站误报成国内 IP。本插件采用**多层级路由感知引擎**：
- **P0 同源边缘实测**：当被动观察到目标网站响应头属于 Cloudflare 边缘网络（`cf-ray` / `server: cloudflare`）时，自动通过当前网站自身域名的 `/cdn-cgi/trace` 实测该站点亲眼看到的客户端 IP（即便您为该网站单独配置了专属国家节点，也能 100% 精确还原；非 Cloudflare 站点绝不发此请求，零 404 噪音）。
- **双通道同协议族分流匹配**：同时维护纯国内直连 IPv4 探针链与国际 IPv4/IPv6 探针链，结合连接层信号（智能区分 SwitchyOmega 浏览器分流、Clash 系统代理 `127.0.0.1` 与 TUN Fake-IP `198.18.0.0/15`）及 120+ 国内根域名规则，精准匹配当前站点实际所走的出口通道，同时支持在 Popup 中按域名一键手动校准通道。
- **WebRTC 跨网泄露预警**：自动检测浏览器 WebRTC STUN 是否向网页前端暴露了与当前代理通道不一致的真实公网 IP（智能兼容原生双栈宽带与双栈 WARP/VPN 隧道，不误报）。

### 2. 三维风控识别度评估（0–100% + 可解释因子明细）
| 评估维度 | 核心检测信号 |
| --- | --- |
| **Robot 识别度 (`机`)** | `navigator.webdriver`、Selenium/Playwright/Puppeteer/CDP 全局注入痕迹、`HeadlessChrome` UA、WebGL 软件虚拟显卡（`SwiftShader`/`llvmpipe`）、`window.chrome` 一致性、桌面插件/窗口异常、页面人机验证组件只读检测及高危出口连带惩罚 |
| **批量请求度 (`批`)** | 当前会话对该站点近 **10 秒 / 60 秒滑动窗口**内的实时导航次数与总请求频率、是否捕获到目标站点返回的 **HTTP 429 / 503 限流响应**、出口 IP 历史扫描/爬虫滥用记录（`is_abuser`）及共享代理/机房出口并发拥挤度 |
| **代理识别度 (`代`)** | 出口 IP 是否命中 Tor / 商业 VPN / 公共代理情报库、ASN 是否属于云厂商/IDC 数据中心机房（内置 60+ 主流云与机房离线启发式库兜底）、**浏览器时区与 IP 归属地时区是否错位**、首选语言地区差异及 WebRTC 公网 IP 泄露 |

### 3. 反爬隐蔽性与隐私安全设计
- **零反向暴露**：网页悬浮窗运行在 `attachShadow({ mode: 'closed' })` 封闭式 Shadow DOM 中，Content Script 打包为自包含 IIFE，不声明任何 `web_accessible_resources`，不向页面注入 `<script>` 标签，绝不给宿主网页留下插件探测指纹。
- **浏览历史零外发**：目标网站的服务器 `connectionIp` 仅在本地内存中用于协议族与 Fake-IP 分类展示，**绝不发送给任何第三方 API**。
- **防遮挡与隐私打码**：支持一键开启 IP 隐私打码（适合截屏/录屏分享，自动对 IPv4/IPv6 打码）；全屏看视频或打印网页时悬浮窗自动隐藏；支持按单域名或全局关闭悬浮窗。

---

## 三、目录结构与开发测试命令

```text
site-ip-risk-inspector/
├── extension/                 # 已构建好的纯净 Chrome MV3 扩展目录（可直接加载）
├── release/                   # 已打包好的 ZIP 发行包
├── src/
│   ├── core/                  # IP/地理格式化、ASN 机房启发式、多源情报管道、分流判定、三维风控评分
│   ├── background/            # MV3 状态协调器（并发防雪崩、TTL/LRU 缓存、Session 恢复）与 Service Worker
│   ├── content/               # 浏览器指纹与 WebRTC 采集、Closed Shadow DOM 悬浮胶囊
│   ├── popup/                 # Popup 深度诊断仪表盘视图与样式
│   └── manifest.json          # MV3 清单源文件
├── scripts/
│   ├── generate-icons.mjs     # 零外部依赖纯 Node.js 4x 超采样抗锯齿 PNG 图标生成器
│   └── build.mjs              # 扩展打包构建器与标准 PKZIP 归档器
└── tests/                     # 基于 node:test 的 48 项单元、UI 防 XSS 与端到端集成测试
```

### 本地构建与运行测试（Node.js v20+ / v24+，零第三方 npm 依赖）

```bash
# 运行全部 48 项自动化测试
npm test

# 重新生成图标、构建 extension/ 目录并打包 release/*.zip
npm run build
```
