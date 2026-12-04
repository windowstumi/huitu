// Run with the API stopped. Real accounts, credentials and manual adjustments are preserved.
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import initSqlJs from 'sql.js';

const root = fileURLToPath(new URL('../', import.meta.url));
config({ path: resolve(root, '.env'), quiet: true });
if (process.env.DATABASE_URL) throw new Error('This migration supports local SQLite only. Review a PostgreSQL migration separately.');
const path = resolve(root, '.local/database.sqlite');
const backup = `${path}.before-remove-demo-${Date.now()}`;
await copyFile(path, backup);
const SQL = await initSqlJs();
const db = new SQL.Database(await readFile(path));
const scalar = sql => db.exec(sql)[0]?.values[0]?.[0] ?? 0;
const counts = () => ({ users: scalar('SELECT COUNT(*) FROM user'), tasks: scalar('SELECT COUNT(*) FROM task'), orders: scalar('SELECT COUNT(*) FROM "order"'), models: scalar('SELECT COUNT(*) FROM model') });
const before = counts();
let committed = false;
db.run('BEGIN');
try {
  db.run("CREATE TEMP TABLE demo_users AS SELECT id FROM user WHERE openid LIKE 'demo:%'");
  db.run("CREATE TEMP TABLE demo_tasks AS SELECT id,reserved,status,outputs,userId FROM task WHERE json_extract(snapshot,'$.mode') = 'mock' OR userId IN (SELECT id FROM demo_users)");
  db.run("CREATE TEMP TABLE demo_orders AS SELECT id FROM \"order\" WHERE channel = 'mock' OR userId IN (SELECT id FROM demo_users)");
  db.run('CREATE TEMP TABLE demo_ledger AS SELECT * FROM ledger WHERE userId IN (SELECT id FROM demo_users) OR reference IN (SELECT id FROM demo_tasks) OR reference IN (SELECT id FROM demo_orders)');
  // Remove the effect of discarded test transactions from genuine accounts.
  db.run('UPDATE account SET available = available - COALESCE((SELECT SUM(amount) FROM demo_ledger WHERE demo_ledger.userId = account.userId),0), frozen = frozen - COALESCE((SELECT SUM(reserved) FROM demo_tasks WHERE demo_tasks.userId = account.userId AND status IN (\'queued\',\'running\',\'verifying\')),0) WHERE userId NOT IN (SELECT id FROM demo_users)');
  if (scalar('SELECT COUNT(*) FROM account WHERE userId NOT IN (SELECT id FROM demo_users) AND (available < 0 OR frozen < 0)')) throw new Error('Test credits have funded real activity. Manual balance reconciliation is required.');
  db.run("DELETE FROM media WHERE userId IN (SELECT id FROM demo_users) OR id IN (SELECT value FROM demo_tasks,json_each(demo_tasks.outputs))");
  db.run('DELETE FROM ledger WHERE id IN (SELECT id FROM demo_ledger)');
  db.run('DELETE FROM task WHERE id IN (SELECT id FROM demo_tasks)');
  db.run('DELETE FROM "order" WHERE id IN (SELECT id FROM demo_orders)');
  db.run('DELETE FROM account WHERE userId IN (SELECT id FROM demo_users)');
  db.run('DELETE FROM user WHERE id IN (SELECT id FROM demo_users)');
  db.run("UPDATE model SET mode = 'real', enabled = CASE WHEN LENGTH(encryptedKey) > 0 THEN enabled ELSE 0 END WHERE mode = 'mock'");
  db.run("DELETE FROM package WHERE (name = '轻量探索' AND amountFen = 100 AND points = 100 OR name = '灵感补给' AND amountFen = 500 AND points = 500 OR name = '持续创作' AND amountFen = 1000 AND points = 1000) AND id NOT IN (SELECT packageId FROM \"order\")");
  db.run('COMMIT');
  committed = true;
  await writeFile(path, db.export());
  console.log(JSON.stringify({ backup, before, after: counts() }));
} catch (error) {
  if (!committed) db.run('ROLLBACK');
  throw error;
} finally { db.close(); }
