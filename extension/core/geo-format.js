const COUNTRY_ZH_OVERRIDES = {
  CN: '中国',
  HK: '中国香港',
  MO: '中国澳门',
  TW: '中国台湾',
  US: '美国',
  JP: '日本',
  SG: '新加坡',
  KR: '韩国',
  GB: '英国',
  UK: '英国',
  DE: '德国',
  FR: '法国',
  NL: '荷兰',
  CA: '加拿大',
  AU: '澳大利亚',
  RU: '俄罗斯',
  IN: '印度',
  MY: '马来西亚',
  TH: '泰国',
  VN: '越南',
  ID: '印尼',
  PH: '菲律宾',
  CH: '瑞士',
  SE: '瑞典',
  FI: '芬兰',
  NO: '挪威',
  IE: '爱尔兰',
  IT: '意大利',
  ES: '西班牙',
  BR: '巴西',
  AE: '阿联酋',
  TR: '土耳其',
  ZA: '南非',
};

const SAME_COUNTRY_TZ_GROUPS = {
  CN: new Set([
    'Asia/Shanghai',
    'Asia/Chongqing',
    'Asia/Harbin',
    'Asia/Urumqi',
    'Asia/Kashgar',
    'PRC',
  ]),
  HK: new Set(['Asia/Hong_Kong']),
  TW: new Set(['Asia/Taipei']),
  MO: new Set(['Asia/Macau', 'Asia/Macao']),
  JP: new Set(['Asia/Tokyo', 'Japan']),
  SG: new Set(['Asia/Singapore', 'Singapore']),
  KR: new Set(['Asia/Seoul', 'ROK']),
  US: new Set([
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Phoenix',
    'America/Anchorage',
    'Pacific/Honolulu',
    'America/Detroit',
    'America/Indiana/Indianapolis',
    'America/Boise',
  ]),
};

const zhRegionDisplay =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['zh-CN'], { type: 'region' })
    : null;

export function countryCodeToFlag(rawCode) {
  if (typeof rawCode !== 'string') return '🌐';
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '🌐';
  const normalized = code === 'UK' ? 'GB' : code;
  const base = 0x1f1e6 - 65;
  return String.fromCodePoint(base + normalized.charCodeAt(0), base + normalized.charCodeAt(1));
}

export function countryCodeToZhName(rawCode, fallbackName = '') {
  const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  if (code && COUNTRY_ZH_OVERRIDES[code]) {
    return COUNTRY_ZH_OVERRIDES[code];
  }
  if (/^[A-Z]{2}$/.test(code) && zhRegionDisplay) {
    try {
      const display = zhRegionDisplay.of(code);
      if (display && display !== code) {
        return display;
      }
    } catch {
      // Fall through to fallbackName
    }
  }
  return (typeof fallbackName === 'string' && fallbackName.trim()) || code || '未知地区';
}

