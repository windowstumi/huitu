// Explicit paid integration test: creates one image using a previously generated reference.
import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const base = 'http://localhost:3000/api';
async function req(path, token, body) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await r.json(); if (!r.ok) throw new Error(data.message); return data;
}
const auth = await req('/auth/demo', '', { deviceId: 'lumen-smoke-device' });
const models = await req('/models', auth.token);
const model = models.find(m => !m.isDemo);
const form = new FormData(); form.set('file', new Blob([await readFile('.local/live-generation.png')], { type: 'image/png' }), 'reference.png');
const uploaded = await fetch(base + '/media', { method: 'POST', headers: { Authorization: `Bearer ${auth.token}` }, body: form });
const media = await uploaded.json(); if (!uploaded.ok) throw new Error(media.message);
console.log('Reference uploaded successfully');
let task = await req('/tasks', auth.token, { requestId: randomUUID(), modelId: model.id, quotedPricePoints: model.pricePoints, prompt: 'Keep the sculptural floating ring and the dark stone pedestal. Change the ring material from green metal to polished copper with warm orange lighting. No text.', size: '1024x1024', quantity: 1, referenceIds: [media.id] });
for (let i = 0; i < 90; i++) {
  await new Promise(resolve => setTimeout(resolve, 4000)); task = await req(`/tasks/${task.id}`, auth.token);
  if (!['queued','running'].includes(task.status)) break;
  if (i % 10 === 0) console.log('Waiting for reference image generation...');
}
console.log(`Reference test: ${task.status}; outputs=${task.outputs.length}; charged=${task.charged}; error=${task.error || 'none'}`);
if (task.outputs[0]) {
  const response = await fetch(task.outputs[0].url); if (!response.ok) throw new Error('Cannot download result');
  await writeFile('.local/reference-generation.png', Buffer.from(await response.arrayBuffer()));
}
await writeFile('.local/reference-test.json', JSON.stringify({ taskId: task.id, status: task.status, charged: task.charged, error: task.error }, null, 2));
