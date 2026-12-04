// Keep existing sessions available after the product rename.
import { resolveApiBase } from './runtime-config';
export function token() { return sessionStorage.getItem('huituai_admin_token') || sessionStorage.getItem('lumen_admin_token') || ''; }
export class ApiError extends Error {
  constructor(message: string, public status = 0) { super(message); this.name = 'ApiError'; }
}
interface ApiOptions {
  fetch?: typeof fetch;
  getToken?: () => string;
  onUnauthorized?: () => void;
  timeoutMs?: number;
}
export function createApiClient(baseUrl: string, options: ApiOptions = {}) {
  return async function request<T = any>(path: string, method = 'GET', data?: any): Promise<T> {
    const authToken = (options.getToken || token)();
    let response: Response;
    try {
      response = await (options.fetch || fetch)(`${baseUrl.replace(/\/$/, '')}/api${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 15000),
      });
    } catch (error) {
      if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) {
        throw new ApiError('请求超时，请检查 API 服务状态后重试');
      }
      throw new ApiError('无法连接 API 服务，请确认后端已启动，并检查网络或跨域配置');
    }

    if (response.status === 401 && !path.startsWith('/auth/')) options.onUnauthorized?.();
    if (response.status === 204) return undefined as T;
    let body: any;
    try { body = await response.json(); }
    catch { throw new ApiError('API 返回了异常内容，请检查后端服务和接口地址配置', response.status); }
    if (!response.ok) {
      const message = typeof body?.message === 'string' ? body.message
        : Array.isArray(body?.message) ? body.message.filter((item: unknown) => typeof item === 'string').join('；') : '';
      throw new ApiError(message || (response.status === 401 ? '登录已过期，请重新登录' : response.status >= 500 ? '服务器暂时无法处理请求，请稍后重试' : `请求失败（${response.status}）`), response.status);
    }
    return body as T;
  };
}
export const api = createApiClient(resolveApiBase(typeof window !== 'undefined' ? window.__HUITUAI_CONFIG__ : undefined, typeof __API_BASE__ === 'string' ? __API_BASE__ : 'http://localhost:3000'), {
  onUnauthorized() {
    sessionStorage.removeItem('huituai_admin_token');
    sessionStorage.removeItem('lumen_admin_token');
    window.dispatchEvent(new Event('session-expired'));
  },
});
