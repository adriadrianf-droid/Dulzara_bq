import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import sitemapHandler from './api/sitemap';

function dynamicSitemapDevPlugin(): Plugin {
  return {
    name: 'dulzara-dynamic-sitemap-dev',
    configureServer(server) {
      server.middlewares.use('/sitemap.xml', (req, res, next) => {
        if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        let statusCode = 200;
        const headers: Record<string, string> = {};
        const apiRes = {
          status(code: number) {
            statusCode = code;
            return apiRes;
          },
          setHeader(name: string, value: string) {
            headers[name] = value;
          },
          send(body: string) {
            res.statusCode = statusCode;
            for (const [key, val] of Object.entries(headers)) {
              res.setHeader(key, val);
            }
            res.end(body);
          },
        };
        sitemapHandler({ method: req.method, url: req.url }, apiRes).catch(() => {
          next();
        });
      });
    },
  };
}

export default defineConfig(() => {
  return {
    base: '/',
    plugins: [react(), tailwindcss(), dynamicSitemapDevPlugin()],
    build: {
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('catalogSnapshot')) {
              return 'catalog-snapshot';
            }
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
