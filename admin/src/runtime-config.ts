export function resolveApiBase(runtime: unknown, fallback: string): string {
  if (!runtime || typeof runtime !== 'object' || !('apiBaseUrl' in runtime)) return fallback;
  const value = (runtime as { apiBaseUrl?: unknown }).apiBaseUrl;
  if (typeof value !== 'string') return fallback;
  // Empty means same-origin /api; null in the development template uses Vite's configured address.
  if (value === '') return '';
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) return fallback;
    return url.origin;
  } catch { return fallback; }
}
