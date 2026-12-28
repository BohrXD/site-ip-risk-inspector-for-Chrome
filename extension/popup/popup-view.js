import { maskIp } from '../core/ip-utils.js';

export function buildPopupViewModel(snapshot, settings = {}) {
  const masked = Boolean(settings?.maskIpDisplay);
  const showFloatingBadge = settings?.showFloatingBadge !== false;
  const hostname = snapshot?.hostname || '';
  const hiddenSet = new Set(Array.isArray(settings?.hiddenDomains) ? settings.hiddenDomains : []);
  const domainBadgeVisible = hostname ? !hiddenSet.has(hostname) : true;

  const rawIp = snapshot?.egressIp || '';
  const displayIp = rawIp ? (masked ? maskIp(rawIp) : rawIp) : '未获取到出口 IP';
  const intel = snapshot?.intel || {};
  const route = snapshot?.route || {};
  const risk = snapshot?.risk || null;

  const leakedIpsDisplay = (risk?.leakedIps || []).map((ip) => (masked ? maskIp(ip) : ip));

  const cnBase = snapshot?.baseline?.cnExit || null;
  const glBase = snapshot?.baseline?.globalExit || null;
  const splitComparison = {
    isSplit: Boolean(route?.isSplitEnvironment || (cnBase?.ip && glBase?.ip && cnBase.ip !== glBase.ip)),
    cnDisplayIp: cnBase?.ip ? (masked ? maskIp(cnBase.ip) : cnBase.ip) : '不可达',
    cnLocation: cnBase?.locationText || (cnBase?.cityName ? `中国 · ${cnBase.cityName}` : '国内通道'),
    cnFlag: cnBase?.flagEmoji || '🇨🇳',
    globalDisplayIp: glBase?.ip ? (masked ? maskIp(glBase.ip) : glBase.ip) : '不可达',
    globalLocation: glBase?.locationText || glBase?.countryCode || '国际通道',
    globalFlag: glBase?.flagEmoji || '🌐',
  };

  const dimensions = ['robot', 'bulk', 'proxy'].map((key) => {
    const dim = risk?.dimensions?.[key] || {
      key,
      title: key === 'robot' ? 'Robot 识别度' : key === 'bulk' ? '批量请求度' : '代理识别度',
      score: 0,
      level: 'low',
      label: '低风险',
      color: '#10b981',
      summary: '等待页面信号...',
      factors: [],
    };
    return {
      ...dim,
      scoreText: `${dim.score}%`,
    };
  });

  const rawConnIp = route?.connectionInfo?.raw || '';
  let connectionLabel = route?.connectionInfo?.label || '未捕获连接元数据';
  if (masked && rawConnIp && route?.connectionInfo?.kind?.startsWith('public_')) {
    connectionLabel = `${maskIp(rawConnIp)}（目标站点服务器）`;
  }

  return {
    inspectable: Boolean(snapshot?.inspectable),
    nonInspectableReason: snapshot?.reason || '',
    hostname: hostname || '浏览器内置页',
    rawIp,
    displayIp,
    masked,
    flagEmoji: intel.flagEmoji || '🌐',
    locationText: intel.locationText || '正在解析归属地...',
    ispText: intel.isp || '未知运营商',
    asnText: intel.asn ? `AS${intel.asn}` : 'ASN 未知',
    asnTypeLabel:
      intel.asnType === 'hosting'
        ? '数据中心/云机房'
        : intel.asnType === 'isp'
          ? '常规宽带 ISP'
          : intel.asnType === 'lan'
            ? '局域网'
            : intel.asnType === 'business'
              ? '企业专线'
              : '常规网络',
    timezoneText: intel.timezone || '--',
    modeLabel: route.modeLabel || '基准出口参考',
    routeReason: route.reason || '',
    connectionLabel,
    userOverride: snapshot?.userOverride || 'auto',
    webrtcLeak: Boolean(risk?.webrtcLeak),
    leakedIpsDisplay,
    overallLabel: risk?.overallLabel || '低风险',
    overallColor: risk?.badgeColor || '#059669',
    dimensions,
    splitComparison,
    showFloatingBadge,
    domainBadgeVisible,
  };
}

