import {
  getIpFamily,
  isLoopbackIp,
  isFakeIp,
  isPublicIp,
  isLocalHostname,
  isMainlandChinaDomain,
} from './ip-utils.js';

export function isCloudflareResponseHeaders(headers = []) {
  if (!Array.isArray(headers)) return false;
  for (const h of headers) {
    if (!h || typeof h.name !== 'string') continue;
    const name = h.name.toLowerCase();
    const val = typeof h.value === 'string' ? h.value.toLowerCase() : '';
    if (name === 'cf-ray' || name === 'cf-cache-status') {
      return true;
    }
    if (name === 'server' && val.includes('cloudflare')) {
      return true;
    }
  }
  return false;
}

export function describeConnectionIp(rawIp = '') {
  const ip = typeof rawIp === 'string' ? rawIp.trim() : '';
  if (!ip) {
    return { raw: '', kind: 'unknown', label: '未捕获连接地址' };
  }
  if (isLoopbackIp(ip)) {
    return { raw: ip, kind: 'local_proxy', label: `${ip}（本地代理端口）` };
  }
  if (isFakeIp(ip)) {
    return { raw: ip, kind: 'fake_ip', label: `${ip}（TUN Fake-IP 虚拟地址）` };
  }
  if (isPublicIp(ip)) {
    const family = getIpFamily(ip);
    return {
      raw: ip,
      kind: family === 'ipv6' ? 'public_ipv6' : 'public_ipv4',
      label: `${ip}（目标站点服务器）`,
    };
  }
  return { raw: ip, kind: 'private', label: `${ip}（内网/保留地址）` };
}

function isSameDomesticDirectPool(cnExit, globalExit) {
  if (!cnExit?.ip || !globalExit?.ip) return false;
  if (cnExit.ip === globalExit.ip) return true;
  const cnCountry = (cnExit.countryCode || '').toUpperCase();
  const glCountry = (globalExit.countryCode || '').toUpperCase();
  if (cnCountry === 'CN' && glCountry === 'CN' && !cnExit.isDatacenter && !globalExit.isDatacenter) {
    return true;
  }
  return false;
}

