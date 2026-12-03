import { spawn } from 'node:child_process';
const processes = ['dev:server', 'dev:client', 'dev:admin'].map(script => spawn(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', [script], { stdio: 'inherit', shell: process.platform === 'win32' }));
function stop() { processes.forEach(child => child.kill()); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);
processes.forEach(child => child.on('exit', code => { if (code) { stop(); process.exitCode = code; } }));
