import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Respond cleanly to /favicon.ico and Chrome DevTools probe requests so dev consoles stay clean.
function quietBrowserProbes() {
  const handled = new Set(['/favicon.ico', '/.well-known/appspecific/com.chrome.devtools.json']);
  return {
    name: 'quiet-browser-probes',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0];
        if (handled.has(path)) {
          res.statusCode = 204;
          res.end();
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  root: 'web',
  plugins: [react(), quietBrowserProbes()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
  build: { outDir: '../dist', emptyOutDir: true },
});
