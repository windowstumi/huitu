import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname, delimiter } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apps = ['server', 'client', 'admin'];
export function supportedVersion(version) {
  const [major, minor] = version.replace(/^v/, '').split('.').map(Number);
  return major > 22 || major === 22 && minor >= 13;
}
export function readEnv(path) {
  if (!existsSync(path)) return {};
  return Object.fromEntries(readFileSync(path, 'utf8').split(/\r?\n/).flatMap(line => {
    const match = line.match(/^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.*?)\s*$/);
    if (!match) return [];
    let value = match[2];
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '').trim();
    return [[match[1], value]];
  }));
}
function nodeRuntime() {
  const candidates = [process.env.HUITUAI_NODE, process.execPath,
    resolve(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe')].filter(Boolean);
  for (const path of [...new Set(candidates)]) {
    if (!existsSync(path)) continue;
    const probe = spawnSync(path, ['-p', 'process.versions.node'], { encoding: 'utf8', windowsHide: true });
    if (probe.status === 0 && supportedVersion(probe.stdout.trim())) return { path, version: probe.stdout.trim() };
  }
  throw new Error(`当前 Node ${process.version} 不满足要求。请安装 Node.js 24 LTS（至少 22.13），或设置 HUITUAI_NODE 为新版 node 可执行文件的完整路径。`);
}
function npmCli(nodePath) {
  const candidates = [process.env.npm_execpath,
    resolve(dirname(nodePath), 'node_modules/npm/bin/npm-cli.js'),
    resolve(dirname(nodePath), '../lib/node_modules/npm/bin/npm-cli.js')];
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    candidates.push(resolve(dir, 'node_modules/npm/bin/npm-cli.js'));
  }
  const path = candidates.find(path => path && /npm-cli\.js$/.test(path) && existsSync(path));
  if (!path) throw new Error('找不到 npm。请安装包含 npm 的 Node.js 24 LTS。');
  return path;
}
export function checkPort(port, label) {
  return new Promise((resolveCheck, reject) => {
    const server = createServer();
    server.once('error', error => reject(new Error(`${label} 端口 ${port} 无法使用（${error.code}）。请关闭此前启动的该服务后重试。`)));
    server.listen(port, '0.0.0.0', () => server.close(resolveCheck));
  });
}
async function main() {
  const args = process.argv.slice(2);
  const target = args.find(arg => !arg.startsWith('--'));
  if (args.some(arg => !['--check', '--setup-only', ...apps].includes(arg)) || target && !apps.includes(target)) throw new Error('用法：npm run dev [-- server|client|admin]；或 npm run check:dev');
  const selected = target ? [target] : apps;
  const runtime = nodeRuntime(), npm = npmCli(runtime.path);
  const env = { ...process.env, PATH: `${dirname(runtime.path)}${delimiter}${process.env.PATH || ''}` };
  console.log(`[启动器] Node ${runtime.version}；工程：${selected.join(', ')}`);
  const children = new Set();
  let stopping = false;
  const stop = (code = 0) => {
    if (stopping) return;
    stopping = true; process.exitCode = code;
    for (const child of children) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
      else { try { process.kill(-child.pid, 'SIGTERM'); } catch {} }
    }
  };
  const launch = (name, command) => {
    const child = spawn(runtime.path, command, { cwd: resolve(root, name), env, stdio: 'inherit', windowsHide: true, detached: process.platform !== 'win32' });
    children.add(child);
    child.once('exit', () => children.delete(child));
    return child;
  };
  const run = (name, command) => new Promise((done, reject) => {
    const child = launch(name, command);
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 && !signal ? done() : reject(new Error(`${name} 执行失败（退出码 ${code ?? signal}），请查看上方错误。`)));
  });
  process.once('SIGINT', () => stop()); process.once('SIGTERM', () => stop());
  const config = { ...readEnv(resolve(root, 'server/.env.example')), ...readEnv(resolve(root, 'server/.env')) };
  const serverPort = Number(process.env.PORT || config.PORT || 3001);
  const ports = { server: serverPort, client: 5173, admin: 5174 };
  const missing = selected.filter(name => !existsSync(resolve(root, name, 'node_modules/.package-lock.json')));
  for (const name of selected) {
    console.log(`[检查] ${name}：配置${existsSync(resolve(root, name, '.env')) ? '已存在' : '首次启动时创建'}，依赖${missing.includes(name) ? '首次启动时安装' : '已安装'}`);
  }
  try {
    if (!args.includes('--setup-only')) {
      if (!Number.isInteger(serverPort) || serverPort < 1 || serverPort > 65535) throw new Error('server/.env 的 PORT 必须为 1～65535 的整数');
      for (const name of selected) await checkPort(ports[name], name);
    }
    if (args.includes('--check')) { console.log('[检查通过] 所选服务端口可用。执行 npm run dev 启动。'); return; }
    for (const name of selected) {
      if (stopping) return;
      if (missing.includes(name)) { console.log(`[安装] ${name}：使用自身 package-lock.json 安装依赖…`); await run(name, [npm, 'ci', '--no-audit', '--no-fund']); }
      if (stopping) return;
      await run(name, ['scripts/setup.mjs']);
    }
    if (stopping || args.includes('--setup-only')) return;
    console.log('[启动] 配置文件位于各端目录，原有 .env 将保留。Ctrl+C 停止本次启动的服务。');
    if (selected.includes('server')) console.log(`[API] http://localhost:${serverPort}/api/health`);
    if (selected.includes('client')) console.log('[客户端] http://localhost:5173');
    if (selected.includes('admin')) console.log('[管理端] http://localhost:5174');
    for (const name of selected) {
      const command = name === 'server' ? ['node_modules/tsx/dist/cli.mjs', 'watch', 'src/main.ts']
        : name === 'client' ? ['node_modules/@dcloudio/vite-plugin-uni/bin/uni.js', '--host', '0.0.0.0', '--port', '5173']
        : ['node_modules/vite/bin/vite.js', '--host', '0.0.0.0', '--port', '5174'];
      const child = launch(name, command);
      child.once('error', error => { console.error(`[${name}] ${error.message}`); stop(1); });
      child.once('exit', (code, signal) => {
        if (!stopping) { console.error(`[${name}] 服务已退出（${code ?? signal}），正在停止本次启动的其他服务。`); stop(code || 1); }
      });
    }
  } catch (error) { stop(1); throw error; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(`[启动失败] ${error.message}`); process.exitCode = 1; });
}
