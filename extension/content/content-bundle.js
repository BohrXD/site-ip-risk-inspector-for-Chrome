(function () {
'use strict';

// --- Module: core/ip-utils.js ---
const MAINLAND_CN_ROOT_DOMAINS = new Set([
  // 综合搜索、门户与社交
  'baidu.com', 'bdstatic.com', 'bdimg.com',
  'qq.com', 'gtimg.cn', 'gtimg.com', 'myqcloud.com', 'qpic.cn', 'qlogo.cn', 'weixin.com', 'wechat.com',
  'sina.com', 'sinaimg.cn', 'weibo.com', 'weibocdn.com',
  '163.com', '126.com', '126.net', '127.net', 'yeah.net', 'netease.com',
  'sohu.com', 'sogou.com', '360.com', 'so.com',
  'zhihu.com', 'zhimg.com', 'douban.com', 'doubanio.com',
  'xiaohongshu.com', 'xhscdn.com', 'hupu.com', 'tieba.com',
  // 视频、直播与音乐
  'bilibili.com', 'hdslb.com', 'bilivideo.com', 'b23.tv',
  'douyin.com', 'iesdouyin.com', 'toutiao.com', 'bytedance.com', 'byteimg.com', 'pstatp.com', 'snssdk.com', 'zijieapi.com',
  'kuaishou.com', 'yximgs.com', 'iqiyi.com', 'qiyi.com', 'youku.com', 'tudou.com', 'mgtv.com', 'cctv.com', 'acfun.cn',
  'douyu.com', 'huya.com', 'music.163.com', 'kugou.com', 'kuwo.cn',
  // 电商、生活与出行
  'taobao.com', 'tmall.com', 'alicdn.com', 'tbcdn.cn', '1688.com', '闲鱼.com', 'goofish.com', 'alipay.com', 'alipayobjects.com',
  'jd.com', '360buyimg.com', 'jd.hk',
  'pinduoduo.com', 'yangkeduo.com', 'pddpic.com',
  'meituan.com', 'meituan.net', 'dianping.com', 'dpfile.com', 'ele.me',
  'vip.com', 'suning.com', 'dangdang.com', 'smzdm.com',
  'ctrip.com', 'qunar.com', 'fliggy.com', 'didiglobal.com', 'xiaojukeji.com', 'amap.com', 'autonavi.com',
  // 云服务、办公与开发者社区
  'aliyun.com', 'aliyuncs.com', 'alibabacloud.com',
  'tencent.com', 'tencentcloud.com', 'qcloud.com', 'dnspod.cn',
  'huaweicloud.com', 'huawei.com', 'vmall.com', 'hicloud.com',
  'volcengine.com', 'volces.com', 'baidubce.com', 'ucloud.cn', 'qiniu.com', 'upyun.com',
  'dingtalk.com', 'feishu.cn', 'larksuite.com', 'wps.com',
  'csdn.net', 'csdnimg.cn', 'gitee.com', 'oschina.net', 'cnblogs.com', 'segmentfault.com', '51cto.com', 'nowcoder.com', 'zcool.com.cn',
  // 硬件厂商、银行与企业服务
  'xiaomi.com', 'mi.com', 'miui.com', 'oppo.com', 'vivo.com', 'honor.com', 'lenovo.com', 'dji.com', 'byd.com',
  'cmbchina.com', 'pingan.com', 'unionpay.com', 'eastmoney.com', '10jqka.com.cn', 'xueqiu.com',
  'ipip.net', 'useragentinfo.com', 'ip138.com',
]);

const MAINLAND_CN_TLD_SUFFIXES = [
  '.cn',
  '.中国',
  '.公司',
  '.网络',
  '.xn--fiqs8s',
  '.xn--55qx5d',
  '.xn--io0a7i',
];

function cleanIpInput(rawIp) {
  if (typeof rawIp !== 'string') return '';
  let trimmed = rawIp.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    trimmed = trimmed.slice(1, -1);
  }
  const zoneIdx = trimmed.indexOf('%');
  if (zoneIdx !== -1) {
    trimmed = trimmed.slice(0, zoneIdx);
  }
  return trimmed;
}

function parseIpv4Octets(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const octets = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    octets.push(num);
  }
  return octets;
}

