import { extractHostname, maskIp, isPublicIp } from '../core/ip-utils.js';
import {
  CN_PROBE_URLS,
  probeCnExit,
  probeGlobalExit,
  probeIpv6Exit,
  probeSameOriginCfTrace,
  lookupIpIntel,
} from '../core/intel-providers.js';
import {
  isCloudflareResponseHeaders,
  resolveSiteEgress,
} from '../core/route-resolver.js';
import { createRequestTracker } from '../core/request-tracker.js';
import { evaluateSiteRisk } from '../core/risk-scorer.js';

const STORAGE_SETTINGS_KEY = 'inspector_settings_v1';
const SESSION_STATE_KEY = 'inspector_session_state_v1';
const BASELINE_TTL_MS = 90_000;
const CF_TRACE_TTL_MS = 90_000;
const INTEL_TTL_MS = 10 * 60_000;
const MAX_INTEL_CACHE_SIZE = 100;

export const DEFAULT_SETTINGS = Object.freeze({
  showFloatingBadge: true,
  maskIpDisplay: false,
  hiddenDomains: [],
  badgePosition: { corner: 'bottom-right', x: null, y: null },
  domainOverrides: {},
});

const CN_PROBE_HOSTS = new Set(
  CN_PROBE_URLS.map((u) => extractHostname(u).hostname).filter(Boolean)
);

