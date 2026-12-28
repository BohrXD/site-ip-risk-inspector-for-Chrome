import { getIpFamily, isPublicIp } from './ip-utils.js';
import { formatLocationText } from './geo-format.js';
import { classifyAsnAndOrg } from './asn-heuristics.js';

export const CN_PROBE_URLS = [
  'https://myip.ipip.net/json',
  'https://ip.useragentinfo.com/json',
  'https://whois.pconline.com.cn/ipJson.jsp?json=true',
];

export const GLOBAL_PROBE_URLS = [
  'https://1.1.1.1/cdn-cgi/trace',
  'https://api-ipv4.ip.sb/geoip',
  'https://www.cloudflare.com/cdn-cgi/trace',
  'https://ipwho.is/',
];

export const IPV6_PROBE_URLS = [
  'https://[2606:4700:4700::1111]/cdn-cgi/trace',
  'https://api-ipv6.ip.sb/geoip',
];

function createTimeoutSignal(timeoutMs = 3000) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

function hasChineseChar(text) {
  return typeof text === 'string' && /[\u4e00-\u9fff]/.test(text);
}

function pickPreferredText(zhCandidate, fallbackCandidate) {
  const a = typeof zhCandidate === 'string' ? zhCandidate.trim() : '';
  const b = typeof fallbackCandidate === 'string' ? fallbackCandidate.trim() : '';
  if (hasChineseChar(a)) return a;
  if (hasChineseChar(b)) return b;
  return a || b || '';
}

export function parseCfTrace(text) {
  if (typeof text !== 'string' || !text.includes('ip=')) return null;
  if (text.includes('<html') || text.includes('<!DOCTYPE')) return null;

  const map = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const idx = rawLine.indexOf('=');
    if (idx <= 0) continue;
    const key = rawLine.slice(0, idx).trim();
    const val = rawLine.slice(idx + 1).trim();
    map.set(key, val);
  }

  const ip = map.get('ip') || '';
  if (!isPublicIp(ip)) return null;

  const rawLoc = (map.get('loc') || '').toUpperCase();
  const countryCode = /^[A-Z]{2}$/.test(rawLoc) && rawLoc !== 'XX' && rawLoc !== 'T1' ? rawLoc : rawLoc === 'T1' ? '' : rawLoc;
  const colo = map.get('colo') || '';

  return {
    ip,
    countryCode,
    colo,
  };
}

export function parseIpipJson(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const data = payload.data;
  if (!data || typeof data !== 'object') return null;
  const ip = typeof data.ip === 'string' ? data.ip.trim() : '';
  if (!isPublicIp(ip)) return null;

  const loc = Array.isArray(data.location) ? data.location : [];
  const countryName = typeof loc[0] === 'string' ? loc[0].trim() : '';
  const regionName = typeof loc[1] === 'string' ? loc[1].trim() : '';
  const cityName = typeof loc[2] === 'string' ? loc[2].trim() : '';
  const isp = typeof loc[4] === 'string' ? loc[4].trim() : typeof loc[3] === 'string' ? loc[3].trim() : '';
  const countryCode = countryName === '中国' ? 'CN' : '';

  return {
    ip,
    countryCode,
    countryName,
    regionName,
    cityName,
    isp,
  };
}

export function parseUserAgentInfoJson(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const ip = typeof payload.ip === 'string' ? payload.ip.trim() : '';
  if (!isPublicIp(ip)) return null;

  const countryName = typeof payload.country === 'string' ? payload.country.trim() : '';
  let countryCode = typeof payload.short_name === 'string' ? payload.short_name.trim().toUpperCase() : '';
  if (!countryCode && countryName === '中国') {
    countryCode = 'CN';
  }

  return {
    ip,
    countryCode,
    countryName,
    regionName: typeof payload.province === 'string' ? payload.province.trim() : '',
    cityName: typeof payload.city === 'string' ? payload.city.trim() : '',
    isp: typeof payload.isp === 'string' ? payload.isp.trim() : '',
  };
}

