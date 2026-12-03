import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { store } from './store';
import { Task, Model } from './entities';
import { cfg } from './config';
import { generate, ProviderError } from './provider';
import { saveMedia } from './media';
import { settleTask } from './billing';
@Injectable()
export class Worker implements OnModuleInit, OnModuleDestroy {
  private running = 0; private ticking = false; private timer?: ReturnType<typeof setInterval>;
  async onModuleInit() {
    // A restart does not establish whether an in-flight provider request was charged.
    await store.atomic(em => em.getRepository(Task).createQueryBuilder().update().set({ status: 'verifying', error: '服务重启时任务尚未结束，需管理员核实上游结果', updatedAt: new Date().toISOString() }).where('status = :status', { status: 'running' }).execute());
    this.timer = setInterval(() => void this.tick().catch(() => console.error('Worker tick failed')), 1000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  private async tick() {
    if (this.ticking || this.running >= cfg.concurrency) return;
    this.ticking = true;
    try {
      const tasks = await store.repo(Task).find({ where: { status: 'queued' }, order: { createdAt: 'ASC' }, take: cfg.concurrency - this.running });
      for (const task of tasks) {
        const claim = await store.atomic(async em => em.getRepository(Task).createQueryBuilder().update().set({ status: 'running', updatedAt: new Date().toISOString() }).where('id = :id AND status = :status', { id: task.id, status: 'queued' }).execute());
        if (claim.affected !== 1) continue;
        this.running++; void this.run(task).catch(() => console.error('Task recovery requires administrator review:', task.id)).finally(() => this.running--);
      }
    } finally { this.ticking = false; }
  }
  private async run(task: any) {
    let received = false;
    try {
      const model = await store.repo(Model).findOneBy({ id: task.modelId });
      if (!model) throw new ProviderError('模型配置不存在');
      const buffers = await generate(task, model); received = true;
      const ids: string[] = [];
      for (const buffer of buffers) ids.push((await saveMedia(task.userId, buffer, 'output')).id);
      await settleTask(task.id, ids, null);
    } catch (error) {
      const uncertain = received || !(error instanceof ProviderError) || error.uncertain;
      const message = error instanceof ProviderError ? error.message : '处理异常，结果与费用待管理员核实';
      if (uncertain) await store.atomic(async em => em.getRepository(Task).update({ id: task.id, status: 'running' }, { status: 'verifying', error: message, updatedAt: new Date().toISOString() }));
      else await settleTask(task.id, [], message);
    }
  }
}