function parseIpv6Hextets(ip) {
  if (!ip.includes(':')) return null;
  if (ip.includes(':::')) return null;
  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  let working = ip;
  // Support trailing embedded IPv4 (e.g. ::ffff:192.0.2.128)
  const lastColon = working.lastIndexOf(':');
  const tail = working.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIpv4Octets(tail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];

  const isValidGroup = (g) => /^[0-9a-fA-F]{1,4}$/.test(g);
  if (!left.every(isValidGroup) || !right.every(isValidGroup)) return null;

  if (halves.length === 1) {
    if (left.length !== 8) return null;
    return left.map((g) => parseInt(g, 16));
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  const full = [
    ...left.map((g) => parseInt(g, 16)),
    ...Array(missing).fill(0),
    ...right.map((g) => parseInt(g, 16)),
  ];
  return full.length === 8 ? full : null;
}function getIpFamily(rawIp) {
  const ip = cleanIpInput(rawIp);
  if (!ip) return null;
  if (parseIpv4Octets(ip)) return 'ipv4';
  if (parseIpv6Hextets(ip)) return 'ipv6';
  return null;
}function isLoopbackIp(rawIp) {
  const ip = cleanIpInput(rawIp);
  const v4 = parseIpv4Octets(ip);
  if (v4) {
    return v4[0] === 127;
  }
  const v6 = parseIpv6Hextets(ip);
  if (v6) {
    return v6.slice(0, 7).every((x) => x === 0) && v6[7] === 1;
  }
  return false;
}function isFakeIp(rawIp) {
  const ip = cleanIpInput(rawIp);
  const v4 = parseIpv4Octets(ip);
  if (!v4) return false;
  // RFC 2544 / Clash & Surge TUN Fake-IP default range: 198.18.0.0/15
  return v4[0] === 198 && (v4[1] === 18 || v4[1] === 19);
}function isPrivateOrReservedIp(rawIp) {
  const ip = cleanIpInput(rawIp);
  const v4 = parseIpv4Octets(ip);
  if (v4) {
    const [a, b, c] = v4;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 169 && b === 254) return true; // Link-local 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark / Fake-IP 198.18.0.0/15
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // Multicast & Reserved
    return false;
  }

  const v6 = parseIpv6Hextets(ip);
  if (v6) {
    const first = v6[0];
    // Unspecified :: or Loopback ::1
    if (v6.slice(0, 7).every((x) => x === 0) && (v6[7] === 0 || v6[7] === 1)) return true;
    // IPv4-mapped ::ffff:a.b.c.d
    if (v6.slice(0, 5).every((x) => x === 0) && v6[5] === 0xffff) {
      const mapped = `${v6[6] >> 8}.${v6[6] & 0xff}.${v6[7] >> 8}.${v6[7] & 0xff}`;
      return isPrivateOrReservedIp(mapped);
    }
    if ((first & 0xfe00) === 0xfc00) return true; // ULA fc00::/7
    if ((first & 0xffc0) === 0xfe80) return true; // Link-local fe80::/10
    if ((first & 0xff00) === 0xff00) return true; // Multicast ff00::/8
    if (first === 0x2001 && v6[1] === 0x0db8) return true; // Documentation 2001:db8::/32
    return false;
  }

  return false;
}function isPublicIp(rawIp) {
  const family = getIpFamily(rawIp);
  if (!family) return false;
  return !isPrivateOrReservedIp(rawIp);
}function maskIp(rawIp) {
  const ip = cleanIpInput(rawIp);
  if (!ip) return '--';
  const v4 = parseIpv4Octets(ip);
  if (v4) {
    return `${v4[0]}.${v4[1]}.*.*`;
  }
  const v6 = parseIpv6Hextets(ip);
  if (v6) {
    if (v6.slice(0, 7).every((x) => x === 0) && (v6[7] === 0 || v6[7] === 1)) {
      return '*:*';
    }
    if (v6.slice(0, 5).every((x) => x === 0) && v6[5] === 0xffff) {
      return `${v6[6] >> 8}.${v6[6] & 0xff}.*.*`;
    }
    return `${v6[0].toString(16)}:${v6[1].toString(16)}:*:*`;
  }
  return ip;
}function extractHostname(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { protocol: '', hostname: '', isInspectableHttp: false };
  }
  try {
    const parsed = new URL(rawUrl);
    const protocol = parsed.protocol.toLowerCase();
    const hostname = cleanIpInput(parsed.hostname.toLowerCase());
    const isInspectableHttp = (protocol === 'http:' || protocol === 'https:') && Boolean(hostname);
    return { protocol, hostname, isInspectableHttp };
  } catch {
    return { protocol: '', hostname: '', isInspectableHttp: false };
  }
}function isLocalHostname(rawHostname) {
  const host = cleanIpInput(typeof rawHostname === 'string' ? rawHostname.toLowerCase() : '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    !host.includes('.') && !host.includes(':')
  ) {
    return true;
  }
  if (getIpFamily(host)) {
    return isPrivateOrReservedIp(host);
  }
  return false;
}function isMainlandChinaDomain(rawHostname) {
  const host = cleanIpInput(typeof rawHostname === 'string' ? rawHostname.toLowerCase().replace(/\.$/, '') : '');
  if (!host || getIpFamily(host)) return false;

  for (const tld of MAINLAND_CN_TLD_SUFFIXES) {
    if (host.endsWith(tld) && host.length > tld.length) {
      return true;
    }
  }

  for (const root of MAINLAND_CN_ROOT_DOMAINS) {
    if (host === root || host.endsWith(`.${root}`)) {
      return true;
    }
  }

  return false;
}