export function parsePconlineText(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  try {
    const start = rawText.indexOf('{');
    const end = rawText.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    const payload = JSON.parse(rawText.slice(start, end + 1));
    const ip = typeof payload.ip === 'string' ? payload.ip.trim() : '';
    if (!isPublicIp(ip)) return null;

    const regionName = typeof payload.pro === 'string' ? payload.pro.trim() : '';
    const cityName = typeof payload.city === 'string' ? payload.city.trim() : '';
    const addr = typeof payload.addr === 'string' ? payload.addr.trim() : '';
    const ispParts = addr.split(/\s+/);
    const isp = ispParts.length > 1 ? ispParts[ispParts.length - 1] : '';

    return {
      ip,
      countryCode: regionName || cityName ? 'CN' : '',
      countryName: regionName || cityName ? '中国' : '',
      regionName,
      cityName,
      isp,
    };
  } catch {
    return null;
  }
}

export function normalizeIpapiIs(payload) {
  if (!payload || typeof payload !== 'object' || payload.error) return null;
  const ip = typeof payload.ip === 'string' ? payload.ip.trim() : '';
  if (!isPublicIp(ip)) return null;

  const loc = payload.location || {};
  const asnObj = payload.asn || {};
  const companyObj = payload.company || {};

  const asn = typeof asnObj.asn === 'number' ? asnObj.asn : null;
  const asnOrg = asnObj.org || companyObj.name || '';
  const rawType = (asnObj.type || companyObj.type || '').toLowerCase();
  const asnType = ['hosting', 'isp', 'business', 'education', 'government'].includes(rawType)
    ? rawType
    : 'unknown';

  return {
    source: 'ipapi.is',
    ip,
    countryCode: typeof loc.country_code === 'string' ? loc.country_code.toUpperCase() : '',
    countryName: loc.country || '',
    regionName: loc.state || '',
    cityName: loc.city || '',
    isp: companyObj.name || asnOrg || '',
    asn,
    asnOrg,
    asnType,
    timezone: loc.timezone || '',
    hasAuthoritativeFlags: true,
    flags: {
      isDatacenter: Boolean(payload.is_datacenter || asnType === 'hosting'),
      isVpn: Boolean(payload.is_vpn),
      isProxy: Boolean(payload.is_proxy),
      isTor: Boolean(payload.is_tor),
      isAbuser: Boolean(payload.is_abuser),
      isCrawler: Boolean(payload.is_crawler),
    },
  };
}

export function normalizeIpWhoIs(payload) {
  if (!payload || typeof payload !== 'object' || payload.success === false) return null;
  const ip = typeof payload.ip === 'string' ? payload.ip.trim() : '';
  if (!isPublicIp(ip)) return null;

  const conn = payload.connection || {};
  const tz = payload.timezone || {};
  const sec = payload.security || {};
  const asn = typeof conn.asn === 'number' ? conn.asn : null;
  const asnOrg = conn.org || conn.isp || '';

  return {
    source: 'ipwho.is',
    ip,
    countryCode: typeof payload.country_code === 'string' ? payload.country_code.toUpperCase() : '',
    countryName: payload.country || '',
    regionName: payload.region || '',
    cityName: payload.city || '',
    isp: conn.isp || conn.org || '',
    asn,
    asnOrg,
    asnType: 'unknown',
    timezone: typeof tz === 'string' ? tz : tz.id || '',
    hasAuthoritativeFlags: Boolean(payload.security),
    flags: {
      isDatacenter: Boolean(sec.hosting),
      isVpn: Boolean(sec.vpn),
      isProxy: Boolean(sec.proxy),
      isTor: Boolean(sec.tor),
      isAbuser: false,
      isCrawler: false,
    },
  };
}

export function normalizeIpSb(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const ip = typeof payload.ip === 'string' ? payload.ip.trim() : '';
  if (!isPublicIp(ip)) return null;

  return {
    source: 'ip.sb',
    ip,
    countryCode: typeof payload.country_code === 'string' ? payload.country_code.toUpperCase() : '',
    countryName: payload.country || '',
    regionName: payload.region || '',
    cityName: payload.city || '',
    isp: payload.isp || payload.organization || '',
    asn: typeof payload.asn === 'number' ? payload.asn : null,
    asnOrg: payload.organization || payload.isp || '',
    asnType: 'unknown',
    timezone: payload.timezone || '',
    hasAuthoritativeFlags: false,
    flags: {
      isDatacenter: false,
      isVpn: false,
      isProxy: false,
      isTor: false,
      isAbuser: false,
      isCrawler: false,
    },
  };
}

