import { config } from 'dotenv';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
const root = existsSync(resolve(process.cwd(), '../../pnpm-workspace.yaml')) ? resolve(process.cwd(), '../..') : process.cwd();
config({ path: resolve(root, '.env'), quiet: true } as any);
export const cfg = {
  root, production: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 3000), publicUrl: process.env.PUBLIC_API_URL || 'http://localhost:3000',
  cors: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174').split(','),
  jwt: process.env.JWT_SECRET || '', encryption: process.env.ENCRYPTION_KEY || '',
  adminUsername: process.env.ADMIN_USERNAME || 'admin', adminPassword: process.env.ADMIN_PASSWORD || '',
  demoAuth: process.env.ALLOW_DEMO_AUTH === 'true', payment: process.env.PAYMENT_MODE || 'disabled',
  providerMode: process.env.IMAGE_PROVIDER_MODE || 'mock', baseUrl: process.env.IMAGE_API_BASE_URL || 'https://fanrenapi.com/v1',
  apiKey: process.env.IMAGE_API_KEY || '', model: process.env.IMAGE_MODEL || 'gpt-image-2.5-flare',
  costFen: Number(process.env.IMAGE_UNIT_COST_FEN || 4), price: Number(process.env.IMAGE_UNIT_PRICE_POINTS || 10),
  appId: process.env.WECHAT_APP_ID || '', appSecret: process.env.WECHAT_APP_SECRET || '',
  concurrency: Math.min(20, Math.max(1, Number(process.env.MAX_CONCURRENT_TASKS || 20))),
  storage: resolve(root, process.env.STORAGE_DIR || '.local/uploads'),
  timeout: Number(process.env.REQUEST_TIMEOUT_MS || 240000),
};
export function validateConfig() {
  if (cfg.jwt.length < 32 || cfg.encryption.length < 32 || cfg.adminPassword.length < 12) throw new Error('Run pnpm setup and configure strong JWT_SECRET, ENCRYPTION_KEY, ADMIN_PASSWORD.');
  if (cfg.production && (cfg.demoAuth || cfg.payment === 'mock' || cfg.providerMode === 'mock')) throw new Error('Production forbids demo login, mock payment and mock provider.');
  if (cfg.production && (!process.env.DATABASE_URL || !cfg.publicUrl.startsWith('https://'))) throw new Error('Production requires PostgreSQL and an HTTPS PUBLIC_API_URL.');
  if (!['mock', 'disabled'].includes(cfg.payment)) throw new Error('Only mock or disabled payments are currently supported. A verified merchant integration is required before enabling real payments.');
}
