import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildBadgeViewModel,
  mountFloatingBadge,
} from '../../src/content/floating-badge.js';

import {
  buildPopupViewModel,
  renderPopupDom,
} from '../../src/popup/popup-view.js';

// Minimal W3C-compliant DOM implementation for deterministic Node testing without external npm packages
function createTestDom() {
  const createdShadowRoots = [];

  class FakeNode {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.dataset = {};
      this._text = '';
      this._classes = new Set();
      this.shadowRoot = null;
      this.classList = {
        add: (...names) => names.forEach((n) => n && this._classes.add(n)),
        remove: (...names) => names.forEach((n) => this._classes.delete(n)),
        toggle: (name, force) => {
          const shouldHave = force === undefined ? !this._classes.has(name) : Boolean(force);
          if (shouldHave) this._classes.add(name);
          else this._classes.delete(name);
          return shouldHave;
        },
        contains: (name) => this._classes.has(name),
      };
    }

    set className(val) {
      this._classes = new Set(String(val || '').split(/\s+/).filter(Boolean));
    }
    get className() {
      return [...this._classes].join(' ');
    }

    set textContent(val) {
      this.children = [];
      this._text = String(val ?? '');
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }

    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') {
          const t = new FakeNode('#text');
          t.textContent = n;
          this.appendChild(t);
        } else if (n) {
          this.appendChild(n);
        }
      }
    }

    replaceChildren(...nodes) {
      this.children = [];
      this._text = '';
      this.append(...nodes);
    }

    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx !== -1) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }

    setAttribute(k, v) {
      this.attributes.set(k, String(v));
    }
    getAttribute(k) {
      return this.attributes.get(k) ?? null;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = this.listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx !== -1) arr.splice(idx, 1);
    }
    dispatchEvent(event) {
      const arr = this.listeners.get(event.type) || [];
      for (const fn of [...arr]) {
        fn({
          target: this,
          currentTarget: this,
          preventDefault() {},
          stopPropagation() {},
          ...event,
        });
      }
    }

    attachShadow(init) {
      const sr = new FakeNode('#shadow-root');
      sr.mode = init?.mode;
      // W3C rule: host.shadowRoot is ONLY populated when mode === 'open'
      if (init?.mode === 'open') {
        this.shadowRoot = sr;
      } else {
        this.shadowRoot = null;
      }
      createdShadowRoots.push(sr);
      return sr;
    }

    findAll(predicate, acc = []) {
      if (predicate(this)) acc.push(this);
      for (const c of this.children) {
        if (typeof c.findAll === 'function') c.findAll(predicate, acc);
      }
      return acc;
    }
  }

  const doc = {
    fullscreenElement: null,
    documentElement: new FakeNode('HTML'),
    body: new FakeNode('BODY'),
    listeners: new Map(),
    createElement: (tag) => new FakeNode(String(tag).toUpperCase()),
    createTextNode: (txt) => {
      const n = new FakeNode('#text');
      n.textContent = txt;
      return n;
    },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = this.listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx !== -1) arr.splice(idx, 1);
    },
    dispatchEvent(event) {
      for (const fn of this.listeners.get(event.type) || []) fn(event);
    },
  };
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    document: doc,
    addEventListener() {},
    removeEventListener() {},
  };

  return { doc, win, createdShadowRoots };
}

