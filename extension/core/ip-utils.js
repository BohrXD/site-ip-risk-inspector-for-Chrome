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
}

export function getIpFamily(rawIp) {
  const ip = cleanIpInput(rawIp);
  if (!ip) return null;
  if (parseIpv4Octets(ip)) return 'ipv4';
  if (parseIpv6Hextets(ip)) return 'ipv6';
  return null;
}

export function isLoopbackIp(rawIp) {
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
}

export function isFakeIp(rawIp) {
  const ip = cleanIpInput(rawIp);
  const v4 = parseIpv4Octets(ip);
  if (!v4) return false;
  // RFC 2544 / Clash & Surge TUN Fake-IP default range: 198.18.0.0/15
  return v4[0] === 198 && (v4[1] === 18 || v4[1] === 19);
}

export function isPrivateOrReservedIp(rawIp) {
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
}

export function isPublicIp(rawIp) {
  const family = getIpFamily(rawIp);
  if (!family) return false;
  return !isPrivateOrReservedIp(rawIp);
}

export function maskIp(rawIp) {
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
}

export function extractHostname(rawUrl) {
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
}

export function isLocalHostname(rawHostname) {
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
}

export function isMainlandChinaDomain(rawHostname) {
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
