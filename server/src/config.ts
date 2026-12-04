import { config } from 'dotenv';
import { resolve } from 'node:path';
const root = resolve(__dirname, '..');
config({ path: resolve(root, '.env'), quiet: true } as any);
export const cfg = {
  root, production: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 3000), publicUrl: process.env.PUBLIC_API_URL || 'http://localhost:3000',
  host: process.env.HOST || (process.env.NODE_ENV === 'production' ? '127.0.0.1' : '0.0.0.0'),
  trustLoopbackProxy: process.env.TRUST_LOOPBACK_PROXY === 'true',
  cors: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174').split(','),
  jwt: process.env.JWT_SECRET || '', encryption: process.env.ENCRYPTION_KEY || '',
  adminUsername: process.env.ADMIN_USERNAME || 'admin', adminPassword: process.env.ADMIN_PASSWORD || '',
  payment: process.env.PAYMENT_MODE || 'disabled',
  appId: process.env.WECHAT_APP_ID || '', appSecret: process.env.WECHAT_APP_SECRET || '',
  concurrency: Math.min(20, Math.max(1, Number(process.env.MAX_CONCURRENT_TASKS || 20))),
  storage: resolve(root, process.env.STORAGE_DIR || '.local/uploads'),
  timeout: Number(process.env.REQUEST_TIMEOUT_MS || 240000),
  upstreamProxy: process.env.UPSTREAM_PROXY_URL || '',
};
export function validateConfig() {
  if (cfg.jwt.length < 32 || cfg.encryption.length < 32 || cfg.adminPassword.length < 12) throw new Error('Run npm run setup and configure strong JWT_SECRET, ENCRYPTION_KEY, ADMIN_PASSWORD.');
  if (cfg.production && (!process.env.DATABASE_URL || !cfg.publicUrl.startsWith('https://'))) throw new Error('Production requires PostgreSQL and an HTTPS PUBLIC_API_URL.');
  if (cfg.payment !== 'disabled') throw new Error('Payments are not integrated. Keep PAYMENT_MODE=disabled.');
}
