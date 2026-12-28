import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SETTINGS,
  createInspectorCoordinator,
} from '../../src/background/inspector-coordinator.js';

function createMemoryStorage(initial = {}) {
  const store = { ...initial };
  return {
    async get(key) {
      if (typeof key === 'string') {
        return key in store ? { [key]: structuredClone(store[key]) } : {};
      }
      return structuredClone(store);
    },
    async set(patch) {
      Object.assign(store, structuredClone(patch));
    },
    dump() {
      return structuredClone(store);
    },
  };
}

function createMockNetwork() {
  const requestedUrls = [];
  const fetchFn = async (url) => {
    requestedUrls.push(url);

    if (url === 'https://myip.ipip.net/json') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ret: 'ok',
          data: { ip: '114.249.88.12', location: ['中国', '北京', '北京', '', '中国联通'] },
        }),
      };
    }

    if (url === 'https://1.1.1.1/cdn-cgi/trace') {
      return {
        ok: true,
        status: 200,
        text: async () => 'ip=104.28.14.92\nloc=US\ncolo=LAX\n',
      };
    }

    if (url.includes('2606:4700:4700::1111') || url.includes('api-ipv6.ip.sb')) {
      throw new Error('no ipv6');
    }

    if (url === 'https://chatgpt.com/cdn-cgi/trace') {
      return {
        ok: true,
        status: 200,
        text: async () => 'ip=45.32.18.99\nloc=JP\ncolo=NRT\n',
      };
    }

    if (url.startsWith('https://api.ipapi.is/?q=')) {
      const ip = decodeURIComponent(url.split('?q=')[1]);
      if (ip === '114.249.88.12') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ip,
            is_datacenter: false,
            is_vpn: false,
            asn: { asn: 4837, org: 'CHINA UNICOM', type: 'isp' },
            location: { country_code: 'CN', country: 'China', state: 'Beijing', city: 'Beijing', timezone: 'Asia/Shanghai' },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ip,
          is_datacenter: true,
          is_vpn: true,
          is_abuser: false,
          asn: { asn: 20473, org: 'Choopa, LLC', type: 'hosting' },
          location: {
            country_code: ip === '45.32.18.99' ? 'JP' : 'US',
            country: ip === '45.32.18.99' ? 'Japan' : 'United States',
            state: ip === '45.32.18.99' ? 'Tokyo' : 'California',
            city: ip === '45.32.18.99' ? 'Tokyo' : 'Los Angeles',
            timezone: ip === '45.32.18.99' ? 'Asia/Tokyo' : 'America/Los_Angeles',
          },
        }),
      };
    }

    if (url.startsWith('https://ipwho.is/')) {
      const ip = decodeURIComponent(url.split('ipwho.is/')[1].split('?')[0]);
      if (ip === '114.249.88.12') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            ip,
            country_code: 'CN',
            country: '中国',
            region: '北京市',
            city: '北京',
            connection: { asn: 4837, isp: '中国联通' },
            timezone: { id: 'Asia/Shanghai' },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          ip,
          country_code: ip === '45.32.18.99' ? 'JP' : 'US',
          country: ip === '45.32.18.99' ? '日本' : '美国',
          region: ip === '45.32.18.99' ? '东京都' : '加利福尼亚',
          city: ip === '45.32.18.99' ? '东京' : '洛杉矶',
          connection: { asn: 20473, isp: 'Choopa, LLC' },
          timezone: { id: ip === '45.32.18.99' ? 'Asia/Tokyo' : 'America/Los_Angeles' },
        }),
      };
    }

    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  return { fetchFn, requestedUrls };
}

