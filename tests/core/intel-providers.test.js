import test from 'node:test';
import assert from 'node:assert/strict';

import { classifyAsnAndOrg } from '../../src/core/asn-heuristics.js';
import {
  CN_PROBE_URLS,
  GLOBAL_PROBE_URLS,
  parseCfTrace,
  parseIpipJson,
  parseUserAgentInfoJson,
  parsePconlineText,
  mergeIpIntel,
  probeCnExit,
  probeGlobalExit,
  probeIpv6Exit,
  probeSameOriginCfTrace,
  lookupIpIntel,
} from '../../src/core/intel-providers.js';

test('classifyAsnAndOrg detects major cloud, IDC, and commercial VPN ASNs while sparing residential ISPs', () => {
  assert.equal(classifyAsnAndOrg({ asn: 13335, org: 'Cloudflare, Inc.' }).isDatacenter, true);
  assert.equal(classifyAsnAndOrg({ asn: 'AS14061', org: 'DigitalOcean, LLC' }).isDatacenter, true);
  assert.equal(classifyAsnAndOrg({ asn: 20473, org: 'The Constant Company, LLC' }).isDatacenter, true);
  assert.equal(classifyAsnAndOrg({ asn: 9009, org: 'M247 Europe SRL' }).isVpnProvider, true);
  assert.equal(classifyAsnAndOrg({ asn: 16509, org: 'Amazon.com, Inc.' }).isDatacenter, true);
  assert.equal(classifyAsnAndOrg({ asn: 99999, org: 'RackNerd LLC' }).isDatacenter, true);

  // Residential broadband ISPs must NOT be misclassified as datacenter
  assert.deepEqual(classifyAsnAndOrg({ asn: 4134, org: 'Chinanet', isp: '中国电信' }), {
    isDatacenter: false,
    isVpnProvider: false,
    matchedRule: null,
  });
  assert.deepEqual(classifyAsnAndOrg({ asn: 4837, org: 'CHINA UNICOM China169 Backbone' }), {
    isDatacenter: false,
    isVpnProvider: false,
    matchedRule: null,
  });
  assert.deepEqual(classifyAsnAndOrg({ asn: 7922, org: 'Comcast Cable Communications, LLC' }), {
    isDatacenter: false,
    isVpnProvider: false,
    matchedRule: null,
  });
});

test('CN_PROBE_URLS never include Cloudflare or overseas domains to prevent proxy rule pollution', () => {
  assert.ok(CN_PROBE_URLS.length >= 2);
  for (const url of CN_PROBE_URLS) {
    assert.equal(/cloudflare\.com|ipify\.org|ip\.sb|ipwho\.is|ipapi\.is/i.test(url), false, `polluted CN probe URL: ${url}`);
  }
  assert.equal(GLOBAL_PROBE_URLS[0], 'https://1.1.1.1/cdn-cgi/trace');
});

test('parseCfTrace extracts public IP, country and colo while rejecting captive portal HTML or private IPs', () => {
  const raw = 'fl=29f12\nh=1.1.1.1\nip=104.28.14.92\nts=1735430000.12\nvisit_scheme=https\nloc=US\ncolo=LAX\n';
  assert.deepEqual(parseCfTrace(raw), {
    ip: '104.28.14.92',
    countryCode: 'US',
    colo: 'LAX',
  });

  assert.equal(parseCfTrace('<html><body>Captive Portal Login</body></html>'), null);
  assert.equal(parseCfTrace('ip=192.168.1.1\nloc=CN\n'), null);
  assert.equal(parseCfTrace(''), null);
});

test('CN probe parsers handle ipip, useragentinfo, and pconline formats and reject malformed payloads', () => {
  assert.deepEqual(
    parseIpipJson({
      ret: 'ok',
      data: { ip: '114.249.88.12', location: ['中国', '北京', '北京', '', '联通'] },
    }),
    {
      ip: '114.249.88.12',
      countryCode: 'CN',
      countryName: '中国',
      regionName: '北京',
      cityName: '北京',
      isp: '联通',
    }
  );

  assert.deepEqual(
    parseUserAgentInfoJson({
      ip: '183.14.29.101',
      country: '中国',
      short_name: 'CN',
      province: '广东省',
      city: '深圳市',
      isp: '电信',
    }),
    {
      ip: '183.14.29.101',
      countryCode: 'CN',
      countryName: '中国',
      regionName: '广东省',
      cityName: '深圳市',
      isp: '电信',
    }
  );

  const pconline = parsePconlineText(
    '{"ip":"223.104.63.15","pro":"广东省","proCode":"440000","city":"广州市","cityCode":"440100","addr":"广东省广州市 移动"}'
  );
  assert.equal(pconline?.ip, '223.104.63.15');
  assert.equal(pconline?.countryCode, 'CN');
  assert.equal(pconline?.cityName, '广州市');

  assert.equal(parseIpipJson({ ret: 'err' }), null);
  assert.equal(parsePconlineText('Internal Server Error'), null);
});

