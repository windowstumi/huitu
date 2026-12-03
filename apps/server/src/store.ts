import { DataSource, EntityManager, EntitySchema } from 'typeorm';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID, createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { hash } from 'bcryptjs';
import { cfg } from './config';
import { schemas, User, Account, Model, Package, Ledger } from './entities';
export const newRow = <T extends Record<string, any>>(fields: T) => ({ id: randomUUID() as string, createdAt: new Date().toISOString(), ...fields });
export function encrypt(value: string) {
  if (!value) return '';
  const iv = randomBytes(12), key = createHash('sha256').update(cfg.encryption).digest();
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  return [iv.toString('hex'), cipher.update(value, 'utf8', 'hex') + cipher.final('hex'), cipher.getAuthTag().toString('hex')].join('.');
}
export function decrypt(value: string) {
  if (!value) return '';
  const [iv, body, tag] = value.split('.'), key = createHash('sha256').update(cfg.encryption).digest();
  const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex')); cipher.setAuthTag(Buffer.from(tag, 'hex'));
  return cipher.update(body, 'hex', 'utf8') + cipher.final('utf8');
}
export class Store {
  db: DataSource;
  private tail: Promise<any> = Promise.resolve();
  constructor(location?: string) {
    mkdirSync(resolve(cfg.root, '.local'), { recursive: true });
    this.db = new DataSource(process.env.DATABASE_URL && !location ? {
      type: 'postgres', url: process.env.DATABASE_URL, entities: schemas, synchronize: !cfg.production,
    } : { type: 'sqljs', location: location || resolve(cfg.root, '.local/database.sqlite'), autoSave: location !== ':memory:', entities: schemas, synchronize: true });
  }
  async init() {
    await this.db.initialize();
    if (!await this.repo(User).findOneBy({ role: 'admin' })) {
      await this.repo(User).save(newRow({ openid: `admin:${cfg.adminUsername}`, nickname: cfg.adminUsername, role: 'admin', passwordHash: await hash(cfg.adminPassword, 12) }));
    }
    if (await this.repo(Model).count() === 0) await this.repo(Model).save(newRow({ name: 'GPT Image 2.5 Flare', providerModel: cfg.model, kind: 'image', enabled: true, mode: cfg.providerMode, baseUrl: cfg.baseUrl, encryptedKey: encrypt(cfg.apiKey), pricePoints: cfg.price, costFen: cfg.costFen, sizes: ['1024x1024', '1536x1024', '1024x1536'], description: '细腻光影 · 中文语义 · 参考图创作' }));
    if (await this.repo(Package).count() === 0) await this.repo(Package).save([
      newRow({ name: '轻量探索', amountFen: 100, points: 100, enabled: true, sort: 1 }),
      newRow({ name: '灵感补给', amountFen: 500, points: 500, enabled: true, sort: 2 }),
      newRow({ name: '持续创作', amountFen: 1000, points: 1000, enabled: true, sort: 3 }),
    ]);
  }
  repo(schema: EntitySchema<any>) { return this.db.getRepository(schema); }
  atomic<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
    const operation = this.tail.then(() => this.db.transaction(fn));
    this.tail = operation.catch(() => undefined); return operation;
  }
  async locked(em: EntityManager, schema: EntitySchema<any>, where: Record<string, any>) {
    return em.getRepository(schema).findOne({ where, ...(this.db.options.type === 'postgres' ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
  }
  async account(em: EntityManager, userId: string) {
    const a = await this.locked(em, Account, { userId }); if (!a) throw new Error('账户不存在'); return a;
  }
  async ledger(em: EntityManager, account: any, kind: string, amount: number, reference: string, note: string) {
    await em.getRepository(Account).save(account);
    await em.getRepository(Ledger).save(newRow({ userId: account.userId, kind, amount, reference, note, available: account.available, frozen: account.frozen }));
  }
}
export const store = new Store();
