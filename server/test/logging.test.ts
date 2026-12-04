import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolve } from 'node:path';
import { errorDetails, logDirectory, logEvent, readTaskLogs, safeUrl } from '../src/logging';

test('error diagnostics preserve nested network codes and redact credentials', () => {
  const cause = Object.assign(new Error('connect failed https://name:password@example.com/image?signature=private'), { code: 'ECONNRESET', syscall: 'connect', address: '1.2.3.4', port: 443 });
  const error = new TypeError('fetch failed Bearer top-secret', { cause });
  const result = errorDetails(error, ['top-secret']);
  assert.equal((result.cause as any).code, 'ECONNRESET');
  assert.equal((result.cause as any).address, '1.2.3.4');
  const serialized = JSON.stringify(result);
  for (const secret of ['top-secret', 'password', 'signature=private']) assert.ok(!serialized.includes(secret));
  assert.equal(safeUrl('https://user:password@example.com/image?signature=private#token'), 'https://example.com/image');
});

test('logs write the same structured event to the terminal and daily file', () => {
  mock.method(fs, 'mkdirSync', () => undefined);
  const write = mock.method(fs, 'appendFileSync', () => undefined);
  const terminal = mock.method(console, 'error', () => undefined);
  try {
    logEvent('error', 'provider.request_failed', { taskId: 'task-123', error: errorDetails(new Error('key: top-secret'), ['top-secret']) }, ['top-secret']);
    const [path, line] = write.mock.calls[0].arguments;
    assert.match(String(path), /server-\d{4}-\d{2}-\d{2}\.jsonl$/);
    const event = JSON.parse(String(line));
    assert.equal(event.taskId, 'task-123');
    assert.equal(event.event, 'provider.request_failed');
    assert.equal(event.level, 'error');
    assert.ok(event.timestamp);
    assert.ok(!String(line).includes('top-secret'));
    assert.equal(terminal.mock.calls[0].arguments[0], String(line).trim());
  } finally { mock.restoreAll(); }
});

test('log disk failures remain visible without breaking task processing', () => {
  mock.method(fs, 'mkdirSync', () => undefined);
  mock.method(fs, 'appendFileSync', () => { throw Object.assign(new Error('permission denied'), { code: 'EACCES' }); });
  const terminal = mock.method(console, 'error', () => undefined);
  mock.method(console, 'log', () => undefined);
  try {
    assert.doesNotThrow(() => logEvent('info', 'task.started', { taskId: 'task-123' }));
    const event = JSON.parse(String(terminal.mock.calls[0].arguments[0]));
    assert.equal(event.event, 'log.write_failed');
    assert.equal(event.error.code, 'EACCES');
  } finally { mock.restoreAll(); }
});

test('task detail reads only matching task events and tolerates missing or partial logs', async () => {
  fs.mkdirSync(logDirectory, { recursive: true });
  const path = resolve(logDirectory, 'server-2099-01-02.jsonl');
  fs.writeFileSync(path, [JSON.stringify({ taskId: 'wanted-task', event: 'provider.request_failed', error: { code: 'UND_ERR_CONNECT_TIMEOUT' } }), JSON.stringify({ taskId: 'other-task', event: 'task.started' }), '{incomplete'].join('\n'), { flag: 'wx' });
  try {
    const logs = await readTaskLogs({ id: 'wanted-task', createdAt: '2099-01-02T00:00:00Z', updatedAt: '2099-01-03T00:00:00Z' });
    assert.equal(logs.length, 1);
    assert.equal((logs[0].error as any).code, 'UND_ERR_CONNECT_TIMEOUT');
  } finally { fs.unlinkSync(path); }
});
