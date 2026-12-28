import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isCloudflareResponseHeaders,
  describeConnectionIp,
  resolveSiteEgress,
} from '../../src/core/route-resolver.js';

test('isCloudflareResponseHeaders detects cf-ray or server: cloudflare case-insensitively', () => {
  assert.equal(
    isCloudflareResponseHeaders([{ name: 'CF-RAY', value: '8f9a1b2c-LAX' }]),
    true
  );
  assert.equal(
    isCloudflareResponseHeaders([{ name: 'Server', value: 'cloudflare' }]),
    true
  );
  assert.equal(
    isCloudflareResponseHeaders([{ name: 'Server', value: 'nginx/1.25.0' }]),
    false
  );
  assert.equal(isCloudflareResponseHeaders([]), false);
});

test('describeConnectionIp labels loopback proxy, TUN Fake-IP, public IPv4/IPv6, and LAN addresses', () => {
  assert.equal(describeConnectionIp('127.0.0.1').kind, 'local_proxy');
  assert.equal(describeConnectionIp('198.18.0.25').kind, 'fake_ip');
  assert.equal(describeConnectionIp('104.28.14.92').kind, 'public_ipv4');
  assert.equal(describeConnectionIp('2606:4700:4700::1111').kind, 'public_ipv6');
  assert.equal(describeConnectionIp('192.168.1.1').kind, 'private');
  assert.equal(describeConnectionIp('').kind, 'unknown');
});

test('resolveSiteEgress identifies local/LAN destinations without treating them as public exits', () => {
  const res = resolveSiteEgress({
    hostname: 'localhost',
    cnExit: { ip: '114.249.88.12', countryCode: 'CN' },
    globalExit: { ip: '104.28.14.92', countryCode: 'US' },
  });
  assert.equal(res.mode, 'local_network');
  assert.equal(res.modeLabel, '本地/内网直连');
  assert.equal(res.isProxyChannel, false);

  const routerAdmin = resolveSiteEgress({
    hostname: '192.168.1.1',
    cnExit: { ip: '114.249.88.12', countryCode: 'CN' },
  });
  assert.equal(routerAdmin.mode, 'local_network');
});

test('resolveSiteEgress prioritizes P0 same-origin /cdn-cgi/trace over split baseline probes', () => {
  // User has CN direct + US default proxy, but chatgpt.com is routed to a dedicated JP node!
  const res = resolveSiteEgress({
    hostname: 'chatgpt.com',
    sameOriginTrace: { ip: '45.32.18.99', countryCode: 'JP', colo: 'NRT' },
    cnExit: { ip: '114.249.88.12', countryCode: 'CN' },
    globalExit: { ip: '104.28.14.92', countryCode: 'US' },
    userOverride: 'auto',
  });
  assert.equal(res.ip, '45.32.18.99');
  assert.equal(res.mode, 'same_origin_trace');
  assert.equal(res.modeLabel, '同源实测');
  assert.equal(res.confidence, 'exact');
  assert.equal(res.isSplitEnvironment, true);
  assert.equal(res.isProxyChannel, true);
});

test('resolveSiteEgress P0 same-origin trace recognizes native IPv6 direct without false split and sets isProxyChannel on whitelist proxy', () => {
  // Native dual-stack direct user visiting Cloudflare IPv6 site
  const nativeCfV6 = resolveSiteEgress({
    hostname: 'cloudflare.com',
    sameOriginTrace: { ip: '240e:3a1:120::88', countryCode: 'CN', colo: 'HKG' },
    cnExit: { ip: '114.249.88.12', countryCode: 'CN' },
    globalExit: { ip: '114.249.88.12', countryCode: 'CN' },
    ipv6Exit: { ip: '240e:3a1:120::88', countryCode: 'CN' },
    userOverride: 'auto',
  });
  assert.equal(nativeCfV6.mode, 'same_origin_trace');
  assert.equal(nativeCfV6.isSplitEnvironment, false);
  assert.equal(nativeCfV6.isProxyChannel, false);

  // Whitelist proxy user: 1.1.1.1 went direct (cnExit === globalExit), but chatgpt.com went via JP proxy!
  const whitelistCfProxy = resolveSiteEgress({
    hostname: 'chatgpt.com',
    sameOriginTrace: { ip: '45.32.18.99', countryCode: 'JP', colo: 'NRT' },
    cnExit: { ip: '114.249.88.12', countryCode: 'CN' },
    globalExit: { ip: '114.249.88.12', countryCode: 'CN' },
    userOverride: 'auto',
  });
  assert.equal(whitelistCfProxy.mode, 'same_origin_trace');
  assert.equal(whitelistCfProxy.isSplitEnvironment, true);
  assert.equal(whitelistCfProxy.isProxyChannel, true);
});

