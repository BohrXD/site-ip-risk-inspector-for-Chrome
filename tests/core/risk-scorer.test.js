import test from 'node:test';
import assert from 'node:assert/strict';

import { createRequestTracker } from '../../src/core/request-tracker.js';
import {
  scoreToLevel,
  detectWebRtcLeak,
  evaluateSiteRisk,
} from '../../src/core/risk-scorer.js';

test('createRequestTracker tracks 10s/60s sliding windows, rate-limit status codes, and evicts oldest hosts', () => {
  const tracker = createRequestTracker({ maxHosts: 3 });

  tracker.recordEvent({ hostname: 'Example.com', isNavigation: true, statusCode: 200, now: 1000 });
  tracker.recordEvent({ hostname: 'example.com', isNavigation: false, statusCode: 200, now: 2000 });
  tracker.recordEvent({ hostname: 'example.com', isNavigation: false, statusCode: 429, now: 8000 });
  tracker.recordEvent({ hostname: 'example.com', isNavigation: true, statusCode: 503, isChallengeHeader: true, now: 9000 });

  assert.deepEqual(tracker.getMetrics('example.com', 9500), {
    navigations10s: 2,
    navigations60s: 2,
    requests10s: 4,
    requests60s: 4,
    rateLimited60s: 2,
  });

  // At t=19500, events at 1000, 2000, 8000, 9000 are outside 10s window, still inside 60s window
  assert.deepEqual(tracker.getMetrics('example.com', 19500), {
    navigations10s: 0,
    navigations60s: 2,
    requests10s: 0,
    requests60s: 4,
    rateLimited60s: 2,
  });

  // At t=75000, all events expire
  assert.deepEqual(tracker.getMetrics('example.com', 75000), {
    navigations10s: 0,
    navigations60s: 0,
    requests10s: 0,
    requests60s: 0,
    rateLimited60s: 0,
  });

  // Host eviction beyond maxHosts = 3
  tracker.recordEvent({ hostname: 'a.com', now: 80000 });
  tracker.recordEvent({ hostname: 'b.com', now: 81000 });
  tracker.recordEvent({ hostname: 'c.com', now: 82000 });
  tracker.recordEvent({ hostname: 'd.com', now: 83000 });
  assert.equal(tracker.getMetrics('a.com', 83500).requests60s, 0);
  assert.equal(tracker.getMetrics('d.com', 83500).requests60s, 1);
});

test('scoreToLevel maps 0..100 percentages to 4 risk tiers cleanly', () => {
  assert.equal(scoreToLevel(0).level, 'low');
  assert.equal(scoreToLevel(24).level, 'low');
  assert.equal(scoreToLevel(25).level, 'medium');
  assert.equal(scoreToLevel(49).level, 'medium');
  assert.equal(scoreToLevel(50).level, 'high');
  assert.equal(scoreToLevel(74).level, 'high');
  assert.equal(scoreToLevel(75).level, 'critical');
  assert.equal(scoreToLevel(100).level, 'critical');
});

test('detectWebRtcLeak avoids false-flagging native dual-stack direct broadband while catching real proxy leaks', () => {
  // Native dual-stack direct user: HTTP went via IPv6 240e:3a1::88, WebRTC sees both native IPv4 and IPv6
  const directDualStack = detectWebRtcLeak({
    selectedIp: '240e:3a1::88',
    isProxyLike: false,
    webrtcPublicIps: ['114.249.88.12', '240e:3a1::88'],
    knownDirectIps: ['114.249.88.12', '240e:3a1::88'],
  });
  assert.deepEqual(directDualStack, { leaked: false, leakedIps: [] });

  // Proxied user: HTTP exit is US 104.28.14.92, WebRTC exposes domestic 114.249.88.12 and 240e:3a1::88!
  const proxiedLeak = detectWebRtcLeak({
    selectedIp: '104.28.14.92',
    isProxyLike: true,
    webrtcPublicIps: ['114.249.88.12', '240e:3a1::88'],
    knownDirectIps: ['114.249.88.12'],
  });
  assert.equal(proxiedLeak.leaked, true);
  assert.deepEqual(proxiedLeak.leakedIps, ['114.249.88.12', '240e:3a1::88']);
});

