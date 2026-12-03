import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { cfg } from './config';
import { schemas } from './entities';
async function main() {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for PostgreSQL first.');
  if (cfg.production) throw new Error('Automatic schema sync is only for initial empty development databases. Use reviewed SQL migrations for production updates.');
  const db = new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, entities: schemas, synchronize: false });
  await db.initialize(); await db.synchronize(); await db.destroy(); console.log('PostgreSQL schema initialized.');
}
main().catch(e => { console.error(e.message); process.exit(1); });
