import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
export default defineConfig(({ mode }) => ({ plugins: [vue()], define: { __API_BASE__: JSON.stringify(loadEnv(mode, process.cwd(), '').PUBLIC_API_URL || 'http://localhost:3000') }, server: { port: 5174, strictPort: true, host: '0.0.0.0' } }));
