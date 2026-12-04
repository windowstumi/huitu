import 'reflect-metadata';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import { generate } from '../src/provider';
import { encrypt } from '../src/store';

function captureLogs() {
  mock.method(fs, 'mkdirSync', () => undefined);
  const writes = mock.method(fs, 'appendFileSync', () => undefined);
  for (const level of ['log', 'warn', 'error'] as const) mock.method(console, level, () => undefined);
  return () => writes.mock.calls.map(call => JSON.parse(String(call.arguments[1])));
}

test('generation uses the configured supplier and returns its image bytes', async () => {
  captureLogs();
  const image = Buffer.from('supplier-image');
  mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  const request = mock.method(globalThis, 'fetch', async (url: any, options: any) => {
    assert.equal(url, 'https://example.com/v1/images/generations');
    assert.equal(options.headers.Authorization, 'Bearer test-only-key');
    assert.deepEqual(JSON.parse(options.body), { model: 'configured-model', prompt: 'test prompt', size: '1024x1024', n: 1 });
    return Response.json({ data: [{ b64_json: image.toString('base64') }] });
  });
  try {
    const outputs = await generate({ snapshot: { mode: 'real', baseUrl: 'https://example.com/v1', providerModel: 'configured-model' }, prompt: 'test prompt', size: '1024x1024', quantity: 1, referenceIds: [] }, { encryptedKey: encrypt('test-only-key') });
    assert.equal(request.mock.callCount(), 1);
    assert.deepEqual(outputs, [image]);
  } finally { mock.restoreAll(); }
});

test('legacy Fanren root configuration sends POST to /v1 instead of the website route', async () => {
  captureLogs();
  mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  const request = mock.method(globalThis, 'fetch', async (url: any, options: any) => {
    assert.equal(url, 'https://fanrenapi.com/v1/images/generations');
    assert.equal(options.method, 'POST');
    return Response.json({ data: [{ b64_json: Buffer.from('test-image').toString('base64') }] });
  });
  try {
    await generate({ snapshot: { mode: 'real', baseUrl: 'https://fanrenapi.com', providerModel: 'configured-model' }, prompt: 'test prompt', size: '1024x1024', quantity: 1, referenceIds: [] }, { encryptedKey: encrypt('test-only-key') });
    assert.equal(request.mock.callCount(), 1);
  } finally { mock.restoreAll(); }
});

test('legacy demo mode and missing credentials never return a fake image', async () => {
  captureLogs();
  const request = mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected request'); });
  try {
    await assert.rejects(generate({ snapshot: { mode: 'mock' } }, {}), /真实 API/);
    await assert.rejects(generate({ snapshot: { mode: 'real' } }, { encryptedKey: '' }), /密钥/);
    assert.equal(request.mock.callCount(), 0);
  } finally { mock.restoreAll(); }
});

test('network failures log task ID, stage, duration and the underlying cause without request contents', async () => {
  const events = captureLogs();
  mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('connection timed out'), { code: 'UND_ERR_CONNECT_TIMEOUT', address: '8.8.8.8', port: 443 }) }); });
  try {
    await assert.rejects(generate({ id: 'network-task', modelId: 'image-model', snapshot: { mode: 'real', baseUrl: 'https://example.com/v1', providerModel: 'configured-model' }, prompt: 'private prompt content', size: '1024x1024', quantity: 1, referenceIds: [] }, { encryptedKey: encrypt('secret-api-key') }), /上游请求中断/);
    const failure = events().find(event => event.event === 'provider.request_failed');
    assert.equal(failure.taskId, 'network-task');
    assert.equal(failure.stage, 'request');
    assert.equal(failure.uncertain, true);
    assert.equal(failure.error.cause.cause.code, 'UND_ERR_CONNECT_TIMEOUT');
    assert.equal(typeof failure.elapsedMs, 'number');
    assert.equal(failure.endpoint, 'https://example.com/v1/images/generations');
    const logged = JSON.stringify(events());
    assert.ok(!logged.includes('private prompt content'));
    assert.ok(!logged.includes('secret-api-key'));
  } finally { mock.restoreAll(); }
});

test('upstream HTTP failure logs status and request ID without the response body', async () => {
  const events = captureLogs();
  mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  mock.method(globalThis, 'fetch', async () => new Response('private upstream response', { status: 502, headers: { 'x-request-id': 'upstream-request-123' } }));
  try {
    await assert.rejects(generate({ id: 'http-task', snapshot: { mode: 'real', baseUrl: 'https://example.com/v1', providerModel: 'configured-model' }, prompt: 'private prompt', size: '1024x1024', quantity: 1, referenceIds: [] }, { encryptedKey: encrypt('secret-api-key') }), /HTTP 502/);
    const response = events().find(event => event.event === 'provider.response_received');
    assert.equal(response.status, 502);
    assert.equal(response.requestId, 'upstream-request-123');
    assert.ok(!JSON.stringify(events()).includes('private upstream response'));
  } finally { mock.restoreAll(); }
});