function normalizePlaceName(value) {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function stripCnAdminSuffix(name) {
  return name.replace(/(?:壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|省|市)$/u, '');
}

export function formatLocationText({
  countryCode = '',
  countryName = '',
  regionName = '',
  cityName = '',
} = {}) {
  const code = typeof countryCode === 'string' ? countryCode.trim().toUpperCase() : '';
  const countryNameZh = countryCodeToZhName(code, countryName);
  const flagEmoji = countryCodeToFlag(code);

  const rawRegion = normalizePlaceName(regionName);
  const rawCity = normalizePlaceName(cityName);

  const parts = [];
  if (countryNameZh && countryNameZh !== '未知地区') {
    parts.push(countryNameZh);
  } else if (normalizePlaceName(countryName)) {
    parts.push(normalizePlaceName(countryName));
  }

  const baseCountry = stripCnAdminSuffix(parts[0] || '');
  const baseRegion = stripCnAdminSuffix(rawRegion);
  const baseCity = stripCnAdminSuffix(rawCity);

  let cleanRegion = rawRegion;
  let cleanCity = rawCity;

  if (cleanRegion && cleanCity && baseRegion && baseRegion === baseCity) {
    // Prefer shorter clean form for municipalities like 上海市 + 上海 -> 上海
    cleanRegion = '';
    cleanCity = baseCity.length >= 2 ? baseCity : rawCity;
  }

  if (cleanRegion && baseRegion !== baseCountry) {
    parts.push(cleanRegion);
  }
  if (cleanCity && baseCity !== baseCountry && (!cleanRegion || baseCity !== baseRegion)) {
    parts.push(cleanCity);
  }

  const locationText = parts.length > 0 ? parts.join(' · ') : '未知归属地';
  const shortParts = [];
  if (parts[0]) shortParts.push(parts[0]);
  const leaf = cleanCity || cleanRegion;
  if (leaf && stripCnAdminSuffix(leaf) !== baseCountry) {
    shortParts.push(leaf);
  }
  const shortLocationText = shortParts.length > 0 ? shortParts.join(' · ') : locationText;

  return {
    countryCode: code,
    countryNameZh,
    regionName: cleanRegion,
    cityName: cleanCity,
    locationText,
    shortLocationText,
    flagEmoji,
  };
}

function getTzOffsetMinutes(timeZone, refDate = new Date('2026-06-15T12:00:00Z')) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    });
    const tzPart = formatter.formatToParts(refDate).find((p) => p.type === 'timeZoneName')?.value || '';
    // Format examples: "GMT", "GMT+8", "GMT-7", "GMT+5:30"
    if (tzPart === 'GMT' || tzPart === 'UTC') return 0;
    const match = tzPart.match(/^(?:GMT|UTC)([+-])(\d{1,2})(?::(\d{2}))?$/);
    if (!match) return null;
    const sign = match[1] === '-' ? -1 : 1;
    const hours = Number(match[2]);
    const mins = Number(match[3] || '0');
    return sign * (hours * 60 + mins);
  } catch {
    return null;
  }
}

export function isTimezoneMismatched(browserTz, ipTz, ipCountryCode = '') {
  const bTz = typeof browserTz === 'string' ? browserTz.trim() : '';
  const iTz = typeof ipTz === 'string' ? ipTz.trim() : '';
  if (!bTz || !iTz) return false;
  if (bTz.toLowerCase() === iTz.toLowerCase()) return false;

  const code = typeof ipCountryCode === 'string' ? ipCountryCode.trim().toUpperCase() : '';
  if (code && SAME_COUNTRY_TZ_GROUPS[code]) {
    const group = SAME_COUNTRY_TZ_GROUPS[code];
    if (group.has(bTz) && group.has(iTz)) {
      return false;
    }
  }

  // Compare winter and summer offsets to catch DST differences as well as offset mismatches
  const bSummer = getTzOffsetMinutes(bTz, new Date('2026-06-15T12:00:00Z'));
  const iSummer = getTzOffsetMinutes(iTz, new Date('2026-06-15T12:00:00Z'));
  const bWinter = getTzOffsetMinutes(bTz, new Date('2026-01-15T12:00:00Z'));
  const iWinter = getTzOffsetMinutes(iTz, new Date('2026-01-15T12:00:00Z'));

  if (bSummer !== null && iSummer !== null && Math.abs(bSummer - iSummer) >= 60) {
    return true;
  }
  if (bWinter !== null && iWinter !== null && Math.abs(bWinter - iWinter) >= 60) {
    return true;
  }

  // Even if UTC+8 matches (e.g. Asia/Shanghai vs Asia/Singapore when IP country is SG and browser is Asia/Shanghai):
  // Note: Many overseas Chinese or travelers in SG/HK/TW/MY may use Asia/Shanghai on UTC+8 without WAF treating UTC+8 vs UTC+8 as hard timezone spoofing;
  // keeping same-offset UTC+8 as non-mismatched avoids false positives while catching real cross-offset mismatches (JP UTC+9, US, EU, UK).
  return false;
}
