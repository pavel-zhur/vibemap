// Builds the extension (for VS Code's Node) and the map page inside it (for its webview).
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'

const watch = process.argv.includes('--watch')

// The library imports its icons as `x.svg?raw`, the way vite does.
const raw = {
  name: 'raw',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, a => ({ path: new URL(a.path.slice(0, -4), 'file:///' + a.resolveDir.replace(/\\/g, '/') + '/').pathname.slice(1), namespace: 'raw' }))
    b.onLoad({ filter: /.*/, namespace: 'raw' }, async a => ({ contents: await readFile(a.path, 'utf8'), loader: 'text' }))
  },
}

await Promise.all([
  build({
    entryPoints: ['src/extension.ts'],
    outfile: 'dist/extension.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'warning',
  }),
  build({
    entryPoints: { webview: 'src/webview.ts' },
    outdir: 'dist',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: true,
    sourcemap: true,
    define: { 'import.meta.env.MODE': '"production"' },
    loader: { '.svg': 'dataurl' },
    plugins: [raw],
    logLevel: 'warning',
  }),
])
console.log('built dist/')