test('resolveSiteEgress respects P1 manual userOverride for direct or proxy channel', () => {
  const forcedDirect = resolveSiteEgress({
    hostname: 'custom-site.org',
    cnExit: { ip: '114.249.88.12', countryCode: 'CN' },
    globalExit: { ip: '104.28.14.92', countryCode: 'US' },
    userOverride: 'direct',
  });
  assert.equal(forcedDirect.ip, '114.249.88.12');
  assert.equal(forcedDirect.mode, 'manual_direct');
  assert.equal(forcedDirect.isProxyChannel, false);

  const forcedProxy = resolveSiteEgress({
    hostname: 'www.bilibili.com',
    cnExit: { ip: '114.249.88.12', countryCode: 'CN' },
    globalExit: { ip: '104.28.14.92', countryCode: 'US' },
    userOverride: 'proxy',
  });
  assert.equal(forcedProxy.ip, '104.28.14.92');
  assert.equal(forcedProxy.mode, 'manual_proxy');
  assert.equal(forcedProxy.isProxyChannel, true);
});

test('resolveSiteEgress detects unified exit and matches native IPv6 when target site connects via public IPv6', () => {
  const unifiedV4 = resolveSiteEgress({
    hostname: 'github.com',
    connectionIp: '20.205.243.166',
    cnExit: { ip: '114.249.88.12', countryCode: 'CN' },
    globalExit: { ip: '114.249.88.12', countryCode: 'CN' },
    ipv6Exit: { ip: '240e:3a1:120::88', countryCode: 'CN' },
  });
  assert.equal(unifiedV4.ip, '114.249.88.12');
  assert.equal(unifiedV4.mode, 'unified_exit');
  assert.equal(unifiedV4.isSplitEnvironment, false);
  assert.equal(unifiedV4.isProxyChannel, false);

  // Target site connected over native public IPv6 on unified direct network
  const unifiedV6 = resolveSiteEgress({
    hostname: 'ipv6.tsinghua.edu.cn',
    connectionIp: '2402:f000:1:400::2',
    cnExit: { ip: '114.249.88.12', countryCode: 'CN' },
    globalExit: { ip: '114.249.88.12', countryCode: 'CN' },
    ipv6Exit: { ip: '240e:3a1:120::88', countryCode: 'CN' },
  });
  assert.equal(unifiedV6.ip, '240e:3a1:120::88');
  assert.equal(unifiedV6.mode, 'unified_exit');
  assert.equal(unifiedV6.isSplitEnvironment, false);
});

test('resolveSiteEgress handles SwitchyOmega browser proxy vs Clash system proxy (127.0.0.1) & TUN Fake-IP (198.18.x.x)', () => {
  const cnExit = { ip: '114.249.88.12', countryCode: 'CN' };
  const globalExit = { ip: '104.28.14.92', countryCode: 'US' };

  // Case A: SwitchyOmega / PAC browser-side routing:
  // CN baseline probe went directly to public server IP 61.135.169.121,
  // while user routed a .cn site explicitly through local proxy 127.0.0.1!
  const switchyProxiedCn = resolveSiteEgress({
    hostname: 'test.cn',
    connectionIp: '127.0.0.1',
    cnProbeConnectionIp: '61.135.169.121',
    cnExit,
    globalExit,
  });
  assert.equal(switchyProxiedCn.ip, '104.28.14.92');
  assert.equal(switchyProxiedCn.mode, 'split_proxy');
  assert.equal(switchyProxiedCn.isProxyChannel, true);

  // Case B: Clash System Proxy mode:
  // BOTH CN baseline probe and every webpage go to 127.0.0.1:7890, and Clash splits inside!
  const clashSysProxyBilibili = resolveSiteEgress({
    hostname: 'www.bilibili.com',
    connectionIp: '127.0.0.1',
    cnProbeConnectionIp: '127.0.0.1',
    cnExit,
    globalExit,
  });
  assert.equal(clashSysProxyBilibili.ip, '114.249.88.12');
  assert.equal(clashSysProxyBilibili.mode, 'split_direct');
  assert.equal(clashSysProxyBilibili.isProxyChannel, false);

  const clashSysProxyGithub = resolveSiteEgress({
    hostname: 'github.com',
    connectionIp: '127.0.0.1',
    cnProbeConnectionIp: '127.0.0.1',
    cnExit,
    globalExit,
  });
  assert.equal(clashSysProxyGithub.ip, '104.28.14.92');
  assert.equal(clashSysProxyGithub.mode, 'split_proxy');
  assert.equal(clashSysProxyGithub.isProxyChannel, true);

  // Case C: Clash / sing-box TUN Fake-IP mode (198.18.0.x):
  // Domestic sites also receive 198.18.x.x DNS answers before TUN routes them DIRECT!
  const tunFakeIpBaidu = resolveSiteEgress({
    hostname: 'www.baidu.com',
    connectionIp: '198.18.0.19',
    cnProbeConnectionIp: '198.18.0.2',
    cnExit,
    globalExit,
  });
  assert.equal(tunFakeIpBaidu.ip, '114.249.88.12');
  assert.equal(tunFakeIpBaidu.mode, 'split_direct');
  assert.equal(tunFakeIpBaidu.isProxyChannel, false);

  const tunFakeIpYoutube = resolveSiteEgress({
    hostname: 'www.youtube.com',
    connectionIp: '198.18.0.88',
    cnProbeConnectionIp: '198.18.0.2',
    cnExit,
    globalExit,
  });
  assert.equal(tunFakeIpYoutube.ip, '104.28.14.92');
  assert.equal(tunFakeIpYoutube.mode, 'split_proxy');
  assert.equal(tunFakeIpYoutube.isProxyChannel, true);
});