// --- Module: content/env-signals.js ---
// Self-contained function safe for chrome.scripting.executeScript({ world: 'MAIN' })function inspectMainWorldAutomationGlobals(targetWin) {
  const w = targetWin || (typeof window !== 'undefined' ? window : null);
  if (!w || typeof w !== 'object') return [];

  const knownKeys = [
    '__playwright',
    '__pwInitScripts',
    '__webdriver_evaluate',
    '__selenium_evaluate',
    '__webdriver_script_function',
    '__webdriver_script_fn',
    '__fxdriver_evaluate',
    '__driver_unwrapped',
    '__webdriver_unwrapped',
    '__driver_evaluate',
    '__selenium_unwrapped',
    '__fxdriver_unwrapped',
    'callPhantom',
    '_phantom',
    'phantom',
    'awesomium',
    'domAutomation',
    'domAutomationController',
  ];

  const hits = [];
  for (const key of knownKeys) {
    try {
      if (key in w && w[key] !== undefined && w[key] !== false) {
        hits.push(key);
      }
    } catch {
      // Ignore cross-origin or getter exceptions
    }
  }

  try {
    const ownNames = Object.getOwnPropertyNames(w);
    for (const prop of ownNames) {
      if (prop.startsWith('cdc_') || prop.startsWith('$cdc_')) {
        hits.push(prop);
        break;
      }
    }
  } catch {
    // Ignore
  }

  return hits;
}function detectPageChallenge(doc) {
  if (!doc || typeof doc !== 'object') {
    return { challengeDetected: false, challengeType: null };
  }

  const title = typeof doc.title === 'string' ? doc.title.trim() : '';
  if (
    title === 'Just a moment...' ||
    title === '请稍候…' ||
    title.includes('Attention Required! | Cloudflare')
  ) {
    return { challengeDetected: true, challengeType: 'Cloudflare 访问质询' };
  }

  if (typeof doc.querySelector === 'function') {
    try {
      if (
        doc.querySelector('.cf-turnstile, iframe[src*="challenges.cloudflare.com"], #challenge-running, #cf-challenge-running')
      ) {
        return { challengeDetected: true, challengeType: 'Cloudflare Turnstile' };
      }
      if (doc.querySelector('.g-recaptcha, iframe[src*="google.com/recaptcha/"]')) {
        return { challengeDetected: true, challengeType: 'Google reCAPTCHA' };
      }
      if (doc.querySelector('.h-captcha, iframe[src*="hcaptcha.com"]')) {
        return { challengeDetected: true, challengeType: 'hCaptcha' };
      }
    } catch {
      // Ignore selector errors
    }
  }

  return { challengeDetected: false, challengeType: null };
}