test('detectWebRtcLeak does not false-flag dual-stack VPN own IPv6 tunnel address as a leak', () => {
  // Dual-stack WARP/VPN tunnel exposes both VPN IPv4 and VPN IPv6
  const warpSafe = detectWebRtcLeak({
    selectedIp: '104.28.14.92',
    isProxyLike: true,
    webrtcPublicIps: ['104.28.14.92', '2606:4700:4700::99'],
    sameChannelIps: ['104.28.14.92', '2606:4700:4700::99'],
  });
  assert.deepEqual(warpSafe, { leaked: false, leakedIps: [] });

  // If domestic native IPv6 ALSO leaks alongside VPN IPv4/IPv6, only domestic IPv6 is flagged
  const partialV6Leak = detectWebRtcLeak({
    selectedIp: '104.28.14.92',
    isProxyLike: true,
    webrtcPublicIps: ['104.28.14.92', '2606:4700:4700::99', '240e:3a1::88'],
    sameChannelIps: ['104.28.14.92', '2606:4700:4700::99'],
  });
  assert.equal(partialV6Leak.leaked, true);
  assert.deepEqual(partialV6Leak.leakedIps, ['240e:3a1::88']);
});

test('evaluateSiteRisk yields low scores across all 3 dimensions for clean residential browsing', () => {
  const result = evaluateSiteRisk({
    intel: {
      ip: '114.249.88.12',
      countryCode: 'CN',
      isp: '中国联通',
      asn: 4837,
      asnType: 'isp',
      timezone: 'Asia/Shanghai',
      flags: {
        isDatacenter: false,
        isVpn: false,
        isProxy: false,
        isTor: false,
        isAbuser: false,
        isCrawler: false,
      },
    },
    route: {
      ip: '114.249.88.12',
      mode: 'unified_exit',
      isSplitEnvironment: false,
      isProxyChannel: false,
    },
    envSignals: {
      webdriver: false,
      automationGlobals: [],
      headlessUa: false,
      softwareWebgl: false,
      missingChromeObject: false,
      emptyLanguages: false,
      zeroOuterDimensions: false,
      isMobileUa: false,
      pluginsCount: 5,
      pdfViewerEnabled: true,
      browserTimezone: 'Asia/Shanghai',
      primaryLanguage: 'zh-CN',
      challengeDetected: false,
      webrtcPublicIps: ['114.249.88.12'],
    },
    requestMetrics: {
      navigations10s: 1,
      navigations60s: 2,
      requests10s: 12,
      requests60s: 25,
      rateLimited60s: 0,
    },
  });

  assert.equal(result.overallLevel, 'low');
  assert.equal(result.webrtcLeak, false);
  assert.equal(result.dimensions.robot.score, 0);
  assert.equal(result.dimensions.bulk.score, 0);
  assert.equal(result.dimensions.proxy.score, 0);
  assert.ok(result.dimensions.robot.factors.some((f) => f.kind === 'safe'));
  assert.ok(result.dimensions.bulk.factors.some((f) => f.kind === 'safe'));
  assert.ok(result.dimensions.proxy.factors.some((f) => f.kind === 'safe'));
});

test('evaluateSiteRisk flags high/critical Proxy, Bulk, and Robot risks with concrete Chinese explanations', () => {
  const result = evaluateSiteRisk({
    intel: {
      ip: '104.28.14.92',
      countryCode: 'US',
      isp: 'Cloudflare, Inc.',
      asn: 13335,
      asnType: 'hosting',
      timezone: 'America/Los_Angeles',
      flags: {
        isDatacenter: true,
        isVpn: true,
        isProxy: false,
        isTor: false,
        isAbuser: true,
        isCrawler: false,
      },
    },
    route: {
      ip: '104.28.14.92',
      mode: 'split_proxy',
      isSplitEnvironment: true,
      isProxyChannel: true,
    },
    envSignals: {
      webdriver: true,
      automationGlobals: ['__playwright'],
      headlessUa: false,
      softwareWebgl: true,
      webglRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))',
      missingChromeObject: false,
      emptyLanguages: false,
      zeroOuterDimensions: false,
      isMobileUa: false,
      pluginsCount: 0,
      pdfViewerEnabled: false,
      browserTimezone: 'Asia/Shanghai',
      primaryLanguage: 'zh-CN',
      challengeDetected: true,
      challengeType: 'Cloudflare Turnstile',
      webrtcPublicIps: ['114.249.88.12'],
    },
    requestMetrics: {
      navigations10s: 7,
      navigations60s: 18,
      requests10s: 130,
      requests60s: 360,
      rateLimited60s: 1,
    },
  });

  assert.equal(result.webrtcLeak, true);
  assert.deepEqual(result.leakedIps, ['114.249.88.12']);
  assert.equal(result.dimensions.proxy.level, 'critical');
  assert.ok(result.dimensions.proxy.score >= 85);
  assert.equal(result.dimensions.bulk.level, 'critical');
  assert.ok(result.dimensions.bulk.score >= 85);
  assert.equal(result.dimensions.robot.level, 'critical');
  assert.equal(result.dimensions.robot.score, 100);
  assert.equal(result.overallLevel, 'critical');
});
