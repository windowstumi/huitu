import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { supportedVersion, readEnv, checkPort } from './dev.mjs';
test('rejects old Node versions and accepts supported LTS versions', () => {
  for (const v of ['18.16.0', '20.19.0', '22.12.0']) assert.equal(supportedVersion(v), false);
  for (const v of ['22.13.0', 'v24.22.1']) assert.equal(supportedVersion(v), true);
});
test('reads per-app settings including quoted values without exposing secrets', () => {
  const dir = mkdtempSync(join(tmpdir(), 'huitu-launcher-'));
  try {
    const path = join(dir, '.env');
    writeFileSync(path, '# ignored\nPORT="3001"\nURL=example # comment\nEMPTY=\n');
    assert.deepEqual(readEnv(path), { PORT: '3001', URL: 'example', EMPTY: '' });
    assert.deepEqual(readEnv(join(dir, 'missing')), {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('port conflicts produce a clear error instead of silently changing ports', async () => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '0.0.0.0', resolve));
  const port = server.address().port;
  try { await assert.rejects(checkPort(port, 'admin'), /端口.*无法使用/); }
  finally { await new Promise(resolve => server.close(resolve)); }
  await checkPort(port, 'admin');
});