function readWebglRendererFromDom(doc) {
  if (!doc || typeof doc.createElement !== 'function') return '';
  try {
    const canvas = doc.createElement('canvas');
    const gl =
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    if (!gl) return '';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      return String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '');
    }
    return String(gl.getParameter(gl.RENDERER) || '');
  } catch {
    return '';
  }
}function collectEnvironmentSignals({
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  doc = typeof document !== 'undefined' ? document : null,
  webglRenderer = undefined,
  browserTimezone = undefined,
} = {}) {
  const ua = typeof nav?.userAgent === 'string' ? nav.userAgent : '';
  const webdriver = Boolean(nav?.webdriver);
  const headlessUa = /HeadlessChrome|PhantomJS|SlimerJS|Electron|Puppeteer/i.test(ua);
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isChromiumUa = /(?:HeadlessChrome|\bChrome|\bChromium|\bCriOS|\bEdg)\/\d+/i.test(ua);

  const languages = Array.isArray(nav?.languages) ? [...nav.languages] : [];
  const primaryLanguage = languages[0] || (typeof nav?.language === 'string' ? nav.language : '');
  const emptyLanguages = languages.length === 0 && !primaryLanguage;

  const pluginsCount = typeof nav?.plugins?.length === 'number' ? nav.plugins.length : 0;
  const pdfViewerEnabled =
    typeof nav?.pdfViewerEnabled === 'boolean' ? nav.pdfViewerEnabled : pluginsCount > 0;

  const outerWidth = typeof win?.outerWidth === 'number' ? win.outerWidth : 1024;
  const outerHeight = typeof win?.outerHeight === 'number' ? win.outerHeight : 768;
  const zeroOuterDimensions = outerWidth === 0 || outerHeight === 0;

  const missingChromeObject = Boolean(isChromiumUa && !isMobileUa && (!win || !('chrome' in win)));

  const renderer =
    typeof webglRenderer === 'string' ? webglRenderer : readWebglRendererFromDom(doc);
  const softwareWebgl = /SwiftShader|llvmpipe|Software Rasterizer|Mesa OffScreen|Basic Render Driver/i.test(
    renderer
  );

  let resolvedTimezone = browserTimezone;
  if (typeof resolvedTimezone !== 'string') {
    try {
      resolvedTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      resolvedTimezone = '';
    }
  }

  const automationGlobals = inspectMainWorldAutomationGlobals(win);
  const challenge = detectPageChallenge(doc);

  return {
    webdriver,
    automationGlobals,
    headlessUa,
    isMobileUa,
    softwareWebgl,
    webglRenderer: renderer,
    missingChromeObject,
    emptyLanguages,
    zeroOuterDimensions,
    pluginsCount,
    pdfViewerEnabled,
    browserTimezone: resolvedTimezone,
    primaryLanguage,
    languages,
    challengeDetected: challenge.challengeDetected,
    challengeType: challenge.challengeType,
  };
}async function detectWebRtcPublicIps({
  RTCPeerConnectionCtor = typeof RTCPeerConnection !== 'undefined' ? RTCPeerConnection : null,
  timeoutMs = 1800,
} = {}) {
  if (typeof RTCPeerConnectionCtor !== 'function') {
    return [];
  }

  const found = new Set();
  let pc = null;
  let timer = null;

  try {
    pc = new RTCPeerConnectionCtor({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
      ],
    });

    const donePromise = new Promise((resolve) => {
      const finish = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        resolve();
      };

      timer = setTimeout(finish, timeoutMs);

      pc.onicecandidate = (event) => {
        if (!event || !event.candidate) {
          finish();
          return;
        }
        const candStr = event.candidate.candidate || '';
        // ICE candidate syntax: candidate:<foundation> <component> <transport> <priority> <connection-address> <port> typ <type> ...
        const parts = candStr.trim().split(/\s+/);
        const addr = parts[4] || '';
        if (addr && !addr.endsWith('.local') && isPublicIp(addr)) {
          found.add(addr);
        }
      };

      pc.onicegatheringstatechange = () => {
        if (pc?.iceGatheringState === 'complete') {
          finish();
        }
      };
    });

    pc.createDataChannel('probe');
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await donePromise;
  } catch {
    // WebRTC disabled by browser privacy policy or blocked by extensions -> clean empty result
  } finally {
    if (timer) clearTimeout(timer);
    try {
      pc?.close();
    } catch {
      // Ignore close error
    }
  }

  return [...found];
}

