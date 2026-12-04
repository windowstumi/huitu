import { defineConfig, loadEnv } from 'vite';
import uniModule from '@dcloudio/vite-plugin-uni';
const uni = (uniModule as any).default || uniModule;
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return { plugins: [uni()], define: { __API_BASE__: JSON.stringify(env.PUBLIC_API_URL || 'http://localhost:3000') }, server: { host: '0.0.0.0', port: 5173, strictPort: true } };
});
