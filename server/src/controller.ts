import { Body, Controller, Delete, Get, Post, Patch, Param, Query, Req, Res, UploadedFile, UseInterceptors, BadRequestException, UnauthorizedException, NotFoundException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { compare } from 'bcryptjs';
import type { Response } from 'express';
import { z } from 'zod';
import { resolve } from 'node:path';
import { cfg } from './config';
import { store, newRow, encrypt } from './store';
import { User, Account, Model, Package, Ledger, Task, Order, Audit, Media } from './entities';
import { Public, Admin, session, findOrCreate } from './auth';
import { saveMedia, mediaUrl, validateMediaSignature } from './media';
import { reserveTask, taskView, settleTask } from './billing';
import { validateExternalUrl } from './provider';
import { normalizeProviderBaseUrl } from './provider-url';
import { logEvent, readTaskLogs } from './logging';
import { networkSettings, saveNetworkSettings, testNetworkConnection } from './network';
const parse = <T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> => schema.parse(value);
const idSchema = z.string().uuid();
const taskSchema = z.object({ requestId: idSchema, modelId: idSchema, quotedPricePoints: z.number().int().positive(), prompt: z.string().trim().min(2).max(4000), size: z.enum(['1024x1024', '1536x1024', '1024x1536']), quantity: z.number().int().min(1).max(4), referenceIds: z.array(idSchema).max(1).default([]) });
const modelSchema = z.object({ name: z.string().trim().min(1).max(80), providerModel: z.string().min(1).max(100), enabled: z.boolean(), mode: z.literal('real').default('real'), baseUrl: z.string().url().max(300), apiKey: z.string().max(300).optional(), pricePoints: z.number().int().positive().max(100000), costFen: z.number().int().nonnegative().max(100000), sizes: z.array(z.enum(['1024x1024', '1536x1024', '1024x1536'])).min(1).max(3), description: z.string().max(200).default('') }).refine(v => v.pricePoints > v.costFen, { message: '售价必须高于已知成本（1 点 = 0.01 元）', path: ['pricePoints'] });
function modelView(m: any, admin = false) {
  const { encryptedKey, ...rest } = m;
  if (admin) return { ...rest, hasKey: !!encryptedKey };
  return { id: m.id, name: m.name, kind: m.kind, pricePoints: m.pricePoints, sizes: m.sizes, description: m.description };
}
const pagination = (q: any) => {
  const p = parse(z.object({ page: z.coerce.number().int().min(1).max(10000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(30) }), q);
  return { skip: (p.page - 1) * p.pageSize, take: p.pageSize, order: { createdAt: 'DESC' as const } };
};
@Controller('api')
export class ApiController {
  @Admin() @Get('admin/network') network() { return networkSettings(); }
  @Admin() @Patch('admin/network') updateNetwork(@Req() req: any, @Body() body: unknown) {
    const input = parse(z.object({ mode: z.enum(['direct', 'proxy']), proxyUrl: z.string().trim().max(300).default('') }), body);
    return saveNetworkSettings(req.user.id, input.mode, input.proxyUrl);
  }
  @Admin() @Post('admin/network/test') testNetwork(@Body() body: unknown) {
    const { modelId } = parse(z.object({ modelId: idSchema }), body);
    return testNetworkConnection(modelId);
  }
  @Public() @Get('health') health() { return { ok: true, app: '辉图AI' }; }
  @Public() @Get('config') config() { return { wechatLoginEnabled: !!cfg.appId && !!cfg.appSecret, paymentMode: 'disabled', videoEnabled: false, pointsPerYuan: 100, referenceLimit: 1, maxConcurrent: cfg.concurrency }; }
  @Public() @Get('models') async models() { return (await store.repo(Model).find({ where: { enabled: true, mode: 'real' } })).filter(m => !!m.encryptedKey).map(m => modelView(m)); }
  @Public() @Get('packages') packages() { return store.repo(Package).find({ where: { enabled: true }, order: { sort: 'ASC' } }); }

  @Public() @Post('auth/wechat') async wechat(@Body() body: unknown) {
    const { code } = parse(z.object({ code: z.string().min(1).max(200) }), body);
    if (!cfg.appId || !cfg.appSecret) throw new BadRequestException('微信登录尚未配置，请联系管理员');
    let result: any;
    try {
      const response = await fetch(`https://api.weixin.qq.com/sns/jscode2session?${new URLSearchParams({ appid: cfg.appId, secret: cfg.appSecret, js_code: code, grant_type: 'authorization_code' })}`, { signal: AbortSignal.timeout(15000) });
      result = await response.json();
    } catch { throw new BadRequestException('微信服务暂不可用，请稍后重试'); }
    if (!result.openid || result.errcode) throw new UnauthorizedException('微信登录失败，请重试');
    return findOrCreate(`wx:${result.openid}`, '微信用户');
  }
  @Public() @Post('auth/admin') async adminLogin(@Body() body: unknown) {
    const input = parse(z.object({ username: z.string().max(80), password: z.string().max(200) }), body);
    const user = await store.repo(User).findOneBy({ openid: `admin:${input.username}`, role: 'admin' });
    if (!user || user.disabled || !await compare(input.password, user.passwordHash)) throw new UnauthorizedException('账号或密码错误');
    return session(user);
  }
  @Get('me') async me(@Req() req: any) { return { id: req.user.id, nickname: req.user.nickname, role: req.user.role, account: await store.repo(Account).findOneBy({ userId: req.user.id }) }; }
  @Get('ledger') ledger(@Req() req: any, @Query() query: any) { return store.repo(Ledger).find({ where: { userId: req.user.id }, ...pagination(query) }); }
  @Get('orders') orders(@Req() req: any, @Query() query: any) { return store.repo(Order).find({ where: { userId: req.user.id }, ...pagination(query) }); }
  @Post('orders') newOrder() { throw new BadRequestException('在线支付尚未接入，暂不支持购买'); }
  @Post('media') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } })) async upload(@Req() req: any, @UploadedFile() file: Express.Multer.File) {
    if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) throw new BadRequestException('请上传 PNG、JPEG 或 WebP 图片，最大 10MB');
    return saveMedia(req.user.id, file.buffer, 'reference');
  }
  @Public() @Get('media/:id/file') async file(@Param('id') id: string, @Query('expires') expires: string, @Query('sig') sig: string, @Res() res: Response) {
    parse(idSchema, id); validateMediaSignature(id, expires, sig);
    const media = await store.repo(Media).findOneBy({ id });
    if (!media) throw new NotFoundException('文件不存在');
    res.setHeader('Content-Type', media.mime); res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', `inline; filename="huituai-${id}.png"`);
    res.sendFile(resolve(cfg.storage, media.filename), { dotfiles: 'allow' });
  }
  @Get('tasks') async tasks(@Req() req: any, @Query() query: any) { return (await store.repo(Task).find({ where: { userId: req.user.id, deletedAt: '' }, ...pagination(query) })).map(taskView); }
  @Get('tasks/:id') async task(@Req() req: any, @Param('id') id: string) {
    const task = await store.repo(Task).findOneBy({ id: parse(idSchema, id), userId: req.user.id, deletedAt: '' });
    if (!task) throw new NotFoundException('任务不存在'); return taskView(task);
  }
  @Post('tasks') async createTask(@Req() req: any, @Body() body: unknown) { return taskView(await reserveTask(req.user.id, parse(taskSchema, body))); }
  @Delete('tasks/:id') async deleteTask(@Req() req: any, @Param('id') id: string) {
    parse(idSchema, id);
    return store.atomic(async em => {
      const task = await store.locked(em, Task, { id, userId: req.user.id });
      if (!task) throw new NotFoundException('作品不存在');
      if (!task.deletedAt) {
        task.deletedAt = new Date().toISOString();
        await em.getRepository(Task).update(id, { deletedAt: task.deletedAt });
        logEvent('info', 'task.deleted', { taskId: id, userId: req.user.id, deletedAt: task.deletedAt });
      }
      return { id, deletedAt: task.deletedAt, recordStatus: 'deleted' };
    });
  }

  @Admin() @Get('admin/overview') async overview() {
    const tasks = await store.repo(Task).find();
    const orders = await store.repo(Order).find({ where: { status: 'paid' } });
    const models = await store.repo(Model).find({ where: { mode: 'real' } });
    return { pointsPerYuan: 100, modelPricing: models.map(m => ({ id: m.id, name: m.name, pricePoints: m.pricePoints, costFen: m.costFen })), users: await store.repo(User).countBy({ role: 'user' }), taskCount: tasks.length, completed: tasks.filter(t => t.status === 'succeeded').length, pending: tasks.filter(t => ['queued', 'running', 'verifying'].includes(t.status)).length, realRevenueFen: orders.reduce((sum, o) => sum + o.amountFen, 0), estimatedCostFen: tasks.reduce((sum, t) => sum + t.costFen, 0), consumedPoints: tasks.reduce((sum, t) => sum + t.charged, 0) };
  }
  @Admin() @Get('admin/users') async users(@Query() q: any) {
    const users = await store.repo(User).find({ where: { role: 'user' }, ...pagination(q) });
    return Promise.all(users.map(async u => ({ id: u.id, nickname: u.nickname, disabled: u.disabled, createdAt: u.createdAt, account: await store.repo(Account).findOneBy({ userId: u.id }) })));
  }
  @Admin() @Patch('admin/users/:id') async updateUser(@Req() req: any, @Param('id') id: string, @Body() body: unknown) {
    const { disabled } = parse(z.object({ disabled: z.boolean() }), body); parse(idSchema, id);
    return store.atomic(async em => {
      const user = await em.getRepository(User).findOneBy({ id, role: 'user' }); if (!user) throw new NotFoundException();
      await em.getRepository(User).update(id, { disabled });
      await em.getRepository(Audit).save(newRow({ adminId: req.user.id, action: 'user.status', targetId: id, details: { disabled } })); return { ok: true };
    });
  }
  @Admin() @Post('admin/users/:id/adjust') async adjust(@Req() req: any, @Param('id') id: string, @Body() body: unknown) {
    parse(idSchema, id);
    const input = parse(z.object({ amount: z.number().int().min(-100000).max(100000).refine(v => v !== 0), reason: z.string().trim().min(3).max(200) }), body);
    return store.atomic(async em => {
      const account = await store.account(em, id);
      if (account.available + input.amount < 0) throw new BadRequestException('可用余额不能为负数');
      account.available += input.amount;
      const audit = newRow({ adminId: req.user.id, action: 'account.adjust', targetId: id, details: input });
      await store.ledger(em, account, 'adjust', input.amount, audit.id, input.reason);
      await em.getRepository(Audit).save(audit); return account;
    });
  }
  @Admin() @Get('admin/models') async adminModels() { return (await store.repo(Model).find()).map(m => modelView(m, true)); }
  @Admin() @Post('admin/models') async addModel(@Req() req: any, @Body() body: unknown) { return this.saveModel(req.user.id, undefined, body); }
  @Admin() @Patch('admin/models/:id') async patchModel(@Req() req: any, @Param('id') id: string, @Body() body: unknown) { return this.saveModel(req.user.id, parse(idSchema, id), body); }
  private async saveModel(adminId: string, id: string | undefined, body: unknown) {
    const input = parse(modelSchema, body);
    input.baseUrl = normalizeProviderBaseUrl(input.baseUrl);
    if (input.mode === 'real') await validateExternalUrl(input.baseUrl);
    return store.atomic(async em => {
      const previous = id ? await em.getRepository(Model).findOneBy({ id }) : null;
      if (id && !previous) throw new NotFoundException();
      const { apiKey, ...fields } = input;
      if (!apiKey && !previous?.encryptedKey) throw new BadRequestException('真实模型必须配置密钥');
      const model = { ...(previous || newRow({ kind: 'image' })), ...fields, encryptedKey: apiKey ? encrypt(apiKey) : previous?.encryptedKey || '' };
      await em.getRepository(Model).save(model);
      await em.getRepository(Audit).save(newRow({ adminId, action: 'model.save', targetId: model.id, details: { ...fields, keyReplaced: !!apiKey } }));
      return modelView(model, true);
    });
  }
  @Admin() @Get('admin/tasks') async adminTasks(@Query() q: any) { return (await store.repo(Task).find(pagination(q))).map(t => ({ ...taskView(t), userId: t.userId, estimatedCostFen: t.costFen })); }
  @Admin() @Get('admin/tasks/:id') async adminTask(@Param('id') id: string) {
    const task = await store.repo(Task).findOneBy({ id: parse(idSchema, id) });
    if (!task) throw new NotFoundException('任务不存在');
    return { ...taskView(task), userId: task.userId, estimatedCostFen: task.costFen, logs: await readTaskLogs(task) };
  }
  @Admin() @Post('admin/tasks/:id/release') async release(@Req() req: any, @Param('id') id: string, @Body() body: unknown) {
    parse(idSchema, id); const input = parse(z.object({ reason: z.string().trim().min(3).max(200) }), body);
    const task = await store.repo(Task).findOneBy({ id }); if (!task || task.status !== 'verifying') throw new BadRequestException('仅待核实任务可人工释放');
    const result = await settleTask(id, [], `管理员核实后退回：${input.reason}`);
    await store.atomic(em => em.getRepository(Audit).save(newRow({ adminId: req.user.id, action: 'task.release', targetId: id, details: input })));
    return taskView(result);
  }
  @Admin() @Get('admin/orders') adminOrders(@Query() q: any) { return store.repo(Order).find(pagination(q)); }
  @Admin() @Get('admin/ledger') adminLedger(@Query() q: any) { return store.repo(Ledger).find(pagination(q)); }
  @Admin() @Get('admin/audit') audit(@Query() q: any) { return store.repo(Audit).find(pagination(q)); }
  @Admin() @Get('admin/packages') adminPackages() { return store.repo(Package).find({ order: { sort: 'ASC' } }); }
  @Admin() @Post('admin/packages') async addPackage(@Req() req: any, @Body() body: unknown) {
    return this.savePackage(req.user.id, undefined, body);
  }
  @Admin() @Patch('admin/packages/:id') async patchPackage(@Req() req: any, @Param('id') id: string, @Body() body: unknown) {
    return this.savePackage(req.user.id, parse(idSchema, id), body);
  }
  private async savePackage(adminId: string, id: string | undefined, body: unknown) {
    const input = parse(z.object({ name: z.string().trim().min(1).max(50), amountFen: z.number().int().min(100).max(100000), points: z.number().int().positive().max(100000), enabled: z.boolean(), sort: z.number().int().min(0).max(100) }).refine(p => p.points === p.amountFen, '当前规则为 1 元 = 100 点，点数必须与分值相同'), body);
    return store.atomic(async em => {
      const previous = id ? await em.getRepository(Package).findOneBy({ id }) : null;
      if (id && !previous) throw new NotFoundException();
      const plan = { ...(previous || newRow({})), ...input };
      await em.getRepository(Package).save(plan);
      await em.getRepository(Audit).save(newRow({ adminId, action: 'package.save', targetId: plan.id, details: input }));
      return plan;
    });
  }
}