export function mergeIpIntel(ip, partials = []) {
  const valid = partials.filter(Boolean);
  let countryCode = '';
  let countryName = '';
  let regionName = '';
  let cityName = '';
  let isp = '';
  let asn = null;
  let asnOrg = '';
  let asnType = 'unknown';
  let timezone = '';
  const sources = [];

  const flags = {
    isDatacenter: false,
    isVpn: false,
    isProxy: false,
    isTor: false,
    isAbuser: false,
    isCrawler: false,
  };

  for (const item of valid) {
    if (item.source && !sources.includes(item.source)) {
      sources.push(item.source);
    }
    if (!countryCode && item.countryCode) countryCode = item.countryCode;
    countryName = pickPreferredText(item.countryName, countryName);
    regionName = pickPreferredText(item.regionName, regionName);
    cityName = pickPreferredText(item.cityName, cityName);
    if (!isp && item.isp) isp = item.isp;
    if (asn === null && typeof item.asn === 'number') asn = item.asn;
    if (!asnOrg && item.asnOrg) asnOrg = item.asnOrg;
    if (asnType === 'unknown' && item.asnType && item.asnType !== 'unknown') asnType = item.asnType;
    if (!timezone && item.timezone) timezone = item.timezone;

    if (item.flags) {
      flags.isDatacenter = flags.isDatacenter || Boolean(item.flags.isDatacenter);
      flags.isVpn = flags.isVpn || Boolean(item.flags.isVpn);
      flags.isProxy = flags.isProxy || Boolean(item.flags.isProxy);
      flags.isTor = flags.isTor || Boolean(item.flags.isTor);
      flags.isAbuser = flags.isAbuser || Boolean(item.flags.isAbuser);
      flags.isCrawler = flags.isCrawler || Boolean(item.flags.isCrawler);
    }
  }

  // Always run local ASN/Org heuristics to enrich or fill gaps when primary threat feed is unavailable
  const heuristic = classifyAsnAndOrg({ asn, org: asnOrg, isp });
  if (heuristic.isDatacenter) {
    flags.isDatacenter = true;
    if (asnType === 'unknown') {
      asnType = 'hosting';
    }
  }
  if (heuristic.isVpnProvider && !valid.some((v) => v.hasAuthoritativeFlags)) {
    flags.isVpn = true;
  }

  const formatted = formatLocationText({
    countryCode,
    countryName,
    regionName,
    cityName,
  });

  return {
    ip,
    family: getIpFamily(ip),
    countryCode: formatted.countryCode,
    countryNameZh: formatted.countryNameZh,
    regionName: formatted.regionName,
    cityName: formatted.cityName,
    locationText: formatted.locationText,
    shortLocationText: formatted.shortLocationText,
    flagEmoji: formatted.flagEmoji,
    isp: isp || asnOrg || '未知运营商',
    asn,
    asnOrg: asnOrg || isp || '',
    asnType,
    timezone,
    flags,
    sources,
  };
}

async function safeFetchResponse(fetchFn, url, timeoutMs = 3000) {
  const signal = createTimeoutSignal(timeoutMs);
  const options = {
    method: 'GET',
    cache: 'no-store',
    credentials: 'omit',
  };
  if (signal) options.signal = signal;
  const res = await fetchFn(url, options);
  if (!res || !res.ok) {
    throw new Error(`HTTP ${res?.status ?? 'ERR'} for ${url}`);
  }
  return res;
}

export async function probeCnExit(fetchFn, { timeoutMs = 2800 } = {}) {
  for (const url of CN_PROBE_URLS) {
    try {
      const res = await safeFetchResponse(fetchFn, url, timeoutMs);
      let parsed = null;
      if (url.includes('ipip.net')) {
        parsed = parseIpipJson(await res.json());
      } else if (url.includes('useragentinfo.com')) {
        parsed = parseUserAgentInfoJson(await res.json());
      } else {
        parsed = parsePconlineText(await res.text());
      }
      if (parsed && isPublicIp(parsed.ip)) {
        return { ...parsed, probeUrl: url };
      }
    } catch {
      // Try next CN probe
    }
  }
  return null;
}

