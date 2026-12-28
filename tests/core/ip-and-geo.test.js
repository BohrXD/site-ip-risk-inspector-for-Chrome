import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getIpFamily,
  isLoopbackIp,
  isFakeIp,
  isPrivateOrReservedIp,
  isPublicIp,
  maskIp,
  extractHostname,
  isLocalHostname,
  isMainlandChinaDomain,
} from '../../src/core/ip-utils.js';

import {
  countryCodeToFlag,
  countryCodeToZhName,
  formatLocationText,
  isTimezoneMismatched,
} from '../../src/core/geo-format.js';

test('getIpFamily identifies valid IPv4, IPv6, and rejects malformed inputs', () => {
  assert.equal(getIpFamily('104.28.14.92'), 'ipv4');
  assert.equal(getIpFamily('127.0.0.1'), 'ipv4');
  assert.equal(getIpFamily('2606:4700:4700::1111'), 'ipv6');
  assert.equal(getIpFamily('::1'), 'ipv6');
  assert.equal(getIpFamily('999.1.1.1'), null);
  assert.equal(getIpFamily('not-an-ip'), null);
  assert.equal(getIpFamily(''), null);
});

test('isLoopbackIp detects IPv4 and IPv6 loopback addresses', () => {
  assert.equal(isLoopbackIp('127.0.0.1'), true);
  assert.equal(isLoopbackIp('127.0.1.53'), true);
  assert.equal(isLoopbackIp('::1'), true);
  assert.equal(isLoopbackIp('0:0:0:0:0:0:0:1'), true);
  assert.equal(isLoopbackIp('192.168.1.1'), false);
  assert.equal(isLoopbackIp('1.1.1.1'), false);
});

test('isFakeIp detects TUN Fake-IP benchmark subnet 198.18.0.0/15 only', () => {
  assert.equal(isFakeIp('198.18.0.1'), true);
  assert.equal(isFakeIp('198.19.255.254'), true);
  assert.equal(isFakeIp('198.17.255.255'), false);
  assert.equal(isFakeIp('198.20.0.1'), false);
  assert.equal(isFakeIp('104.28.1.1'), false);
});

test('isPrivateOrReservedIp and isPublicIp separate public egress IPs from LAN/Fake-IPs', () => {
  for (const nonPublic of [
    '127.0.0.1',
    '10.0.0.8',
    '172.16.0.1',
    '172.31.255.9',
    '192.168.31.10',
    '169.254.10.20',
    '100.64.0.1',
    '198.18.0.25',
    '::1',
    'fe80::1234',
    'fc00::1',
    'fd12:3456::1',
  ]) {
    assert.equal(isPrivateOrReservedIp(nonPublic), true, `expected ${nonPublic} to be reserved`);
    assert.equal(isPublicIp(nonPublic), false, `expected ${nonPublic} not to be public`);
  }

  for (const pub of ['1.1.1.1', '114.249.88.12', '172.32.0.1', '2606:4700:4700::1111', '240e:3a1:120::88']) {
    assert.equal(isPublicIp(pub), true, `expected ${pub} to be public`);
  }
});

test('maskIp masks second half of IPv4 and tail of IPv6 for privacy mode', () => {
  assert.equal(maskIp('104.28.14.92'), '104.28.*.*');
  assert.equal(maskIp('2606:4700:4700::1111'), '2606:4700:*:*');
  assert.equal(maskIp('::1'), '*:*');
  assert.equal(maskIp(''), '--');
});

test('maskIp masks compressed IPv6 and IPv4-mapped IPv6 without leaking tail or embedded IPv4', () => {
  assert.equal(maskIp('240e::1234'), '240e:0:*:*');
  assert.equal(maskIp('::ffff:104.28.14.92'), '104.28.*.*');
});

