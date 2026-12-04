import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { supportedVersion } from './dev.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  if (process.platform !== 'win32' || process.arch !== 'x64' || !supportedVersion(process.version)) throw new Error('Build the Windows x64 package on Windows x64 with Node.js 24 (minimum 22.13).');
  const npm = process.env.npm_execpath;
  if (!npm || !/npm-cli\.js$/.test(npm)) throw new Error('Use npm run package:api.');
  function run(args, cwd) {
    const result = spawnSync(process.execPath, [npm, ...args], { cwd, env: process.env, stdio: 'inherit', windowsHide: true });
    if (result.status !== 0) throw new Error(`npm ${args.join(' ')} failed.`);
  }
  run(['run', 'build'], join(root, 'server'));
  const directory = join(root, '.local', 'deploy', 'api-' + new Date().toISOString().replace(/[:.]/g, '-'));
  await mkdir(join(directory, 'runtime'), { recursive: true });
  await mkdir(join(directory, '.local', 'service-logs'), { recursive: true });
  await cp(join(root, 'server/dist'), join(directory, 'dist'), { recursive: true });
  for (const file of ['package.json', 'package-lock.json', '.npmrc']) {
    if (existsSync(join(root, 'server', file))) await cp(join(root, 'server', file), join(directory, file));
  }
  run(['ci', '--omit=dev', '--no-audit', '--no-fund'], directory);
  await cp(process.execPath, join(directory, 'runtime', 'node.exe'));
  for (const file of ['HuituAI.Api.xml', 'Install-API.cmd', 'Restart-API.cmd', '.env.example']) await cp(join(root, 'deploy/api', file), join(directory, file));
  await cp(join(root, 'deploy/api/iis-api'), join(directory, 'iis-api'), { recursive: true });
  await cp(join(root, 'docs/API独立部署.md'), join(directory, 'README.md'));
  const source = 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW.NET461.exe';
  const cache = join(root, '.local/tooling/WinSW.NET461-2.12.0.exe');
  let binary;
  if (existsSync(cache)) binary = await readFile(cache);
  else {
    // GitHub's official asset API avoids release-page redirects blocked on some networks.
    const response = await fetch('https://api.github.com/repos/winsw/winsw/releases/assets/93386826', {
      headers: { Accept: 'application/octet-stream', 'User-Agent': 'HuituAI-Deployment' }, signal: AbortSignal.timeout(90000),
    });
    if (!response.ok) throw new Error('Official WinSW download failed: HTTP ' + response.status);
    binary = Buffer.from(await response.arrayBuffer());
  }
  if (binary.subarray(0, 2).toString('ascii') !== 'MZ' || binary.length < 100000) throw new Error('Invalid WinSW executable download.');
  // Hash pinned after retrieving this release from the official GitHub asset endpoint.
  if (createHash('sha256').update(binary).digest('hex') !== 'b5066b7bbdfba1293e5d15cda3caaea88fbeab35bd5b38c41c913d492aadfc4f') throw new Error('WinSW binary differs from the pinned release.');
  await mkdir(dirname(cache), { recursive: true });
  await writeFile(cache, binary);
  await writeFile(join(directory, 'HuituAI.Api.exe'), binary);
  const manifest = {
    createdAt: new Date().toISOString(), platform: process.platform, architecture: process.arch, nodeVersion: process.version,
    note: 'Official WinSW wrapper and Node runtime, not a single-file compiled application. Hashes record packaged file integrity.',
    winsw: { source, version: '2.12.0', sha256: createHash('sha256').update(binary).digest('hex') },
    node: { source: 'https://nodejs.org/', sha256: createHash('sha256').update(await readFile(process.execPath)).digest('hex') },
  };
  await writeFile(join(directory, 'package-manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\nAPI-only package: ${directory}\nIncludes runtime and production dependencies. No frontend, credentials or business database copied.`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
