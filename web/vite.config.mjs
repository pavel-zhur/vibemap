// Served with the library's own vite: node ../mind-elixir-core/node_modules/vite/bin/vite.js
// The page uses the editor and the library from their source.
export default {
  server: {
    host: '127.0.0.1',
    port: 8767,
    strictPort: true,
    fs: { allow: ['..'] },
  },
}
