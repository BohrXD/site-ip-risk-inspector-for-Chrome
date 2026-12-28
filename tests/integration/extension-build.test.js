import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { buildExtension } from '../../scripts/build.mjs';
import { createInspectorCoordinator } from '../../src/background/inspector-coordinator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

test('buildExtension produces valid MV3 unpacked directory, crisp PNG icons, and PKZIP release archive', async () => {
  const result = await buildExtension({ rootDir: ROOT_DIR });
  assert.ok(fs.existsSync(result.extensionDir));
  assert.ok(fs.existsSync(result.zipPath));

  // Verify PKZIP magic header 0x504b0304
  const zipBuf = fs.readFileSync(result.zipPath);
  assert.ok(zipBuf.length > 1024);
  assert.equal(zipBuf[0], 0x50);
  assert.equal(zipBuf[1], 0x4b);
  assert.equal(zipBuf[2], 0x03);
  assert.equal(zipBuf[3], 0x04);

  // Verify manifest.json MV3 compliance & security constraints
  const manifestPath = path.join(result.extensionDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background.type, 'module');
  assert.equal(manifest.web_accessible_resources, undefined, 'must not expose web_accessible_resources');
  assert.equal(manifest.permissions.includes('webRequestBlocking'), false);

  // Every referenced asset in manifest must exist in extension/
  const referencedPaths = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((cs) => cs.js || []),
  ];
  for (const rel of referencedPaths) {
    const abs = path.join(result.extensionDir, rel);
    assert.equal(fs.existsSync(abs), true, `missing manifest asset: ${rel}`);
  }

  // Verify all 4 PNG icon dimensions from binary IHDR header
  for (const size of [16, 32, 48, 128]) {
    const iconBuf = fs.readFileSync(path.join(result.extensionDir, `icons/icon-${size}.png`));
    assert.deepEqual(
      [...iconBuf.subarray(0, 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      `invalid PNG signature for ${size}px`
    );
    const width = iconBuf.readUInt32BE(16);
    const height = iconBuf.readUInt32BE(20);
    assert.equal(width, size);
    assert.equal(height, size);
  }
});

test('bundled content-bundle.js runs as a self-contained IIFE and completes E2E HUD render with coordinator', async () => {
  const bundlePath = path.join(ROOT_DIR, 'extension/content/content-bundle.js');
  const code = fs.readFileSync(bundlePath, 'utf8');

  // Ensure no top-level ES module import/export leaked into content script bundle
  assert.equal(/^\s*(?:import|export)\b/m.test(code), false);

  const coordinator = createInspectorCoordinator({
    fetchFn: async (url) => {
      if (url.includes('ipip.net')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ret: 'ok',
            data: { ip: '114.249.88.12', location: ['中国', '上海', '上海', '', '电信'] },
          }),
        };
      }
      if (url === 'https://1.1.1.1/cdn-cgi/trace') {
        return {
          ok: true,
          status: 200,
          text: async () => 'ip=104.28.14.92\nloc=US\ncolo=SJC\n',
        };
      }
      if (url.includes('api.ipapi.is')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ip: '104.28.14.92',
            is_datacenter: true,
            is_vpn: true,
            asn: { asn: 13335, org: 'Cloudflare, Inc.', type: 'hosting' },
            location: { country_code: 'US', country: 'United States', state: 'California', city: 'San Jose', timezone: 'America/Los_Angeles' },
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
            region: '加利福尼亚',
            city: '圣何塞',
            connection: { asn: 13335, isp: 'Cloudflare, Inc.' },
            timezone: { id: 'America/Los_Angeles' },
          }),
        };
      }
      throw new Error('offline');
    },
  });
  await coordinator.init();

  const shadowRoots = [];
  class MiniEl {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.style = {};
      this.dataset = {};
      this._text = '';
      this.shadowRoot = null;
      this.classList = { toggle() {}, add() {}, remove() {} };
    }
    set textContent(v) {
      this.children = [];
      this._text = String(v ?? '');
    }
    get textContent() {
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    appendChild(c) {
      this.children.push(c);
      return c;
    }
    append(...ns) {
      ns.forEach((n) => n && this.children.push(n));
    }
    replaceChildren(...ns) {
      this.children = [];
      this._text = '';
      this.append(...ns);
    }
    setAttribute() {}
    addEventListener() {}
    removeEventListener() {}
    remove() {}
    attachShadow(opts) {
      const sr = new MiniEl('#shadow');
      if (opts?.mode === 'open') this.shadowRoot = sr;
      shadowRoots.push(sr);
      return sr;
    }
  }

  const fakeDoc = {
    title: 'GitHub',
    fullscreenElement: null,
    documentElement: new MiniEl('HTML'),
    body: new MiniEl('BODY'),
    createElement: (t) => new MiniEl(t.toUpperCase()),
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  };

  let pendingAsyncReply = null;
  const fakeWin = {
    location: { href: 'https://github.com/explore' },
    innerWidth: 1440,
    innerHeight: 900,
    outerWidth: 1440,
    outerHeight: 900,
    chrome: {
      runtime: {
        lastError: null,
        onMessage: { addListener() {} },
        sendMessage(msg, cb) {
          if (msg.type === 'REPORT_ENV_SIGNALS') {
            pendingAsyncReply = coordinator
              .updateTabEnvSignals(1, msg.url, msg.envSignals)
              .then((snapshot) => {
                cb?.({ ok: true, snapshot, settings: coordinator.getSettings() });
              });
          }
        },
      },
    },
    addEventListener() {},
    removeEventListener() {},
  };
  fakeWin.top = fakeWin;
  fakeWin.window = fakeWin;

  const sandbox = {
    window: fakeWin,
    document: fakeDoc,
    navigator: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
      webdriver: false,
      languages: ['zh-CN'],
      language: 'zh-CN',
      plugins: [{}, {}],
      pdfViewerEnabled: true,
    },
    chrome: fakeWin.chrome,
    Intl,
    Symbol,
    Set,
    Map,
    URL,
    Promise,
    setTimeout,
    clearTimeout,
  };

  const script = new vm.Script(code, { filename: 'content-bundle.js' });
  script.runInNewContext(sandbox);

  assert.ok(pendingAsyncReply, 'content bundle should automatically dispatch REPORT_ENV_SIGNALS on load');
  await pendingAsyncReply;

  assert.equal(shadowRoots.length, 1);
  const renderedText = shadowRoots[0].textContent;
  assert.ok(renderedText.includes('104.28.14.92'), `expected egress IP in HUD, got: ${renderedText}`);
  assert.ok(renderedText.includes('美国 · 圣何塞'), `expected Chinese location in HUD, got: ${renderedText}`);
});