// --- Module: content/floating-badge.js ---
const FLOATING_BADGE_CSS = `
:host {
  all: initial;
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 2147483640;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 12px;
  line-height: 1.45;
  color: #f8fafc;
  user-select: none;
  -webkit-font-smoothing: antialiased;
}
@media print {
  :host {
    display: none !important;
  }
}
.hud-wrap {
  box-sizing: border-box;
  background: rgba(15, 23, 42, 0.88);
  backdrop-filter: blur(14px) saturate(160%);
  -webkit-backdrop-filter: blur(14px) saturate(160%);
  border: 1px solid rgba(148, 163, 184, 0.24);
  box-shadow: 0 10px 28px rgba(2, 6, 23, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.04) inset;
  border-radius: 999px;
  transition: border-radius 0.18s ease, box-shadow 0.18s ease, transform 0.15s ease;
  max-width: min(94vw, 440px);
  overflow: hidden;
}
.hud-wrap.is-expanded {
  border-radius: 14px;
  width: 328px;
}
.pill-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 11px;
  cursor: pointer;
}
.hud-wrap.is-expanded .pill-bar {
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
  padding: 9px 12px;
  cursor: move;
}
.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  box-shadow: 0 0 8px currentColor;
}
.flag {
  font-size: 14px;
  line-height: 1;
  flex-shrink: 0;
}
.ip-text {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 600;
  font-size: 12px;
  color: #f1f5f9;
  white-space: nowrap;
}
.loc-text {
  color: #cbd5e1;
  font-size: 11.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 118px;
}
.mini-metrics {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  flex-shrink: 0;
}
.mini-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  background: rgba(30, 41, 59, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.22);
  font-variant-numeric: tabular-nums;
}
.icon-btn {
  all: unset;
  cursor: pointer;
  color: #94a3b8;
  padding: 2px 4px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1;
  transition: color 0.15s, background 0.15s;
}
.icon-btn:hover {
  color: #f8fafc;
  background: rgba(148, 163, 184, 0.16);
}
.detail-panel {
  display: none;
  padding: 10px 12px 11px;
  flex-direction: column;
  gap: 9px;
}
.hud-wrap.is-expanded .detail-panel {
  display: flex;
}
.meta-grid {
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: rgba(30, 41, 59, 0.55);
  border-radius: 10px;
  padding: 8px 10px;
  border: 1px solid rgba(148, 163, 184, 0.12);
}
.meta-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
}
.meta-label {
  color: #94a3b8;
  flex-shrink: 0;
}
.meta-val {
  color: #e2e8f0;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mode-tag {
  display: inline-block;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  background: rgba(56, 189, 248, 0.16);
  color: #38bdf8;
  border: 1px solid rgba(56, 189, 248, 0.3);
}
.leak-banner {
  background: rgba(239, 68, 68, 0.16);
  border: 1px solid rgba(239, 68, 68, 0.38);
  color: #fecaca;
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 11px;
}
.dim-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.dim-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dim-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11.5px;
}
.dim-title {
  font-weight: 600;
  color: #e2e8f0;
}
.dim-score {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 700;
}
.bar-track {
  height: 5px;
  border-radius: 999px;
  background: rgba(51, 65, 85, 0.85);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.25s ease;
}
.dim-summary {
  font-size: 10.5px;
  color: #94a3b8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.footer-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px solid rgba(148, 163, 184, 0.14);
}
.action-link {
  all: unset;
  cursor: pointer;
  font-size: 11px;
  color: #94a3b8;
  padding: 3px 6px;
  border-radius: 6px;
  transition: background 0.15s, color 0.15s;
}
.action-link:hover {
  color: #f8fafc;
  background: rgba(148, 163, 184, 0.15);
}
.action-link.primary {
  color: #38bdf8;
}
`;function buildBadgeViewModel(snapshot, settings = {}) {
  const showGlobal = settings?.showFloatingBadge !== false;
  const hostname = snapshot?.hostname || '';
  const hiddenSet = new Set(Array.isArray(settings?.hiddenDomains) ? settings.hiddenDomains : []);
  const isInspectable = Boolean(snapshot?.inspectable);
  const visible = Boolean(isInspectable && showGlobal && hostname && !hiddenSet.has(hostname));

  const rawIp = snapshot?.egressIp || '';
  const masked = Boolean(settings?.maskIpDisplay);
  const displayIp = rawIp ? (masked ? maskIp(rawIp) : rawIp) : '检测中...';

  const intel = snapshot?.intel || {};
  const route = snapshot?.route || {};
  const risk = snapshot?.risk || null;

  const dims = ['robot', 'bulk', 'proxy'].map((key) => {
    const d = risk?.dimensions?.[key] || {
      key,
      title: key === 'robot' ? 'Robot 识别度' : key === 'bulk' ? '批量请求度' : '代理识别度',
      shortTitle: key === 'robot' ? '机' : key === 'bulk' ? '批' : '代',
      score: 0,
      level: 'low',
      label: '低风险',
      color: '#10b981',
      summary: '正在分析环境与网络指标...',
    };
    return {
      key: d.key,
      title: d.title,
      shortTitle: d.shortTitle,
      score: d.score,
      scoreText: `${d.score}%`,
      level: d.level,
      label: d.label,
      color: d.color,
      summary: d.summary,
    };
  });

  const leakedIpsDisplay = (risk?.leakedIps || []).map((ip) => (masked ? maskIp(ip) : ip));

  return {
    visible,
    hostname,
    rawIp,
    displayIp,
    flagEmoji: intel.flagEmoji || '🌐',
    shortLocation: intel.shortLocationText || intel.locationText || '解析归属地中...',
    fullLocation: intel.locationText || '未知归属地',
    ispText: intel.asn ? `${intel.isp || '未知'} (AS${intel.asn})` : intel.isp || '未知运营商',
    modeLabel: route.modeLabel || '自动探测',
    overallColor: risk?.badgeColor || '#10b981',
    webrtcLeak: Boolean(risk?.webrtcLeak),
    leakedIpsDisplay,
    dimensions: dims,
    position: settings?.badgePosition || { corner: 'bottom-right', x: null, y: null },
  };
}

