import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient, ApiError, token } from '../src/api';

test('renamed session storage accepts existing sessions and prefers the new key', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const values = new Map([['lumen_admin_token', 'existing-session']]);
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (key: string) => values.get(key) || null } });
  try {
    assert.equal(token(), 'existing-session');
    values.set('huituai_admin_token', 'new-session');
    assert.equal(token(), 'new-session');
  } finally {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});

function client(fetchImpl: typeof fetch, onUnauthorized = () => {}) {
  return createApiClient('http://localhost:3000/', { fetch: fetchImpl, getToken: () => '', onUnauthorized });
}
test('successful login returns the session without changing its payload', async () => {
  const session = { token: 'test-token', user: { role: 'admin' } };
  const api = client(async (url, init) => {
    assert.equal(url, 'http://localhost:3000/api/auth/admin');
    assert.equal(init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(init?.body)), { username: 'admin', password: 'test-only' });
    return Response.json(session);
  });
  assert.deepEqual(await api('/auth/admin', 'POST', { username: 'admin', password: 'test-only' }), session);
});
test('wrong password is a readable error and does not emit session expiration', async () => {
  let expirations = 0;
  const api = client(async () => Response.json({ message: '账号或密码错误' }, { status: 401 }), () => expirations++);
  await assert.rejects(api('/auth/admin', 'POST', {}), (e: any) => e instanceof ApiError && e.status === 401 && e.message === '账号或密码错误');
  assert.equal(expirations, 0);
});
test('a protected endpoint returning 401 expires the session', async () => {
  let expirations = 0;
  const api = client(async () => Response.json({}, { status: 401 }), () => expirations++);
  await assert.rejects(api('/admin/overview'), /登录已过期/);
  assert.equal(expirations, 1);
});
test('offline API and timed-out API have different actionable feedback', async () => {
  const offline = client(async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(offline('/auth/admin', 'POST'), /无法连接 API 服务/);
  const timeout = client(async () => { throw new DOMException('Timeout', 'TimeoutError'); });
  await assert.rejects(timeout('/auth/admin', 'POST'), /请求超时/);
});
test('HTML instead of JSON and server failures produce readable messages', async () => {
  const html = client(async () => new Response('<html>wrong server</html>'));
  await assert.rejects(html('/auth/admin', 'POST'), /API 返回了异常内容/);
  const error = client(async () => Response.json({}, { status: 500 }));
  await assert.rejects(error('/admin/overview'), /服务器暂时无法处理请求/);
});
