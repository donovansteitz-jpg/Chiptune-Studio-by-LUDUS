import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

// PORT and BASE_PATH come from the workspace host. Defaults keep a plain
// `pnpm build` working in CI and on static hosts.
const port = Number(process.env.PORT ?? 3000);
const basePath = process.env.BASE_PATH ?? '/';

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${process.env.PORT}".`);
}

/**
 * The studio is a standalone page in `public/studio/`. Public share links live
 * at `/beat/<slug>`, so the dev server must serve the studio document there.
 */
const studioRoutes = {
  name: 'ghettochip-studio-routes',
  configureServer(server: {
    middlewares: { use: (fn: (req: { url?: string }, res: unknown, next: () => void) => void) => void };
  }) {
    server.middlewares.use((req, _res, next) => {
      const url = req.url ?? '';
      const [pathname, query] = url.split('?');
      if (
        /^\/beat\/[^/]+\/?$/.test(pathname) ||
        pathname === '/studio' ||
        pathname === '/studio/'
      ) {
        req.url = `/studio/index.html${query ? `?${query}` : ''}`;
      }
      next();
    });
  },
  configurePreviewServer(server: {
    middlewares: { use: (fn: (req: { url?: string }, res: unknown, next: () => void) => void) => void };
  }) {
    server.middlewares.use((req, _res, next) => {
      const url = req.url ?? '';
      const [pathname, query] = url.split('?');
      if (
        /^\/beat\/[^/]+\/?$/.test(pathname) ||
        pathname === '/studio' ||
        pathname === '/studio/'
      ) {
        req.url = `/studio/index.html${query ? `?${query}` : ''}`;
      }
      next();
    });
  },
};

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    runtimeErrorOverlay(),
    studioRoutes,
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
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
    // Local development calls the API through the dev server so cookies and
    // same-origin requests behave like the single-origin deployment.
    proxy: {
      '/api': { target: process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8080' },
    },
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: {
      '/api': { target: process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8080' },
    },
  },
});
