export const API = __API_BASE__;
// Keep existing sessions available after the product rename.
export const getToken = (): string => uni.getStorageSync('huituai_token') || uni.getStorageSync('lumen_token') || '';
export const clearSession = () => { uni.removeStorageSync('huituai_token'); uni.removeStorageSync('lumen_token'); };
export function uuid() { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : r & 3 | 8).toString(16); }); }
export function request<T = any>(path: string, method: 'GET' | 'POST' | 'DELETE' = 'GET', data?: any): Promise<T> {
  return new Promise((resolve, reject) => uni.request({ url: `${API}/api${path}`, method, data, timeout: 25000, header: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) }, success(res) {
    const body = res.data as any;
    if (res.statusCode >= 200 && res.statusCode < 300) resolve(body);
    else { if (res.statusCode === 401) clearSession(); reject(new Error(body?.message || `请求失败 (${res.statusCode})`)); }
  }, fail() { reject(new Error('网络连接失败，请确认服务已启动')); } }));
}
export function upload(path: string): Promise<{ id: string; url: string }> {
  return new Promise((resolve, reject) => uni.uploadFile({ url: `${API}/api/media`, filePath: path, name: 'file', header: { Authorization: `Bearer ${getToken()}` }, success(res) {
    try { const data = JSON.parse(res.data); if (res.statusCode >= 400) throw new Error(data.message || '上传失败'); resolve(data); } catch (error) { reject(error); }
  }, fail() { reject(new Error('图片上传失败，请重试')); } }));
}
export interface ImageModel { id: string; name: string; pricePoints: number; sizes: string[]; description: string; }
export interface Generation { id: string; prompt: string; size: string; quantity: number; status: string; charged: number; reserved: number; createdAt: string; deletedAt: string; recordStatus: 'normal' | 'deleted'; modelName: string; isDemo: boolean; error: string; outputs: { id: string; url: string }[]; }
