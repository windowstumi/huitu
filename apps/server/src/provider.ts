import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import sharp from 'sharp';
import { cfg } from './config';
import { decrypt } from './store';
import { readMedia } from './media';

export class ProviderError extends Error { constructor(message: string, public uncertain = false) { super(message); } }
export function isPublicIp(ip: string): boolean {
  if (ip.includes(':')) return !/^(::|fc|fd|fe[89ab]|ff|2001:db8)/i.test(ip) && !ip.toLowerCase().includes('::ffff:');
  const [a, b] = ip.split('.').map(Number);
  return isIP(ip) === 4 && !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)));
}
export async function validateExternalUrl(raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { throw new ProviderError('供应商 URL 格式不正确'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443') throw new ProviderError('供应商地址必须使用标准 HTTPS');
  const addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(a => !isPublicIp(a.address))) throw new ProviderError('不允许访问内部网络地址');
  return url;
}
async function limitedBody(response: Response, max: number) {
  if (!response.body) throw new ProviderError('供应商返回空响应');
  const parts: Uint8Array[] = []; let total = 0;
  for await (const chunk of response.body as any) {
    total += chunk.length;
    if (total > max) { await response.body.cancel().catch(() => {}); throw new ProviderError('供应商返回数据过大', true); }
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}
export async function generate(task: any, model: any): Promise<Buffer[]> {
  if (task.snapshot.mode === 'mock') {
    await new Promise(resolve => setTimeout(resolve, 2200));
    const [width, height] = task.size.split('x').map(Number);
    const output: Buffer[] = [];
    for (let i = 0; i < task.quantity; i++) {
      const hue = (Number.parseInt(task.id.slice(0, 6), 16) + i * 45) % 360;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1024 1024"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="hsl(${hue},60%,13%)"/><stop offset="1" stop-color="#070e20"/></linearGradient><radialGradient id="b"><stop stop-color="#79fbe0" stop-opacity=".8"/><stop offset="1" stop-color="#45a3ff" stop-opacity="0"/></radialGradient></defs><rect width="1024" height="1024" fill="url(#a)"/><circle cx="600" cy="350" r="400" fill="url(#b)"/><g fill="none" stroke="#97ffec" stroke-width="2" opacity=".5"><ellipse cx="512" cy="480" rx="330" ry="150" transform="rotate(-30 512 480)"/><ellipse cx="512" cy="480" rx="290" ry="260" transform="rotate(30 512 480)"/></g><path d="M0 850L300 480 520 760 720 420 1024 830V1024H0Z" fill="#101b32"/><text x="70" y="910" fill="#d8fffa" font-size="34" font-family="sans-serif" letter-spacing="7">LUMEN / DEMO ${i + 1}</text><text x="70" y="955" fill="#6d9baf" font-size="19" font-family="sans-serif">Preview artwork · Not an AI generation</text></svg>`;
      output.push(await sharp(Buffer.from(svg)).png().toBuffer());
    }
    return output;
  }
  const key = decrypt(model.encryptedKey);
  if (!key) throw new ProviderError('模型未配置 API 密钥');
  const endpoint = `${task.snapshot.baseUrl.replace(/\/$/, '')}/images/${task.referenceIds.length ? 'edits' : 'generations'}`;
  await validateExternalUrl(endpoint);
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  let body: string | FormData;
  if (task.referenceIds.length) {
    const form = new FormData();
    form.set('model', task.snapshot.providerModel); form.set('prompt', task.prompt); form.set('size', task.size); form.set('n', String(task.quantity));
    for (const id of task.referenceIds) form.append('image', new Blob([new Uint8Array(await readMedia(id, task.userId))], { type: 'image/png' }), 'reference.png');
    body = form;
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({ model: task.snapshot.providerModel, prompt: task.prompt, size: task.size, n: task.quantity });
  }
  let response: Response;
  try { response = await fetch(endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(cfg.timeout), redirect: 'error' }); }
  catch { throw new ProviderError('上游请求中断，费用与结果待核实，请联系管理员', true); }
  if (!response.ok) {
    // Never persist the upstream body: it can contain credentials or sensitive provider diagnostics.
    await response.body?.cancel().catch(() => {});
    throw new ProviderError(`供应商返回 HTTP ${response.status}${response.status >= 500 ? '，费用待核实' : ''}`, response.status >= 500);
  }
  let data: any;
  try { data = JSON.parse((await limitedBody(response, 90 * 1024 * 1024)).toString('utf8')); }
  catch { throw new ProviderError('上游响应无法解析，结果待核实', true); }
  if (!Array.isArray(data.data) || !data.data.length || data.data.length > task.quantity) throw new ProviderError('上游未返回预期图片，结果待核实', true);
  const outputs: Buffer[] = [];
  for (const item of data.data) {
    if (typeof item.b64_json === 'string') outputs.push(Buffer.from(item.b64_json, 'base64'));
    else if (typeof item.url === 'string') {
      await validateExternalUrl(item.url);
      try {
        const result = await fetch(item.url, { signal: AbortSignal.timeout(60_000), redirect: 'error' });
        if (!result.ok) throw new Error();
        outputs.push(await limitedBody(result, 20 * 1024 * 1024));
      } catch { throw new ProviderError('图片已生成但下载失败，请管理员核实', true); }
    } else throw new ProviderError('供应商图片格式暂不支持，结果待核实', true);
  }
  return outputs;
}
