// Read-only checks plus an isolated development account. --real explicitly allows one billed generation.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const env = Object.fromEntries((await readFile('.env', 'utf8')).split(/\r?\n/).filter(line => line && !line.startsWith('#')).map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
const base = env.PUBLIC_API_URL || 'http://localhost:3000';
async function req(path, method = 'GET', data, token, expected = 200) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}) });
  const body = await res.json();
  assert.equal(res.status, expected, `${method} ${path}: ${body.message || 'unexpected status'}`); return body;
}
await req('/health');
await req('/me', 'GET', null, null, 401);
const account = await req('/auth/demo', 'POST', { deviceId: 'lumen-smoke-device' }, null, 201);
const token = account.token;
await req('/admin/users', 'GET', null, token, 403);
const admin = await req('/auth/admin', 'POST', { username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD }, null, 201);
const plans = await req('/packages');
const order = await req('/orders', 'POST', { packageId: plans[0].id }, token, 201);
const before = await req('/me', 'GET', null, token);
await Promise.all(Array.from({ length: 3 }, () => req(`/orders/${order.id}/mock-pay`, 'POST', {}, token, 201)));
const after = await req('/me', 'GET', null, token);
assert.equal(after.account.available - before.account.available, order.points);
console.log('PASS: health, login, access isolation, mock recharge idempotency');
const real = (await req('/admin/models', 'GET', null, admin.token)).find(model => model.mode === 'real');
let task;
if (process.argv.includes('--real')) {
  assert.ok(real, 'No configured real model');
  task = await req('/tasks', 'POST', { requestId: randomUUID(), modelId: real.id, quotedPricePoints: real.pricePoints, prompt: 'A minimal sculptural emerald metal torus floating above a dark slate plinth, cinematic rim lighting, black background, high-end product photography, no text, no watermark.', size: '1024x1024', quantity: 1, referenceIds: [] }, token, 201);
  console.log(`Real generation submitted. Task ${task.id}`);
  for (let i = 0; i < 90; i++) {
    await new Promise(resolve => setTimeout(resolve, 4000));
    task = await req(`/tasks/${task.id}`, 'GET', null, token);
    if (!['queued', 'running'].includes(task.status)) break;
    if (i % 10 === 0) console.log('Waiting for real image generation...');
  }
  console.log(`Real generation result: ${task.status}; charged=${task.charged}; outputs=${task.outputs.length}${task.error ? '; ' + task.error : ''}`);
  if (task.status === 'succeeded') {
    const result = await fetch(task.outputs[0].url); assert.equal(result.status, 200); assert.equal(result.headers.get('content-type'), 'image/png');
    await mkdir('.local', { recursive: true });
    await writeFile('.local/live-generation.png', Buffer.from(await result.arrayBuffer()));
    console.log('PASS: real image generated, stored, and authenticated download works');
  }
}
await mkdir('.local', { recursive: true });
await writeFile('.local/smoke-result.json', JSON.stringify({ timestamp: new Date().toISOString(), realTask: task ? { id: task.id, status: task.status, charged: task.charged, error: task.error } : null }, null, 2));
