// Read-only integration checks. Does not create users, orders or generation requests.
import { config } from 'dotenv';
import assert from 'node:assert/strict';
config({ quiet: true });
const base = process.env.PUBLIC_API_URL || 'http://localhost:3001';
async function get(path, token, status = 200) {
  const response = await fetch(base + '/api' + path, { headers: token ? { Authorization: 'Bearer ' + token } : {}, signal: AbortSignal.timeout(10000) });
  assert.equal(response.status, status, path);
  return response.json();
}
const health = await get('/health');
assert.equal(health.ok, true);
assert.equal(health.app, '辉图AI');
const settings = await get('/config');
assert.equal(settings.paymentMode, 'disabled');
assert.equal(settings.videoEnabled, false);
assert.ok(!('demoAuth' in settings));
const models = await get('/models');
assert.ok(Array.isArray(models));
await get('/me', undefined, 401);
const response = await fetch(base + '/api/auth/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD }), signal: AbortSignal.timeout(10000) });
assert.equal(response.status, 201);
const admin = await response.json();
const configs = await get('/admin/models', admin.token);
assert.ok(configs.every(model => !model.enabled || model.mode === 'real' && model.hasKey));
assert.ok(models.every(model => configs.some(config => config.id === model.id && config.mode === 'real' && config.enabled && config.hasKey)));
assert.ok(!(await get('/admin/orders', admin.token)).some(order => order.channel === 'mock'));
assert.ok(!(await get('/admin/tasks', admin.token)).some(task => task.isDemo));
console.log('PASS: API health, real model configuration, authentication and removal of simulated business records. No generation submitted.');