test('coordinator never probes /cdn-cgi/trace on non-CF sites, never leaks target connectionIp, and probes CF sites accurately', async () => {
  const { fetchFn, requestedUrls } = createMockNetwork();
  const badges = [];
  let now = 100_000;

  const coordinator = createInspectorCoordinator({
    fetchFn,
    storage: createMemoryStorage(),
    nowFn: () => now,
    onBadgeUpdate: (tabId, badge) => badges.push({ tabId, badge }),
  });
  await coordinator.init();

  // Simulate background CN probe connection IP (Clash system proxy 127.0.0.1)
  coordinator.handleWebRequestEvent({
    tabId: -1,
    url: 'https://myip.ipip.net/json',
    type: 'xmlhttprequest',
    ip: '127.0.0.1',
    statusCode: 200,
  });

  // Tab 1: Non-Cloudflare domestic site with server public IP 120.92.1.55
  coordinator.handleWebRequestEvent({
    tabId: 1,
    url: 'https://www.bilibili.com/video/BV1',
    type: 'main_frame',
    ip: '120.92.1.55',
    statusCode: 200,
    responseHeaders: [{ name: 'Server', value: 'Tengine' }],
  });

  const snap1 = await coordinator.inspectTab(1, 'https://www.bilibili.com/video/BV1');
  assert.equal(snap1.inspectable, true);
  assert.equal(snap1.egressIp, '114.249.88.12');
  assert.equal(snap1.route.mode, 'split_direct');
  assert.equal(snap1.intel.countryCode, 'CN');

  // Anti-noise check: must NEVER call bilibili.com/cdn-cgi/trace
  assert.equal(
    requestedUrls.some((u) => u.includes('bilibili.com/cdn-cgi/trace')),
    false
  );
  // Privacy check: must NEVER send target server connectionIp 120.92.1.55 to any external API
  assert.equal(
    requestedUrls.some((u) => u.includes('120.92.1.55')),
    false
  );

  // Tab 2: Cloudflare site -> cf-ray header observed -> MUST trigger same-origin /cdn-cgi/trace
  coordinator.handleWebRequestEvent({
    tabId: 2,
    url: 'https://chatgpt.com/',
    type: 'main_frame',
    ip: '172.64.155.209',
    statusCode: 200,
    responseHeaders: [{ name: 'cf-ray', value: '8f9a-NRT' }],
  });

  const snap2 = await coordinator.inspectTab(2, 'https://chatgpt.com/');
  assert.equal(snap2.egressIp, '45.32.18.99');
  assert.equal(snap2.route.mode, 'same_origin_trace');
  assert.equal(snap2.intel.countryCode, 'JP');
  assert.equal(badges.at(-1)?.badge.text, 'JP');
});

test('coordinator deduplicates concurrent baseline probes and respects 90s TTL & forceRefresh', async () => {
  const { fetchFn, requestedUrls } = createMockNetwork();
  let now = 200_000;

  const coordinator = createInspectorCoordinator({
    fetchFn,
    storage: createMemoryStorage(),
    nowFn: () => now,
  });
  await coordinator.init();

  // Fire 5 concurrent tab inspections at once
  await Promise.all([
    coordinator.inspectTab(10, 'https://github.com/a'),
    coordinator.inspectTab(11, 'https://www.bilibili.com/'),
    coordinator.inspectTab(12, 'https://news.ycombinator.com/'),
    coordinator.inspectTab(13, 'https://www.baidu.com/'),
    coordinator.inspectTab(14, 'https://developer.mozilla.org/'),
  ]);

  const ipipCalls = requestedUrls.filter((u) => u === 'https://myip.ipip.net/json').length;
  const cfBaseCalls = requestedUrls.filter((u) => u === 'https://1.1.1.1/cdn-cgi/trace').length;
  assert.equal(ipipCalls, 1, 'concurrent tabs must share single in-flight CN probe');
  assert.equal(cfBaseCalls, 1, 'concurrent tabs must share single in-flight Global probe');

  // Within 90s TTL -> zero additional baseline probe calls
  now += 30_000;
  await coordinator.inspectTab(15, 'https://stackoverflow.com/');
  assert.equal(requestedUrls.filter((u) => u === 'https://myip.ipip.net/json').length, 1);

  // Force refresh bypasses TTL
  await coordinator.inspectTab(15, 'https://stackoverflow.com/', { forceRefresh: true });
  assert.equal(requestedUrls.filter((u) => u === 'https://myip.ipip.net/json').length, 2);
});

