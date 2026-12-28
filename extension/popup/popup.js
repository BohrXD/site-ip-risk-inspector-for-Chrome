import { buildPopupViewModel, renderPopupDom } from './popup-view.js';

const appRoot = document.getElementById('app');

let activeTab = null;
let currentSnapshot = null;
let currentSettings = {};

function sendMessageAsync(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false });
    });
  });
}

function render() {
  if (!appRoot || !currentSnapshot) return;
  const vm = buildPopupViewModel(currentSnapshot, currentSettings);

  renderPopupDom(appRoot, vm, {
    onCopyIp(rawIp) {
      if (rawIp && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(rawIp).catch(() => {});
      }
    },
    async onRefresh() {
      if (!activeTab) return;
      appRoot.textContent = '';
      const loading = document.createElement('div');
      loading.className = 'loading-state';
      loading.textContent = '正在重新实测出口 IP 与风险指标...';
      appRoot.appendChild(loading);

      const res = await sendMessageAsync({
        type: 'REFRESH_TAB',
        tabId: activeTab.id,
        url: activeTab.url || '',
      });
      if (res?.ok && res.snapshot) {
        currentSnapshot = res.snapshot;
        currentSettings = res.settings || currentSettings;
      }
      render();
    },
    async onToggleMask(nextMasked) {
      const res = await sendMessageAsync({
        type: 'UPDATE_SETTINGS',
        patch: { maskIpDisplay: nextMasked },
      });
      if (res?.ok && res.settings) {
        currentSettings = res.settings;
        render();
      }
    },
    async onSelectOverride(mode) {
      if (!currentSnapshot?.hostname || !activeTab) return;
      const res = await sendMessageAsync({
        type: 'SET_DOMAIN_OVERRIDE',
        hostname: currentSnapshot.hostname,
        mode,
        tabId: activeTab.id,
        url: activeTab.url || '',
      });
      if (res?.ok) {
        if (res.snapshot) currentSnapshot = res.snapshot;
        if (res.settings) currentSettings = res.settings;
        render();
      }
    },
    async onToggleGlobalBadge(nextEnabled) {
      const res = await sendMessageAsync({
        type: 'UPDATE_SETTINGS',
        patch: { showFloatingBadge: nextEnabled },
      });
      if (res?.ok && res.settings) {
        currentSettings = res.settings;
        render();
      }
    },
    async onToggleDomainBadge(nextVisible) {
      if (!currentSnapshot?.hostname) return;
      const res = await sendMessageAsync({
        type: 'TOGGLE_DOMAIN_HIDDEN',
        hostname: currentSnapshot.hostname,
        hidden: !nextVisible,
      });
      if (res?.ok && res.settings) {
        currentSettings = res.settings;
        render();
      }
    },
    async onResetPosition() {
      const res = await sendMessageAsync({
        type: 'UPDATE_SETTINGS',
        patch: { badgePosition: { corner: 'bottom-right', x: null, y: null } },
      });
      if (res?.ok && res.settings) {
        currentSettings = res.settings;
        render();
      }
    },
  });
}

async function bootstrapPopup() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTab = tabs?.[0] || null;
    const res = await sendMessageAsync({
      type: 'GET_POPUP_STATE',
      tabId: activeTab?.id,
      url: activeTab?.url || '',
    });
    if (res?.ok && res.snapshot) {
      currentSnapshot = res.snapshot;
      currentSettings = res.settings || {};
      render();
    } else if (appRoot) {
      appRoot.textContent = '暂时无法获取当前标签页检测状态，请刷新网页后重试。';
    }
  } catch (err) {
    if (appRoot) {
      appRoot.textContent = `初始化面板出错: ${String(err?.message || err)}`;
    }
  }
}

bootstrapPopup();
