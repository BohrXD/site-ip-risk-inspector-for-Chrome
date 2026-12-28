import { maskIp } from '../core/ip-utils.js';

const FLOATING_BADGE_CSS = `
:host {
  all: initial;
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 2147483640;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 12px;
  line-height: 1.45;
  color: #f8fafc;
  user-select: none;
  -webkit-font-smoothing: antialiased;
}
@media print {
  :host {
    display: none !important;
  }
}
.hud-wrap {
  box-sizing: border-box;
  background: rgba(15, 23, 42, 0.88);
  backdrop-filter: blur(14px) saturate(160%);
  -webkit-backdrop-filter: blur(14px) saturate(160%);
  border: 1px solid rgba(148, 163, 184, 0.24);
  box-shadow: 0 10px 28px rgba(2, 6, 23, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.04) inset;
  border-radius: 999px;
  transition: border-radius 0.18s ease, box-shadow 0.18s ease, transform 0.15s ease;
  max-width: min(94vw, 440px);
  overflow: hidden;
}
.hud-wrap.is-expanded {
  border-radius: 14px;
  width: 328px;
}
.pill-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 11px;
  cursor: pointer;
}
.hud-wrap.is-expanded .pill-bar {
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
  padding: 9px 12px;
  cursor: move;
}
.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  box-shadow: 0 0 8px currentColor;
}
.flag {
  font-size: 14px;
  line-height: 1;
  flex-shrink: 0;
}
.ip-text {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 600;
  font-size: 12px;
  color: #f1f5f9;
  white-space: nowrap;
}
.loc-text {
  color: #cbd5e1;
  font-size: 11.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 118px;
}
.mini-metrics {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  flex-shrink: 0;
}
.mini-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  background: rgba(30, 41, 59, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.22);
  font-variant-numeric: tabular-nums;
}
.icon-btn {
  all: unset;
  cursor: pointer;
  color: #94a3b8;
  padding: 2px 4px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1;
  transition: color 0.15s, background 0.15s;
}
.icon-btn:hover {
  color: #f8fafc;
  background: rgba(148, 163, 184, 0.16);
}
.detail-panel {
  display: none;
  padding: 10px 12px 11px;
  flex-direction: column;
  gap: 9px;
}
.hud-wrap.is-expanded .detail-panel {
  display: flex;
}
.meta-grid {
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: rgba(30, 41, 59, 0.55);
  border-radius: 10px;
  padding: 8px 10px;
  border: 1px solid rgba(148, 163, 184, 0.12);
}
.meta-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
}
.meta-label {
  color: #94a3b8;
  flex-shrink: 0;
}
.meta-val {
  color: #e2e8f0;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mode-tag {
  display: inline-block;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  background: rgba(56, 189, 248, 0.16);
  color: #38bdf8;
  border: 1px solid rgba(56, 189, 248, 0.3);
}
.leak-banner {
  background: rgba(239, 68, 68, 0.16);
  border: 1px solid rgba(239, 68, 68, 0.38);
  color: #fecaca;
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 11px;
}
.dim-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.dim-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dim-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11.5px;
}
.dim-title {
  font-weight: 600;
  color: #e2e8f0;
}
.dim-score {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 700;
}
.bar-track {
  height: 5px;
  border-radius: 999px;
  background: rgba(51, 65, 85, 0.85);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.25s ease;
}
.dim-summary {
  font-size: 10.5px;
  color: #94a3b8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.footer-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px solid rgba(148, 163, 184, 0.14);
}
.action-link {
  all: unset;
  cursor: pointer;
  font-size: 11px;
  color: #94a3b8;
  padding: 3px 6px;
  border-radius: 6px;
  transition: background 0.15s, color 0.15s;
}
.action-link:hover {
  color: #f8fafc;
  background: rgba(148, 163, 184, 0.15);
}
.action-link.primary {
  color: #38bdf8;
}
`;

export function buildBadgeViewModel(snapshot, settings = {}) {
  const showGlobal = settings?.showFloatingBadge !== false;
  const hostname = snapshot?.hostname || '';
  const hiddenSet = new Set(Array.isArray(settings?.hiddenDomains) ? settings.hiddenDomains : []);
  const isInspectable = Boolean(snapshot?.inspectable);
  const visible = Boolean(isInspectable && showGlobal && hostname && !hiddenSet.has(hostname));

  const rawIp = snapshot?.egressIp || '';
  const masked = Boolean(settings?.maskIpDisplay);
  const displayIp = rawIp ? (masked ? maskIp(rawIp) : rawIp) : '检测中...';

  const intel = snapshot?.intel || {};
  const route = snapshot?.route || {};
  const risk = snapshot?.risk || null;

  const dims = ['robot', 'bulk', 'proxy'].map((key) => {
    const d = risk?.dimensions?.[key] || {
      key,
      title: key === 'robot' ? 'Robot 识别度' : key === 'bulk' ? '批量请求度' : '代理识别度',
      shortTitle: key === 'robot' ? '机' : key === 'bulk' ? '批' : '代',
      score: 0,
      level: 'low',
      label: '低风险',
      color: '#10b981',
      summary: '正在分析环境与网络指标...',
    };
    return {
      key: d.key,
      title: d.title,
      shortTitle: d.shortTitle,
      score: d.score,
      scoreText: `${d.score}%`,
      level: d.level,
      label: d.label,
      color: d.color,
      summary: d.summary,
    };
  });

  const leakedIpsDisplay = (risk?.leakedIps || []).map((ip) => (masked ? maskIp(ip) : ip));

  return {
    visible,
    hostname,
    rawIp,
    displayIp,
    flagEmoji: intel.flagEmoji || '🌐',
    shortLocation: intel.shortLocationText || intel.locationText || '解析归属地中...',
    fullLocation: intel.locationText || '未知归属地',
    ispText: intel.asn ? `${intel.isp || '未知'} (AS${intel.asn})` : intel.isp || '未知运营商',
    modeLabel: route.modeLabel || '自动探测',
    overallColor: risk?.badgeColor || '#10b981',
    webrtcLeak: Boolean(risk?.webrtcLeak),
    leakedIpsDisplay,
    dimensions: dims,
    position: settings?.badgePosition || { corner: 'bottom-right', x: null, y: null },
  };
}

