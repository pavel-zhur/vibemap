// Served with the library's own vite: node ../mind-elixir-core/node_modules/vite/bin/vite.js
// The page uses the library straight from its source, so changes there show at once.
import { fileURLToPath } from 'node:url'

const core = fileURLToPath(new URL('../mind-elixir-core/src', import.meta.url))

export default {
  resolve: {
    alias: { 'mind-elixir-src': core },
  },
  server: {
    host: '127.0.0.1',
    port: 8766,
    strictPort: true,
    fs: { allow: ['..'] },
  },
}