function el(doc, tag, className = '', text = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}function mountFloatingBadge({
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null,
  onAction = () => {},
} = {}) {
  if (!doc) {
    return { render() {}, destroy() {} };
  }

  const host = doc.createElement('div');
  host.setAttribute('data-site-ip-inspector', 'hud');
  const shadow = host.attachShadow({ mode: 'closed' });

  const styleEl = doc.createElement('style');
  styleEl.textContent = FLOATING_BADGE_CSS;

  const wrap = el(doc, 'div', 'hud-wrap');
  shadow.appendChild(styleEl);
  shadow.appendChild(wrap);

  const mountTarget = doc.documentElement || doc.body;
  mountTarget.appendChild(host);

  let isExpanded = false;
  let dismissedForPage = false;
  let lastSnapshot = null;
  let lastSettings = {};
  let dragMoved = false;
  let dragState = null;

  function applyVisibilityAndPosition(vm) {
    const isFullscreen = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    if (!vm.visible || dismissedForPage || isFullscreen) {
      host.style.display = 'none';
      return;
    }
    host.style.display = 'block';

    const pos = vm.position;
    if (typeof pos?.x === 'number' && typeof pos?.y === 'number' && win) {
      const rightPad = isExpanded ? 336 : 80;
      const bottomPad = isExpanded ? 280 : 44;
      const clampedX = Math.max(8, Math.min((win.innerWidth || 1200) - rightPad, pos.x));
      const clampedY = Math.max(8, Math.min((win.innerHeight || 800) - bottomPad, pos.y));
      host.style.left = `${clampedX}px`;
      host.style.top = `${clampedY}px`;
      host.style.right = 'auto';
      host.style.bottom = 'auto';
    } else {
      host.style.right = '16px';
      host.style.bottom = '16px';
      host.style.left = 'auto';
      host.style.top = 'auto';
    }
  }

  function renderDom() {
    if (!lastSnapshot) return;
    const vm = buildBadgeViewModel(lastSnapshot, lastSettings);
    applyVisibilityAndPosition(vm);

    wrap.classList.toggle('is-expanded', isExpanded);

    // Top pill bar
    const pillBar = el(doc, 'div', 'pill-bar');
    const dot = el(doc, 'span', 'status-dot');
    dot.style.backgroundColor = vm.overallColor;
    dot.style.color = vm.overallColor;

    const flag = el(doc, 'span', 'flag', vm.flagEmoji);
    const ipSpan = el(doc, 'span', 'ip-text', vm.displayIp);
    const locSpan = el(doc, 'span', 'loc-text', vm.shortLocation);

    const miniMetrics = el(doc, 'div', 'mini-metrics');
    for (const dim of vm.dimensions) {
      const chip = el(doc, 'span', 'mini-chip');
      chip.style.color = dim.color;
      chip.textContent = `${dim.shortTitle} ${dim.scoreText}`;
      miniMetrics.appendChild(chip);
    }

    const dismissBtn = el(doc, 'button', 'icon-btn', isExpanded ? '▾' : '×');
    dismissBtn.setAttribute('title', isExpanded ? '收起面板' : '在本页暂时隐藏');
    dismissBtn.dataset.action = isExpanded ? 'collapse' : 'dismiss-page';
    dismissBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isExpanded) {
        isExpanded = false;
        renderDom();
      } else {
        dismissedForPage = true;
        host.style.display = 'none';
      }
    });

    pillBar.append(dot, flag, ipSpan, locSpan, miniMetrics, dismissBtn);

    // Drag & toggle expand handlers on pillBar
    pillBar.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !win) return;
      const rect = host.getBoundingClientRect ? host.getBoundingClientRect() : { left: 0, top: 0 };
      dragMoved = false;
      dragState = {
        startX: e.clientX,
        startY: e.clientY,
        origLeft: rect.left,
        origTop: rect.top,
      };
    });

    pillBar.addEventListener('click', () => {
      if (dragMoved) {
        dragMoved = false;
        return;
      }
      isExpanded = !isExpanded;
      renderDom();
    });

    // Expanded detail panel
    const detailPanel = el(doc, 'div', 'detail-panel');

    const metaGrid = el(doc, 'div', 'meta-grid');

    const rowSite = el(doc, 'div', 'meta-row');
    rowSite.append(el(doc, 'span', 'meta-label', '当前站点'), el(doc, 'span', 'mode-tag', vm.modeLabel));

    const rowLoc = el(doc, 'div', 'meta-row');
    rowLoc.append(el(doc, 'span', 'meta-label', 'IP 归属地'), el(doc, 'span', 'meta-val', vm.fullLocation));

    const rowIsp = el(doc, 'div', 'meta-row');
    rowIsp.append(el(doc, 'span', 'meta-label', '运营商/ASN'), el(doc, 'span', 'meta-val', vm.ispText));

    metaGrid.append(rowSite, rowLoc, rowIsp);
    detailPanel.appendChild(metaGrid);

    if (vm.webrtcLeak) {
      const leakBox = el(
        doc,
        'div',
        'leak-banner',
        `⚠ WebRTC 暴露真实公网 IP: ${vm.leakedIpsDisplay.join(', ')}`
      );
      detailPanel.appendChild(leakBox);
    }

    const dimList = el(doc, 'div', 'dim-list');
    for (const dim of vm.dimensions) {
      const item = el(doc, 'div', 'dim-item');
      const head = el(doc, 'div', 'dim-head');
      const title = el(doc, 'span', 'dim-title', dim.title);
      const score = el(doc, 'span', 'dim-score', `${dim.scoreText} · ${dim.label}`);
      score.style.color = dim.color;
      head.append(title, score);

      const track = el(doc, 'div', 'bar-track');
      const fill = el(doc, 'div', 'bar-fill');
      fill.style.width = `${Math.max(3, dim.score)}%`;
      fill.style.backgroundColor = dim.color;
      track.appendChild(fill);

      const summary = el(doc, 'div', 'dim-summary', dim.summary);
      item.append(head, track, summary);
      dimList.appendChild(item);
    }
    detailPanel.appendChild(dimList);

    const footer = el(doc, 'div', 'footer-actions');

    const copyBtn = el(doc, 'button', 'action-link primary', '复制 IP');
    copyBtn.dataset.action = 'copy-ip';
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (vm.rawIp && win?.navigator?.clipboard?.writeText) {
        win.navigator.clipboard.writeText(vm.rawIp).catch(() => {});
      }
      copyBtn.textContent = '已复制 ✓';
      onAction({ type: 'COPY_IP', ip: vm.rawIp });
    });

    const refreshBtn = el(doc, 'button', 'action-link', '重新检测');
    refreshBtn.dataset.action = 'refresh';
    refreshBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      refreshBtn.textContent = '检测中...';
      onAction({ type: 'REFRESH' });
    });

    const hideDomainBtn = el(doc, 'button', 'action-link', '此域名隐藏');
    hideDomainBtn.dataset.action = 'hide-domain';
    hideDomainBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onAction({ type: 'HIDE_DOMAIN', hostname: vm.hostname });
    });

    footer.append(copyBtn, refreshBtn, hideDomainBtn);
    detailPanel.appendChild(footer);

    wrap.replaceChildren(pillBar, detailPanel);
  }

  function handleMouseMove(e) {
    if (!dragState || !win) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (Math.abs(dx) + Math.abs(dy) >= 5) {
      dragMoved = true;
    }
    if (!dragMoved) return;

    const nextX = Math.max(8, Math.min((win.innerWidth || 1200) - 80, dragState.origLeft + dx));
    const nextY = Math.max(8, Math.min((win.innerHeight || 800) - 44, dragState.origTop + dy));
    host.style.left = `${nextX}px`;
    host.style.top = `${nextY}px`;
    host.style.right = 'auto';
    host.style.bottom = 'auto';
    dragState.lastX = nextX;
    dragState.lastY = nextY;
  }

  function handleMouseUp() {
    if (dragState && dragMoved && typeof dragState.lastX === 'number') {
      onAction({
        type: 'SAVE_POSITION',
        badgePosition: { corner: 'custom', x: dragState.lastX, y: dragState.lastY },
      });
    }
    dragState = null;
  }

  function handleFullscreenChange() {
    if (lastSnapshot) {
      applyVisibilityAndPosition(buildBadgeViewModel(lastSnapshot, lastSettings));
    }
  }

  win?.addEventListener?.('mousemove', handleMouseMove);
  win?.addEventListener?.('mouseup', handleMouseUp);
  doc.addEventListener?.('fullscreenchange', handleFullscreenChange);

  return {
    render(snapshot, settings = {}) {
      lastSnapshot = snapshot;
      lastSettings = settings;
      renderDom();
    },
    destroy() {
      win?.removeEventListener?.('mousemove', handleMouseMove);
      win?.removeEventListener?.('mouseup', handleMouseUp);
      doc.removeEventListener?.('fullscreenchange', handleFullscreenChange);
      host.remove();
    },
  };
}

