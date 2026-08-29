import { defineConfig } from 'vite'

export default defineConfig({
  server: { port: 5174 },
  resolve: { alias: { '@renderer': '/src/renderer' } }
})