test('probeCnExit and probeGlobalExit gracefully fall back when primary endpoint fails or times out', async () => {
  let cnCalls = 0;
  const fakeCnFetch = async (url) => {
    cnCalls++;
    if (url.includes('ipip.net')) {
      throw new Error('network timeout');
    }
    if (url.includes('useragentinfo.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ip: '114.249.88.12',
          country: '中国',
          short_name: 'CN',
          province: '北京',
          city: '北京',
          isp: '中国联通',
        }),
        text: async () => '',
      };
    }
    throw new Error('unexpected url');
  };

  const cnResult = await probeCnExit(fakeCnFetch);
  assert.equal(cnCalls, 2);
  assert.equal(cnResult.ip, '114.249.88.12');
  assert.equal(cnResult.countryCode, 'CN');

  const fakeGlobalFetch = async (url) => {
    if (url === 'https://1.1.1.1/cdn-cgi/trace') {
      return { ok: false, status: 502, text: async () => 'Bad Gateway' };
    }
    if (url === 'https://api-ipv4.ip.sb/geoip') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ip: '45.32.18.99',
          country_code: 'JP',
          country: 'Japan',
          region: 'Tokyo',
          city: 'Tokyo',
          isp: 'Choopa, LLC',
          asn: 20473,
          timezone: 'Asia/Tokyo',
        }),
      };
    }
    throw new Error(`unexpected ${url}`);
  };

  const globalResult = await probeGlobalExit(fakeGlobalFetch);
  assert.equal(globalResult.ip, '45.32.18.99');
  assert.equal(globalResult.countryCode, 'JP');
});

test('probeSameOriginCfTrace queries target host /cdn-cgi/trace and probeIpv6Exit returns null on failure', async () => {
  const trace = await probeSameOriginCfTrace('chatgpt.com', async (url) => {
    assert.equal(url, 'https://chatgpt.com/cdn-cgi/trace');
    return {
      ok: true,
      status: 200,
      text: async () => 'ip=104.28.55.10\nloc=SG\ncolo=SIN\n',
    };
  });
  assert.deepEqual(trace, { ip: '104.28.55.10', countryCode: 'SG', colo: 'SIN' });

  const v6 = await probeIpv6Exit(async () => {
    throw new Error('ENETUNREACH');
  });
  assert.equal(v6, null);
});

test('lookupIpIntel fuses risk flags from ipapi.is with Chinese place names from ipwho.is', async () => {
  const fetchBoth = async (url) => {
    if (url.includes('api.ipapi.is')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ip: '104.28.14.92',
          is_datacenter: true,
          is_vpn: true,
          is_proxy: false,
          is_tor: false,
          is_abuser: true,
          is_crawler: false,
          asn: { asn: 13335, org: 'Cloudflare, Inc.', type: 'hosting' },
          company: { name: 'Cloudflare, Inc.', type: 'hosting' },
          location: {
            country_code: 'US',
            country: 'United States',
            state: 'California',
            city: 'Los Angeles',
            timezone: 'America/Los_Angeles',
          },
        }),
      };
    }
    if (url.includes('ipwho.is')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          ip: '104.28.14.92',
          country_code: 'US',
          country: '美国',
          region: '加利福尼亚州',
          city: '洛杉矶',
          connection: { asn: 13335, org: 'Cloudflare, Inc.', isp: 'Cloudflare, Inc.' },
          timezone: { id: 'America/Los_Angeles' },
        }),
      };
    }
    throw new Error(`unexpected ${url}`);
  };

  const intel = await lookupIpIntel('104.28.14.92', fetchBoth);
  assert.equal(intel.ip, '104.28.14.92');
  assert.equal(intel.countryCode, 'US');
  assert.equal(intel.locationText, '美国 · 加利福尼亚州 · 洛杉矶');
  assert.equal(intel.flagEmoji, '🇺🇸');
  assert.equal(intel.asn, 13335);
  assert.equal(intel.asnType, 'hosting');
  assert.equal(intel.timezone, 'America/Los_Angeles');
  assert.equal(intel.flags.isDatacenter, true);
  assert.equal(intel.flags.isVpn, true);
  assert.equal(intel.flags.isAbuser, true);
  assert.deepEqual(intel.sources, ['ipapi.is', 'ipwho.is']);
});

test('lookupIpIntel falls back to ASN heuristics when ipapi.is fails, and survives total outage via fallbackHint', async () => {
  const fetchOnlyIpWho = async (url) => {
    if (url.includes('api.ipapi.is')) {
      return { ok: false, status: 429, json: async () => ({}) };
    }
    if (url.includes('ipwho.is')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          ip: '159.89.140.10',
          country_code: 'SG',
          country: '新加坡',
          region: '新加坡',
          city: '新加坡',
          connection: { asn: 14061, org: 'DigitalOcean, LLC', isp: 'DigitalOcean, LLC' },
          timezone: { id: 'Asia/Singapore' },
        }),
      };
    }
    throw new Error('offline');
  };

  const degradedIntel = await lookupIpIntel('159.89.140.10', fetchOnlyIpWho);
  assert.equal(degradedIntel.countryCode, 'SG');
  assert.equal(degradedIntel.locationText, '新加坡');
  assert.equal(degradedIntel.flags.isDatacenter, true);
  assert.equal(degradedIntel.asnType, 'hosting');

  const offlineIntel = await lookupIpIntel(
    '114.249.88.12',
    async () => {
      throw new Error('all down');
    },
    { countryCode: 'CN', regionName: '北京', cityName: '北京', isp: '中国联通' }
  );
  assert.equal(offlineIntel.ip, '114.249.88.12');
  assert.equal(offlineIntel.countryCode, 'CN');
  assert.equal(offlineIntel.locationText, '中国 · 北京');
  assert.equal(offlineIntel.isp, '中国联通');
});
