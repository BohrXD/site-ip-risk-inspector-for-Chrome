const WINDOW_10S_MS = 10_000;
const WINDOW_60S_MS = 60_000;
const MAX_EVENTS_PER_HOST = 600;

export function createRequestTracker({ maxHosts = 120 } = {}) {
  const hostMap = new Map();

  function normalizeHost(hostname) {
    return typeof hostname === 'string' ? hostname.trim().toLowerCase() : '';
  }

  function pruneBucket(bucket, now) {
    const cutoff60 = now - WINDOW_60S_MS;
    while (bucket.length > 0 && bucket[0].ts < cutoff60) {
      bucket.shift();
    }
    if (bucket.length > MAX_EVENTS_PER_HOST) {
      bucket.splice(0, bucket.length - MAX_EVENTS_PER_HOST);
    }
  }

  function recordEvent({
    hostname = '',
    isNavigation = false,
    statusCode = 0,
    isChallengeHeader = false,
    now = Date.now(),
  } = {}) {
    const host = normalizeHost(hostname);
    if (!host) return;

    let bucket = hostMap.get(host);
    if (!bucket) {
      if (hostMap.size >= maxHosts) {
        const oldestKey = hostMap.keys().next().value;
        if (oldestKey) hostMap.delete(oldestKey);
      }
      bucket = [];
      hostMap.set(host, bucket);
    } else {
      // Refresh LRU insertion order
      hostMap.delete(host);
      hostMap.set(host, bucket);
    }

    const isRateLimited =
      statusCode === 429 ||
      (statusCode === 503 && Boolean(isChallengeHeader));

    bucket.push({
      ts: now,
      nav: Boolean(isNavigation),
      rl: isRateLimited,
    });

    pruneBucket(bucket, now);
  }

  function getMetrics(hostname, now = Date.now()) {
    const host = normalizeHost(hostname);
    if (!host || !hostMap.has(host)) {
      return {
        navigations10s: 0,
        navigations60s: 0,
        requests10s: 0,
        requests60s: 0,
        rateLimited60s: 0,
      };
    }

    const bucket = hostMap.get(host);
    pruneBucket(bucket, now);
    if (bucket.length === 0) {
      hostMap.delete(host);
      return {
        navigations10s: 0,
        navigations60s: 0,
        requests10s: 0,
        requests60s: 0,
        rateLimited60s: 0,
      };
    }

    const cutoff10 = now - WINDOW_10S_MS;
    let navigations10s = 0;
    let navigations60s = 0;
    let requests10s = 0;
    let rateLimited60s = 0;

    for (const ev of bucket) {
      if (ev.nav) navigations60s++;
      if (ev.rl) rateLimited60s++;
      if (ev.ts >= cutoff10) {
        requests10s++;
        if (ev.nav) navigations10s++;
      }
    }

    return {
      navigations10s,
      navigations60s,
      requests10s,
      requests60s: bucket.length,
      rateLimited60s,
    };
  }

  return {
    recordEvent,
    getMetrics,
  };
}
