import { defineConfig } from 'vite'

export default defineConfig({
  server: { host: 'localhost', port: 5174 },
  resolve: { alias: { '@renderer': '/src/renderer' } }
})
