import * as http from 'node:http';
import { cfg } from './config';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Audit, Model, NetworkSetting } from './entities';
import { store, newRow } from './store';
import { errorDetails, logEvent, safeUrl } from './logging';
import { validateExternalUrl } from './provider';
import { providerEndpoint } from './provider-url';

const settingId = 'upstream-proxy';
let restoreProxy: (() => void) | undefined;
const nativeProxy = () => (http as typeof http & { setGlobalProxyFromEnv?: (env: Record<string, string>) => () => void }).setGlobalProxyFromEnv;

export function validateProxyUrl(raw: string) {
  if (!raw.trim()) return '';
  let url: URL;
  try { url = new URL(raw.trim()); } catch { throw new BadRequestException('代理地址格式不正确，例如 http://127.0.0.1:7890'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new BadRequestException('代理地址仅支持 HTTP/HTTPS 主机及端口，不支持账号密码、路径或查询参数');
  }
  if (!nativeProxy()) throw new BadRequestException('代理功能需要 Node.js 24，请升级服务器运行环境');
  return url.origin;
}

export function configureUpstreamProxy(raw = cfg.upstreamProxy) {
  const proxyUrl = validateProxyUrl(raw);
  restoreProxy?.();
  restoreProxy = undefined;
  // Explicit empty values make direct mode independent of system proxy environment variables.
  restoreProxy = nativeProxy()?.({ HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, ALL_PROXY: '', NO_PROXY: 'localhost,127.0.0.1,::1' });
  cfg.upstreamProxy = proxyUrl;
  logEvent('info', 'network.proxy_configured', { mode: proxyUrl ? 'proxy' : 'direct', proxy: safeUrl(proxyUrl) });
}

export async function loadNetworkSettings() {
  const saved = await store.repo(NetworkSetting).findOneBy({ id: settingId });
  configureUpstreamProxy(saved ? saved.proxyUrl : cfg.upstreamProxy);
}

export async function networkSettings() {
  return { mode: cfg.upstreamProxy ? 'proxy' : 'direct', proxyUrl: cfg.upstreamProxy, supported: !!nativeProxy(), source: await store.repo(NetworkSetting).existsBy({ id: settingId }) ? 'database' : 'environment' };
}

export async function saveNetworkSettings(adminId: string, mode: 'direct' | 'proxy', raw: string) {
  const proxyUrl = mode === 'proxy' ? validateProxyUrl(raw) : '';
  if (mode === 'proxy' && !proxyUrl) throw new BadRequestException('请输入代理地址');
  await store.atomic(async em => {
    const repo = em.getRepository(NetworkSetting);
    const previous = await repo.findOneBy({ id: settingId });
    await repo.save({ ...(previous || newRow({ id: settingId })), proxyUrl });
    await em.getRepository(Audit).save(newRow({ adminId, action: 'network.save', targetId: settingId, details: { mode, proxyUrl } }));
  });
  configureUpstreamProxy(proxyUrl);
  return networkSettings();
}

export async function testNetworkConnection(modelId: string) {
  const model = await store.repo(Model).findOneBy({ id: modelId });
  if (!model) throw new NotFoundException('模型不存在，请先配置供应商模型');
  const started = Date.now();
  const endpoint = providerEndpoint(model.baseUrl, 'models');
  const context = { modelId, endpoint: safeUrl(endpoint), mode: cfg.upstreamProxy ? 'proxy' : 'direct', proxyUrl: cfg.upstreamProxy };
  const signal = AbortSignal.timeout(8000);
  try {
    await Promise.race([validateExternalUrl(endpoint), new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))]);
    const response = await fetch(endpoint, { method: 'HEAD', redirect: 'manual', signal });
    await response.body?.cancel();
    const ok = response.status !== 407 && response.status < 500;
    const message = ok
      ? `已收到 HTTP ${response.status} 响应，网络可达。此测试不验证密钥、模型权限或生图能力。`
      : `已收到 HTTP ${response.status} 响应，代理或上游服务返回异常，请检查代理认证与供应商状态。`;
    const result = { ...context, ok, status: response.status, elapsedMs: Date.now() - started, message };
    logEvent('info', 'network.test_completed', result);
    return result;
  } catch (error) {
    const result = { ...context, ok: false, elapsedMs: Date.now() - started, message: '连接失败，请检查代理程序、端口及供应商地址', error: errorDetails(error) };
    logEvent('warn', 'network.test_failed', result);
    return result;
  }
}
