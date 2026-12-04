import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import dns from 'node:dns/promises';
import { cfg } from '../src/config';
import { configureUpstreamProxy, loadNetworkSettings, validateProxyUrl } from '../src/network';
import { ApiController } from '../src/controller';
import { Store, store, newRow } from '../src/store';
import { Audit, Model, User, Task } from '../src/entities';

test('configured upstream proxy uses the native transport and bypasses local API traffic', { skip: typeof (http as any).setGlobalProxyFromEnv !== 'function' }, () => {
  const original = cfg.upstreamProxy;
  cfg.upstreamProxy = 'http://127.0.0.1:7890';
  const restore = mock.fn();
  const configure = mock.method(http as any, 'setGlobalProxyFromEnv', () => restore);
  mock.method(fs, 'mkdirSync', () => undefined);
  mock.method(fs, 'appendFileSync', () => undefined);
  mock.method(console, 'log', () => undefined);
  mock.method(console, 'warn', () => undefined);
  try {
    configureUpstreamProxy();
    assert.deepEqual(configure.mock.calls[0].arguments[0], { HTTP_PROXY: cfg.upstreamProxy, HTTPS_PROXY: cfg.upstreamProxy, ALL_PROXY: '', NO_PROXY: 'localhost,127.0.0.1,::1' });
    configureUpstreamProxy('http://127.0.0.1:7891');
    assert.equal(restore.mock.callCount(), 1);
    assert.equal(cfg.upstreamProxy, 'http://127.0.0.1:7891');
    cfg.upstreamProxy = '';
    configureUpstreamProxy();
    assert.equal(configure.mock.callCount(), 3);
    assert.equal(restore.mock.callCount(), 2);
    assert.equal(configure.mock.calls[2].arguments[0].HTTPS_PROXY, '');
    for (const invalid of ['socks5://127.0.0.1:7890', 'http://user:secret@localhost:7890', 'http://localhost:7890/path', 'http://localhost:7890?q=x', 'not a url']) assert.throws(() => validateProxyUrl(invalid));
  } finally { cfg.upstreamProxy = original; mock.restoreAll(); }
});

test('admin proxy settings persist, override env defaults and test connectivity without creating tasks', { skip: typeof (http as any).setGlobalProxyFromEnv !== 'function' }, async () => {
  const db = new Store(':memory:');
  await db.init();
  const originalDb = store.db, originalProxy = cfg.upstreamProxy;
  store.db = db.db;
  mock.method(http as any, 'setGlobalProxyFromEnv', () => () => {});
  mock.method(fs, 'appendFileSync', () => undefined);
  mock.method(console, 'log', () => undefined);
  mock.method(dns, 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
  const request = mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  try {
    const controller = new ApiController();
    const admin = await db.repo(User).findOneByOrFail({ role: 'admin' });
    const input = { mode: 'proxy', proxyUrl: ' http://127.0.0.1:7890/ ' };
    const saved = await controller.updateNetwork({ user: admin }, input);
    assert.equal(saved.proxyUrl, 'http://127.0.0.1:7890');
    assert.equal(saved.source, 'database');
    cfg.upstreamProxy = 'http://127.0.0.1:9999';
    await loadNetworkSettings();
    assert.equal(cfg.upstreamProxy, saved.proxyUrl);
    await assert.rejects(controller.updateNetwork({ user: admin }, { mode: 'proxy', proxyUrl: '' }));
    assert.equal(await db.repo(Audit).countBy({ action: 'network.save' }), 1);
    const model = await db.repo(Model).save(newRow({ baseUrl: 'https://example.com/v1' }));
    const result = await controller.testNetwork({ modelId: model.id });
    assert.equal(result.ok, true);
    assert.equal((result as any).status, 404);
    assert.equal(request.mock.calls[0].arguments[0], 'https://example.com/v1/models');
    assert.equal((request.mock.calls[0].arguments[1] as RequestInit).method, 'HEAD');
    assert.equal((request.mock.calls[0].arguments[1] as RequestInit).redirect, 'manual');
    assert.equal((request.mock.calls[0].arguments[1] as RequestInit).headers, undefined);
    request.mock.mockImplementation(async () => new Response(null, { status: 407 }));
    assert.equal((await controller.testNetwork({ modelId: model.id })).ok, false);
    request.mock.mockImplementation(async () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect timed out'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) }); });
    const failed = await controller.testNetwork({ modelId: model.id });
    assert.equal(failed.ok, false);
    assert.equal((failed as any).error.cause.code, 'UND_ERR_CONNECT_TIMEOUT');
    assert.equal(await db.repo(Task).count(), 0);
    await controller.updateNetwork({ user: admin }, { mode: 'direct' });
    cfg.upstreamProxy = 'http://127.0.0.1:9999';
    await loadNetworkSettings();
    assert.equal(cfg.upstreamProxy, '');
    assert.equal((await controller.network()).mode, 'direct');
    assert.equal(await db.repo(Audit).countBy({ action: 'network.save' }), 2);
  } finally {
    configureUpstreamProxy('');
    store.db = originalDb; cfg.upstreamProxy = originalProxy;
    await db.db.destroy(); mock.restoreAll();
  }
});
