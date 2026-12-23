import { defineConfig } from 'vite'

export default defineConfig({
  base: process.env.VITE_BASE || './',
  server: { host: 'localhost', port: 5174 },
  resolve: { alias: { '@renderer': '/src/renderer' } },
  build: {
    outDir: 'dist-web',
    emptyOutDir: true
  }
})
