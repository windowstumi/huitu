import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiController } from '../src/controller';
import { Store, store, newRow } from '../src/store';
import { Audit, Package, User, Task } from '../src/entities';

test('packages are configured through the API with validation and audit records', async () => {
  const db = new Store(':memory:');
  await db.init();
  const original = store.db;
  store.db = db.db;
  try {
    const controller = new ApiController();
    const admin = await db.repo(User).findOneByOrFail({ role: 'admin' });
    const input = { name: 'Configured package', amountFen: 200, points: 200, enabled: true, sort: 1 };
    await assert.rejects(controller.addPackage({ user: admin }, { ...input, points: 999 }));
    assert.equal(await db.repo(Package).count(), 0);
    const plan = await controller.addPackage({ user: admin }, input);
    assert.equal((await controller.packages())[0].id, plan.id);
    await controller.patchPackage({ user: admin }, plan.id, { ...input, enabled: false });
    assert.deepEqual(await controller.packages(), []);
    assert.equal(await db.repo(Audit).countBy({ action: 'package.save' }), 2);
    assert.throws(() => controller.newOrder(), /在线支付尚未接入/);
  } finally {
    store.db = original;
    await db.db.destroy();
  }
});

test('admin task details include the persisted failure when detailed logs are absent', async () => {
  const db = new Store(':memory:');
  await db.init();
  const original = store.db;
  store.db = db.db;
  try {
    const task = await db.repo(Task).save(newRow({ status: 'verifying', error: '上游请求中断', snapshot: { name: 'Configured model' }, outputs: [], updatedAt: '2098-01-01T00:00:00Z', createdAt: '2098-01-01T00:00:00Z' }));
    const detail = await new ApiController().adminTask(task.id);
    assert.equal(detail.error, '上游请求中断');
    assert.equal(detail.status, 'verifying');
    assert.deepEqual(detail.logs, []);
  } finally { store.db = original; await db.db.destroy(); }
});
