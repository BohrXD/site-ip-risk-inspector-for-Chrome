import { getIpFamily, isPublicIp } from './ip-utils.js';
import { isTimezoneMismatched } from './geo-format.js';

function clampScore(raw) {
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function scoreToLevel(rawScore) {
  const score = clampScore(rawScore);
  if (score >= 75) {
    return { level: 'critical', label: '极高危', color: '#ef4444', badgeBg: '#dc2626' };
  }
  if (score >= 50) {
    return { level: 'high', label: '高度可疑', color: '#f97316', badgeBg: '#ea580c' };
  }
  if (score >= 25) {
    return { level: 'medium', label: '轻度可疑', color: '#f59e0b', badgeBg: '#d97706' };
  }
  return { level: 'low', label: '低风险', color: '#10b981', badgeBg: '#059669' };
}

export function detectWebRtcLeak({
  selectedIp = null,
  isProxyLike = false,
  webrtcPublicIps = [],
  knownDirectIps = [],
  sameChannelIps = [],
} = {}) {
  if (!selectedIp || !isPublicIp(selectedIp) || !Array.isArray(webrtcPublicIps) || webrtcPublicIps.length === 0) {
    return { leaked: false, leakedIps: [] };
  }

  const cleanCandidates = [...new Set(webrtcPublicIps.filter((ip) => isPublicIp(ip)))];
  if (cleanCandidates.length === 0) {
    return { leaked: false, leakedIps: [] };
  }

  const selectedFamily = getIpFamily(selectedIp);
  const allowedSameChannelSet = new Set(
    [
      ...(sameChannelIps || []),
      ...(!isProxyLike ? knownDirectIps || [] : []),
    ].filter(Boolean)
  );
  const leakedIps = [];

  for (const candidate of cleanCandidates) {
    if (candidate === selectedIp) continue;
    const candidateFamily = getIpFamily(candidate);

    // Dual-stack peer address belonging to the SAME active channel (e.g. native dual-stack direct OR dual-stack WARP/VPN tunnel)
    if (candidateFamily !== selectedFamily && allowedSameChannelSet.has(candidate)) {
      continue;
    }

    if (isProxyLike) {
      leakedIps.push(candidate);
    } else if (candidateFamily === selectedFamily && !allowedSameChannelSet.has(candidate)) {
      leakedIps.push(candidate);
    }
  }

  return {
    leaked: leakedIps.length > 0,
    leakedIps,
  };
}

function languageLikelyMismatchesCountry(primaryLanguage, countryCode) {
  if (!primaryLanguage || !countryCode) return false;
  const lang = primaryLanguage.toLowerCase();
  const code = countryCode.toUpperCase();
  if (code === 'CN' && lang.startsWith('zh')) return false;
  if ((code === 'HK' || code === 'TW' || code === 'MO' || code === 'SG') && (lang.startsWith('zh') || lang.startsWith('en'))) {
    return false;
  }
  if (['US', 'GB', 'UK', 'CA', 'AU', 'NZ', 'IE'].includes(code) && lang.startsWith('en')) {
    return false;
  }
  if (code === 'JP' && lang.startsWith('ja')) return false;
  if (code === 'KR' && lang.startsWith('ko')) return false;
  if (code === 'DE' && lang.startsWith('de')) return false;
  if (code === 'FR' && lang.startsWith('fr')) return false;

  const parts = lang.split('-');
  if (parts.length >= 2 && parts[1].toUpperCase() === code) {
    return false;
  }
  return true;
}

function buildSummary(factors, defaultSafeSummary) {
  const riskFactors = factors.filter((f) => f.kind === 'risk');
  if (riskFactors.length === 0) return defaultSafeSummary;
  return riskFactors
    .slice(0, 2)
    .map((f) => f.label)
    .join('；');
}

export function evaluateSiteRisk({
  intel = null,
  route = {},
  envSignals = null,
  requestMetrics = null,
  knownDirectIps = [],
  sameChannelIps = [],
} = {}) {
  const flags = intel?.flags || {};
  const env = envSignals || {};
  const metrics = requestMetrics || {
    navigations10s: 0,
    navigations60s: 0,
    requests10s: 0,
    requests60s: 0,
    rateLimited60s: 0,
  };

  const isDatacenter = Boolean(flags.isDatacenter || intel?.asnType === 'hosting');
  const isVpnOrProxy = Boolean(flags.isVpn || flags.isProxy);
  const isTor = Boolean(flags.isTor);
  const isAbuser = Boolean(flags.isAbuser);
  const isCrawler = Boolean(flags.isCrawler);
  const isProxyChannel = Boolean(route?.isProxyChannel);
  const isProxyLike = Boolean(isTor || isVpnOrProxy || isDatacenter || isProxyChannel);

  const tzMismatch = isTimezoneMismatched(
    env.browserTimezone || '',
    intel?.timezone || '',
    intel?.countryCode || ''
  );

  const webrtcCheck = detectWebRtcLeak({
    selectedIp: route?.ip || intel?.ip || null,
    isProxyLike,
    webrtcPublicIps: env.webrtcPublicIps || [],
    knownDirectIps,
    sameChannelIps,
  });

  // ---------------------------------------------------------------------------
  // 1. Proxy / Anonymizer Degree (代理识别度)
  // ---------------------------------------------------------------------------
  let proxyRaw = 0;
  const proxyFactors = [];

  if (isTor) {
    proxyRaw += 85;
    proxyFactors.push({
      id: 'tor_exit',
      kind: 'risk',
      impact: 85,
      label: '命中 Tor 洋葱路由出口',
      detail: '出口 IP 属于公开 Tor 匿名网络节点，绝大多数网站风控会直接拦截或弹出高强度验证',
    });
  }

  if (isVpnOrProxy) {
    proxyRaw += 55;
    proxyFactors.push({
      id: 'vpn_or_proxy_db',
      kind: 'risk',
      impact: 55,
      label: '命中已知 VPN / 代理节点情报库',
      detail: `该出口 IP 被威胁情报标记为${flags.isVpn ? '商业 VPN' : '公共代理'}节点`,
    });
  }

  if (isDatacenter) {
    proxyRaw += 45;
    proxyFactors.push({
      id: 'datacenter_asn',
      kind: 'risk',
      impact: 45,
      label: '云厂商 / IDC 数据中心机房 IP',
      detail: `ASN ${intel?.asn ? `AS${intel.asn}` : ''} (${intel?.isp || 'Hosting'}) 属于服务器托管机房而非家庭宽带 ISP`,
    });
  }

  if (!isTor && !isVpnOrProxy && !isDatacenter && isProxyChannel) {
    proxyRaw += 20;
    proxyFactors.push({
      id: 'split_proxy_channel',
      kind: 'risk',
      impact: 20,
      label: '分流跨境代理通道',
      detail: '出口虽为非典型机房 IP（如住宅/原生代理），但当前站点走跨境分流通道，仍需留意环境一致性',
    });
  }

  if (tzMismatch) {
    proxyRaw += 25;
    proxyFactors.push({
      id: 'timezone_mismatch',
      kind: 'risk',
      impact: 25,
      label: '浏览器时区与 IP 归属地不匹配',
      detail: `浏览器暴露时区 ${env.browserTimezone}，而出口 IP 所在时区为 ${intel?.timezone}`,
    });
  }

  if (webrtcCheck.leaked) {
    proxyRaw += 25;
    proxyFactors.push({
      id: 'webrtc_leak',
      kind: 'risk',
      impact: 25,
      label: 'WebRTC 暴露真实网络公网 IP',
      detail: `网站前端可通过 WebRTC STUN 探测到与当前出口不一致的公网 IP (${webrtcCheck.leakedIps.join(', ')})`,
    });
  }

  if (
    proxyRaw > 0 &&
    languageLikelyMismatchesCountry(env.primaryLanguage || '', intel?.countryCode || '')
  ) {
    proxyRaw += 10;
    proxyFactors.push({
      id: 'locale_mismatch',
      kind: 'risk',
      impact: 10,
      label: '浏览器首选语言与出口地区差异',
      detail: `浏览器语言 (${env.primaryLanguage}) 与出口国家 (${intel?.countryCode}) 不一致，叠加代理信号时易被识别`,
    });
  }

  if (!isDatacenter && !isVpnOrProxy && !isTor && route?.mode !== 'local_network') {
    proxyFactors.push({
      id: 'native_isp',
      kind: 'safe',
      impact: 0,
      label: '原生宽带 ISP 属性正常',
      detail: `当前出口 (${intel?.isp || '常规运营商'}) 未命中机房或公开 VPN 黑名单`,
    });
  }
  if (!tzMismatch && env.browserTimezone && intel?.timezone) {
    proxyFactors.push({
      id: 'timezone_match',
      kind: 'safe',
      impact: 0,
      label: '浏览器时区与出口地区一致',
      detail: `时区 (${env.browserTimezone}) 与 IP 地理位置吻合`,
    });
  }
  if (!webrtcCheck.leaked) {
    proxyFactors.push({
      id: 'webrtc_clean',
      kind: 'safe',
      impact: 0,
      label: '未检测到 WebRTC 跨网 IP 泄露',
      detail: 'WebRTC 候选地址未暴露异常跨网公网 IP',
    });
  }

  const proxyScore = route?.mode === 'local_network' ? 0 : clampScore(proxyRaw);
  const proxyTier = scoreToLevel(proxyScore);

  // ---------------------------------------------------------------------------
  // 2. Bulk Request / Rate Abuse Degree (批量请求度)
  // ---------------------------------------------------------------------------
  let bulkRaw = 0;
  const bulkFactors = [];

  if (metrics.rateLimited60s > 0) {
    bulkRaw += 65;
    bulkFactors.push({
      id: 'http_rate_limited',
      kind: 'risk',
      impact: 65,
      label: '目标站点已触发限流响应 (HTTP 429/503)',
      detail: `近 60 秒捕获到 ${metrics.rateLimited60s} 次速率限制或边缘防刷质询响应`,
    });
  }

  if (metrics.navigations10s >= 6 || metrics.requests10s >= 120) {
    bulkRaw += 55;
    bulkFactors.push({
      id: 'burst_10s_high',
      kind: 'risk',
      impact: 55,
      label: '近 10 秒突发高频访问',
      detail: `10 秒内向当前域名发起 ${metrics.navigations10s} 次页面导航、共 ${metrics.requests10s} 次请求`,
    });
  } else if (metrics.navigations10s >= 3 || metrics.requests10s >= 60) {
    bulkRaw += 30;
    bulkFactors.push({
      id: 'burst_10s_medium',
      kind: 'risk',
      impact: 30,
      label: '近 10 秒访问密度偏高',
      detail: `10 秒内向当前域名发起 ${metrics.navigations10s} 次页面导航、共 ${metrics.requests10s} 次请求`,
    });
  }

  if (metrics.navigations60s >= 15 || metrics.requests60s >= 350) {
    bulkRaw += 35;
    bulkFactors.push({
      id: 'sustained_60s_high',
      kind: 'risk',
      impact: 35,
      label: '近 60 秒持续高频批量请求',
      detail: `60 秒内累计 ${metrics.navigations60s} 次页面导航、${metrics.requests60s} 次网络请求`,
    });
  } else if (metrics.navigations60s >= 8 || metrics.requests60s >= 180) {
    bulkRaw += 20;
    bulkFactors.push({
      id: 'sustained_60s_medium',
      kind: 'risk',
      impact: 20,
      label: '近 60 秒累计请求量偏高',
      detail: `60 秒内累计 ${metrics.navigations60s} 次页面导航、${metrics.requests60s} 次网络请求`,
    });
  }

  if (isAbuser) {
    bulkRaw += 45;
    bulkFactors.push({
      id: 'ip_abuser_reputation',
      kind: 'risk',
      impact: 45,
      label: '出口 IP 存在历史批量滥用记录',
      detail: '该出口 IP 近期有高频扫描或爬虫抓取记录（常见于多人共享代理出口）',
    });
  }

  if (isTor) {
    bulkRaw += 35;
    bulkFactors.push({
      id: 'shared_tor_congestion',
      kind: 'risk',
      impact: 35,
      label: 'Tor 共享出口并发拥挤度极高',
      detail: '全球匿名流量共用少量出口节点，极易触发网站 IP 级速率限制',
    });
  } else if (isVpnOrProxy) {
    bulkRaw += 20;
    bulkFactors.push({
      id: 'shared_vpn_congestion',
      kind: 'risk',
      impact: 20,
      label: '公共 VPN/代理共享出口背景风险',
      detail: '多人共用同一代理出口访问热门站点时，网站会将同 IP 流量合并计入并发配额',
    });
  } else if (isDatacenter) {
    bulkRaw += 15;
    bulkFactors.push({
      id: 'datacenter_rate_bucket',
      kind: 'risk',
      impact: 15,
      label: '机房 ASN 享受更严格的限流阈值',
      detail: '主流 WAF 对数据中心网段设置的速率阈值通常远严于家庭宽带网段',
    });
  }

  if (metrics.rateLimited60s === 0 && metrics.navigations10s < 3 && metrics.requests10s < 60) {
    bulkFactors.push({
      id: 'cadence_normal',
      kind: 'safe',
      impact: 0,
      label: '当前站点请求节奏平稳',
      detail: `近 60 秒 ${metrics.navigations60s} 次导航 / ${metrics.requests60s} 次请求，符合正常人工浏览节奏`,
    });
  }
  if (!isAbuser) {
    bulkFactors.push({
      id: 'no_abuse_flag',
      kind: 'safe',
      impact: 0,
      label: '出口 IP 未命中高频滥用黑名单',
      detail: '威胁情报未发现该 IP 近期存在恶意扫描或批量抓取投诉',
    });
  }

  const bulkScore = route?.mode === 'local_network' ? 0 : clampScore(bulkRaw);
  const bulkTier = scoreToLevel(bulkScore);

  // ---------------------------------------------------------------------------
  // 3. Robot / Automated Environment Degree (Robot 识别度)
  // ---------------------------------------------------------------------------
  let robotRaw = 0;
  const robotFactors = [];

  if (env.webdriver) {
    robotRaw += 65;
    robotFactors.push({
      id: 'navigator_webdriver',
      kind: 'risk',
      impact: 65,
      label: '暴露 navigator.webdriver 自动化标志',
      detail: '浏览器开启了 WebDriver 控制协议（Selenium / Puppeteer / Playwright 强特征）',
    });
  }

  if (Array.isArray(env.automationGlobals) && env.automationGlobals.length > 0) {
    robotRaw += 55;
    robotFactors.push({
      id: 'automation_globals',
      kind: 'risk',
      impact: 55,
      label: '检测到自动化工具全局注入变量',
      detail: `页面上下文存在自动化运行时痕迹: ${env.automationGlobals.slice(0, 3).join(', ')}`,
    });
  }

  if (env.headlessUa || isCrawler) {
    robotRaw += 60;
    robotFactors.push({
      id: 'headless_or_crawler',
      kind: 'risk',
      impact: 60,
      label: env.headlessUa ? 'User-Agent 暴露 Headless 无头浏览器特征' : '出口 IP 被标记为搜索引擎/自动化爬虫',
      detail: env.headlessUa ? 'UA 字符串包含无头自动化标识' : '威胁情报标记 is_crawler 为 true',
    });
  }

  if (env.softwareWebgl) {
    robotRaw += 35;
    robotFactors.push({
      id: 'software_webgl',
      kind: 'risk',
      impact: 35,
      label: 'WebGL 使用软件虚拟渲染器',
      detail: `显卡渲染器 (${env.webglRenderer || 'SwiftShader/llvmpipe'}) 无硬件 GPU 加速，常见于无头云服务器`,
    });
  }

  if (env.missingChromeObject) {
    robotRaw += 25;
    robotFactors.push({
      id: 'missing_window_chrome',
      kind: 'risk',
      impact: 25,
      label: 'Chromium UA 缺失 window.chrome 对象',
      detail: 'User-Agent 声明为 Chrome 内核，但运行时缺少原生 chrome 对象，疑似指纹伪造',
    });
  }

  if (env.emptyLanguages || env.zeroOuterDimensions) {
    robotRaw += 25;
    robotFactors.push({
      id: 'headless_env_anomaly',
      kind: 'risk',
      impact: 25,
      label: '浏览器语言列表或窗口尺寸异常',
      detail: env.emptyLanguages ? 'navigator.languages 为空' : 'window.outerWidth/outerHeight 为 0（无界面特征）',
    });
  }

  if (!env.isMobileUa && env.pluginsCount === 0 && env.pdfViewerEnabled === false) {
    robotRaw += 20;
    robotFactors.push({
      id: 'no_plugins_or_pdf',
      kind: 'risk',
      impact: 20,
      label: '桌面浏览器缺失标准插件与 PDF 支持',
      detail: 'navigator.plugins 为 0 且 pdfViewerEnabled 为 false，偏离常规桌面 Chrome 指纹',
    });
  }

  if (env.challengeDetected) {
    robotRaw += 25;
    robotFactors.push({
      id: 'active_challenge_detected',
      kind: 'risk',
      impact: 25,
      label: '当前页面存在人机验证/质询组件',
      detail: `只读检测到 ${env.challengeType || 'WAF 人机验证'} 元素，站点正在校验访问者是否为真人`,
    });
  }

  if (isTor) {
    robotRaw += 25;
    robotFactors.push({
      id: 'tor_bot_penalty',
      kind: 'risk',
      impact: 25,
      label: 'Tor 出口降低 WAF 人类访问置信度',
      detail: 'WAF 人机评分模型普遍对 Tor 节点赋予较高的自动化流量先验权重',
    });
  } else if (isDatacenter && isAbuser) {
    robotRaw += 20;
    robotFactors.push({
      id: 'dc_abuser_bot_penalty',
      kind: 'risk',
      impact: 20,
      label: '高危滥用机房 IP 连带拉高 Bot 嫌疑',
      detail: '机房 ASN 叠加历史滥用记录时，Cloudflare 等系统更易判定为自动化脚本流量',
    });
  } else if (isDatacenter && tzMismatch) {
    robotRaw += 15;
    robotFactors.push({
      id: 'dc_tz_bot_penalty',
      kind: 'risk',
      impact: 15,
      label: '机房 IP 叠加时区错位轻度增加验证概率',
      detail: '浏览器指纹本身正常，但数据中心出口配合跨区时区会轻度提高触发验证码的概率',
    });
  }

  if (!env.webdriver && (!env.automationGlobals || env.automationGlobals.length === 0)) {
    robotFactors.push({
      id: 'no_webdriver',
      kind: 'safe',
      impact: 0,
      label: '未检测到 WebDriver / 自动化控制痕迹',
      detail: 'navigator.webdriver 未开启，无 Selenium/Playwright 全局注入特征',
    });
  }
  if (!env.softwareWebgl && !env.headlessUa) {
    robotFactors.push({
      id: 'hardware_browser_ok',
      kind: 'safe',
      impact: 0,
      label: '真实桌面图形渲染与浏览器特征正常',
      detail: 'User-Agent 与硬件 WebGL 渲染指纹符合真实终端设备',
    });
  }

  const robotScore = clampScore(robotRaw);
  const robotTier = scoreToLevel(robotScore);

  const overallScore = Math.max(robotScore, bulkScore, proxyScore);
  const overallTier = scoreToLevel(overallScore);

  return {
    overallScore,
    overallLevel: overallTier.level,
    overallLabel: overallTier.label,
    badgeColor: overallTier.badgeBg,
    webrtcLeak: webrtcCheck.leaked,
    leakedIps: webrtcCheck.leakedIps,
    dimensions: {
      robot: {
        key: 'robot',
        title: 'Robot 识别度',
        shortTitle: '机',
        score: robotScore,
        level: robotTier.level,
        label: robotTier.label,
        color: robotTier.color,
        summary: buildSummary(robotFactors, '浏览器环境指纹自然，未暴露自动化脚本特征'),
        factors: robotFactors,
      },
      bulk: {
        key: 'bulk',
        title: '批量请求度',
        shortTitle: '批',
        score: bulkScore,
        level: bulkTier.level,
        label: bulkTier.label,
        color: bulkTier.color,
        summary: buildSummary(bulkFactors, '请求频率平稳且出口信誉良好，无批量抓取迹象'),
        factors: bulkFactors,
      },
      proxy: {
        key: 'proxy',
        title: '代理识别度',
        shortTitle: '代',
        score: proxyScore,
        level: proxyTier.level,
        label: proxyTier.label,
        color: proxyTier.color,
        summary: buildSummary(proxyFactors, '原生宽带直连特征，时区与网络环境一致'),
        factors: proxyFactors,
      },
    },
  };
}
