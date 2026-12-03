import 'reflect-metadata';
import { Module, Catch, ArgumentsHost, ExceptionFilter, HttpException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ZodError } from 'zod';
import helmet from 'helmet';
import { cfg, validateConfig } from './config';
import { store } from './store';
import { AuthGuard } from './auth';
import { ApiController } from './controller';
import { Worker } from './worker';
@Catch()
class ErrorFilter implements ExceptionFilter {
  catch(error: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const status = error instanceof ZodError ? 400 : error instanceof HttpException ? error.getStatus() : 500;
    const message = error instanceof ZodError ? error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('；') : error instanceof HttpException ? error.message : '服务器暂时无法处理请求';
    if (status === 500) console.error('Internal request error:', error?.name);
    res.status(status).json({ statusCode: status, message });
  }
}
@Module({ controllers: [ApiController], providers: [Worker] })
class AppModule {}
async function main() {
  validateConfig(); await store.init();
  const app = await NestFactory.create(AppModule, { logger: ['log', 'warn', 'error'], bodyParser: true });
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({ origin: cfg.cors, methods: ['GET', 'POST', 'PATCH'], allowedHeaders: ['Content-Type', 'Authorization'] });
  app.useGlobalGuards(new AuthGuard()); app.useGlobalFilters(new ErrorFilter());
  // Basic IP throttling for this single-node MVP. Production should also rate-limit at the ingress.
  const hits = new Map<string, { until: number; count: number }>();
  const cleanup = setInterval(() => { for (const [key, value] of hits) if (value.until < Date.now()) hits.delete(key); }, 60_000); cleanup.unref();
  app.use('/api', (req: any, res: any, next: () => void) => {
    const auth = req.path.startsWith('/auth'); const key = `${req.ip}:${auth ? 'auth' : 'api'}`;
    const limit = auth ? 20 : 600, now = Date.now(); let entry = hits.get(key);
    if (!entry || entry.until < now) { entry = { until: now + 60000, count: 0 }; hits.set(key, entry); }
    if (++entry.count > limit) return res.status(429).json({ message: '请求过于频繁，请稍后重试' }); next();
  });
  app.enableShutdownHooks(); await app.listen(cfg.port, '0.0.0.0');
  console.log(`Lumen API: ${cfg.publicUrl} | payment=${cfg.payment} | provider=${cfg.providerMode}`);
}
main().catch(error => { console.error('Startup failed:', error.message); process.exit(1); });
