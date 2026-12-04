import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { cfg } from './config';
import { decrypt } from './store';
import { readMedia } from './media';
import { errorDetails, logEvent, safeUrl } from './logging';
import { providerEndpoint } from './provider-url';

export class ProviderError extends Error { constructor(message: string, public uncertain = false, options?: ErrorOptions) { super(message, options); this.name = 'ProviderError'; } }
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
  const startedAt = Date.now();
  let stage = 'configuration', key = '', endpoint = '';
  const context = { taskId: task.id, modelId: task.modelId, model: task.snapshot.providerModel, size: task.size, quantity: task.quantity, referenceCount: task.referenceIds?.length || 0, promptLength: task.prompt?.length || 0 };
  try {
    if (task.snapshot.mode !== 'real') throw new ProviderError('模型不是有效的真实 API 配置');
    key = decrypt(model.encryptedKey);
    if (!key) throw new ProviderError('模型未配置 API 密钥');
    endpoint = providerEndpoint(task.snapshot.baseUrl, task.referenceIds.length ? 'edits' : 'generations');
    stage = 'validate_url';
    logEvent('info', 'provider.request_started', { ...context, endpoint: safeUrl(endpoint, [key]), timeoutMs: cfg.timeout, proxyConfigured: !!cfg.upstreamProxy, proxyEnvironmentPresent: !!(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY || process.env.https_proxy || process.env.http_proxy || process.env.all_proxy), nodeUseEnvProxy: process.env.NODE_USE_ENV_PROXY === '1' }, [key]);
    await validateExternalUrl(endpoint);
    stage = 'prepare_body';
    const headers: Record<string, string> = { Authorization: 'Bearer ' + key };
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
    stage = 'request';
    const requestAt = Date.now();
    let response: Response;
    try { response = await fetch(endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(cfg.timeout), redirect: 'error' }); }
    catch (cause) { throw new ProviderError('上游请求中断，费用与结果待核实，请联系管理员', true, { cause }); }
    logEvent(response.ok ? 'info' : 'warn', 'provider.response_received', { ...context, endpoint: safeUrl(endpoint, [key]), status: response.status, requestElapsedMs: Date.now() - requestAt, elapsedMs: Date.now() - startedAt, contentType: response.headers.get('content-type'), requestId: (response.headers.get('x-request-id') || response.headers.get('request-id') || response.headers.get('cf-ray') || '').slice(0, 200) }, [key]);
    if (!response.ok) {
      // Response bodies may contain credentials or prompts; log status and request ID only.
      await response.body?.cancel().catch(() => {});
      const hint = response.status === 405 ? '，请检查 API 基础地址及接口协议（凡人 API 应包含 /v1）' : response.status >= 500 ? '，费用待核实' : '';
      throw new ProviderError('供应商返回 HTTP ' + response.status + hint, response.status >= 500);
    }
    stage = 'response_body';
    const responseBody = await limitedBody(response, 90 * 1024 * 1024);
    logEvent('info', 'provider.body_received', { ...context, bytes: responseBody.length, elapsedMs: Date.now() - startedAt }, [key]);
    let data: any;
    try { data = JSON.parse(responseBody.toString('utf8')); }
    catch { throw new ProviderError('上游响应无法解析，结果待核实', true); }
    stage = 'validate_result';
    if (!Array.isArray(data.data) || !data.data.length || data.data.length > task.quantity) throw new ProviderError('上游未返回预期图片，结果待核实', true);
    const outputs: Buffer[] = [];
    for (const item of data.data) {
      if (typeof item.b64_json === 'string') outputs.push(Buffer.from(item.b64_json, 'base64'));
      else if (typeof item.url === 'string') {
        stage = 'download_validate_url';
        const downloadUrl = safeUrl(item.url, [key]);
        await validateExternalUrl(item.url);
        stage = 'download';
        const downloadAt = Date.now();
        logEvent('info', 'provider.download_started', { ...context, endpoint: downloadUrl, outputIndex: outputs.length, timeoutMs: 60000 }, [key]);
        try {
          const result = await fetch(item.url, { signal: AbortSignal.timeout(60000), redirect: 'error' });
          logEvent(result.ok ? 'info' : 'warn', 'provider.download_response', { ...context, endpoint: downloadUrl, status: result.status, elapsedMs: Date.now() - downloadAt }, [key]);
          if (!result.ok) { await result.body?.cancel().catch(() => {}); throw new Error('Image download HTTP ' + result.status); }
          outputs.push(await limitedBody(result, 20 * 1024 * 1024));
        } catch (cause) { throw new ProviderError('图片已生成但下载失败，请管理员核实', true, { cause }); }
      } else throw new ProviderError('供应商图片格式暂不支持，结果待核实', true);
    }
    logEvent('info', 'provider.request_completed', { ...context, outputCount: outputs.length, bytes: outputs.reduce((sum, output) => sum + output.length, 0), elapsedMs: Date.now() - startedAt }, [key]);
    return outputs;
  } catch (error) {
    logEvent('error', 'provider.request_failed', { ...context, stage, endpoint: safeUrl(endpoint, [key]), elapsedMs: Date.now() - startedAt, timeoutMs: cfg.timeout, uncertain: !(error instanceof ProviderError) || error.uncertain, error: errorDetails(error, [key]) }, [key]);
    throw error;
  }
}
