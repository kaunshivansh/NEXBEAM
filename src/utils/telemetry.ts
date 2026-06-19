const TELEMETRY_ENDPOINT = import.meta.env.VITE_TELEMETRY_ENDPOINT || '';

export interface TelemetryEvent {
  name: string;
  timestamp: string;
  data?: Record<string, unknown>;
}

export interface TelemetryError {
  message: string;
  stack?: string;
  context?: string;
  timestamp: string;
}

export const telemetry = {
  logEvent(name: string, rawData?: Record<string, unknown>): void {
    // Strip sensitive fields (like filenames, hashes, codes, usernames)
    const sanitizedData: Record<string, unknown> = {};
    if (rawData) {
      for (const [key, value] of Object.entries(rawData)) {
        if (['fileName', 'merkleRoot', 'fileHash', 'code', 'username', 'peerId', 'sessionId', 'sasCode'].includes(key)) {
          sanitizedData[key] = '[REDACTED]';
        } else {
          sanitizedData[key] = value;
        }
      }
    }

    const event: TelemetryEvent = {
      name,
      timestamp: new Date().toISOString(),
      data: sanitizedData,
    };

    if (import.meta.env.DEV) {
      console.log('[Telemetry Event]', event);
    }

    if (TELEMETRY_ENDPOINT) {
      fetch(TELEMETRY_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'event', ...event }),
      }).catch((err) => {
        console.warn('Telemetry POST failed:', err);
      });
    }
  },

  logError(error: Error | string, context?: string): void {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;

    // Redact potential secrets/sensitive words in the error message
    const redactedMessage = message
      .replace(/session-[a-zA-Z0-9-]+/g, 'session-[REDACTED]')
      .replace(/nexbeam-[a-zA-Z0-9-]+/g, 'nexbeam-[REDACTED]');

    const payload: TelemetryError = {
      message: redactedMessage,
      stack,
      context,
      timestamp: new Date().toISOString(),
    };

    if (import.meta.env.DEV) {
      console.error('[Telemetry Error]', payload);
    }

    if (TELEMETRY_ENDPOINT) {
      fetch(TELEMETRY_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'error', ...payload }),
      }).catch((err) => {
        console.warn('Telemetry error POST failed:', err);
      });
    }
  }
};