export function createInspectorCoordinator({
  fetchFn = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
  storage = null,
  sessionStorage = null,
  nowFn = () => Date.now(),
  onBadgeUpdate = null,
  onSnapshotPush = null,
} = {}) {
  let settings = structuredClone(DEFAULT_SETTINGS);
  let initPromise = null;

  let baselineCache = null; // { fetchedAt, cnExit, globalExit, ipv6Exit }
  let baselineInFlight = null;
  let cnProbeConnectionIp = '';

  const cfTraceCache = new Map(); // hostname -> { fetchedAt, trace }
  const cfTraceInFlight = new Map();

  const intelCache = new Map(); // ip -> { fetchedAt, intel }
  const intelInFlight = new Map();

  const tabStates = new Map(); // tabId -> { url, hostname, connectionIp, isCloudflare, envSignals, snapshot }
  const requestTracker = createRequestTracker({ maxHosts: 150 });

  async function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (storage && typeof storage.get === 'function') {
        try {
          const data = await storage.get(STORAGE_SETTINGS_KEY);
          const saved = data?.[STORAGE_SETTINGS_KEY];
          if (saved && typeof saved === 'object') {
            settings = {
              ...structuredClone(DEFAULT_SETTINGS),
              ...saved,
              hiddenDomains: Array.isArray(saved.hiddenDomains) ? saved.hiddenDomains : [],
              badgePosition: {
                ...DEFAULT_SETTINGS.badgePosition,
                ...(saved.badgePosition || {}),
              },
              domainOverrides:
                saved.domainOverrides && typeof saved.domainOverrides === 'object'
                  ? { ...saved.domainOverrides }
                  : {},
            };
          }
        } catch {
          // Keep defaults if storage read fails
        }
      }

      if (sessionStorage && typeof sessionStorage.get === 'function') {
        try {
          const sData = await sessionStorage.get(SESSION_STATE_KEY);
          const savedSession = sData?.[SESSION_STATE_KEY];
          if (savedSession && typeof savedSession === 'object') {
            if (typeof savedSession.cnProbeConnectionIp === 'string' && !cnProbeConnectionIp) {
              cnProbeConnectionIp = savedSession.cnProbeConnectionIp;
            }
            if (savedSession.tabs && typeof savedSession.tabs === 'object') {
              for (const [rawId, meta] of Object.entries(savedSession.tabs)) {
                const numericId = Number(rawId);
                if (!Number.isFinite(numericId) || !meta || typeof meta !== 'object') continue;
                if (!tabStates.has(numericId)) {
                  tabStates.set(numericId, {
                    tabId: numericId,
                    url: meta.url || '',
                    hostname: meta.hostname || '',
                    connectionIp: meta.connectionIp || '',
                    isCloudflare: Boolean(meta.isCloudflare),
                    envSignals: meta.envSignals || null,
                    snapshot: null,
                  });
                }
              }
            }
          }
        } catch {
          // Ignore session storage errors
        }
      }
    })();
    return initPromise;
  }

  async function persistSessionState() {
    if (!sessionStorage || typeof sessionStorage.set !== 'function') return;
    try {
      const tabsObj = {};
      for (const [id, st] of tabStates.entries()) {
        tabsObj[id] = {
          url: st.url,
          hostname: st.hostname,
          connectionIp: st.connectionIp,
          isCloudflare: st.isCloudflare,
          envSignals: st.envSignals,
        };
      }
      await sessionStorage.set({
        [SESSION_STATE_KEY]: {
          cnProbeConnectionIp,
          tabs: tabsObj,
        },
      });
    } catch {
      // Ignore session persistence errors
    }
  }

  async function persistSettings() {
    if (storage && typeof storage.set === 'function') {
      try {
        await storage.set({ [STORAGE_SETTINGS_KEY]: settings });
      } catch {
        // Ignore persistence errors
      }
    }
  }

  function getOrCreateTabState(tabId) {
    let state = tabStates.get(tabId);
    if (!state) {
      state = {
        tabId,
        url: '',
        hostname: '',
        connectionIp: '',
        isCloudflare: false,
        envSignals: null,
        snapshot: null,
      };
      tabStates.set(tabId, state);
    }
    return state;
  }

  function handleWebRequestEvent(details = {}) {
    const {
      tabId = -1,
      url = '',
      type = 'other',
      ip = '',
      statusCode = 0,
      responseHeaders = [],
    } = details;

    const { hostname, isInspectableHttp } = extractHostname(url);
    if (!isInspectableHttp || !hostname) return;

    // Background probe connection observation (used to tell SwitchyOmega apart from System Proxy)
    if (tabId === -1) {
      if (CN_PROBE_HOSTS.has(hostname) && ip) {
        cnProbeConnectionIp = ip;
        persistSessionState();
      }
      return;
    }

    const isCf = isCloudflareResponseHeaders(responseHeaders);
    requestTracker.recordEvent({
      hostname,
      isNavigation: type === 'main_frame',
      statusCode,
      isChallengeHeader: isCf,
      now: nowFn(),
    });

    if (type === 'main_frame') {
      const state = getOrCreateTabState(tabId);
      if (state.hostname && state.hostname !== hostname) {
        state.connectionIp = '';
        state.isCloudflare = false;
      }
      state.url = url;
      state.hostname = hostname;
      if (ip) state.connectionIp = ip;
      if (isCf) state.isCloudflare = true;
      persistSessionState();
    }
  }

  async function getBaselineExits({ forceRefresh = false } = {}) {
    const now = nowFn();
    if (!forceRefresh && baselineCache && now - baselineCache.fetchedAt < BASELINE_TTL_MS) {
      return baselineCache;
    }
    if (!forceRefresh && baselineInFlight) {
      return baselineInFlight;
    }

    baselineInFlight = (async () => {
      try {
        const [cnExit, globalExit, ipv6Exit] = await Promise.all([
          probeCnExit(fetchFn),
          probeGlobalExit(fetchFn),
          probeIpv6Exit(fetchFn),
        ]);
        const result = {
          fetchedAt: nowFn(),
          cnExit,
          globalExit,
          ipv6Exit,
        };
        // Only cache for 90s if at least one public probe succeeded; prevent locking offline state!
        baselineCache = cnExit || globalExit ? result : null;
        return result;
      } finally {
        baselineInFlight = null;
      }
    })();

    return baselineInFlight;
  }

  async function getSameOriginTrace(hostname, { forceRefresh = false } = {}) {
    const now = nowFn();
    const cached = cfTraceCache.get(hostname);
    if (!forceRefresh && cached && now - cached.fetchedAt < CF_TRACE_TTL_MS) {
      return cached.trace;
    }
    if (!forceRefresh && cfTraceInFlight.has(hostname)) {
      return cfTraceInFlight.get(hostname);
    }

    const promise = (async () => {
      try {
        const trace = await probeSameOriginCfTrace(hostname, fetchFn);
        cfTraceCache.set(hostname, { fetchedAt: nowFn(), trace });
        return trace;
      } finally {
        cfTraceInFlight.delete(hostname);
      }
    })();

    cfTraceInFlight.set(hostname, promise);
    return promise;
  }

  async function getIpIntelCached(ip, fallbackHint = null, { forceRefresh = false } = {}) {
    if (!ip || !isPublicIp(ip)) return null;
    const now = nowFn();
    const cached = intelCache.get(ip);
    if (!forceRefresh && cached && now - cached.fetchedAt < INTEL_TTL_MS) {
      intelCache.delete(ip);
      intelCache.set(ip, cached);
      return cached.intel;
    }
    if (!forceRefresh && intelInFlight.has(ip)) {
      return intelInFlight.get(ip);
    }

    const promise = (async () => {
      try {
        const intel = await lookupIpIntel(ip, fetchFn, fallbackHint);
        if (intelCache.size >= MAX_INTEL_CACHE_SIZE) {
          const oldestKey = intelCache.keys().next().value;
          if (oldestKey) intelCache.delete(oldestKey);
        }
        intelCache.set(ip, { fetchedAt: nowFn(), intel });
        return intel;
      } finally {
        intelInFlight.delete(ip);
      }
    })();

    intelInFlight.set(ip, promise);
    return promise;
  }

  function emitTabUpdates(tabId, snapshot) {
    if (typeof onBadgeUpdate === 'function') {
      if (!snapshot.inspectable) {
        onBadgeUpdate(tabId, {
          text: '--',
          color: '#475569',
          title: '浏览器内置或非 HTTP 页面',
        });
      } else if (snapshot.route?.mode === 'local_network') {
        onBadgeUpdate(tabId, {
          text: 'LAN',
          color: '#059669',
          title: `${snapshot.hostname} · 本地/内网连接`,
        });
      } else {
        const code = snapshot.intel?.countryCode || (snapshot.egressIp ? 'IP' : '--');
        const displayIp = settings.maskIpDisplay ? maskIp(snapshot.egressIp || '') : snapshot.egressIp || '--';
        onBadgeUpdate(tabId, {
          text: code.slice(0, 3),
          color: snapshot.risk?.badgeColor || '#475569',
          title: `${snapshot.hostname}\n出口 IP: ${displayIp} (${snapshot.intel?.locationText || '未知'})\nRobot ${snapshot.risk?.dimensions.robot.score ?? 0}% | 批量 ${snapshot.risk?.dimensions.bulk.score ?? 0}% | 代理 ${snapshot.risk?.dimensions.proxy.score ?? 0}%`,
        });
      }
    }

    if (typeof onSnapshotPush === 'function' && snapshot.inspectable) {
      onSnapshotPush(tabId, {
        snapshot,
        settings: structuredClone(settings),
      });
    }
  }

  async function inspectTab(tabId, rawUrl, { forceRefresh = false, envSignals = null } = {}) {
    await init();
    const state = getOrCreateTabState(tabId);
    const effectiveUrl = rawUrl || state.url || '';
    const { protocol, hostname, isInspectableHttp } = extractHostname(effectiveUrl);

    if (state.hostname && hostname && state.hostname !== hostname) {
      state.connectionIp = '';
      state.isCloudflare = false;
    }
    state.url = effectiveUrl;
    state.hostname = hostname;
    if (envSignals && typeof envSignals === 'object') {
      state.envSignals = {
        ...(state.envSignals || {}),
        ...envSignals,
      };
      await persistSessionState();
    }

    const baseline = await getBaselineExits({ forceRefresh });

    if (!isInspectableHttp) {
      const refIp = baseline.cnExit?.ip || baseline.globalExit?.ip || null;
      const refIntel = refIp
        ? await getIpIntelCached(refIp, baseline.cnExit || baseline.globalExit, { forceRefresh })
        : null;

      const nonHttpSnapshot = {
        tabId,
        url: effectiveUrl,
        protocol,
        hostname,
        inspectable: false,
        reason: '当前标签页为浏览器内置页面或本地文件，无法注入网页悬浮窗（下方展示本机基准出口参考）',
        egressIp: refIp,
        intel: refIntel,
        route: null,
        risk: null,
        baseline: {
          cnExit: baseline.cnExit,
          globalExit: baseline.globalExit,
          ipv6Exit: baseline.ipv6Exit,
        },
        updatedAt: nowFn(),
      };
      state.snapshot = nonHttpSnapshot;
      emitTabUpdates(tabId, nonHttpSnapshot);
      return nonHttpSnapshot;
    }

    // Only probe same-origin /cdn-cgi/trace if passive webRequest observed Cloudflare response headers!
    let sameOriginTrace = null;
    if (state.isCloudflare) {
      sameOriginTrace = await getSameOriginTrace(hostname, { forceRefresh });
    }

    const userOverride = settings.domainOverrides?.[hostname] || 'auto';
    const route = resolveSiteEgress({
      hostname,
      sameOriginTrace,
      connectionIp: state.connectionIp,
      cnProbeConnectionIp,
      cnExit: baseline.cnExit,
      globalExit: baseline.globalExit,
      ipv6Exit: baseline.ipv6Exit,
      userOverride,
    });

    let intel = null;
    if (route.mode === 'local_network') {
      intel = {
        ip: route.ip,
        countryCode: 'LAN',
        countryNameZh: '本地局域网',
        regionName: '',
        cityName: '',
        locationText: '本地 / 局域网直连',
        shortLocationText: '本地局域网',
        flagEmoji: '🏠',
        isp: '内网网卡 / 本地回环',
        asn: null,
        asnOrg: '',
        asnType: 'lan',
        timezone: '',
        flags: {
          isDatacenter: false,
          isVpn: false,
          isProxy: false,
          isTor: false,
          isAbuser: false,
          isCrawler: false,
        },
        sources: ['local'],
      };
    } else if (route.ip) {
      const hint =
        route.ip === baseline.cnExit?.ip
          ? baseline.cnExit
          : route.ip === baseline.globalExit?.ip
            ? baseline.globalExit
            : sameOriginTrace?.ip === route.ip
              ? sameOriginTrace
              : null;
      intel = await getIpIntelCached(route.ip, hint, { forceRefresh });
    }

    // Pre-fetch secondary channel intel summary when split-tunnel is active so Popup can display rich dual-channel comparison
    let cnIntelSummary = null;
    let globalIntelSummary = null;
    if (route.isSplitEnvironment) {
      const [cnI, glI] = await Promise.all([
        baseline.cnExit?.ip ? getIpIntelCached(baseline.cnExit.ip, baseline.cnExit) : null,
        baseline.globalExit?.ip ? getIpIntelCached(baseline.globalExit.ip, baseline.globalExit) : null,
      ]);
      if (cnI) {
        cnIntelSummary = {
          ip: cnI.ip,
          locationText: cnI.shortLocationText || cnI.locationText,
          flagEmoji: cnI.flagEmoji,
          isp: cnI.isp,
        };
      }
      if (glI) {
        globalIntelSummary = {
          ip: glI.ip,
          locationText: glI.shortLocationText || glI.locationText,
          flagEmoji: glI.flagEmoji,
          isp: glI.isp,
        };
      }
    }

    const requestMetrics = requestTracker.getMetrics(hostname, nowFn());
    const cnCountry = (baseline.cnExit?.countryCode || 'CN').toUpperCase();
    const glCountry = (baseline.globalExit?.countryCode || '').toUpperCase();
    const v6Country = (baseline.ipv6Exit?.countryCode || '').toUpperCase();

    const knownDirectIps = [
      baseline.cnExit?.ip,
      baseline.ipv6Exit?.ip && (!route.isSplitEnvironment || v6Country === cnCountry)
        ? baseline.ipv6Exit.ip
        : null,
    ].filter(Boolean);

    const sameChannelIps = route.isProxyChannel
      ? [
          route.ip,
          baseline.globalExit?.ip,
          baseline.ipv6Exit?.ip &&
          (!route.isSplitEnvironment || (v6Country && (v6Country === glCountry || v6Country !== cnCountry)))
            ? baseline.ipv6Exit.ip
            : null,
        ].filter(Boolean)
      : knownDirectIps;

    const risk = evaluateSiteRisk({
      intel,
      route,
      envSignals: state.envSignals,
      requestMetrics,
      knownDirectIps,
      sameChannelIps,
    });

    const snapshot = {
      tabId,
      url: effectiveUrl,
      protocol,
      hostname,
      inspectable: true,
      egressIp: route.ip,
      userOverride,
      intel,
      route,
      risk,
      requestMetrics,
      baseline: {
        cnExit: cnIntelSummary || baseline.cnExit,
        globalExit: globalIntelSummary || baseline.globalExit,
        ipv6Exit: baseline.ipv6Exit,
      },
      updatedAt: nowFn(),
    };

    state.snapshot = snapshot;
    emitTabUpdates(tabId, snapshot);
    return snapshot;
  }

  async function updateTabEnvSignals(tabId, url, envSignals) {
    return inspectTab(tabId, url, { forceRefresh: false, envSignals });
  }

  async function getTabSnapshot(tabId, url = '') {
    await init();
    const state = tabStates.get(tabId);
    if (state?.snapshot && (!url || state.url === url)) {
      return state.snapshot;
    }
    return inspectTab(tabId, url);
  }

  function getSettings() {
    return structuredClone(settings);
  }

  async function broadcastAllTabs() {
    for (const [tabId, state] of tabStates.entries()) {
      if (state.snapshot) {
        emitTabUpdates(tabId, state.snapshot);
      }
    }
  }

  async function updateSettings(patch = {}) {
    await init();
    settings = {
      ...settings,
      ...patch,
      badgePosition: patch.badgePosition
        ? { ...settings.badgePosition, ...patch.badgePosition }
        : settings.badgePosition,
      hiddenDomains: Array.isArray(patch.hiddenDomains)
        ? [...new Set(patch.hiddenDomains)]
        : settings.hiddenDomains,
      domainOverrides: patch.domainOverrides
        ? { ...settings.domainOverrides, ...patch.domainOverrides }
        : settings.domainOverrides,
    };
    await persistSettings();
    await broadcastAllTabs();
    return structuredClone(settings);
  }

  async function setDomainOverride(rawHostname, mode = 'auto') {
    await init();
    const hostname = typeof rawHostname === 'string' ? rawHostname.trim().toLowerCase() : '';
    if (!hostname) return null;

    if (mode === 'auto') {
      delete settings.domainOverrides[hostname];
    } else if (mode === 'direct' || mode === 'proxy') {
      settings.domainOverrides[hostname] = mode;
    }
    await persistSettings();

    let latestSnapshot = null;
    for (const [tabId, state] of tabStates.entries()) {
      if (state.hostname === hostname && state.url) {
        latestSnapshot = await inspectTab(tabId, state.url, { forceRefresh: false });
      }
    }
    return latestSnapshot;
  }

  async function toggleDomainHidden(rawHostname, hidden = true) {
    await init();
    const hostname = typeof rawHostname === 'string' ? rawHostname.trim().toLowerCase() : '';
    if (!hostname) return structuredClone(settings);

    const set = new Set(settings.hiddenDomains);
    if (hidden) {
      set.add(hostname);
    } else {
      set.delete(hostname);
    }
    settings.hiddenDomains = [...set];
    await persistSettings();
    await broadcastAllTabs();
    return structuredClone(settings);
  }

  function removeTab(tabId) {
    tabStates.delete(tabId);
    persistSessionState();
  }

  function hasTabEnvSignals(tabId) {
    return Boolean(tabStates.get(tabId)?.envSignals);
  }

  return {
    init,
    getSettings,
    hasTabEnvSignals,
    handleWebRequestEvent,
    inspectTab,
    updateTabEnvSignals,
    getTabSnapshot,
    updateSettings,
    setDomainOverride,
    toggleDomainHidden,
    removeTab,
  };
}