test('coordinator handles browser internal URLs, envSignal updates, domain overrides, and hiddenDomains persistence', async () => {
  const { fetchFn } = createMockNetwork();
  const storage = createMemoryStorage();
  const pushed = [];
  const badges = [];

  const coordinator = createInspectorCoordinator({
    fetchFn,
    storage,
    onSnapshotPush: (tabId, payload) => pushed.push({ tabId, payload }),
    onBadgeUpdate: (tabId, badge) => badges.push({ tabId, badge }),
  });
  await coordinator.init();

  const internalSnap = await coordinator.inspectTab(99, 'chrome://extensions/');
  assert.equal(internalSnap.inspectable, false);
  assert.equal(badges.at(-1)?.badge.text, '--');

  await coordinator.inspectTab(20, 'https://www.bilibili.com/');
  const updatedWithBot = await coordinator.updateTabEnvSignals(20, 'https://www.bilibili.com/', {
    webdriver: true,
    automationGlobals: ['__playwright'],
    browserTimezone: 'Asia/Shanghai',
    webrtcPublicIps: [],
  });
  assert.ok(updatedWithBot.risk.dimensions.robot.score >= 75);

  const overridden = await coordinator.setDomainOverride('www.bilibili.com', 'proxy');
  assert.equal(overridden.egressIp, '104.28.14.92');
  assert.equal(overridden.route.mode, 'manual_proxy');

  const settingsAfterHide = await coordinator.toggleDomainHidden('www.bilibili.com', true);
  assert.equal(settingsAfterHide.hiddenDomains.includes('www.bilibili.com'), true);
  assert.ok(pushed.length >= 2);
  assert.equal(DEFAULT_SETTINGS.showFloatingBadge, true);
});

test('coordinator does not lock all-null offline baseline probes for 90s and self-heals immediately on recovery', async () => {
  let online = false;
  let now = 500_000;
  const mockNet = createMockNetwork();

  const coordinator = createInspectorCoordinator({
    fetchFn: async (url) => {
      if (!online) throw new Error('ERR_INTERNET_DISCONNECTED');
      return mockNet.fetchFn(url);
    },
    storage: createMemoryStorage(),
    nowFn: () => now,
  });
  await coordinator.init();

  const offlineSnap = await coordinator.inspectTab(31, 'https://github.com/');
  assert.equal(offlineSnap.route.mode, 'unavailable');

  // Network comes back 2 seconds later (well within 90s normal TTL)
  online = true;
  now += 2_000;
  const healedSnap = await coordinator.inspectTab(32, 'https://github.com/');
  assert.equal(healedSnap.egressIp, '104.28.14.92');
});

test('coordinator persists and restores tab states & cnProbeConnectionIp across MV3 Service Worker suspension via sessionStorage', async () => {
  const { fetchFn } = createMockNetwork();
  const localStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();
  let now = 600_000;

  const coordinatorA = createInspectorCoordinator({
    fetchFn,
    storage: localStore,
    sessionStorage: sessionStore,
    nowFn: () => now,
  });
  await coordinatorA.init();

  coordinatorA.handleWebRequestEvent({
    tabId: -1,
    url: 'https://myip.ipip.net/json',
    type: 'xmlhttprequest',
    ip: '127.0.0.1',
    statusCode: 200,
  });
  coordinatorA.handleWebRequestEvent({
    tabId: 5,
    url: 'https://chatgpt.com/',
    type: 'main_frame',
    ip: '172.64.155.209',
    statusCode: 200,
    responseHeaders: [{ name: 'cf-ray', value: '8f9a-NRT' }],
  });
  await coordinatorA.updateTabEnvSignals(5, 'https://chatgpt.com/', {
    webdriver: false,
    browserTimezone: 'Asia/Shanghai',
    webrtcPublicIps: ['114.249.88.12'],
  });

  // Simulate MV3 Service Worker suspension after 35s and cold wake-up in a brand-new instance
  now += 35_000;
  const coordinatorB = createInspectorCoordinator({
    fetchFn,
    storage: localStore,
    sessionStorage: sessionStore,
    nowFn: () => now,
  });
  await coordinatorB.init();

  const wokenSnap = await coordinatorB.inspectTab(5, 'https://chatgpt.com/', { forceRefresh: true });
  assert.equal(wokenSnap.route.mode, 'same_origin_trace');
  assert.equal(wokenSnap.egressIp, '45.32.18.99');
  assert.equal(wokenSnap.risk.webrtcLeak, true);
  assert.deepEqual(wokenSnap.risk.leakedIps, ['114.249.88.12']);
});
