import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

const workspaceRoot = path.resolve(import.meta.dirname, '../..');

export default defineConfig(async ({ mode }) => {
  const env = { ...loadEnv(mode, workspaceRoot, ''), ...process.env };
  const rawPort = env.PORT ?? env.WEB_PORT ?? '5173';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid frontend port: "${rawPort}"`);
  }
  const basePath = env.BASE_PATH || '/';
  const apiTarget = env.API_PROXY_TARGET ||
    (!env.REPL_ID ? `http://localhost:${env.API_PORT || '8080'}` : undefined);
  const proxy = apiTarget
    ? { '/api': { target: apiTarget, changeOrigin: true } }
    : undefined;

  return {
    envDir: workspaceRoot,
    base: basePath,
    plugins: [
      react(),
      tailwindcss(),
      runtimeErrorOverlay(),
      ...(process.env.NODE_ENV !== 'production' &&
      process.env.REPL_ID !== undefined
        ? [
            await import('@replit/vite-plugin-cartographer').then((m) =>
              m.cartographer({
                root: path.resolve(import.meta.dirname, '..'),
              }),
            ),
            await import('@replit/vite-plugin-dev-banner').then((m) =>
              m.devBanner(),
            ),
          ]
        : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, 'src'),
        '@assets': path.resolve(
          import.meta.dirname,
          '..',
          '..',
          'attached_assets',
        ),
      },
      dedupe: ['react', 'react-dom'],
    },
    root: path.resolve(import.meta.dirname),
    build: {
      outDir: path.resolve(import.meta.dirname, 'dist/public'),
      emptyOutDir: true,
      sourcemap: true,
    },
    server: {
      port,
      strictPort: true,
      host: '0.0.0.0',
      allowedHosts: true,
      fs: {
        strict: true,
      },
      // Local requests use the API server; Replit keeps its existing routing.
      proxy,
    },
    preview: {
      proxy,
      port,
      host: '0.0.0.0',
      allowedHosts: true,
    },
  };
});