function sampleSnapshot(overrides = {}) {
  return {
    tabId: 1,
    url: 'https://chatgpt.com/',
    hostname: 'chatgpt.com',
    inspectable: true,
    egressIp: '104.28.14.92',
    userOverride: 'auto',
    intel: {
      ip: '104.28.14.92',
      countryCode: 'US',
      countryNameZh: '美国',
      locationText: '美国 · 加利福尼亚 · 洛杉矶',
      shortLocationText: '美国 · 洛杉矶',
      flagEmoji: '🇺🇸',
      isp: 'Cloudflare, Inc. <img src=x onerror="window.__xss=1">',
      asn: 13335,
      asnType: 'hosting',
    },
    route: {
      ip: '104.28.14.92',
      mode: 'same_origin_trace',
      modeLabel: '同源实测',
      isSplitEnvironment: true,
      isProxyChannel: true,
      connectionInfo: { raw: '172.64.155.209', kind: 'public_ipv4', label: '172.64.155.209（目标站点服务器）' },
      reason: '通过目标站点自身域名边缘节点实测返回 (节点 LAX)',
    },
    risk: {
      overallScore: 75,
      overallLevel: 'critical',
      overallLabel: '极高危',
      badgeColor: '#dc2626',
      webrtcLeak: true,
      leakedIps: ['114.249.88.12'],
      dimensions: {
        robot: {
          key: 'robot',
          title: 'Robot 识别度',
          shortTitle: '机',
          score: 15,
          level: 'low',
          label: '低风险',
          color: '#10b981',
          summary: '机房 IP 叠加时区错位轻度增加验证概率',
          factors: [
            { id: 'dc_tz', kind: 'risk', impact: 15, label: '机房 IP 叠加时区错位', detail: '说明详情' },
            { id: 'no_wd', kind: 'safe', impact: 0, label: '未检测到 WebDriver', detail: '正常' },
          ],
        },
        bulk: {
          key: 'bulk',
          title: '批量请求度',
          shortTitle: '批',
          score: 35,
          level: 'medium',
          label: '轻度可疑',
          color: '#f59e0b',
          summary: '公共 VPN/代理共享出口背景风险',
          factors: [
            { id: 'shared', kind: 'risk', impact: 35, label: '共享出口并发风险', detail: '多人共用' },
          ],
        },
        proxy: {
          key: 'proxy',
          title: '代理识别度',
          shortTitle: '代',
          score: 75,
          level: 'critical',
          label: '极高危',
          color: '#ef4444',
          summary: '云厂商机房 IP；WebRTC 暴露真实公网 IP',
          factors: [
            { id: 'dc', kind: 'risk', impact: 45, label: '云厂商机房 IP', detail: 'AS13335' },
            { id: 'webrtc', kind: 'risk', impact: 25, label: 'WebRTC 泄露', detail: '114.249.88.12' },
          ],
        },
      },
    },
    baseline: {
      cnExit: { ip: '114.249.88.12', locationText: '中国 · 北京', flagEmoji: '🇨🇳', isp: '中国联通' },
      globalExit: { ip: '104.28.14.92', locationText: '美国 · 洛杉矶', flagEmoji: '🇺🇸', isp: 'Cloudflare' },
    },
    ...overrides,
  };
}

test('buildBadgeViewModel & buildPopupViewModel apply IP privacy masking, domain hiding, and 3D risk formatting', () => {
  const snap = sampleSnapshot();
  const maskedSettings = {
    showFloatingBadge: true,
    maskIpDisplay: true,
    hiddenDomains: [],
    badgePosition: { corner: 'bottom-right', x: null, y: null },
    domainOverrides: {},
  };

  const badgeVm = buildBadgeViewModel(snap, maskedSettings);
  assert.equal(badgeVm.visible, true);
  assert.equal(badgeVm.displayIp, '104.28.*.*');
  assert.equal(badgeVm.rawIp, '104.28.14.92');
  assert.equal(badgeVm.dimensions.length, 3);
  assert.equal(badgeVm.dimensions[2].scoreText, '75%');

  const hiddenSettings = { ...maskedSettings, hiddenDomains: ['chatgpt.com'] };
  assert.equal(buildBadgeViewModel(snap, hiddenSettings).visible, false);

  const popupVm = buildPopupViewModel(snap, maskedSettings);
  assert.equal(popupVm.displayIp, '104.28.*.*');
  assert.equal(popupVm.leakedIpsDisplay[0], '114.249.*.*');
  assert.equal(popupVm.splitComparison.cnDisplayIp, '114.249.*.*');
  assert.equal(popupVm.splitComparison.globalDisplayIp, '104.28.*.*');
});

