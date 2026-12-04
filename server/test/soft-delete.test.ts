import 'reflect-metadata';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import jwt from 'jsonwebtoken';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiController } from '../src/controller';
import { AuthGuard, session } from '../src/auth';
import { Store, store, newRow } from '../src/store';
import { Account, Ledger, Media, Task, User } from '../src/entities';
import { reserveTask, settleTask } from '../src/billing';
import { cfg } from '../src/config';

@Module({ controllers: [ApiController] })
class TestModule {}

test('soft deletion is owner-only, hides user records and retains images, billing and admin status', async () => {
  const db = new Store(':memory:');
  await db.init();
  const original = store.db;
  store.db = db.db;
  mock.method(fs, 'appendFileSync', () => undefined);
  mock.method(console, 'log', () => undefined);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.useGlobalGuards(new AuthGuard());
  await app.listen(0, '127.0.0.1');
  try {
    const owner = await db.repo(User).save(newRow({ openid: 'test-owner', role: 'user' }));
    const other = await db.repo(User).save(newRow({ openid: 'test-other', role: 'user' }));
    const admin = await db.repo(User).findOneByOrFail({ role: 'admin' });
    const account = await db.repo(Account).save(newRow({ userId: owner.id, available: 80, frozen: 20 }));
    const media = await db.repo(Media).save(newRow({ userId: owner.id, kind: 'output', filename: 'retained.png', mime: 'image/png' }));
    const snapshot = { name: 'Test model', pricePoints: 10, costFen: 4 };
    const kept = await db.repo(Task).save(newRow({ userId: owner.id, status: 'failed', snapshot, outputs: [], createdAt: '2098-01-01T00:00:00Z', updatedAt: '2098-01-01T00:00:00Z' }));
    const work = await db.repo(Task).save(newRow({ userId: owner.id, status: 'succeeded', snapshot, outputs: [media.id], charged: 10, reserved: 10, costFen: 4, createdAt: '2098-01-02T00:00:00Z', updatedAt: '2098-01-02T00:00:00Z' }));
    const tokens = { owner: session(owner).token, other: session(other).token, admin: session(admin).token,
      legacy: jwt.sign({ sub: owner.id }, cfg.jwt, { issuer: 'lumen', expiresIn: '1h' }) };
    assert.equal((jwt.decode(tokens.owner) as jwt.JwtPayload).iss, 'huituai');
    const base = await app.getUrl();
    const call = (path: string, who?: keyof typeof tokens, method = 'GET') => fetch(base + '/api' + path, {
      method, headers: who ? { Authorization: `Bearer ${tokens[who]}` } : {}, signal: AbortSignal.timeout(5000),
    });
    assert.equal((await call('/me', 'legacy')).status, 200);
    assert.equal((await call(`/tasks/${work.id}`, undefined, 'DELETE')).status, 401);
    assert.equal((await call(`/tasks/${work.id}`, 'other', 'DELETE')).status, 404);
    assert.equal((await call('/admin/tasks', 'owner')).status, 403);
    const before = await (await call(`/tasks/${work.id}`, 'owner')).json();
    assert.equal(before.recordStatus, 'normal');
    const deletedResponse = await call(`/tasks/${work.id}`, 'owner', 'DELETE');
    assert.equal(deletedResponse.status, 200);
    const deleted = await deletedResponse.json();
    assert.equal(deleted.recordStatus, 'deleted');
    assert.ok(Date.parse(deleted.deletedAt));
    const again = await (await call(`/tasks/${work.id}`, 'owner', 'DELETE')).json();
    assert.equal(again.deletedAt, deleted.deletedAt);
    assert.equal((await call(`/tasks/${work.id}`, 'owner')).status, 404);
    const visible = await (await call('/tasks?pageSize=1', 'owner')).json();
    assert.deepEqual(visible.map((t: any) => t.id), [kept.id]);
    const adminRows = await (await call('/admin/tasks', 'admin')).json();
    assert.equal(adminRows.find((t: any) => t.id === work.id).recordStatus, 'deleted');
    const detailResponse = await call(`/admin/tasks/${work.id}`, 'admin');
    assert.equal(detailResponse.status, 200);
    const detail = await detailResponse.json();
    assert.equal(detail.status, 'succeeded');
    assert.equal(detail.deletedAt, deleted.deletedAt);
    assert.equal(detail.outputs[0].id, media.id);
    assert.ok(detail.outputs[0].url.includes(`/media/${media.id}/file`));
    assert.equal(detail.charged, 10);
    assert.equal(detail.estimatedCostFen, 4);
    assert.equal(await db.repo(Task).count(), 2);
    assert.deepEqual(await db.repo(Media).findOneByOrFail({ id: media.id }), media);
    assert.deepEqual(await db.repo(Account).findOneByOrFail({ id: account.id }), account);
    assert.equal(await db.repo(Ledger).count(), 0);
    await assert.rejects(reserveTask(owner.id, { requestId: work.id }, db), /已删除/);

    const running = await db.repo(Task).save(newRow({ userId: owner.id, status: 'running', snapshot, outputs: [], quantity: 2, reserved: 20 }));
    assert.equal((await call(`/tasks/${running.id}`, 'owner', 'DELETE')).status, 200);
    const runningDeletedAt = (await db.repo(Task).findOneByOrFail({ id: running.id })).deletedAt;
    assert.equal((await db.repo(Account).findOneByOrFail({ id: account.id })).frozen, 20);
    await settleTask(running.id, [media.id], null, db);
    const settled = await db.repo(Task).findOneByOrFail({ id: running.id });
    assert.equal(settled.status, 'succeeded');
    assert.equal(settled.deletedAt, runningDeletedAt);
    assert.equal(settled.charged, 10);
    assert.equal((await db.repo(Account).findOneByOrFail({ id: account.id })).frozen, 0);
    assert.equal((await db.repo(Account).findOneByOrFail({ id: account.id })).available, 90);
    assert.equal((await call(`/tasks/${running.id}`, 'owner')).status, 404);
  } finally {
    await app.close();
    store.db = original;
    await db.db.destroy();
    mock.restoreAll();
  }
});