test('extractHostname and isLocalHostname handle HTTP(S), browser internal URLs, and LAN hosts', () => {
  assert.deepEqual(extractHostname('https://Sub.Bilibili.com:8443/video/BV1xx'), {
    protocol: 'https:',
    hostname: 'sub.bilibili.com',
    isInspectableHttp: true,
  });
  assert.deepEqual(extractHostname('chrome://extensions/'), {
    protocol: 'chrome:',
    hostname: 'extensions',
    isInspectableHttp: false,
  });
  assert.deepEqual(extractHostname('about:blank'), {
    protocol: 'about:',
    hostname: '',
    isInspectableHttp: false,
  });

  assert.equal(isLocalHostname('localhost'), true);
  assert.equal(isLocalHostname('nas.local'), true);
  assert.equal(isLocalHostname('192.168.1.1'), true);
  assert.equal(isLocalHostname('127.0.0.1'), true);
  assert.equal(isLocalHostname('github.com'), false);
});

test('isMainlandChinaDomain enforces strict dot boundaries to prevent suffix spoofing', () => {
  assert.equal(isMainlandChinaDomain('gov.cn'), true);
  assert.equal(isMainlandChinaDomain('www.tsinghua.edu.cn'), true);
  assert.equal(isMainlandChinaDomain('www.bilibili.com'), true);
  assert.equal(isMainlandChinaDomain('baidu.com'), true);
  assert.equal(isMainlandChinaDomain('pan.baidu.com'), true);
  assert.equal(isMainlandChinaDomain('wx.qq.com'), true);

  // Must NOT match deceptive lookalike suffixes!
  assert.equal(isMainlandChinaDomain('notbaidu.com'), false);
  assert.equal(isMainlandChinaDomain('evil-qq.com'), false);
  assert.equal(isMainlandChinaDomain('mybilibili.com'), false);
  assert.equal(isMainlandChinaDomain('chatgpt.com'), false);
  assert.equal(isMainlandChinaDomain('github.com'), false);
});

test('countryCodeToFlag, countryCodeToZhName and formatLocationText produce clean Chinese labels', () => {
  assert.equal(countryCodeToFlag('US'), '🇺🇸');
  assert.equal(countryCodeToFlag('cn'), '🇨🇳');
  assert.equal(countryCodeToFlag(''), '🌐');

  assert.equal(countryCodeToZhName('US'), '美国');
  assert.equal(countryCodeToZhName('CN'), '中国');
  assert.equal(countryCodeToZhName('SG'), '新加坡');
  assert.equal(countryCodeToZhName('JP'), '日本');

  const usLoc = formatLocationText({
    countryCode: 'US',
    regionName: '加利福尼亚',
    cityName: '洛杉矶',
  });
  assert.equal(usLoc.flagEmoji, '🇺🇸');
  assert.equal(usLoc.locationText, '美国 · 加利福尼亚 · 洛杉矶');
  assert.equal(usLoc.shortLocationText, '美国 · 洛杉矶');

  // Deduplicates municipality repeats like 上海市 / 上海
  const shLoc = formatLocationText({
    countryCode: 'CN',
    countryName: '中国',
    regionName: '上海市',
    cityName: '上海',
  });
  assert.equal(shLoc.locationText, '中国 · 上海');
  assert.equal(shLoc.shortLocationText, '中国 · 上海');
});

test('isTimezoneMismatched detects cross-region proxy mismatch without false-flagging same-country aliases', () => {
  assert.equal(isTimezoneMismatched('Asia/Shanghai', 'America/Los_Angeles', 'US'), true);
  assert.equal(isTimezoneMismatched('Asia/Shanghai', 'Europe/London', 'GB'), true);
  assert.equal(isTimezoneMismatched('Asia/Shanghai', 'Asia/Tokyo', 'JP'), true);

  assert.equal(isTimezoneMismatched('Asia/Shanghai', 'Asia/Shanghai', 'CN'), false);
  assert.equal(isTimezoneMismatched('Asia/Shanghai', 'Asia/Urumqi', 'CN'), false);
  assert.equal(isTimezoneMismatched('Asia/Chongqing', 'Asia/Shanghai', 'CN'), false);
  assert.equal(isTimezoneMismatched('America/New_York', 'America/New_York', 'US'), false);

  // Missing timezone data must not trigger false alarm
  assert.equal(isTimezoneMismatched('', 'America/Los_Angeles', 'US'), false);
  assert.equal(isTimezoneMismatched('Asia/Shanghai', '', 'US'), false);
});
