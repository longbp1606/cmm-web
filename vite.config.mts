import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/* The API, the login and uploaded pictures come from the Node server. In development it runs on this port behind the Vite dev server. */
const API_PORT = Number(process.env.API_PORT) || 3000;
const API = 'http://127.0.0.1:' + API_PORT;

/**
 * npm run dev: starts server/server.ts (through tsx, so no compile step) next to the Vite dev server, and opens the admin at /admin as the real server does.
 * Live reload while developing:
 * - src/ changes are handled by Vite itself (React components update in place, other files reload the page).
 * - server/ and shared/ changes restart the API server (Node's --watch).
 * - public/ files and data/content.json are not part of the bundle, so this plugin tells the open pages when they change, and
 *   src/dev-reload.ts reacts: a changed stylesheet is swapped in place without a reload; other files and content.json reload the
 *   public pages. The admin only swaps stylesheets, so unsaved edits there are never lost (its own saves also write content.json).
 */
function devBackend(): Plugin {
  return {
    name: 'cmm-dev-backend',
    apply: 'serve',
    configureServer(server) {
      /* The API server starts once Vite is listening, so it can be told Vite's address (the port can differ from 5173 if that one is taken).
         It then prints the admin link on Vite and sends pages opened on its own port to Vite. */
      let child: ReturnType<typeof spawn> | undefined;
      const start = () => {
        const addr = server.httpServer?.address();
        const port = addr && typeof addr === 'object' ? addr.port : server.config.server.port;
        const scheme = server.config.server.https ? 'https' : 'http';
        child = spawn(process.execPath, ['--watch', '--watch-preserve-output', '--watch-path=server', '--watch-path=shared', '--import', 'tsx', 'server/server.ts'], {
          stdio: 'inherit',
          env: { ...process.env, PORT: String(API_PORT), HOST: '127.0.0.1', DEV_FRONTEND: scheme + '://localhost:' + port }
        });
      };
      if (server.httpServer?.listening) start(); else server.httpServer?.once('listening', start);
      const stop = () => { if (child && !child.killed) child.kill(); };
      server.httpServer?.on('close', stop);
      process.on('exit', stop);
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/admin' || req.url === '/admin/') req.url = '/admin.html';
        next();
      });

      const publicDir = path.resolve(server.config.publicDir);
      const contentFile = path.resolve(process.env.DATA_DIR || 'data', 'content.json');
      server.watcher.add(contentFile);
      const timers = new Map<string, ReturnType<typeof setTimeout>>();
      const later = (key: string, fn: () => void) => { clearTimeout(timers.get(key)); timers.set(key, setTimeout(fn, 150)); };   // editors often write a file in several steps
      /** content.json without its revision number. The server re-saves the file with a new rev after a hand edit; that alone is no reason to reload again. */
      const contentBody = (): string => { try { const c = JSON.parse(fs.readFileSync(contentFile, 'utf8')); delete c.rev; return JSON.stringify(c); } catch { return ''; } };
      let lastContent = contentBody();
      server.watcher.on('change', (file) => {
        const abs = path.resolve(file);
        if (abs === contentFile) later(abs, () => {
          const body = contentBody();
          if (!body || body === lastContent) return;            // half-written, or only the rev changed
          lastContent = body;
          server.ws.send({ type: 'custom', event: 'cmm:content-changed' });
        });
        else if (abs.startsWith(publicDir + path.sep)) {
          const rel = path.relative(publicDir, abs).split(path.sep).join('/');
          later(abs, () => { server.ws.send({ type: 'custom', event: 'cmm:public-changed', data: { file: rel } }); });
        }
      });
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devBackend()],
  publicDir: 'public',          // stylesheets and images, copied as they are
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      input: { main: 'index.html', admin: 'admin.html' }   // two pages: the public React app and the admin
    }
  },
  server: {
    port: 5173,
    proxy: {
      /* changeOrigin: false keeps the browser's Host header (localhost:5173). On sign-in and saves the server checks that Host
         matches the Origin header, and refuses the request ("Blocked cross-site request.") if the proxy rewrote it to 127.0.0.1. */
      '/api': { target: API, changeOrigin: false },
      '/uploads': { target: API, changeOrigin: false }
    }
  }
});
