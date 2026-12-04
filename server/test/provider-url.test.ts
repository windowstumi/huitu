import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProviderBaseUrl, providerEndpoint } from '../src/provider-url';

test('Fanren website root resolves to the versioned API for every operation', () => {
  for (const base of ['https://fanrenapi.com', 'https://fanrenapi.com/', ' https://fanrenapi.com/// ', 'https://fanrenapi.com/v1/']) {
    assert.equal(normalizeProviderBaseUrl(base), 'https://fanrenapi.com/v1');
    assert.equal(providerEndpoint(base, 'generations'), 'https://fanrenapi.com/v1/images/generations');
    assert.equal(providerEndpoint(base, 'edits'), 'https://fanrenapi.com/v1/images/edits');
    assert.equal(providerEndpoint(base, 'models'), 'https://fanrenapi.com/v1/models');
  }
});

test('custom API prefixes and unrelated providers are never guessed or rewritten', () => {
  assert.equal(providerEndpoint('https://example.com/custom/v2/', 'generations'), 'https://example.com/custom/v2/images/generations');
  assert.equal(providerEndpoint('https://example.com', 'generations'), 'https://example.com/images/generations');
  assert.equal(normalizeProviderBaseUrl('https://fanrenapi.com/custom'), 'https://fanrenapi.com/custom');
  assert.throws(() => normalizeProviderBaseUrl('invalid url'));
});
