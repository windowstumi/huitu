/** Normalize only providers whose versioned API base is known. Preserve custom prefixes. */
export function normalizeProviderBaseUrl(raw: string): string {
  const url = new URL(raw.trim());
  const path = url.pathname.replace(/\/+$/, '');
  if (url.hostname === 'fanrenapi.com' && !path) url.pathname = '/v1';
  else url.pathname = path || '/';
  return url.toString().replace(/\/+$/, '');
}

export function providerEndpoint(baseUrl: string, action: 'generations' | 'edits' | 'models'): string {
  return `${normalizeProviderBaseUrl(baseUrl)}/${action === 'models' ? 'models' : `images/${action}`}`;
}
