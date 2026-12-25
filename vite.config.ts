import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import sitemapHandler from './api/sitemap.ts';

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

/**
 * On Vercel, static files in dist/ are matched BEFORE vercel.json rewrites.
 * Renaming dist/index.html -> dist/app.html on production build allows
 * GET / with search/AI bot User-Agents (bingbot, googlebot, OAI-SearchBot, etc.)
 * to hit the /api/seo-page?path=/ rewrite (emitting full SSR HTML + 1 H1),
 * while human browsers fall through immediately to static CDN /app.html.
 * Root index.html stays untouched for local Vite dev server.
 */
function spaEntryRenameBuildPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'dulzara-spa-entry-rename',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir || 'dist';
    },
    closeBundle() {
      const resolvedOutDir = path.resolve(process.cwd(), outDir);
      const srcHtml = path.join(resolvedOutDir, 'index.html');
      const targetHtml = path.join(resolvedOutDir, 'app.html');
      if (fs.existsSync(srcHtml)) {
        if (fs.existsSync(targetHtml)) {
          fs.unlinkSync(targetHtml);
        }
        fs.renameSync(srcHtml, targetHtml);
      }
    },
  };
}

/**
 * Mirrors Vercel's `/app.html` SPA rewrite when running `vite preview` locally or in Playwright E2E.
 */
function spaPreviewFallbackPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'dulzara-spa-preview-fallback',
    configResolved(config) {
      outDir = config.build.outDir || 'dist';
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const rawUrl = req.url || '/';
        const pathname = rawUrl.split('?')[0];
        if (
          pathname.startsWith('/api/') ||
          pathname.startsWith('/assets/') ||
          /\.[a-z0-9]+$/i.test(pathname)
        ) {
          next();
          return;
        }
        const appHtmlPath = path.resolve(process.cwd(), outDir, 'app.html');
        if (!fs.existsSync(appHtmlPath)) {
          next();
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(req.method === 'HEAD' ? '' : fs.readFileSync(appHtmlPath, 'utf8'));
      });
    },
  };
}

export default defineConfig(() => {
  return {
    base: '/',
    plugins: [
      react(),
      tailwindcss(),
      dynamicSitemapDevPlugin(),
      spaEntryRenameBuildPlugin(),
      spaPreviewFallbackPlugin(),
    ],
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
            if (
              id.includes('node_modules/firebase/') ||
              id.includes('node_modules/@firebase/')
            ) {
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
