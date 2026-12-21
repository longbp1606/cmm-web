/* Bundles src/ into public/build/app.js. Run it with: npm run build */
const esbuild = require('esbuild');
esbuild.build({
  entryPoints: ['src/main.jsx'],
  bundle: true,
  minify: true,
  outfile: 'public/build/app.js',
  jsx: 'automatic',
  loader: { '.js': 'jsx' },
  target: ['es2019'],
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
  logLevel: 'info'
}).catch(() => process.exit(1));
