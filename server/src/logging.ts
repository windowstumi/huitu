import { appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { cfg } from './config';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export const logDirectory = resolve(cfg.root, '.local/logs');

export async function readTaskLogs(task: { id: string; createdAt: string; updatedAt: string; deletedAt?: string }) {
  const dates = [...new Set([task.createdAt, task.updatedAt, ...(task.deletedAt ? [task.deletedAt] : [])].map(value => new Date(value).toISOString().slice(0, 10)))].sort();
  const events: Record<string, unknown>[] = [];
  for (const date of dates) {
    const stream = createReadStream(resolve(logDirectory, `server-${date}.jsonl`), { encoding: 'utf8' });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        if (!line.includes(task.id)) continue;
        try { const event = JSON.parse(line); if (event.taskId === task.id) events.push(event); } catch { /* Ignore an incomplete trailing log line. */ }
        if (events.length > 100) events.shift();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    } finally { lines.close(); stream.destroy(); }
  }
  return events;
}

export function redact(value: string, secrets: string[] = []) {
  let text = value;
  for (const secret of [cfg.jwt, cfg.encryption, cfg.adminPassword, cfg.appSecret, ...secrets]) {
    if (secret) text = text.split(secret).join('[REDACTED]');
  }
  return text
    .replace(/Bearer\s+[^\s"',;]+/gi, 'Bearer [REDACTED]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, raw => {
      try { const url = new URL(raw); return `${url.origin}${url.pathname}`; }
      catch { return '[URL]'; }
    });
}

export function safeUrl(value: string, secrets: string[] = []) {
  try { const url = new URL(value); return redact(`${url.origin}${url.pathname}`, secrets); }
  catch { return '[invalid URL]'; }
}

export function errorDetails(error: unknown, secrets: string[] = [], depth = 0): Record<string, unknown> {
  if (depth >= 5) return { message: '[cause depth limit]' };
  if (!error || typeof error !== 'object') return { message: redact(String(error), secrets).slice(0, 2000) };
  const source = error as Record<string, any>;
  const result: Record<string, unknown> = {};
  for (const field of ['name', 'message', 'code', 'errno', 'syscall', 'address', 'port', 'stack']) {
    if (typeof source[field] === 'string') result[field] = redact(source[field], secrets).slice(0, field === 'stack' ? 8000 : 2000);
    else if (typeof source[field] === 'number') result[field] = source[field];
  }
  if (source.cause) result.cause = errorDetails(source.cause, secrets, depth + 1);
  if (Array.isArray(source.errors)) result.errors = source.errors.slice(0, 10).map(item => errorDetails(item, secrets, depth + 1));
  return result;
}

export function logEvent(level: 'info' | 'warn' | 'error', event: string, fields: Record<string, unknown> = {}, secrets: string[] = []) {
  const now = new Date();
  const line = redact(JSON.stringify({ ...fields, timestamp: now.toISOString(), level, event, pid: process.pid }), secrets);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
  try {
    mkdirSync(logDirectory, { recursive: true });
    appendFileSync(resolve(logDirectory, `server-${now.toISOString().slice(0, 10)}.jsonl`), line + '\n', { mode: 0o600 });
  } catch (error) {
    console.error(JSON.stringify({ timestamp: now.toISOString(), level: 'error', event: 'log.write_failed', error: errorDetails(error, secrets) }));
  }
}
