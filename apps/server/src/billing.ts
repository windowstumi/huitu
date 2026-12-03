import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { store, newRow, Store } from './store';
import { Task, Model, Media, Order, Package } from './entities';
import { cfg } from './config';
import { mediaUrl } from './media';
export function taskView(task: any) {
  return { id: task.id, prompt: task.prompt, size: task.size, quantity: task.quantity, status: task.status, reserved: task.reserved, charged: task.charged, createdAt: task.createdAt, updatedAt: task.updatedAt, error: task.error, modelName: task.snapshot.name, isDemo: task.snapshot.mode === 'mock', outputs: (task.outputs || []).map((id: string) => ({ id, url: mediaUrl(id) })) };
}
export async function reserveTask(userId: string, input: any, db: Store = store) {
  return db.atomic(async em => {
    const previous = await em.getRepository(Task).findOneBy({ id: input.requestId });
    if (previous) {
      if (previous.userId !== userId) throw new ConflictException('请求编号已使用');
      return previous;
    }
    const model = await em.getRepository(Model).findOneBy({ id: input.modelId, enabled: true, kind: 'image' });
    if (!model) throw new BadRequestException('模型不可用');
    if (input.quotedPricePoints !== model.pricePoints) throw new ConflictException('模型价格已更新，请刷新后重新确认费用');
    if (!model.sizes.includes(input.size)) throw new BadRequestException('此模型不支持所选尺寸');
    for (const id of input.referenceIds) if (!await em.getRepository(Media).findOneBy({ id, userId })) throw new BadRequestException('参考图不存在或无权使用');
    const total = model.pricePoints * input.quantity;
    const account = await db.account(em, userId);
    if (account.available < total) throw new BadRequestException('算力点不足，请先充值');
    account.available -= total; account.frozen += total;
    const task = newRow({ id: input.requestId, userId, modelId: model.id, prompt: input.prompt, size: input.size, quantity: input.quantity, referenceIds: input.referenceIds, status: 'queued', reserved: total, charged: 0, outputs: [], updatedAt: new Date().toISOString(), snapshot: { name: model.name, providerModel: model.providerModel, mode: model.mode, baseUrl: model.baseUrl, pricePoints: model.pricePoints, costFen: model.costFen } });
    await em.getRepository(Task).save(task);
    await db.ledger(em, account, 'freeze', -total, task.id, `生成任务预占 ${total} 点`);
    return task;
  });
}
export async function settleTask(taskId: string, outputIds: string[], failure: string | null, db: Store = store) {
  return db.atomic(async em => {
    const task = await db.locked(em, Task, { id: taskId });
    if (!task || ['succeeded', 'failed', 'cancelled'].includes(task.status)) return task;
    if (outputIds.length > task.quantity) throw new Error('Output count exceeds reservation');
    const account = await db.account(em, task.userId);
    const charge = outputIds.length * task.snapshot.pricePoints;
    if (account.frozen < task.reserved || charge > task.reserved) throw new Error('Invalid reservation');
    account.frozen -= task.reserved; account.available += task.reserved - charge;
    task.status = failure ? 'failed' : 'succeeded'; task.outputs = outputIds; task.charged = charge;
    task.costFen = outputIds.length * task.snapshot.costFen;
    task.error = failure || (outputIds.length < task.quantity ? '上游返回部分图片，已按实际张数扣点并释放差额' : ''); task.updatedAt = new Date().toISOString();
    await em.getRepository(Task).save(task);
    await db.ledger(em, account, failure ? 'release' : 'settle', task.reserved - charge, task.id, failure ? '任务失败，已释放冻结算力' : `按实际 ${outputIds.length} 张结算 ${charge} 点，退回 ${task.reserved - charge} 点`);
    return task;
  });
}
export async function createOrder(userId: string, packageId: string) {
  const plan = await store.repo(Package).findOneBy({ id: packageId, enabled: true });
  if (!plan) throw new NotFoundException('套餐不存在');
  if (cfg.payment !== 'mock' || cfg.production) throw new BadRequestException('正式支付尚未开通，当前无法购买');
  const order = newRow({ userId, packageId, amountFen: plan.amountFen, points: plan.points, status: 'pending', channel: 'mock', expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
  return store.atomic(em => em.getRepository(Order).save(order));
}
export async function payMock(orderId: string, userId: string, db: Store = store) {
  if (cfg.payment !== 'mock' || cfg.production) throw new BadRequestException('模拟支付已关闭');
  return db.atomic(async em => {
    const order = await db.locked(em, Order, { id: orderId, userId });
    if (!order || order.channel !== 'mock') throw new NotFoundException('模拟订单不存在');
    if (order.status === 'paid') return order;
    if (order.expiresAt < new Date().toISOString()) throw new BadRequestException('订单已过期，请重新下单');
    if (order.status !== 'pending') throw new BadRequestException('订单状态不可支付');
    const account = await db.account(em, userId);
    account.available += order.points;
    order.status = 'paid'; order.paidAt = new Date().toISOString();
    await em.getRepository(Order).save(order);
    await db.ledger(em, account, 'recharge', order.points, order.id, `开发模拟充值 +${order.points} 点（未实际付款）`);
    return order;
  });
}