function el(doc, tag, className = '', text = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

export function mountFloatingBadge({
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null,
  onAction = () => {},
} = {}) {
  if (!doc) {
    return { render() {}, destroy() {} };
  }

  const host = doc.createElement('div');
  host.setAttribute('data-site-ip-inspector', 'hud');
  const shadow = host.attachShadow({ mode: 'closed' });

  const styleEl = doc.createElement('style');
  styleEl.textContent = FLOATING_BADGE_CSS;

  const wrap = el(doc, 'div', 'hud-wrap');
  shadow.appendChild(styleEl);
  shadow.appendChild(wrap);

  const mountTarget = doc.documentElement || doc.body;
  mountTarget.appendChild(host);

  let isExpanded = false;
  let dismissedForPage = false;
  let lastSnapshot = null;
  let lastSettings = {};
  let dragMoved = false;
  let dragState = null;

  function applyVisibilityAndPosition(vm) {
    const isFullscreen = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    if (!vm.visible || dismissedForPage || isFullscreen) {
      host.style.display = 'none';
      return;
    }
    host.style.display = 'block';

    const pos = vm.position;
    if (typeof pos?.x === 'number' && typeof pos?.y === 'number' && win) {
      const rightPad = isExpanded ? 336 : 80;
      const bottomPad = isExpanded ? 280 : 44;
      const clampedX = Math.max(8, Math.min((win.innerWidth || 1200) - rightPad, pos.x));
      const clampedY = Math.max(8, Math.min((win.innerHeight || 800) - bottomPad, pos.y));
      host.style.left = `${clampedX}px`;
      host.style.top = `${clampedY}px`;
      host.style.right = 'auto';
      host.style.bottom = 'auto';
    } else {
      host.style.right = '16px';
      host.style.bottom = '16px';
      host.style.left = 'auto';
      host.style.top = 'auto';
    }
  }

  function renderDom() {
    if (!lastSnapshot) return;
    const vm = buildBadgeViewModel(lastSnapshot, lastSettings);
    applyVisibilityAndPosition(vm);

    wrap.classList.toggle('is-expanded', isExpanded);

    // Top pill bar
    const pillBar = el(doc, 'div', 'pill-bar');
    const dot = el(doc, 'span', 'status-dot');
    dot.style.backgroundColor = vm.overallColor;
    dot.style.color = vm.overallColor;

    const flag = el(doc, 'span', 'flag', vm.flagEmoji);
    const ipSpan = el(doc, 'span', 'ip-text', vm.displayIp);
    const locSpan = el(doc, 'span', 'loc-text', vm.shortLocation);

    const miniMetrics = el(doc, 'div', 'mini-metrics');
    for (const dim of vm.dimensions) {
      const chip = el(doc, 'span', 'mini-chip');
      chip.style.color = dim.color;
      chip.textContent = `${dim.shortTitle} ${dim.scoreText}`;
      miniMetrics.appendChild(chip);
    }

    const dismissBtn = el(doc, 'button', 'icon-btn', isExpanded ? '▾' : '×');
    dismissBtn.setAttribute('title', isExpanded ? '收起面板' : '在本页暂时隐藏');
    dismissBtn.dataset.action = isExpanded ? 'collapse' : 'dismiss-page';
    dismissBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isExpanded) {
        isExpanded = false;
        renderDom();
      } else {
        dismissedForPage = true;
        host.style.display = 'none';
      }
    });

    pillBar.append(dot, flag, ipSpan, locSpan, miniMetrics, dismissBtn);

    // Drag & toggle expand handlers on pillBar
    pillBar.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !win) return;
      const rect = host.getBoundingClientRect ? host.getBoundingClientRect() : { left: 0, top: 0 };
      dragMoved = false;
      dragState = {
        startX: e.clientX,
        startY: e.clientY,
        origLeft: rect.left,
        origTop: rect.top,
      };
    });

    pillBar.addEventListener('click', () => {
      if (dragMoved) {
        dragMoved = false;
        return;
      }
      isExpanded = !isExpanded;
      renderDom();
    });

    // Expanded detail panel
    const detailPanel = el(doc, 'div', 'detail-panel');

    const metaGrid = el(doc, 'div', 'meta-grid');

    const rowSite = el(doc, 'div', 'meta-row');
    rowSite.append(el(doc, 'span', 'meta-label', '当前站点'), el(doc, 'span', 'mode-tag', vm.modeLabel));

    const rowLoc = el(doc, 'div', 'meta-row');
    rowLoc.append(el(doc, 'span', 'meta-label', 'IP 归属地'), el(doc, 'span', 'meta-val', vm.fullLocation));

    const rowIsp = el(doc, 'div', 'meta-row');
    rowIsp.append(el(doc, 'span', 'meta-label', '运营商/ASN'), el(doc, 'span', 'meta-val', vm.ispText));

    metaGrid.append(rowSite, rowLoc, rowIsp);
    detailPanel.appendChild(metaGrid);

    if (vm.webrtcLeak) {
      const leakBox = el(
        doc,
        'div',
        'leak-banner',
        `⚠ WebRTC 暴露真实公网 IP: ${vm.leakedIpsDisplay.join(', ')}`
      );
      detailPanel.appendChild(leakBox);
    }

    const dimList = el(doc, 'div', 'dim-list');
    for (const dim of vm.dimensions) {
      const item = el(doc, 'div', 'dim-item');
      const head = el(doc, 'div', 'dim-head');
      const title = el(doc, 'span', 'dim-title', dim.title);
      const score = el(doc, 'span', 'dim-score', `${dim.scoreText} · ${dim.label}`);
      score.style.color = dim.color;
      head.append(title, score);

      const track = el(doc, 'div', 'bar-track');
      const fill = el(doc, 'div', 'bar-fill');
      fill.style.width = `${Math.max(3, dim.score)}%`;
      fill.style.backgroundColor = dim.color;
      track.appendChild(fill);

      const summary = el(doc, 'div', 'dim-summary', dim.summary);
      item.append(head, track, summary);
      dimList.appendChild(item);
    }
    detailPanel.appendChild(dimList);

    const footer = el(doc, 'div', 'footer-actions');

    const copyBtn = el(doc, 'button', 'action-link primary', '复制 IP');
    copyBtn.dataset.action = 'copy-ip';
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (vm.rawIp && win?.navigator?.clipboard?.writeText) {
        win.navigator.clipboard.writeText(vm.rawIp).catch(() => {});
      }
      copyBtn.textContent = '已复制 ✓';
      onAction({ type: 'COPY_IP', ip: vm.rawIp });
    });

    const refreshBtn = el(doc, 'button', 'action-link', '重新检测');
    refreshBtn.dataset.action = 'refresh';
    refreshBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      refreshBtn.textContent = '检测中...';
      onAction({ type: 'REFRESH' });
    });

    const hideDomainBtn = el(doc, 'button', 'action-link', '此域名隐藏');
    hideDomainBtn.dataset.action = 'hide-domain';
    hideDomainBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onAction({ type: 'HIDE_DOMAIN', hostname: vm.hostname });
    });

    footer.append(copyBtn, refreshBtn, hideDomainBtn);
    detailPanel.appendChild(footer);

    wrap.replaceChildren(pillBar, detailPanel);
  }

  function handleMouseMove(e) {
    if (!dragState || !win) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (Math.abs(dx) + Math.abs(dy) >= 5) {
      dragMoved = true;
    }
    if (!dragMoved) return;

    const nextX = Math.max(8, Math.min((win.innerWidth || 1200) - 80, dragState.origLeft + dx));
    const nextY = Math.max(8, Math.min((win.innerHeight || 800) - 44, dragState.origTop + dy));
    host.style.left = `${nextX}px`;
    host.style.top = `${nextY}px`;
    host.style.right = 'auto';
    host.style.bottom = 'auto';
    dragState.lastX = nextX;
    dragState.lastY = nextY;
  }

  function handleMouseUp() {
    if (dragState && dragMoved && typeof dragState.lastX === 'number') {
      onAction({
        type: 'SAVE_POSITION',
        badgePosition: { corner: 'custom', x: dragState.lastX, y: dragState.lastY },
      });
    }
    dragState = null;
  }

  function handleFullscreenChange() {
    if (lastSnapshot) {
      applyVisibilityAndPosition(buildBadgeViewModel(lastSnapshot, lastSettings));
    }
  }

  win?.addEventListener?.('mousemove', handleMouseMove);
  win?.addEventListener?.('mouseup', handleMouseUp);
  doc.addEventListener?.('fullscreenchange', handleFullscreenChange);

  return {
    render(snapshot, settings = {}) {
      lastSnapshot = snapshot;
      lastSettings = settings;
      renderDom();
    },
    destroy() {
      win?.removeEventListener?.('mousemove', handleMouseMove);
      win?.removeEventListener?.('mouseup', handleMouseUp);
      doc.removeEventListener?.('fullscreenchange', handleFullscreenChange);
      host.remove();
    },
  };
}
