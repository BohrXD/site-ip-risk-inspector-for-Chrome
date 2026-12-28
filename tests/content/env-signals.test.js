import test from 'node:test';
import assert from 'node:assert/strict';

import {
  inspectMainWorldAutomationGlobals,
  detectPageChallenge,
  collectEnvironmentSignals,
  detectWebRtcPublicIps,
} from '../../src/content/env-signals.js';

test('inspectMainWorldAutomationGlobals detects Selenium, Playwright, Puppeteer and CDP hooks without mutating window', () => {
  const cleanWin = { location: { href: 'https://example.com' } };
  assert.deepEqual(inspectMainWorldAutomationGlobals(cleanWin), []);

  const dirtyWin = {
    __playwright: {},
    cdc_adoQpoasnfa76pfcZLmcfl_Array: [],
    domAutomation: true,
  };
  const globals = inspectMainWorldAutomationGlobals(dirtyWin);
  assert.equal(globals.includes('__playwright'), true);
  assert.equal(globals.includes('domAutomation'), true);
  assert.equal(globals.some((g) => g.startsWith('cdc_')), true);
});

test('detectPageChallenge performs strictly read-only detection of WAF/challenge containers', () => {
  let clicked = false;
  const fakeDoc = {
    title: 'Just a moment...',
    querySelector(selector) {
      if (selector.includes('cf-turnstile')) {
        return {
          click() {
            clicked = true;
          },
        };
      }
      return null;
    },
  };

  const challenge = detectPageChallenge(fakeDoc);
  assert.equal(challenge.challengeDetected, true);
  assert.ok(challenge.challengeType.includes('Cloudflare'));
  assert.equal(clicked, false, 'must NEVER click or interact with any challenge element');
});

test('collectEnvironmentSignals distinguishes clean desktop Chrome from headless/automated environments', () => {
  const cleanSignals = collectEnvironmentSignals({
    win: {
      chrome: { runtime: {} },
      outerWidth: 1440,
      outerHeight: 900,
    },
    nav: {
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      webdriver: false,
      languages: ['zh-CN', 'zh', 'en-US'],
      language: 'zh-CN',
      plugins: [{ name: 'PDF Viewer' }, { name: 'Chrome PDF Viewer' }],
      pdfViewerEnabled: true,
    },
    doc: {
      title: 'GitHub',
      querySelector: () => null,
    },
    webglRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0)',
    browserTimezone: 'Asia/Shanghai',
  });

  assert.equal(cleanSignals.webdriver, false);
  assert.equal(cleanSignals.headlessUa, false);
  assert.equal(cleanSignals.softwareWebgl, false);
  assert.equal(cleanSignals.missingChromeObject, false);
  assert.equal(cleanSignals.emptyLanguages, false);
  assert.equal(cleanSignals.zeroOuterDimensions, false);
  assert.equal(cleanSignals.challengeDetected, false);
  assert.equal(cleanSignals.primaryLanguage, 'zh-CN');
  assert.equal(cleanSignals.browserTimezone, 'Asia/Shanghai');

  const botSignals = collectEnvironmentSignals({
    win: {
      __selenium_unwrapped: true,
      outerWidth: 0,
      outerHeight: 0,
    },
    nav: {
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36',
      webdriver: true,
      languages: [],
      language: '',
      plugins: [],
      pdfViewerEnabled: false,
    },
    doc: {
      title: 'Attention Required! | Cloudflare',
      querySelector: () => null,
    },
    webglRenderer: 'Google SwiftShader',
    browserTimezone: 'UTC',
  });

  assert.equal(botSignals.webdriver, true);
  assert.equal(botSignals.headlessUa, true);
  assert.equal(botSignals.softwareWebgl, true);
  assert.equal(botSignals.missingChromeObject, true);
  assert.equal(botSignals.emptyLanguages, true);
  assert.equal(botSignals.zeroOuterDimensions, true);
  assert.equal(botSignals.challengeDetected, true);
  assert.equal(botSignals.automationGlobals.includes('__selenium_unwrapped'), true);
});

test('detectWebRtcPublicIps extracts unique public IPv4/IPv6 candidates, filters LAN/mDNS, and closes RTCPeerConnection', async () => {
  let closed = false;

  class FakePeerConnection {
    constructor() {
      this.onicecandidate = null;
      this.onicegatheringstatechange = null;
      this.iceGatheringState = 'new';
    }
    createDataChannel() {}
    async createOffer() {
      return { type: 'offer', sdp: 'v=0' };
    }
    async setLocalDescription() {
      queueMicrotask(() => {
        this.onicecandidate?.({
          candidate: {
            candidate: 'candidate:1 1 udp 2122260223 192.168.1.5 54321 typ host',
          },
        });
        this.onicecandidate?.({
          candidate: {
            candidate: 'candidate:2 1 udp 2122194687 a1b2c3d4.local 54322 typ host',
          },
        });
        this.onicecandidate?.({
          candidate: {
            candidate: 'candidate:3 1 udp 1686052607 114.249.88.12 54323 typ srflx raddr 192.168.1.5 rport 54321',
          },
        });
        this.onicecandidate?.({
          candidate: {
            candidate: 'candidate:4 1 udp 1685987071 240e:3a1:120::88 54324 typ srflx',
          },
        });
        // End of gathering
        this.onicecandidate?.({ candidate: null });
      });
    }
    close() {
      closed = true;
    }
  }

  const ips = await detectWebRtcPublicIps({
    RTCPeerConnectionCtor: FakePeerConnection,
    timeoutMs: 500,
  });

  assert.deepEqual(ips, ['114.249.88.12', '240e:3a1:120::88']);
  assert.equal(closed, true);
});
