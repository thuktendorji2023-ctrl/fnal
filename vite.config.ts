import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const entryHtmlPath = path.join(rootDir, 'app.html');
const rootIndexPath = path.join(rootDir, 'index.html');

function standaloneIndexPlugin(): Plugin {
  return {
    name: 'standalone-index-html',
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0];
        if (url === '/' || url === '/index.html') {
          try {
            const rawHtml = fs.readFileSync(entryHtmlPath, 'utf-8');
            const html = await server.transformIndexHtml(req.url || '/', rawHtml);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html');
            res.end(html);
            return;
          } catch (err) {
            return next(err);
          }
        }
        next();
      });
    },
    generateBundle(_options, bundle) {
      const htmlEntry = Object.values(bundle).find(
        (item) => item.type === 'asset' && item.fileName.endsWith('.html')
      );
      if (!htmlEntry || htmlEntry.type !== 'asset') return;

      let html = typeof htmlEntry.source === 'string'
        ? htmlEntry.source
        : new TextDecoder().decode(htmlEntry.source);

      // Inline all CSS assets directly into <head>
      for (const [key, item] of Object.entries(bundle)) {
        if (item.type === 'asset' && item.fileName.endsWith('.css')) {
          const css = typeof item.source === 'string'
            ? item.source
            : new TextDecoder().decode(item.source);
          const linkPattern = new RegExp(
            `<link[^>]+href=["'][^"']*${item.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`,
            'gi'
          );
          html = html.replace(linkPattern, '');
          html = html.replace('</head>', () => `    <style>${css}</style>\n  </head>`);
          delete bundle[key];
        }
      }

      // Inline the bundled IIFE script at the end of <body> so file:// works without CORS issues
      for (const [key, item] of Object.entries(bundle)) {
        if (item.type === 'chunk' && item.isEntry) {
          const scriptPattern = new RegExp(
            `<script[^>]+src=["'][^"']*${item.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>\\s*</script>`,
            'gi'
          );
          html = html.replace(scriptPattern, '');
          const safeJs = item.code.replace(/<\/(script)/gi, '<\\/$1');
          html = html.replace('</body>', () => `    <script>\n${safeJs}\n    </script>\n  </body>`);
          delete bundle[key];
        }
      }

      // Rename emitted HTML to index.html in dist/ and also copy to project root index.html
      delete bundle[htmlEntry.fileName];
      this.emitFile({
        type: 'asset',
        fileName: 'index.html',
        source: html,
      });
      fs.writeFileSync(rootIndexPath, html, 'utf-8');
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), standaloneIndexPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  build: {
    rollupOptions: {
      input: entryHtmlPath,
      output: {
        format: 'iife',
        inlineDynamicImports: true,
      },
    },
  },
});
