import { createInspectorCoordinator } from './inspector-coordinator.js';
import { inspectMainWorldAutomationGlobals } from '../content/env-signals.js';

const coordinator = createInspectorCoordinator({
  fetchFn: fetch.bind(globalThis),
  storage: chrome.storage.local,
  onBadgeUpdate(tabId, badge) {
    if (typeof tabId !== 'number' || tabId < 0) return;
    chrome.action.setBadgeText({ tabId, text: badge.text || '' }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color || '#475569' }).catch(() => {});
    if (chrome.action.setBadgeTextColor) {
      chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' }).catch(() => {});
    }
    if (badge.title) {
      chrome.action.setTitle({ tabId, title: badge.title }).catch(() => {});
    }
  },
  onSnapshotPush(tabId, payload) {
    if (typeof tabId !== 'number' || tabId < 0) return;
    chrome.tabs
      .sendMessage(tabId, {
        type: 'INSPECTOR_STATE_PUSH',
        payload,
      })
      .catch(() => {
        // Content script might not be ready yet on early navigation; safe to ignore
      });
  },
});

coordinator.init().catch(() => {});

chrome.webRequest.onCompleted.addListener(
  (details) => {
    coordinator.handleWebRequestEvent(details);
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders']
);

chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    coordinator.handleWebRequestEvent(details);
  },
  { urls: ['<all_urls>'] }
);

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading' && changeInfo.url) {
    chrome.action.setBadgeText({ tabId, text: '..' }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#334155' }).catch(() => {});
  }
  if (changeInfo.status === 'complete' && tab?.url) {
    coordinator.inspectTab(tabId, tab.url).catch(() => {});
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab?.url) {
      await coordinator.getTabSnapshot(tabId, tab.url);
    }
  } catch {
    // Ignore closed tab race
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  coordinator.removeTab(tabId);
});

async function readMainWorldGlobalsSafe(tabId) {
  if (typeof tabId !== 'number' || tabId < 0 || !chrome.scripting?.executeScript) {
    return [];
  }
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: inspectMainWorldAutomationGlobals,
    });
    const list = results?.[0]?.result;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await coordinator.init();
  try {
    const openTabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
    for (const tab of openTabs) {
      if (typeof tab.id !== 'number') continue;
      chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          files: ['content/content-bundle.js'],
        })
        .catch(() => {});
    }
  } catch {
    // Ignore tab query permissions edge cases
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  (async () => {
    await coordinator.init();

    switch (message.type) {
      case 'REPORT_ENV_SIGNALS': {
        const tabId = sender?.tab?.id;
        const url = message.url || sender?.tab?.url || '';
        if (typeof tabId !== 'number') {
          sendResponse({ ok: false });
          return;
        }
        const mainGlobals = await readMainWorldGlobalsSafe(tabId);
        const mergedEnv = {
          ...(message.envSignals || {}),
          automationGlobals: [
            ...new Set([...(message.envSignals?.automationGlobals || []), ...mainGlobals]),
          ],
        };
        const snapshot = await coordinator.updateTabEnvSignals(tabId, url, mergedEnv);
        sendResponse({
          ok: true,
          snapshot,
          settings: coordinator.getSettings(),
        });
        return;
      }

      case 'GET_POPUP_STATE': {
        const tabId = message.tabId;
        const url = message.url || '';
        const snapshot =
          typeof tabId === 'number' ? await coordinator.getTabSnapshot(tabId, url) : null;
        sendResponse({
          ok: true,
          snapshot,
          settings: coordinator.getSettings(),
        });
        return;
      }

      case 'REFRESH_TAB': {
        const tabId = message.tabId ?? sender?.tab?.id;
        const url = message.url || sender?.tab?.url || '';
        if (typeof tabId !== 'number') {
          sendResponse({ ok: false });
          return;
        }
        const snapshot = await coordinator.inspectTab(tabId, url, { forceRefresh: true });
        sendResponse({
          ok: true,
          snapshot,
          settings: coordinator.getSettings(),
        });
        return;
      }

      case 'UPDATE_SETTINGS': {
        const settings = await coordinator.updateSettings(message.patch || {});
        sendResponse({ ok: true, settings });
        return;
      }

      case 'SET_DOMAIN_OVERRIDE': {
        const snapshot = await coordinator.setDomainOverride(
          message.hostname,
          message.mode || 'auto'
        );
        const fallbackSnapshot =
          !snapshot && typeof message.tabId === 'number'
            ? await coordinator.inspectTab(message.tabId, message.url || '', { forceRefresh: false })
            : snapshot;
        sendResponse({
          ok: true,
          snapshot: fallbackSnapshot,
          settings: coordinator.getSettings(),
        });
        return;
      }

      case 'TOGGLE_DOMAIN_HIDDEN': {
        const settings = await coordinator.toggleDomainHidden(
          message.hostname,
          Boolean(message.hidden)
        );
        sendResponse({ ok: true, settings });
        return;
      }

      default:
        sendResponse({ ok: false, error: 'unknown_message_type' });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: String(err?.message || err) });
  });

  return true;
});