export function resolveSiteEgress({
  hostname = '',
  sameOriginTrace = null,
  connectionIp = '',
  cnProbeConnectionIp = '',
  cnExit = null,
  globalExit = null,
  ipv6Exit = null,
  userOverride = 'auto',
} = {}) {
  const cleanHost = typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
  const connectionInfo = describeConnectionIp(connectionIp);

  const hasCn = Boolean(cnExit?.ip && isPublicIp(cnExit.ip));
  const hasGlobal = Boolean(globalExit?.ip && isPublicIp(globalExit.ip));
  const isSplitEnvironment = hasCn && hasGlobal && !isSameDomesticDirectPool(cnExit, globalExit);

  // 1. Local / LAN target
  if (cleanHost && isLocalHostname(cleanHost)) {
    return {
      ip: cleanHost === 'localhost' ? '127.0.0.1' : cleanHost,
      referencePublicIp: cnExit?.ip || globalExit?.ip || null,
      mode: 'local_network',
      modeLabel: '本地/内网直连',
      confidence: 'exact',
      isSplitEnvironment,
      isProxyChannel: false,
      connectionInfo,
      reason: '当前访问的是本机或局域网内网地址，目标服务看到的是您的回环或内网网卡 IP',
    };
  }

  // 2. P0: Same-origin /cdn-cgi/trace (when userOverride is auto)
  if (userOverride === 'auto' && sameOriginTrace?.ip && isPublicIp(sameOriginTrace.ip)) {
    const matchesDirectV4 = hasCn && sameOriginTrace.ip === cnExit.ip;
    const matchesDirectV6 =
      Boolean(ipv6Exit?.ip && sameOriginTrace.ip === ipv6Exit.ip) &&
      (!isSplitEnvironment ||
        (ipv6Exit.countryCode || '').toUpperCase() === (cnExit?.countryCode || 'CN').toUpperCase());
    const matchesDirect = matchesDirectV4 || matchesDirectV6;
    const effectiveSplit = isSplitEnvironment || (hasCn && !matchesDirect);
    const isProxyChannel = effectiveSplit ? !matchesDirect : false;
    return {
      ip: sameOriginTrace.ip,
      mode: 'same_origin_trace',
      modeLabel: '同源实测',
      confidence: 'exact',
      isSplitEnvironment: effectiveSplit,
      isProxyChannel,
      connectionInfo,
      reason: `通过目标站点自身域名边缘节点实测返回${sameOriginTrace.colo ? ` (节点 ${sameOriginTrace.colo})` : ''}`,
    };
  }

  // 3. P1: Manual domain override
  if (userOverride === 'direct') {
    const chosen = hasCn ? cnExit : hasGlobal ? globalExit : null;
    return {
      ip: chosen?.ip || null,
      mode: 'manual_direct',
      modeLabel: '手动指定·直连通道',
      confidence: 'high',
      isSplitEnvironment,
      isProxyChannel: false,
      connectionInfo,
      reason: '已按您对该域名的手动设置采用国内直连通道出口',
    };
  }

  if (userOverride === 'proxy') {
    const chosen = hasGlobal ? globalExit : hasCn ? cnExit : null;
    return {
      ip: chosen?.ip || null,
      mode: 'manual_proxy',
      modeLabel: '手动指定·代理通道',
      confidence: 'high',
      isSplitEnvironment,
      isProxyChannel: true,
      connectionInfo,
      reason: '已按您对该域名的手动设置采用国际代理通道出口',
    };
  }

  // 4. P2: Unified exit or single reachable baseline probe
  if (!isSplitEnvironment) {
    const base = hasGlobal ? globalExit : hasCn ? cnExit : null;
    if (!base) {
      return {
        ip: null,
        mode: 'unavailable',
        modeLabel: '出口未就绪',
        confidence: 'low',
        isSplitEnvironment: false,
        isProxyChannel: false,
        connectionInfo,
        reason: '暂未获取到公网出口探测响应，请检查网络连接后重试',
      };
    }

    // Match native public IPv6 when target site actually connected via public IPv6
    if (
      connectionInfo.kind === 'public_ipv6' &&
      ipv6Exit?.ip &&
      isPublicIp(ipv6Exit.ip)
    ) {
      return {
        ip: ipv6Exit.ip,
        mode: hasCn && hasGlobal ? 'unified_exit' : 'single_probe',
        modeLabel: hasCn && hasGlobal ? '全局统一出口 (IPv6)' : '标准出口探测 (IPv6)',
        confidence: 'high',
        isSplitEnvironment: false,
        isProxyChannel: false,
        connectionInfo,
        reason: '目标网站通过原生 IPv6 连接，已自动匹配本机 IPv6 出口地址',
      };
    }

    return {
      ip: base.ip,
      mode: hasCn && hasGlobal ? 'unified_exit' : 'single_probe',
      modeLabel: hasCn && hasGlobal ? '全局统一出口' : '标准出口探测',
      confidence: hasCn && hasGlobal ? 'high' : 'medium',
      isSplitEnvironment: false,
      isProxyChannel: false,
      connectionInfo,
      reason:
        hasCn && hasGlobal
          ? '国内与国际探测出口一致，当前未处于按规则分流状态'
          : '已通过可用基准探针获取当前网络公网出口',
    };
  }

  // 5. P3: Split-tunnel dual-exit intelligent routing
  const cnProbeDirectPublic = Boolean(cnProbeConnectionIp && isPublicIp(cnProbeConnectionIp));

  // P3.1: Browser-side proxy extension (SwitchyOmega / PAC):
  // Baseline CN probe bypassed local proxy (public server IP), whereas this tab hit 127.0.0.1!
  if (cnProbeDirectPublic && connectionInfo.kind === 'local_proxy') {
    return {
      ip: globalExit.ip,
      mode: 'split_proxy',
      modeLabel: '分流匹配·代理通道',
      confidence: 'high',
      isSplitEnvironment: true,
      isProxyChannel: true,
      connectionInfo,
      reason: '检测到浏览器分流策略将当前站点定向至本地代理端口，已匹配国际代理出口',
    };
  }

  // P3.2: Mainland China domain heuristics (works accurately even under System Proxy 127.0.0.1 or TUN Fake-IP 198.18.x.x)
  if (isMainlandChinaDomain(cleanHost)) {
    return {
      ip: cnExit.ip,
      mode: 'split_direct',
      modeLabel: '分流匹配·直连通道',
      confidence: 'high',
      isSplitEnvironment: true,
      isProxyChannel: false,
      connectionInfo,
      reason: '检测到分流代理环境，当前域名属于中国大陆直连站点规则，已匹配直连通道出口',
    };
  }

  // P3.3: Overseas / Fake-IP / international site -> global proxy exit
  if (
    connectionInfo.kind === 'public_ipv6' &&
    ipv6Exit?.ip &&
    isPublicIp(ipv6Exit.ip) &&
    (ipv6Exit.countryCode || '').toUpperCase() !== 'CN'
  ) {
    return {
      ip: ipv6Exit.ip,
      mode: 'split_proxy',
      modeLabel: '分流匹配·代理通道 (IPv6)',
      confidence: 'high',
      isSplitEnvironment: true,
      isProxyChannel: true,
      connectionInfo,
      reason: '检测到分流代理环境且目标站点使用 IPv6 连接，已匹配代理 IPv6 出口',
    };
  }

  return {
    ip: globalExit.ip,
    mode: 'split_proxy',
    modeLabel: '分流匹配·代理通道',
    confidence: connectionInfo.kind === 'fake_ip' ? 'high' : 'medium',
    isSplitEnvironment: true,
    isProxyChannel: true,
    connectionInfo,
    reason:
      connectionInfo.kind === 'fake_ip'
        ? '检测到 TUN Fake-IP 代理接管国际站点，已匹配国际代理通道出口'
        : '检测到分流代理环境，当前为海外/国际站点，已匹配国际代理通道出口',
  };
}
