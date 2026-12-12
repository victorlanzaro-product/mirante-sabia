import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'

export default defineConfig({
  main: {},
  preload: {},
  renderer: { resolve: { alias: { '@renderer': resolve('src/renderer') } } }
})
