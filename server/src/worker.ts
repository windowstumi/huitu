import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { store } from './store';
import { Task, Model } from './entities';
import { cfg } from './config';
import { generate, ProviderError } from './provider';
import { saveMedia } from './media';
import { settleTask } from './billing';
import { errorDetails, logEvent } from './logging';
@Injectable()
export class Worker implements OnModuleInit, OnModuleDestroy {
  private running = 0; private ticking = false; private timer?: ReturnType<typeof setInterval>;
  async onModuleInit() {
    // A restart does not establish whether an in-flight provider request was charged.
    const recovery = await store.atomic(em => em.getRepository(Task).createQueryBuilder().update().set({ status: 'verifying', error: '服务重启时任务尚未结束，需管理员核实上游结果', updatedAt: new Date().toISOString() }).where('status = :status', { status: 'running' }).execute());
    if (recovery.affected) logEvent('warn', 'worker.tasks_recovered', { count: recovery.affected });
    this.timer = setInterval(() => void this.tick().catch(error => logEvent('error', 'worker.tick_failed', { error: errorDetails(error) })), 1000);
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
        this.running++; void this.run(task).catch(error => logEvent('error', 'task.recovery_failed', { taskId: task.id, error: errorDetails(error) })).finally(() => this.running--);
      }
    } finally { this.ticking = false; }
  }
  private async run(task: any) {
    let received = false;
    const startedAt = Date.now();
    let stage = 'load_model';
    logEvent('info', 'task.started', { taskId: task.id, modelId: task.modelId, reserved: task.reserved });
    try {
      const model = await store.repo(Model).findOneBy({ id: task.modelId });
      if (!model) throw new ProviderError('模型配置不存在');
      stage = 'provider';
      const buffers = await generate(task, model); received = true;
      stage = 'save_images';
      logEvent('info', 'task.images_received', { taskId: task.id, count: buffers.length });
      const ids: string[] = [];
      for (const buffer of buffers) ids.push((await saveMedia(task.userId, buffer, 'output')).id);
      stage = 'settlement';
      await settleTask(task.id, ids, null);
      logEvent('info', 'task.completed', { taskId: task.id, outputCount: ids.length, elapsedMs: Date.now() - startedAt });
    } catch (error) {
      const uncertain = received || !(error instanceof ProviderError) || error.uncertain;
      const message = error instanceof ProviderError ? error.message : '处理异常，结果与费用待管理员核实';
      logEvent('error', 'task.failed', { taskId: task.id, stage, uncertain, elapsedMs: Date.now() - startedAt, error: error instanceof ProviderError ? { name: error.name, message: error.message } : errorDetails(error) });
      if (uncertain) await store.atomic(async em => em.getRepository(Task).update({ id: task.id, status: 'running' }, { status: 'verifying', error: message, updatedAt: new Date().toISOString() }));
      else await settleTask(task.id, [], message);
    }
  }
}
