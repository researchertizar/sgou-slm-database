function resolveTelemetryEndpoint(): string {
  const proxy = (window as unknown as { SGOU_CONFIG?: { PDF_PROXY_URL?: string } }).SGOU_CONFIG?.PDF_PROXY_URL;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return '/api/telemetry';
  }
  return proxy ? `${proxy.replace(/\/+$/, '')}/api/telemetry` : '/api/telemetry';
}

const sessionId = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export function trackEvent(eventName: string, meta: Record<string, unknown> = {}): void {
  try {
    const endpoint = resolveTelemetryEndpoint();
    const payload = JSON.stringify({
      events: [
        {
          event_name: eventName,
          session_id: sessionId,
          url: location.pathname + location.search,
          referrer: document.referrer || '',
          viewport: `${window.innerWidth}x${window.innerHeight}`,
          ts: new Date().toISOString(),
          meta
        }
      ]
    });
    void fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: payload
    }).catch(() => {});
  } catch {
    // non-fatal telemetry failure
  }
}
