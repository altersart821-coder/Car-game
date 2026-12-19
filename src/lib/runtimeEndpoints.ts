function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Resolves HTTP API endpoint URLs.
 * - Default (when VITE_API_BASE_URL is unset): returns same-origin relative path (e.g. "/api/health").
 * - Split hosting (e.g. Netlify frontend + Cloud Run/Render/Railway backend): prefixes with VITE_API_BASE_URL.
 */
export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const rawBase = String(import.meta.env?.VITE_API_BASE_URL || '').trim();
  if (!rawBase) return normalizedPath;
  return `${trimTrailingSlash(rawBase)}${normalizedPath}`;
}

/**
 * Resolves the multiplayer WebSocket URL.
 * - Default (when VITE_WS_URL is unset): connects to same-origin `${proto}//${window.location.host}/ws`.
 * - Split hosting (e.g. Netlify frontend + live server.ts backend): uses VITE_WS_URL directly.
 */
export function resolveWsUrl(): string {
  const explicitWs = String(import.meta.env?.VITE_WS_URL || '').trim();
  if (explicitWs) return trimTrailingSlash(explicitWs);

  const rawApiBase = String(import.meta.env?.VITE_API_BASE_URL || '').trim();
  if (rawApiBase) {
    try {
      const parsed = new URL(rawApiBase);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws`;
    } catch {
      // Fall through to same-origin default
    }
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}