function makeEl(doc, tag, className = '', text = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

export function renderPopupDom(rootEl, vm, handlers = {}) {
  const doc = rootEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  // Support minimal FakeNode without ownerDocument in unit tests
  const factoryDoc = doc || {
    createElement: (tag) => new rootEl.constructor(tag),
  };

  const container = makeEl(factoryDoc, 'div', 'dashboard');

  // 1. Header
  const header = makeEl(factoryDoc, 'header', 'top-header');
  const brandWrap = makeEl(factoryDoc, 'div', 'brand-wrap');
  const brandTitle = makeEl(factoryDoc, 'div', 'brand-title', '透视 IP · 风控雷达');
  const hostSubtitle = makeEl(factoryDoc, 'div', 'host-subtitle', vm.hostname);
  brandWrap.append(brandTitle, hostSubtitle);

  const headerBtns = makeEl(factoryDoc, 'div', 'header-actions');
  const maskBtn = makeEl(factoryDoc, 'button', 'ghost-btn', vm.masked ? '已打码' : '打码');
  maskBtn.dataset.action = 'toggle-mask';
  maskBtn.addEventListener('click', () => handlers.onToggleMask?.(!vm.masked));

  const refreshBtn = makeEl(factoryDoc, 'button', 'ghost-btn accent', '刷新');
  refreshBtn.dataset.action = 'refresh';
  refreshBtn.addEventListener('click', () => handlers.onRefresh?.());

  headerBtns.append(maskBtn, refreshBtn);
  header.append(brandWrap, headerBtns);
  container.appendChild(header);

  if (!vm.inspectable && vm.nonInspectableReason) {
    const notice = makeEl(factoryDoc, 'div', 'notice-card', vm.nonInspectableReason);
    container.appendChild(notice);
  }

  // 2. Primary Site Egress Card
  const heroCard = makeEl(factoryDoc, 'section', 'card hero-card');
  const heroTop = makeEl(factoryDoc, 'div', 'hero-top');
  const labelBadge = makeEl(factoryDoc, 'span', 'section-caption', vm.inspectable ? '当前网站检测到的客户端出口' : '本机公网基准出口');
  const modePill = makeEl(factoryDoc, 'span', 'mode-pill', vm.modeLabel);
  heroTop.append(labelBadge, modePill);

  const ipLine = makeEl(factoryDoc, 'div', 'ip-line');
  const flagSpan = makeEl(factoryDoc, 'span', 'hero-flag', vm.flagEmoji);
  const ipValue = makeEl(factoryDoc, 'span', 'hero-ip', vm.displayIp);
  const copyBtn = makeEl(factoryDoc, 'button', 'mini-btn', '复制');
  copyBtn.dataset.action = 'copy-ip';
  copyBtn.addEventListener('click', () => {
    handlers.onCopyIp?.(vm.rawIp);
    copyBtn.textContent = '已复制';
  });
  ipLine.append(flagSpan, ipValue, copyBtn);

  const geoLine = makeEl(factoryDoc, 'div', 'geo-line', vm.locationText);

  const tagsRow = makeEl(factoryDoc, 'div', 'tags-row');
  tagsRow.append(
    makeEl(factoryDoc, 'span', 'info-tag', vm.ispText),
    makeEl(factoryDoc, 'span', 'info-tag mono', vm.asnText),
    makeEl(factoryDoc, 'span', 'info-tag', vm.asnTypeLabel)
  );

  const metaDetails = makeEl(factoryDoc, 'div', 'hero-meta');
  if (vm.inspectable) {
    const connRow = makeEl(factoryDoc, 'div', 'meta-line');
    connRow.append(
      makeEl(factoryDoc, 'span', 'meta-k', '站点连接层'),
      makeEl(factoryDoc, 'span', 'meta-v mono', vm.connectionLabel)
    );
    metaDetails.appendChild(connRow);
  }
  const webrtcRow = makeEl(factoryDoc, 'div', 'meta-line');
  webrtcRow.append(
    makeEl(factoryDoc, 'span', 'meta-k', 'WebRTC 检测'),
    makeEl(
      factoryDoc,
      'span',
      vm.webrtcLeak ? 'meta-v danger' : 'meta-v safe',
      vm.webrtcLeak ? `暴露公网 IP (${vm.leakedIpsDisplay.join(', ')})` : '正常（无跨网 IP 泄露）'
    )
  );
  metaDetails.appendChild(webrtcRow);

  if (vm.routeReason) {
    metaDetails.appendChild(makeEl(factoryDoc, 'div', 'route-reason', vm.routeReason));
  }

  heroCard.append(heroTop, ipLine, geoLine, tagsRow, metaDetails);
  container.appendChild(heroCard);

  // 3. Split-Tunnel Comparison & Channel Override (when inspectable)
  if (vm.inspectable) {
    const routeCard = makeEl(factoryDoc, 'section', 'card split-card');
    const splitHeader = makeEl(factoryDoc, 'div', 'split-header');
    splitHeader.append(
      makeEl(
        factoryDoc,
        'span',
        'section-caption',
        vm.splitComparison.isSplit ? '检测到双通道分流环境 · 通道校准' : '当前站点出口通道设置'
      )
    );

    const segGroup = makeEl(factoryDoc, 'div', 'seg-group');
    for (const opt of [
      { mode: 'auto', text: '自动判定' },
      { mode: 'direct', text: '直连通道' },
      { mode: 'proxy', text: '代理通道' },
    ]) {
      const btn = makeEl(
        factoryDoc,
        'button',
        vm.userOverride === opt.mode ? 'seg-btn active' : 'seg-btn',
        opt.text
      );
      btn.dataset.overrideMode = opt.mode;
      btn.addEventListener('click', () => handlers.onSelectOverride?.(opt.mode));
      segGroup.appendChild(btn);
    }

    routeCard.append(splitHeader, segGroup);

    if (vm.splitComparison.isSplit) {
      const dualGrid = makeEl(factoryDoc, 'div', 'dual-grid');

      const cnBox = makeEl(factoryDoc, 'div', 'channel-box');
      cnBox.append(
        makeEl(factoryDoc, 'div', 'ch-title', `${vm.splitComparison.cnFlag} 国内直连出口`),
        makeEl(factoryDoc, 'div', 'ch-ip mono', vm.splitComparison.cnDisplayIp),
        makeEl(factoryDoc, 'div', 'ch-loc', vm.splitComparison.cnLocation)
      );

      const glBox = makeEl(factoryDoc, 'div', 'channel-box');
      glBox.append(
        makeEl(factoryDoc, 'div', 'ch-title', `${vm.splitComparison.globalFlag} 国际代理出口`),
        makeEl(factoryDoc, 'div', 'ch-ip mono', vm.splitComparison.globalDisplayIp),
        makeEl(factoryDoc, 'div', 'ch-loc', vm.splitComparison.globalLocation)
      );

      dualGrid.append(cnBox, glBox);
      routeCard.appendChild(dualGrid);
    }

    container.appendChild(routeCard);
  }

  // 4. 3D Risk Scoring Dashboard
  if (vm.inspectable) {
    const riskCard = makeEl(factoryDoc, 'section', 'card risk-card');
    const riskHeader = makeEl(factoryDoc, 'div', 'risk-card-header');
    riskHeader.append(
      makeEl(factoryDoc, 'span', 'section-caption', '风控系统视角 · 三维识别度评估 (点击查看依据)'),
      makeEl(factoryDoc, 'span', 'overall-pill', `综合: ${vm.overallLabel}`)
    );
    riskCard.appendChild(riskHeader);

    // Auto-expand highest risk dimension if score >= 25, otherwise first dimension
    const highestDim = [...vm.dimensions].sort((a, b) => b.score - a.score)[0];
    const defaultOpenKey = highestDim && highestDim.score >= 25 ? highestDim.key : 'proxy';

    for (const dim of vm.dimensions) {
      const block = makeEl(
        factoryDoc,
        'div',
        dim.key === defaultOpenKey ? 'risk-dim is-open' : 'risk-dim'
      );

      const dimTop = makeEl(factoryDoc, 'div', 'risk-dim-top');
      const leftTitle = makeEl(factoryDoc, 'span', 'risk-dim-name', dim.title);
      const rightScore = makeEl(factoryDoc, 'span', 'risk-dim-score', `${dim.scoreText} · ${dim.label}`);
      rightScore.style.color = dim.color;
      dimTop.append(leftTitle, rightScore);

      const barBg = makeEl(factoryDoc, 'div', 'risk-bar-bg');
      const barFill = makeEl(factoryDoc, 'div', 'risk-bar-fill');
      barFill.style.width = `${Math.max(3, dim.score)}%`;
      barFill.style.backgroundColor = dim.color;
      barBg.appendChild(barFill);

      const summaryLine = makeEl(factoryDoc, 'div', 'risk-dim-summary', dim.summary);

      const factorList = makeEl(factoryDoc, 'div', 'factor-list');
      for (const f of dim.factors || []) {
        const fItem = makeEl(factoryDoc, 'div', f.kind === 'risk' ? 'factor-item risk' : 'factor-item safe');
        const fHead = makeEl(
          factoryDoc,
          'div',
          'factor-head',
          f.kind === 'risk' ? `⚠ ${f.label} (+${f.impact}%)` : `✓ ${f.label}`
        );
        const fDetail = makeEl(factoryDoc, 'div', 'factor-detail', f.detail);
        fItem.append(fHead, fDetail);
        factorList.appendChild(fItem);
      }

      dimTop.addEventListener('click', () => {
        block.classList.toggle('is-open');
      });
      barBg.addEventListener('click', () => {
        block.classList.toggle('is-open');
      });

      block.append(dimTop, barBg, summaryLine, factorList);
      riskCard.appendChild(block);
    }

    container.appendChild(riskCard);
  }

  // 5. Footer Settings
  const footerCard = makeEl(factoryDoc, 'section', 'card settings-card');

  const globalToggleRow = makeEl(factoryDoc, 'div', 'setting-row');
  globalToggleRow.appendChild(makeEl(factoryDoc, 'span', 'setting-label', '网页内自动显示悬浮胶囊'));
  const globalToggleBtn = makeEl(
    factoryDoc,
    'button',
    vm.showFloatingBadge ? 'switch-btn on' : 'switch-btn',
    vm.showFloatingBadge ? '已开启' : '已关闭'
  );
  globalToggleBtn.dataset.action = 'toggle-global-badge';
  globalToggleBtn.addEventListener('click', () =>
    handlers.onToggleGlobalBadge?.(!vm.showFloatingBadge)
  );
  globalToggleRow.appendChild(globalToggleBtn);
  footerCard.appendChild(globalToggleRow);

  if (vm.inspectable) {
    const domainToggleRow = makeEl(factoryDoc, 'div', 'setting-row');
    domainToggleRow.appendChild(
      makeEl(factoryDoc, 'span', 'setting-label', `在 ${vm.hostname} 显示悬浮窗`)
    );
    const domainToggleBtn = makeEl(
      factoryDoc,
      'button',
      vm.domainBadgeVisible ? 'switch-btn on' : 'switch-btn',
      vm.domainBadgeVisible ? '显示中' : '已隐藏'
    );
    domainToggleBtn.dataset.action = 'toggle-domain-badge';
    domainToggleBtn.addEventListener('click', () =>
      handlers.onToggleDomainBadge?.(!vm.domainBadgeVisible)
    );
    domainToggleRow.appendChild(domainToggleBtn);
    footerCard.appendChild(domainToggleRow);
  }

  const resetPosRow = makeEl(factoryDoc, 'div', 'setting-row');
  resetPosRow.appendChild(makeEl(factoryDoc, 'span', 'setting-label', '悬浮窗拖拽位置'));
  const resetPosBtn = makeEl(factoryDoc, 'button', 'mini-btn', '重置到右下角');
  resetPosBtn.dataset.action = 'reset-position';
  resetPosBtn.addEventListener('click', () => handlers.onResetPosition?.());
  resetPosRow.appendChild(resetPosBtn);
  footerCard.appendChild(resetPosRow);

  container.appendChild(footerCard);

  rootEl.replaceChildren(container);
}
