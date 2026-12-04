import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { supportedVersion } from './dev.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
async function main() {
  if (!supportedVersion(process.version)) throw new Error('Use Node.js 24 LTS (minimum 22.13) to build the IIS package.');
  const npmCli = process.env.npm_execpath;
  if (!npmCli || !/npm-cli\.js$/.test(npmCli)) throw new Error('Run this script using npm run package:iis.');
  for (const app of ['server', 'admin']) {
    if (!existsSync(join(root, app, 'node_modules'))) throw new Error(`Install ${app} dependencies first: npm ci --prefix ${app}`);
    const result = spawnSync(process.execPath, [npmCli, 'run', 'build'], { cwd: join(root, app), env: process.env, stdio: 'inherit', windowsHide: true });
    if (result.status !== 0) throw new Error(`${app} build failed.`);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const output = join(root, '.local', 'deploy', `iis-${stamp}`);
  await mkdir(join(output, 'server', '.local'), { recursive: true });
  await mkdir(join(output, 'logs'), { recursive: true });
  await cp(join(root, 'server', 'dist'), join(output, 'server', 'dist'), { recursive: true });
  for (const name of ['package.json', 'package-lock.json']) await cp(join(root, 'server', name), join(output, 'server', name));
  await cp(join(root, 'admin', 'dist'), join(output, 'www'), { recursive: true });
  for (const [source, target] of [
    ['deploy/iis/web.config', 'www/web.config'],
    ['deploy/iis/server.env.example', 'server/.env.example'],
    ['deploy/iis/HuituAI.Api.xml', 'HuituAI.Api.xml'],
    ['deploy/iis/Install-Site.ps1', 'Install-Site.ps1'],
    ['deploy/iis/Initialize-Config.ps1', 'Initialize-Config.ps1'],
    ['deploy/iis/local-preview.env.example', 'local-preview.env.example'],
    ['docs/Windows Server IIS部署.md', 'README.md'],
  ]) await cp(join(root, source), join(output, target));
  await writeFile(join(output, 'www/runtime-config.js'), 'window.__HUITUAI_CONFIG__ = { apiBaseUrl: "" };\n');
  // The publish directory is a strict allowlist: no source .env, uploads, databases or credentials.
  const envTemplate = await readFile(join(output, 'server/.env.example'), 'utf8');
  if (!envTemplate.includes('REPLACE_WITH_STRONG_PASSWORD')) throw new Error('Expected credential-free deployment template.');
  console.log(`\nIIS package: ${output}\nCopy its CONTENTS to C:\\HuituAI on the server.\nNo local credentials, databases, uploads, or node_modules were included.\nRead README.md before installing.`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