export async function probeGlobalExit(fetchFn, { timeoutMs = 2800 } = {}) {
  for (const url of GLOBAL_PROBE_URLS) {
    try {
      const res = await safeFetchResponse(fetchFn, url, timeoutMs);
      let parsed = null;
      if (url.includes('/cdn-cgi/trace')) {
        parsed = parseCfTrace(await res.text());
      } else if (url.includes('ip.sb')) {
        parsed = normalizeIpSb(await res.json());
      } else if (url.includes('ipwho.is')) {
        parsed = normalizeIpWhoIs(await res.json());
      }
      if (parsed && isPublicIp(parsed.ip)) {
        return {
          ip: parsed.ip,
          countryCode: parsed.countryCode || '',
          regionName: parsed.regionName || '',
          cityName: parsed.cityName || '',
          isp: parsed.isp || '',
          asn: parsed.asn ?? null,
          timezone: parsed.timezone || '',
          probeUrl: url,
        };
      }
    } catch {
      // Try next Global probe
    }
  }
  return null;
}

export async function probeIpv6Exit(fetchFn, { timeoutMs = 2200 } = {}) {
  for (const url of IPV6_PROBE_URLS) {
    try {
      const res = await safeFetchResponse(fetchFn, url, timeoutMs);
      let parsed = null;
      if (url.includes('/cdn-cgi/trace')) {
        parsed = parseCfTrace(await res.text());
      } else {
        parsed = normalizeIpSb(await res.json());
      }
      if (parsed && getIpFamily(parsed.ip) === 'ipv6' && isPublicIp(parsed.ip)) {
        return {
          ip: parsed.ip,
          countryCode: parsed.countryCode || '',
          probeUrl: url,
        };
      }
    } catch {
      // IPv6 not available or unreachable; try next or return null quietly
    }
  }
  return null;
}

export async function probeSameOriginCfTrace(hostname, fetchFn, { timeoutMs = 1800 } = {}) {
  if (!hostname || typeof hostname !== 'string') return null;
  const cleanHost = hostname.trim().toLowerCase();
  if (!cleanHost) return null;
  const url = `https://${cleanHost}/cdn-cgi/trace`;
  try {
    const res = await safeFetchResponse(fetchFn, url, timeoutMs);
    return parseCfTrace(await res.text());
  } catch {
    return null;
  }
}

export async function lookupIpIntel(ip, fetchFn, fallbackHint = null, { timeoutMs = 3500 } = {}) {
  const encoded = encodeURIComponent(ip);
  const [ipapiRes, ipwhoRes] = await Promise.allSettled([
    safeFetchResponse(fetchFn, `https://api.ipapi.is/?q=${encoded}`, timeoutMs)
      .then((r) => r.json())
      .then(normalizeIpapiIs),
    safeFetchResponse(fetchFn, `https://ipwho.is/${encoded}?lang=zh-CN`, timeoutMs)
      .then((r) => r.json())
      .then(normalizeIpWhoIs),
  ]);

  const partials = [];
  if (ipapiRes.status === 'fulfilled' && ipapiRes.value) {
    partials.push(ipapiRes.value);
  }
  if (ipwhoRes.status === 'fulfilled' && ipwhoRes.value) {
    partials.push(ipwhoRes.value);
  }

  // Third-tier fallback only when both primary providers failed
  if (partials.length === 0) {
    try {
      const sbRes = await safeFetchResponse(fetchFn, `https://api.ip.sb/geoip/${encoded}`, timeoutMs);
      const sbNorm = normalizeIpSb(await sbRes.json());
      if (sbNorm) partials.push(sbNorm);
    } catch {
      // Fall back to hint
    }
  }

  if (fallbackHint && typeof fallbackHint === 'object') {
    partials.push({
      source: fallbackHint.source || 'probe-hint',
      ip,
      countryCode: fallbackHint.countryCode || '',
      countryName: fallbackHint.countryName || '',
      regionName: fallbackHint.regionName || '',
      cityName: fallbackHint.cityName || '',
      isp: fallbackHint.isp || '',
      asn: fallbackHint.asn ?? null,
      asnOrg: fallbackHint.asnOrg || '',
      asnType: fallbackHint.asnType || 'unknown',
      timezone: fallbackHint.timezone || '',
      hasAuthoritativeFlags: false,
      flags: fallbackHint.flags || {},
    });
  }

  return mergeIpIntel(ip, partials);
}
