import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Store, newRow, encrypt } from '../src/store';
import { Account, User, Task, Model, Ledger, Package } from '../src/entities';
import { reserveTask, settleTask } from '../src/billing';
import { isPublicIp } from '../src/provider';

async function fixture(available = 100) {
  const db = new Store(':memory:'); await db.init();
  const user = newRow({ openid: `test:${randomUUID()}`, nickname: 'test' });
  await db.repo(User).save(user);
  await db.repo(Account).save(newRow({ userId: user.id, available, frozen: 0 }));
  const model = await db.repo(Model).save(newRow({ name: 'Test model', providerModel: 'test-image', kind: 'image', mode: 'real', enabled: true, encryptedKey: encrypt('test-only-key'), baseUrl: 'https://example.com/v1', pricePoints: 10, costFen: 4, sizes: ['1024x1024'] }));
  const input = (quantity = 1) => ({ requestId: randomUUID(), modelId: model.id, prompt: 'test prompt', size: '1024x1024', quantity, referenceIds: [], quotedPricePoints: 10 });
  return { db, user, input, account: () => db.repo(Account).findOneByOrFail({ userId: user.id }) };
}
test('20 concurrent reservations cannot overspend; rejected requests create no task', async () => {
  const f = await fixture();
  try {
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => reserveTask(f.user.id, f.input(), f.db)));
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 10);
    assert.equal(await f.db.repo(Task).count(), 10);
    const account = await f.account(); assert.equal(account.available, 0); assert.equal(account.frozen, 100);
  } finally { await f.db.db.destroy(); }
});
test('duplicate submissions and settlements are idempotent', async () => {
  const f = await fixture();
  try {
    const input = f.input(2);
    const [a,b] = await Promise.all([reserveTask(f.user.id, input, f.db), reserveTask(f.user.id, input, f.db)]);
    assert.equal(a.id, b.id); assert.equal((await f.account()).frozen, 20);
    await Promise.all([settleTask(a.id, ['one','two'], null, f.db), settleTask(a.id, ['one','two'], null, f.db)]);
    assert.equal((await f.account()).available, 80); assert.equal((await f.account()).frozen, 0);
    assert.equal(await f.db.repo(Ledger).countBy({ kind: 'settle' }), 1);
  } finally { await f.db.db.destroy(); }
});
test('partial success only charges returned images and failure releases all points', async () => {
  const f = await fixture();
  try {
    const first = await reserveTask(f.user.id, f.input(4), f.db);
    await settleTask(first.id, ['image'], null, f.db);
    assert.equal((await f.account()).available, 90); assert.equal((await f.account()).frozen, 0);
    const second = await reserveTask(f.user.id, f.input(2), f.db);
    await settleTask(second.id, [], 'Rejected without generation', f.db);
    assert.equal((await f.account()).available, 90); assert.equal((await f.account()).frozen, 0);
  } finally { await f.db.db.destroy(); }
});
test('unconfigured or legacy demo models cannot reserve points', async () => {
  const f = await fixture();
  try {
    const model = (await f.db.repo(Model).find())[0];
    await f.db.repo(Model).update(model.id, { mode: 'mock' });
    await assert.rejects(reserveTask(f.user.id, f.input(), f.db), /真实 API/);
    await f.db.repo(Model).update(model.id, { mode: 'real', encryptedKey: '' });
    await assert.rejects(reserveTask(f.user.id, f.input(), f.db), /真实 API/);
    assert.equal((await f.account()).available, 100);
    assert.equal(await f.db.repo(Task).count(), 0);
  } finally { await f.db.db.destroy(); }
});

test('new databases contain no fabricated models or packages', async () => {
  const db = new Store(':memory:');
  try {
    await db.init();
    assert.equal(await db.repo(Model).count(), 0);
    assert.equal(await db.repo(Package).count(), 0);
  } finally { await db.db.destroy(); }
});

test('stale quote and another user’s reference are rejected before freezing', async () => {
  const f = await fixture();
  try {
    await assert.rejects(reserveTask(f.user.id, { ...f.input(), quotedPricePoints: 9 }, f.db));
    await assert.rejects(reserveTask(f.user.id, { ...f.input(), referenceIds: [randomUUID()] }, f.db));
    assert.equal((await f.account()).available, 100); assert.equal(await f.db.repo(Task).count(), 0);
  } finally { await f.db.db.destroy(); }
});
test('private network addresses are blocked for supplier and result URLs', () => {
  for (const ip of ['127.0.0.1','10.1.2.3','172.16.0.1','192.168.2.1','169.254.169.254','100.64.1.1','::1','::ffff:127.0.0.1','fd00::1']) assert.equal(isPublicIp(ip), false, ip);
  assert.equal(isPublicIp('8.8.8.8'), true);
});
