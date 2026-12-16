import react from '@vitejs/plugin-react';
import { copyFileSync, createReadStream, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const require = createRequire(import.meta.url);
const pkg = (name: string) => dirname(require.resolve(`${name}/package.json`));

/**
 * The label scanner's OCR engine is served from this site, never a CDN: the worker, the three
 * LSTM-only WebAssembly builds (the browser loads the one its SIMD support allows) and the compact
 * Chinese and English models. Dev serves them from node_modules; the client build copies them.
 */
function ocrAssets(): Plugin {
  const files: Record<string, string> = {
    'ocr/worker.min.js': join(pkg('tesseract.js'), 'dist/worker.min.js'),
    'ocr/lang/chi_sim.traineddata.gz': join(pkg('@tesseract.js-data/chi_sim'), '4.0.0_best_int/chi_sim.traineddata.gz'),
    'ocr/lang/eng.traineddata.gz': join(pkg('@tesseract.js-data/eng'), '4.0.0_best_int/eng.traineddata.gz'),
  };
  for (const v of ['lstm', 'simd-lstm', 'relaxedsimd-lstm']) files[`ocr/core/tesseract-core-${v}.wasm.js`] = join(pkg('tesseract.js-core'), `tesseract-core-${v}.wasm.js`);
  let base = '/';
  let ssr = false;
  return {
    name: 'ocr-assets',
    configResolved(c) { base = c.base; ssr = !!c.build.ssr; },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0].slice(base.length);
        const file = path && files[path];
        if (!file) return next();
        res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    writeBundle(opts) {
      if (ssr || !opts.dir) return;
      for (const [to, from] of Object.entries(files)) {
        mkdirSync(dirname(join(opts.dir, to)), { recursive: true });
        copyFileSync(from, join(opts.dir, to));
      }
    },
  };
}

// VITE_API_URL set  → the app talks to the gateway (microservices mode).
// VITE_API_URL unset → static mode: one JSON snapshot + the shared domain/search code in the browser.
export default defineConfig({
  plugins: [react(), ocrAssets()],
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.GATEWAY_URL ?? 'http://127.0.0.1:4000', changeOrigin: true } },
  },
  build: { sourcemap: true, chunkSizeWarningLimit: 700 },
});
