import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiBase } from '../src/runtime-config';

test('IIS runtime configuration overrides build address including same-origin mode', () => {
  assert.equal(resolveApiBase({ apiBaseUrl: '' }, 'http://localhost:3001'), '');
  assert.equal(resolveApiBase({ apiBaseUrl: 'https://api.example.com/' }, 'http://localhost:3001'), 'https://api.example.com');
  assert.equal(resolveApiBase({ apiBaseUrl: null }, 'http://localhost:3001'), 'http://localhost:3001');
});
test('reject invalid runtime URLs and retain development compatibility', () => {
  for (const apiBaseUrl of ['javascript:alert(1)', 'https://api.example.com/api', 'https://user:pass@example.com', 'https://example.com?secret=x', false]) {
    assert.equal(resolveApiBase({ apiBaseUrl }, 'fallback'), 'fallback');
  }
  assert.equal(resolveApiBase(undefined, 'fallback'), 'fallback');
});
