import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
export default defineConfig(({ mode, command }) => {
  const apiOrigin = (loadEnv(mode, process.cwd(), '').PUBLIC_API_URL || 'http://localhost:3001').replace(/\/+$/, '');
  return {
    plugins: [vue()],
    // In development the browser stays on the local origin. Vite forwards API traffic
    // to PUBLIC_API_URL, so remote CORS settings do not break local development.
    define: { __API_BASE__: JSON.stringify(command === 'serve' ? '' : apiOrigin) },
    server: {
      port: 5174,
      strictPort: true,
      host: '0.0.0.0',
      proxy: { '/api': { target: apiOrigin, changeOrigin: true } },
    },
  };
});