// --- Module: content/index.js ---
const MOUNT_GUARD_KEY = Symbol.for('site_ip_risk_inspector_mounted_v1');

function startContentInspector() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // Only mount floating HUD in top-level frame, never inside sub-iframes
  if (window !== window.top) return;
  if (window[MOUNT_GUARD_KEY]) return;
  window[MOUNT_GUARD_KEY] = true;

  let cachedWebrtcIps = null;

  const badge = mountFloatingBadge({
    doc: document,
    win: window,
    onAction(action) {
      if (!chrome?.runtime?.sendMessage) return;
      if (action.type === 'REFRESH') {
        cachedWebrtcIps = null;
        runInspection(true);
      } else if (action.type === 'HIDE_DOMAIN' && action.hostname) {
        chrome.runtime.sendMessage({
          type: 'TOGGLE_DOMAIN_HIDDEN',
          hostname: action.hostname,
          hidden: true,
        });
      } else if (action.type === 'SAVE_POSITION' && action.badgePosition) {
        chrome.runtime.sendMessage({
          type: 'UPDATE_SETTINGS',
          patch: { badgePosition: action.badgePosition },
        });
      }
    },
  });

  function sendSignals(envSignals) {
    if (!chrome?.runtime?.sendMessage) return;
    chrome.runtime.sendMessage(
      {
        type: 'REPORT_ENV_SIGNALS',
        url: window.location.href,
        envSignals,
      },
      (response) => {
        if (chrome.runtime.lastError) return;
        if (response?.ok && response.snapshot) {
          badge.render(response.snapshot, response.settings || {});
        }
      }
    );
  }

  function runInspection(forceRefresh = false) {
    const syncSignals = collectEnvironmentSignals({ win: window, nav: navigator, doc: document });
    if (forceRefresh) {
      syncSignals.webrtcPublicIps = [];
    } else if (Array.isArray(cachedWebrtcIps)) {
      syncSignals.webrtcPublicIps = cachedWebrtcIps;
    }

    if (forceRefresh && chrome?.runtime?.sendMessage) {
      chrome.runtime.sendMessage(
        {
          type: 'REFRESH_TAB',
          url: window.location.href,
        },
        (res) => {
          if (chrome.runtime.lastError) return;
          if (res?.ok && res.snapshot) {
            badge.render(res.snapshot, res.settings || {});
          }
          sendSignals(syncSignals);
        }
      );
    } else {
      sendSignals(syncSignals);
    }

    // Run non-blocking WebRTC public candidate check and enrich/clear score
    if (cachedWebrtcIps === null) {
      detectWebRtcPublicIps({ timeoutMs: 1800 }).then((ips) => {
        cachedWebrtcIps = ips;
        if (ips.length > 0 || forceRefresh) {
          const updated = collectEnvironmentSignals({ win: window, nav: navigator, doc: document });
          updated.webrtcPublicIps = ips;
          sendSignals(updated);
        }
      });
    }
  }

  chrome?.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'INSPECTOR_STATE_PUSH' && msg.payload?.snapshot) {
      badge.render(msg.payload.snapshot, msg.payload.settings || {});
      return false;
    }
    if (msg?.type === 'COLLECT_ENV_SIGNALS') {
      detectWebRtcPublicIps({ timeoutMs: 1500 }).then((ips) => {
        cachedWebrtcIps = ips;
        const envSignals = collectEnvironmentSignals({ win: window, nav: navigator, doc: document });
        envSignals.webrtcPublicIps = ips;
        sendResponse?.({ ok: true, envSignals });
      });
      return true;
    }
    return false;
  });

  let lastHref = window.location.href;
  const checkUrlChange = () => {
    if (window.location.href !== lastHref) {
      lastHref = window.location.href;
      runInspection(false);
    }
  };
  window.addEventListener('popstate', checkUrlChange);
  window.addEventListener('hashchange', checkUrlChange);

  runInspection(false);
}

startContentInspector();

})();
