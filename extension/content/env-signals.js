import { isPublicIp } from '../core/ip-utils.js';

// Self-contained function safe for chrome.scripting.executeScript({ world: 'MAIN' })
export function inspectMainWorldAutomationGlobals(targetWin) {
  const w = targetWin || (typeof window !== 'undefined' ? window : null);
  if (!w || typeof w !== 'object') return [];

  const knownKeys = [
    '__playwright',
    '__pwInitScripts',
    '__webdriver_evaluate',
    '__selenium_evaluate',
    '__webdriver_script_function',
    '__webdriver_script_fn',
    '__fxdriver_evaluate',
    '__driver_unwrapped',
    '__webdriver_unwrapped',
    '__driver_evaluate',
    '__selenium_unwrapped',
    '__fxdriver_unwrapped',
    'callPhantom',
    '_phantom',
    'phantom',
    'awesomium',
    'domAutomation',
    'domAutomationController',
  ];

  const hits = [];
  for (const key of knownKeys) {
    try {
      if (key in w && w[key] !== undefined && w[key] !== false) {
        hits.push(key);
      }
    } catch {
      // Ignore cross-origin or getter exceptions
    }
  }

  try {
    const ownNames = Object.getOwnPropertyNames(w);
    for (const prop of ownNames) {
      if (prop.startsWith('cdc_') || prop.startsWith('$cdc_')) {
        hits.push(prop);
        break;
      }
    }
  } catch {
    // Ignore
  }

  return hits;
}

export function detectPageChallenge(doc) {
  if (!doc || typeof doc !== 'object') {
    return { challengeDetected: false, challengeType: null };
  }

  const title = typeof doc.title === 'string' ? doc.title.trim() : '';
  if (
    title === 'Just a moment...' ||
    title === '请稍候…' ||
    title.includes('Attention Required! | Cloudflare')
  ) {
    return { challengeDetected: true, challengeType: 'Cloudflare 访问质询' };
  }

  if (typeof doc.querySelector === 'function') {
    try {
      if (
        doc.querySelector('.cf-turnstile, iframe[src*="challenges.cloudflare.com"], #challenge-running, #cf-challenge-running')
      ) {
        return { challengeDetected: true, challengeType: 'Cloudflare Turnstile' };
      }
      if (doc.querySelector('.g-recaptcha, iframe[src*="google.com/recaptcha/"]')) {
        return { challengeDetected: true, challengeType: 'Google reCAPTCHA' };
      }
      if (doc.querySelector('.h-captcha, iframe[src*="hcaptcha.com"]')) {
        return { challengeDetected: true, challengeType: 'hCaptcha' };
      }
    } catch {
      // Ignore selector errors
    }
  }

  return { challengeDetected: false, challengeType: null };
}

function readWebglRendererFromDom(doc) {
  if (!doc || typeof doc.createElement !== 'function') return '';
  try {
    const canvas = doc.createElement('canvas');
    const gl =
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    if (!gl) return '';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      return String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '');
    }
    return String(gl.getParameter(gl.RENDERER) || '');
  } catch {
    return '';
  }
}

export function collectEnvironmentSignals({
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  doc = typeof document !== 'undefined' ? document : null,
  webglRenderer = undefined,
  browserTimezone = undefined,
} = {}) {
  const ua = typeof nav?.userAgent === 'string' ? nav.userAgent : '';
  const webdriver = Boolean(nav?.webdriver);
  const headlessUa = /HeadlessChrome|PhantomJS|SlimerJS|Electron|Puppeteer/i.test(ua);
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isChromiumUa = /(?:HeadlessChrome|\bChrome|\bChromium|\bCriOS|\bEdg)\/\d+/i.test(ua);

  const languages = Array.isArray(nav?.languages) ? [...nav.languages] : [];
  const primaryLanguage = languages[0] || (typeof nav?.language === 'string' ? nav.language : '');
  const emptyLanguages = languages.length === 0 && !primaryLanguage;

  const pluginsCount = typeof nav?.plugins?.length === 'number' ? nav.plugins.length : 0;
  const pdfViewerEnabled =
    typeof nav?.pdfViewerEnabled === 'boolean' ? nav.pdfViewerEnabled : pluginsCount > 0;

  const outerWidth = typeof win?.outerWidth === 'number' ? win.outerWidth : 1024;
  const outerHeight = typeof win?.outerHeight === 'number' ? win.outerHeight : 768;
  const zeroOuterDimensions = outerWidth === 0 || outerHeight === 0;

  const missingChromeObject = Boolean(isChromiumUa && !isMobileUa && (!win || !('chrome' in win)));

  const renderer =
    typeof webglRenderer === 'string' ? webglRenderer : readWebglRendererFromDom(doc);
  const softwareWebgl = /SwiftShader|llvmpipe|Software Rasterizer|Mesa OffScreen|Basic Render Driver/i.test(
    renderer
  );

  let resolvedTimezone = browserTimezone;
  if (typeof resolvedTimezone !== 'string') {
    try {
      resolvedTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      resolvedTimezone = '';
    }
  }

  const automationGlobals = inspectMainWorldAutomationGlobals(win);
  const challenge = detectPageChallenge(doc);

  return {
    webdriver,
    automationGlobals,
    headlessUa,
    isMobileUa,
    softwareWebgl,
    webglRenderer: renderer,
    missingChromeObject,
    emptyLanguages,
    zeroOuterDimensions,
    pluginsCount,
    pdfViewerEnabled,
    browserTimezone: resolvedTimezone,
    primaryLanguage,
    languages,
    challengeDetected: challenge.challengeDetected,
    challengeType: challenge.challengeType,
  };
}

export async function detectWebRtcPublicIps({
  RTCPeerConnectionCtor = typeof RTCPeerConnection !== 'undefined' ? RTCPeerConnection : null,
  timeoutMs = 1800,
} = {}) {
  if (typeof RTCPeerConnectionCtor !== 'function') {
    return [];
  }

  const found = new Set();
  let pc = null;
  let timer = null;

  try {
    pc = new RTCPeerConnectionCtor({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
      ],
    });

    const donePromise = new Promise((resolve) => {
      const finish = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        resolve();
      };

      timer = setTimeout(finish, timeoutMs);

      pc.onicecandidate = (event) => {
        if (!event || !event.candidate) {
          finish();
          return;
        }
        const candStr = event.candidate.candidate || '';
        // ICE candidate syntax: candidate:<foundation> <component> <transport> <priority> <connection-address> <port> typ <type> ...
        const parts = candStr.trim().split(/\s+/);
        const addr = parts[4] || '';
        if (addr && !addr.endsWith('.local') && isPublicIp(addr)) {
          found.add(addr);
        }
      };

      pc.onicegatheringstatechange = () => {
        if (pc?.iceGatheringState === 'complete') {
          finish();
        }
      };
    });

    pc.createDataChannel('probe');
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await donePromise;
  } catch {
    // WebRTC disabled by browser privacy policy or blocked by extensions -> clean empty result
  } finally {
    if (timer) clearTimeout(timer);
    try {
      pc?.close();
    } catch {
      // Ignore close error
    }
  }

  return [...found];
}
