import { readFile, writeFile } from 'node:fs/promises';
const entries = (await readFile('.env', 'utf8')).split(/\r?\n/).filter(line => line.includes('=') && !line.startsWith('#')).map(line => [line.slice(0,line.indexOf('=')), line.slice(line.indexOf('=')+1)]);
const env = Object.fromEntries(entries);
const manifestPath = 'apps/client/src/manifest.json';
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest['mp-weixin'].appid = env.WECHAT_APP_ID || '';
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(env.WECHAT_APP_ID ? 'Mini-program AppID synced from .env. AppSecret stays on the server.' : 'WECHAT_APP_ID is empty; set it in .env before real WeChat login testing.');
