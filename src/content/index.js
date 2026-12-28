import { collectEnvironmentSignals, detectWebRtcPublicIps } from './env-signals.js';
import { mountFloatingBadge } from './floating-badge.js';

const MOUNT_GUARD_KEY = Symbol.for('site_ip_risk_inspector_mounted_v1');

function startContentInspector() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // Only mount floating HUD in top-level frame, never inside sub-iframes
  if (window !== window.top) return;
  if (window[MOUNT_GUARD_KEY]) return;
  window[MOUNT_GUARD_KEY] = true;

  let cachedWebrtcIps = null;

  const badge = mountFloatingBadge({
    doc: document,
    win: window,
    onAction(action) {
      if (!chrome?.runtime?.sendMessage) return;
      if (action.type === 'REFRESH') {
        cachedWebrtcIps = null;
        runInspection(true);
      } else if (action.type === 'HIDE_DOMAIN' && action.hostname) {
        chrome.runtime.sendMessage({
          type: 'TOGGLE_DOMAIN_HIDDEN',
          hostname: action.hostname,
          hidden: true,
        });
      } else if (action.type === 'SAVE_POSITION' && action.badgePosition) {
        chrome.runtime.sendMessage({
          type: 'UPDATE_SETTINGS',
          patch: { badgePosition: action.badgePosition },
        });
      }
    },
  });

  function sendSignals(envSignals) {
    if (!chrome?.runtime?.sendMessage) return;
    chrome.runtime.sendMessage(
      {
        type: 'REPORT_ENV_SIGNALS',
        url: window.location.href,
        envSignals,
      },
      (response) => {
        if (chrome.runtime.lastError) return;
        if (response?.ok && response.snapshot) {
          badge.render(response.snapshot, response.settings || {});
        }
      }
    );
  }

  function runInspection(forceRefresh = false) {
    const syncSignals = collectEnvironmentSignals({ win: window, nav: navigator, doc: document });
    if (forceRefresh) {
      syncSignals.webrtcPublicIps = [];
    } else if (Array.isArray(cachedWebrtcIps)) {
      syncSignals.webrtcPublicIps = cachedWebrtcIps;
    }

    if (forceRefresh && chrome?.runtime?.sendMessage) {
      chrome.runtime.sendMessage(
        {
          type: 'REFRESH_TAB',
          url: window.location.href,
        },
        (res) => {
          if (chrome.runtime.lastError) return;
          if (res?.ok && res.snapshot) {
            badge.render(res.snapshot, res.settings || {});
          }
          sendSignals(syncSignals);
        }
      );
    } else {
      sendSignals(syncSignals);
    }

    // Run non-blocking WebRTC public candidate check and enrich/clear score
    if (cachedWebrtcIps === null) {
      detectWebRtcPublicIps({ timeoutMs: 1800 }).then((ips) => {
        cachedWebrtcIps = ips;
        if (ips.length > 0 || forceRefresh) {
          const updated = collectEnvironmentSignals({ win: window, nav: navigator, doc: document });
          updated.webrtcPublicIps = ips;
          sendSignals(updated);
        }
      });
    }
  }

  chrome?.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'INSPECTOR_STATE_PUSH' && msg.payload?.snapshot) {
      badge.render(msg.payload.snapshot, msg.payload.settings || {});
      return false;
    }
    if (msg?.type === 'COLLECT_ENV_SIGNALS') {
      detectWebRtcPublicIps({ timeoutMs: 1500 }).then((ips) => {
        cachedWebrtcIps = ips;
        const envSignals = collectEnvironmentSignals({ win: window, nav: navigator, doc: document });
        envSignals.webrtcPublicIps = ips;
        sendResponse?.({ ok: true, envSignals });
      });
      return true;
    }
    return false;
  });

  let lastHref = window.location.href;
  const checkUrlChange = () => {
    if (window.location.href !== lastHref) {
      lastHref = window.location.href;
      runInspection(false);
    }
  };
  window.addEventListener('popstate', checkUrlChange);
  window.addEventListener('hashchange', checkUrlChange);

  runInspection(false);
}

startContentInspector();