test('mountFloatingBadge uses closed Shadow DOM, renders XSS-safely, hides on fullscreen, and emits user actions', () => {
  const { doc, win, createdShadowRoots } = createTestDom();
  const actions = [];

  const controller = mountFloatingBadge({
    doc,
    win,
    onAction: (act) => actions.push(act),
  });

  const snap = sampleSnapshot();
  const settings = {
    showFloatingBadge: true,
    maskIpDisplay: false,
    hiddenDomains: [],
    badgePosition: { corner: 'bottom-right', x: null, y: null },
    domainOverrides: {},
  };

  controller.render(snap, settings);

  // Must create exactly one host in documentElement/body with CLOSED Shadow Root (host.shadowRoot === null)
  assert.equal(createdShadowRoots.length, 1);
  const hostEl = doc.documentElement.children.find((c) => c.tagName !== 'BODY') || doc.body.children[0];
  assert.ok(hostEl);
  assert.equal(hostEl.shadowRoot, null, 'Shadow DOM MUST be closed so host page scripts cannot probe it');

  const shadowRoot = createdShadowRoots[0];
  const fullText = shadowRoot.textContent;
  assert.ok(fullText.includes('104.28.14.92'));
  assert.ok(fullText.includes('美国 · 洛杉矶'));
  assert.ok(fullText.includes('15%'));
  assert.ok(fullText.includes('35%'));
  assert.ok(fullText.includes('75%'));

  // XSS check: malicious <img onerror=...> inside ISP must NEVER create an IMG element
  const imgNodes = shadowRoot.findAll((n) => n.tagName === 'IMG');
  assert.equal(imgNodes.length, 0);

  // Trigger hide-domain button inside shadow root
  const hideBtn = shadowRoot.findAll((n) => n.dataset?.action === 'hide-domain')[0];
  assert.ok(hideBtn, 'expected hide-domain action button inside floating badge');
  hideBtn.dispatchEvent({ type: 'click' });
  assert.deepEqual(actions[0], { type: 'HIDE_DOMAIN', hostname: 'chatgpt.com' });

  // Fullscreen auto-hide check
  doc.fullscreenElement = doc.body;
  doc.dispatchEvent({ type: 'fullscreenchange' });
  assert.equal(hostEl.style.display, 'none');

  controller.destroy();
});

test('mountFloatingBadge clamps expanded card coordinates inside viewport so bottom/right action buttons stay reachable', () => {
  const { doc, win, createdShadowRoots } = createTestDom();
  const controller = mountFloatingBadge({ doc, win });

  const snap = sampleSnapshot();
  const nearCornerSettings = {
    showFloatingBadge: true,
    maskIpDisplay: false,
    hiddenDomains: [],
    badgePosition: { corner: 'custom', x: 1350, y: 850 },
    domainOverrides: {},
  };

  controller.render(snap, nearCornerSettings);
  const hostEl = doc.documentElement.children.find((c) => c.tagName !== 'BODY') || doc.body.children[0];
  const shadowRoot = createdShadowRoots[0];
  const pillBar = shadowRoot.findAll((n) => n.className === 'pill-bar')[0];

  // Expand card (328px wide, ~280px tall) on 1440x900 viewport
  pillBar.dispatchEvent({ type: 'click' });

  assert.ok(parseInt(hostEl.style.left, 10) <= 1440 - 336, `left overflowed: ${hostEl.style.left}`);
  assert.ok(parseInt(hostEl.style.top, 10) <= 900 - 280, `top overflowed: ${hostEl.style.top}`);

  controller.destroy();
});

test('renderPopupDom renders 3D risk gauges, expandable evidence factors, XSS-safe ISP text, and override buttons', () => {
  const { doc } = createTestDom();
  const root = doc.createElement('DIV');
  const triggered = [];

  const vm = buildPopupViewModel(sampleSnapshot(), {
    showFloatingBadge: true,
    maskIpDisplay: false,
    hiddenDomains: [],
    domainOverrides: {},
  });

  renderPopupDom(root, vm, {
    onRefresh: () => triggered.push('refresh'),
    onToggleMask: () => triggered.push('mask'),
    onSelectOverride: (mode) => triggered.push(`override:${mode}`),
    onToggleGlobalBadge: (val) => triggered.push(`global:${val}`),
    onToggleDomainBadge: (val) => triggered.push(`domain:${val}`),
  });

  const text = root.textContent;
  assert.ok(text.includes('104.28.14.92'));
  assert.ok(text.includes('同源实测'));
  assert.ok(text.includes('Robot 识别度'));
  assert.ok(text.includes('批量请求度'));
  assert.ok(text.includes('代理识别度'));
  assert.ok(text.includes('WebRTC'));

  // XSS check in popup DOM
  assert.equal(root.findAll((n) => n.tagName === 'IMG').length, 0);

  const directBtn = root.findAll((n) => n.dataset?.overrideMode === 'direct')[0];
  assert.ok(directBtn);
  directBtn.dispatchEvent({ type: 'click' });
  assert.equal(triggered.includes('override:direct'), true);
});
